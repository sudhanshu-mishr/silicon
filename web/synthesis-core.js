// Yosys runs only fixed pass sequences. Never interpolate arbitrary source or commands.
const SynthCore = (() => {
  const flows = {
    baseline: "techmap; opt_clean",
    optimized: "opt -full; wreduce; opt -full; techmap; opt -full",
  };
  function graph(module) {
    const nodes = [],
      drivers = new Map(),
      edges = [],
      pins = [];
    const add = (name, type, source) => nodes.push({ name, type, source }) - 1;
    const link = (id, dir, bits) => {
      for (const bit of bits)
        if (typeof bit === "number") {
          if (dir === "output") drivers.set(bit, id);
          else pins.push([bit, id]);
        }
    };
    for (const [name, p] of Object.entries(module.ports)) {
      link(
        add(name, p.direction, ""),
        p.direction === "input" ? "output" : "input",
        p.bits,
      );
    }
    for (const [name, c] of Object.entries(module.cells)) {
      const id = add(name, c.type, c.attributes?.src || "");
      for (const [port, bits] of Object.entries(c.connections))
        link(id, c.port_directions?.[port], bits);
    }
    const counts = new Map();
    for (const [bit, to] of pins) {
      if (!drivers.has(bit)) continue;
      const from = drivers.get(bit),
        key = from + ":" + to;
      if (!counts.has(key)) {
        const edge = { from, to, bits: 0 };
        edges.push(edge);
        counts.set(key, edge);
      }
      counts.get(key).bits++;
    }
    return { nodes, edges };
  }
  function deviceJob(job, target, mhz) {
    script(job.top, job.units);
    if (
      !["up5k", "hx8k"].includes(target) ||
      !Number.isFinite(mhz) ||
      mhz < 1 ||
      mhz > 100
    )
      throw Error("Choose a device and 1–100 MHz.");
    const up = target === "up5k";
    return {
      target,
      mhz,
      files: job.files,
      command:
        "read_verilog -sv " +
        job.units.join(" ") +
        "; synth_ice40 -top " +
        job.top +
        " -noabc9 -device " +
        (up ? "u -dsp" : "hx") +
        " -json mapped.json; check -assert; tee -o stats.json stat -json",
      route: [
        "--" + target,
        "--package",
        up ? "sg48" : "ct256",
        "--json",
        "mapped.json",
        "--freq",
        String(mhz),
        "--report",
        "timing.json",
        "--seed",
        "1",
        "--timing-allow-fail",
        "--pcf-allow-unconstrained",
      ],
    };
  }
  function power(mhz, low, high, idle, loaded, volts) {
    if (
      ![mhz, low, high, idle, loaded, volts].every(Number.isFinite) ||
      low <= 0 ||
      low >= high ||
      idle < 0 ||
      loaded < idle ||
      volts <= 0 ||
      mhz < low ||
      mhz > high
    )
      throw Error(
        "Use two increasing frequencies bracketing the target, nondecreasing currents and a positive voltage.",
      );
    return volts * (idle + ((loaded - idle) * (mhz - low)) / (high - low));
  }
  function script(top, units) {
    if (
      !/^[a-zA-Z_]\w*$/.test(top) ||
      !units.length ||
      units.some((n) => !/^[a-zA-Z_0-9][a-zA-Z_0-9.-]*\.s?v$/.test(n))
    )
      throw Error(
        "Choose a design top and at least one .v or .sv design file.",
      );
    const cmds = [
      "read_verilog -sv " + units.join(" "),
      "hierarchy -check -top " + top,
      "proc",
      "flatten -noscopeinfo",
      "opt_clean",
      "check -assert",
      "tee -o rtl.json stat -json",
      "memory",
      "opt_clean",
      "design -save common",
    ];
    for (const [name, flow] of Object.entries(flows))
      cmds.push(
        "design -load common",
        flow,
        "check -assert",
        "tee -o " + name + ".json stat -json",
        "tee -o " + name + ".txt ltp -noff",
      );
    return cmds.join("; ");
  }
  async function run(yosys, { files, top, units, extract = false }) {
    const command = script(top, units).replace(
      "tee -o rtl.json",
      extract ? "write_json graph.json; tee -o rtl.json" : "tee -o rtl.json",
    );
    const decoder = new TextDecoder();
    let tail = "",
      warnings = "";
    const receive = (b) => {
      if (b) tail = (tail + decoder.decode(b)).slice(-4096);
    };
    let out;
    try {
      out = await yosys(["-Q", "-T", "-p", command], files, {
        stdout: receive,
        stderr: (b) => {
          receive(b);
          if (b) warnings = (warnings + decoder.decode(b)).slice(-4096);
        },
        fetchProgress: () => {},
      });
    } catch (e) {
      throw Error(
        (tail || e.message || "Synthesis failed.").trim().slice(-1500),
      );
    }
    const read = (k) =>
      typeof out[k] === "string" ? out[k] : decoder.decode(out[k]);
    const stat = (k) => JSON.parse(read(k + ".json"));
    const rtl = stat("rtl");
    function summarize(name) {
      const s = stat(name).design,
        types = s.num_cells_by_type;
      const count = (re) =>
        Object.entries(types).reduce(
          (n, [key, v]) => (re.test(key) ? n + v : n),
          0,
        );
      const path = read(name + ".txt");
      const depth = path.match(/Longest topological path .*?\(length=(\d+)\)/);
      const residual = count(/^(?!\$_)/);
      const latches = count(/LATCH|^\$_SR_/);
      return {
        cells: s.num_cells,
        registerBits: count(/^\$_\w*DFF/),
        latches,
        residual,
        types,
        levels: depth && !residual && !latches ? Number(depth[1]) : null,
        path: path.slice(0, 12000),
      };
    }
    const before = summarize("baseline"),
      after = summarize("optimized");
    return {
      graph: extract ? graph(stat("graph").modules[top]) : undefined,
      version: rtl.creator,
      top,
      units,
      command,
      operators: rtl.design.num_cells_by_type,
      multipliers: rtl.design.num_cells_by_type.$mul || 0,
      memoryBits: rtl.design.num_memory_bits,
      before,
      after,
      delta: after.cells - before.cells,
      warnings: warnings.trim(),
    };
  }
  return { run, script, graph, deviceJob, power };
})();
if (typeof module !== "undefined") module.exports = SynthCore;

// Yosys runs only fixed pass sequences. Never interpolate arbitrary source or commands.
const SynthCore = (() => {
  const flows = {
    baseline: "techmap; opt_clean",
    optimized: "opt -full; wreduce; opt -full; techmap; opt -full",
  };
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
      "flatten",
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
  async function run(yosys, { files, top, units }) {
    const command = script(top, units);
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
  return { run, script };
})();
if (typeof module !== "undefined") module.exports = SynthCore;

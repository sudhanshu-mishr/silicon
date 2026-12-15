// Elaborate the two revisions separately so module names can overlap.
const Equivalence = (() => {
  const R = typeof module === "undefined" ? RTL : require("./rtl-core");
  const I = typeof module === "undefined" ? Inspect : require("./inspect");
  const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
  const decode = (v) =>
    typeof v === "string" ? v : new TextDecoder().decode(v);
  async function yosys(run, files, script) {
    let log = "";
    const append = (b) => {
      if (b) log = (log + decode(b)).slice(-65536);
    };
    try {
      const out = await run(["-Q", "-T", "-p", script], files, {
        stdout: append,
        stderr: append,
        fetchProgress: () => {},
      });
      return { log, out };
    } catch (e) {
      throw Error(
        log.trim().split("\n").slice(-3).join(" ") ||
          e.message ||
          "Yosys failed.",
      );
    }
  }
  async function elaborate(run, { files, top }) {
    R.validate(files);
    if (typeof top !== "string" || !identifier.test(top) || top.length > 100)
      throw Error("Choose a simple module name.");
    const units = Object.keys(files).filter((f) => /\.s?v$/.test(f));
    if (!units.length)
      throw Error("Select Verilog or SystemVerilog design files.");
    const { out } = await yosys(
      run,
      files,
      `read_verilog -sv ${units.join(" ")}; hierarchy -check -top ${top}; proc; flatten; opt_clean; check -assert; write_json net.json`,
    );
    const mods = JSON.parse(decode(out["net.json"])).modules;
    if (Object.keys(mods).length !== 1 || !Object.hasOwn(mods, top))
      throw Error("A fully flattened design is required.");
    const m = mods[top];
    m.attributes = {};
    const ports = Object.entries(m.ports)
      .map(([name, p]) => ({ name, dir: p.direction, width: p.bits.length }))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (
      !ports.some((p) => p.dir === "output") ||
      ports.length > 48 ||
      ports.some(
        (p) =>
          !identifier.test(p.name) ||
          !["input", "output"].includes(p.dir) ||
          p.width > 32 ||
          p.width < 1,
      )
    )
      throw Error(
        "Use up to 48 named input/output ports of 1–32 bits and at least one output.",
      );
    const clocks = new Set();
    for (const cell of Object.values(m.cells)) {
      if (cell.type === "$dff") {
        if (parseInt(cell.parameters.CLK_POLARITY, 2) !== 1)
          throw Error("Only positive-edge registers are supported.");
        clocks.add(cell.connections.CLK[0]);
      } else if (
        !/^\$(?:scopeinfo|add|sub|mul|and|or|xor|xnor|not|neg|pos|logic_and|logic_or|logic_not|reduce_(?:and|or|xor|xnor|bool)|eq|ne|lt|gt|le|ge|mux|pmux|shl|shr|sshl|sshr|concat|slice)$/.test(
          cell.type,
        )
      )
        throw Error(
          "Unsupported cell " +
            cell.type +
            ". Use combinational logic or synchronous registers.",
        );
    }
    if (Object.values(m.netnames).some((v) => v.attributes?.init != null))
      throw Error("Remove power-up initializers and use synchronous reset.");
    for (const bits of [
      ...Object.values(m.ports).map((p) => p.bits),
      ...Object.values(m.cells).flatMap((c) => Object.values(c.connections)),
    ])
      if (bits.some((b) => b === "x" || b === "z"))
        throw Error(
          "Unknown or high-impedance constants need explicit binary behavior.",
        );
    const clock = ports.find(
      (p) =>
        p.dir === "input" &&
        p.width === 1 &&
        clocks.has(m.ports[p.name].bits[0]),
    )?.name;
    if (clocks.size && (!clock || clocks.size !== 1))
      throw Error("Use one direct scalar clock input.");
    if (clock) {
      const bit = m.ports[clock].bits[0];
      if (
        ports.some(
          (p) => p.dir === "output" && m.ports[p.name].bits.includes(bit),
        ) ||
        Object.values(m.cells).some((c) =>
          Object.entries(c.connections).some(
            ([pin, bits]) => pin !== "CLK" && bits.includes(bit),
          ),
        )
      )
        throw Error("The clock must only drive register clock pins.");
    }
    return { m, ports, clock };
  }
  function trace(bytes, ports, n) {
    const v = R.parseVCD(
      typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes,
    );
    const at = (name, t) => {
      const bits = v?.signals
        .find((s) => s.name.split(/[.\\]/).at(-1) === name)
        ?.events.filter(([time]) => time <= t)
        .at(-1)?.[1];
      if (!/^[01]+$/.test(bits))
        throw Error("Incomplete counterexample for " + name);
      return parseInt(bits, 2);
    };
    return Array.from({ length: n }, (_, i) => {
      const row = {
        inputs: Object.create(null),
        expected: Object.create(null),
        actual: Object.create(null),
      };
      for (const p of ports) {
        if (p.dir === "input") row.inputs[p.name] = at("in_" + p.name, i + 1);
        else {
          row.expected[p.name] = at("gold_" + p.name, i + 1);
          row.actual[p.name] = at("gate_" + p.name, i + 1);
        }
      }
      return row;
    });
  }
  async function compare(run, ref, dut, settings) {
    if (JSON.stringify(ref.ports) !== JSON.stringify(dut.ports))
      throw Error("Port names, directions and widths must match.");
    const { ports, clock } = ref;
    if (clock !== dut.clock)
      throw Error("Both revisions must use the same clock.");
    const { reset, low, steps } = settings;
    let seq = "";
    if (clock) {
      if (
        ![4, 8, 12, 24].includes(steps) ||
        reset === clock ||
        !ports.some(
          (p) => p.name === reset && p.width === 1 && p.dir === "input",
        )
      )
        throw Error(
          "Choose a common one-bit synchronous reset input and a supported bound.",
        );
      seq = `-seq ${steps} -set-init-zero -set in_${reset} ${low ? 1 : 0} -set-at 1 in_${reset} ${low ? 0 : 1} -prove-skip 1`;
    }
    const net = JSON.stringify({ modules: { gold: ref.m, gate: dut.m } });
    const { log, out } = await yosys(
      run,
      { "design.json": net },
      `read_json design.json; miter -equiv -make_outputs -flatten gold gate compare; hierarchy -top compare; opt -full; check -assert; sat -timeout 8 ${seq} -prove trigger 0 -show-ports -dump_vcd fail.vcd`,
    );
    const scope = {
      ports,
      clock,
      reset: clock ? reset : null,
      low: clock ? !!low : null,
      steps: clock ? steps : 1,
    };
    if (log.includes("SAT proof finished - no model found: SUCCESS!"))
      return { ...scope, proved: true };
    if (
      !log.includes("SAT proof finished - model found: FAIL!") ||
      !out["fail.vcd"]
    )
      throw Error(
        "No conclusive SAT result. Try a smaller design or shorter bound.",
      );
    const rows = trace(out["fail.vcd"], ports, scope.steps);
    const fail = rows.findIndex(
      (r, i) =>
        (!clock || i > 0) &&
        Object.keys(r.expected).some((k) => r.expected[k] !== r.actual[k]),
    );
    if (fail < 0)
      throw Error("Could not confirm the counterexample in the trace.");
    return { ...scope, proved: false, rows, fail };
  }
  async function analyze(
    run,
    { reference, candidate, settings, repair },
    progress = () => {},
  ) {
    progress("Elaborating reference…");
    const ref = await elaborate(run, reference);
    progress("Comparing all output ports…");
    const result = await compare(
      run,
      ref,
      await elaborate(run, candidate),
      settings,
    );
    if (result.proved || !repair) return result;
    const { files, top } = candidate;
    const root = I.parse(files).get(top);
    if (!root) throw Error("Could not identify the top module for editing.");
    const row = result.rows[result.fail];
    const route = Object.keys(row.expected)
      .filter((k) => row.expected[k] !== row.actual[k])
      .flatMap((k) => I.cone(root, k));
    const edits = I.edits(files, root, route, {}, [], true);
    result.trials = [];
    for (const edit of edits) {
      progress(
        "Checking edit " +
          (result.trials.length + 1) +
          " of " +
          edits.length +
          " · " +
          edit.file +
          ":" +
          edit.line,
      );
      try {
        const changed = I.apply(files, edit);
        const verdict = await compare(
          run,
          ref,
          await elaborate(run, { files: changed, top }),
          settings,
        );
        result.trials.push({
          edit,
          verdict: verdict.proved ? "match" : "mismatch",
        });
        if (verdict.proved) {
          result.patch = edit;
          break;
        }
      } catch (e) {
        result.trials.push({
          edit,
          verdict: "inconclusive",
          message: e.message,
        });
      }
    }
    return result;
  }
  function replay({ ports, clock, rows }, top) {
    if (!rows || !identifier.test(top) || top === "tb")
      throw Error(
        "A failing trace and a design top other than tb are required.",
      );
    const decl = ports.map(
      (p, i) =>
        (p.dir === "input" ? "reg" : "wire") +
        " [" +
        (p.width - 1) +
        ":0] s" +
        i +
        ";",
    );
    const index = ports.findIndex((p) => p.name === clock);
    const lines = [
      "module tb;",
      ...decl,
      top +
        " dut(" +
        ports.map((p, i) => "." + p.name + "(s" + i + ")").join(", ") +
        ");",
      "initial begin",
    ];
    if (clock) lines.push("s" + index + "=0;");
    rows.forEach((r, t) => {
      ports.forEach((p, i) => {
        if (p.dir === "input" && p.name !== clock)
          lines.push("s" + i + "=" + p.width + "'d" + r.inputs[p.name] + ";");
      });
      lines.push("#1;");
      if (!clock || t)
        ports.forEach((p, i) => {
          if (p.dir === "output")
            lines.push(
              `$display("CHECK %0d %0d ${p.name} %0d %0d",${t + 1},$time,${p.width}'d${r.expected[p.name]},s${i});`,
            );
        });
      if (clock) lines.push("#1; s" + index + "=1; #1; s" + index + "=0;");
    });
    return [...lines, "$finish;", "end", "endmodule"].join("\n");
  }
  return { analyze, replay, compare, elaborate };
})();
if (typeof module !== "undefined") module.exports = Equivalence;

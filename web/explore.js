const Explore = (() => {
  const node = typeof module !== "undefined",
    D = node ? require("./dense") : Dense,
    S = node ? require("./soc") : Soc,
    E = node ? require("./evidence") : Evidence,
    R = node ? require("./rtl-core") : RTL,
    A = node ? require("./architect") : Architect;
  function library(db) {
    let lib = "library(sky130_hd) { delay_model : table_lookup;\n",
      models = "";
    for (const [
      name,
      {
        inputs,
        out: [pin, fn],
        area,
      },
    ] of Object.entries(db.cells)) {
      const ff = fn === "IQ";
      lib +=
        "cell(" +
        name +
        ") { area : " +
        area +
        "; " +
        (ff ? 'ff(IQ,IQ_N) { clocked_on : "CLK"; next_state : "D"; } ' : "") +
        inputs.map((x) => "pin(" + x + ") { direction : input; }").join(" ") +
        " pin(" +
        pin +
        ') { direction : output; function : "' +
        fn +
        '"; } }\n';
      models +=
        "module " +
        name +
        "(input " +
        inputs.join(",") +
        ", output " +
        (ff ? "reg " : "") +
        pin +
        "); " +
        (ff
          ? "always @(posedge CLK) Q<=D;"
          : "assign " + pin + "=" + fn.replaceAll("!", "~") + ";") +
        " endmodule\n";
    }
    return { lib: lib + "}\n", models };
  }
  const script =
    "read_verilog -sv network.sv; synth -flatten -top silicon_dense -noabc; dfflibmap -liberty cells.lib; abc -liberty cells.lib; clean; read_liberty -lib cells.lib; check -assert; write_verilog -noattr -noexpr mapped.v; write_json mapped.json";
  async function map(run, files, db) {
    const { lib, models } = library(db);
    let log = "",
      decoder = new TextDecoder();
    const collect = (b) => {
      if (b) log += decoder.decode(b);
    };
    let result;
    try {
      result = await run(
        ["-Q", "-p", script],
        { "cells.lib": lib, ...files },
        { stdout: collect, stderr: collect, fetchProgress: () => {} },
      );
    } catch (e) {
      throw Error(log.slice(-500) || String(e));
    }
    const read = (k) =>
      typeof result[k] === "string" ? result[k] : decoder.decode(result[k]);
    let area = 0,
      count = 0,
      hist = {};
    for (const { type } of Object.values(
      JSON.parse(read("mapped.json")).modules.silicon_dense.cells,
    )) {
      if (!Object.hasOwn(db.cells, type)) throw Error("Unmapped cell " + type);
      hist[type] = (hist[type] || 0) + 1;
      area += db.cells[type].area;
      count++;
    }
    if (!count) throw Error("Empty map");
    return {
      area: +area.toFixed(4),
      count,
      hist,
      artifacts: {
        "mapped.v": read("mapped.v"),
        "cells.lib": lib,
        "cells.v": models,
        "map.ys": script,
        "map.log": log,
      },
    };
  }
  async function trial(a, plan, { iv, run, db }, progress = () => {}) {
    plan = { ...plan, resetAll: true };
    const { core } = a.build(plan),
      r = core.report;
    const simulate = async (files) => {
      // Only the internally emitted gate netlist can exceed the normal upload limit.
      if (!files["mapped.v"])
        return R.analyze(await iv.run(R.options(files, "tb", false)));
      if (files["mapped.v"].length > 4000000)
        throw Error("Gate replay exceeds 4 MB");
      const options = R.options(
        { ...files, "mapped.v": "// generated" },
        "tb",
        false,
      );
      return R.analyze(await iv.run({ ...options, files, timeoutMs: 45000 }));
    };
    const checks = {},
      artifacts = { ...core.files };
    const check = async (files, name) => {
      const out = await simulate(files);
      artifacts[name + ".log"] = out.log;
      const v = D.verdict(r, out);
      if (!v.ok)
        throw Error(name + " " + v.message + " " + out.log.slice(-250));
      checks[name] = v.total;
    };
    await check(core.files, "rtl");
    let traces = [];
    for (const custom of [false, true]) {
      const p = S.make(a, plan, 0, null, custom);
      const trace = S.verify(
          p,
          await simulate({ ...p.files, "tb.sv": p.bench }),
        ),
        audit = E.audit(p, trace);
      if (!trace.ok || audit.notes.length)
        throw Error(
          JSON.stringify(audit.notes).slice(0, 250) + trace.log.slice(-180),
        );
      const dir = custom ? "custom/" : "baseline/";
      for (const [k, v] of Object.entries({
        ...p.files,
        "tb.sv": p.bench,
        "firmware.S": p.program,
        "bus.log": trace.log,
        "listing.json": JSON.stringify(p.listing, null, 2),
      }))
        artifacts[dir + k] = v;
      checks[custom ? "custom" : "baseline"] = trace.checks;
      traces.push({
        cycles: trace.cycles,
        events: trace.events,
        wait: audit.wait,
        words: p.listing.length,
      });
    }
    progress("Mapping to SKY130 HD");
    const {
      area,
      count,
      hist,
      artifacts: mapped,
    } = await map(run, core.files, db);
    Object.assign(artifacts, mapped);
    progress("Replaying gate netlist");
    const gates = {
      ...core.files,
      "cells.v": mapped["cells.v"],
      "mapped.v": mapped["mapped.v"],
    };
    delete gates["network.sv"];
    await check(gates, "gates");
    return { r, checks, area, count, hist, traces, artifacts };
  }

  // Ridge regression with a rank-one inverse update (LinUCB).
  function policy() {
    const dot = (x, y) => x.reduce((s, v, i) => s + v * y[i], 0);
    const features = (p) => {
      const l = Math.log2(p.lanes) / 3;
      return [
        1,
        l,
        +p.pipe,
        l * Number(p.pipe),
        p.util / 100,
        p.cycles / (p.cycles + 50),
      ];
    };
    const b = Array(6).fill(0),
      inv = b.map((_, i) => b.map((_, j) => +(i === j)));
    function predict(p) {
      const x = features(p),
        z = inv.map((row) => dot(x, row)),
        variance = dot(x, z);
      const mean = dot(z, b),
        bonus = 0.55 * Math.sqrt(variance);
      return { mean, bonus, score: mean + bonus };
    }
    function update(p, reward) {
      const x = features(p),
        z = inv.map((row) => dot(x, row)),
        c = 1 + dot(x, z);
      for (let i = 0; i < x.length; i++) {
        b[i] += reward * x[i];
        for (let j = 0; j < x.length; j++) inv[i][j] -= (z[i] * z[j]) / c;
      }
    }
    return { predict, update };
  }
  function evaluate({ r, checks, traces, area, count }, cfg) {
    const { goal, limit, deadline } = cfg;
    const reasons = [];
    if (r.cycles > deadline) reasons.push("Cycle limit exceeded");
    if (area > limit) reasons.push("Cell area exceeds budget");
    const evidence = [
      ["RTL reference", checks.rtl === r.count * (r.output + 2) ? 25 : 0],
      [
        "Baseline CPU and bus",
        checks.baseline === r.input + r.output + 7 ? 15 : 0,
      ],
      ["Custom CPU and bus", checks.custom === r.input + r.output + 7 ? 15 : 0],
      ["Complete cell mapping", count > 0 && area > 0 ? 10 : 0],
      [
        "Zero-delay gate replay",
        checks.gates === r.count * (r.output + 2) ? 25 : 0,
      ],
      [
        "Arithmetic reference or class agreement",
        r.agreement === null ? 10 : Math.floor(r.agreement / 10),
      ],
    ];
    const confidence = evidence.reduce((n, [, v]) => n + v, 0);
    if (evidence.slice(0, 5).some(([, v]) => !v))
      reasons.push("Missing verification");
    if (r.agreement !== null && r.agreement < 100)
      reasons.push("Class mismatch against float");
    const cost =
      goal === "area"
        ? area / 20000
        : goal === "latency"
          ? r.cycles / 50
          : Math.sqrt((area * traces[1].cycles) / 2000000);
    return {
      confidence,
      evidence,
      reasons,
      reward: reasons.length ? -1 : 1 / (1 + cost),
    };
  }
  function compile(cfg, model) {
    if (
      !["area", "latency", "balanced"].includes(cfg.goal) ||
      ![cfg.limit, cfg.deadline, cfg.trials].every(
        (x) => Number.isInteger(x) && x > 0,
      ) ||
      cfg.trials > 8
    )
      throw Error("Check the search budget and objective.");
    if (
      /\b(area|storage|latency|speed|fast|cycles?|us|microseconds?|up5k|hx8k|fpga|axi4-lite|uart)\b|µs/i.test(
        cfg.brief,
      )
    )
      throw Error(
        "Set constraints in the fields below. The target is SKY130 HD.",
      );
    const a = A.compile(cfg.brief, model);
    if (
      a.layers.some((l) => Math.max(l.n, l.k) > 32) ||
      a.layers.reduce((s, l) => s + l.n * l.k, 0) > 256
    )
      throw Error("Use up to 32 channels per layer and 256 weights.");
    return a;
  }
  async function search(cfg, model, tools, emit) {
    const a = compile(cfg, model),
      policyRun = policy(),
      rows = [];
    const pending = a.plans
      .slice()
      .sort((p, q) => p.lanes - q.lanes || Number(p.pipe) - Number(q.pipe));
    const total = Math.min(cfg.trials, pending.length);
    emit({ description: a.description, total });
    while (rows.length < total) {
      const choices = pending.map((p) => ({
        plan: p,
        ...policyRun.predict(p),
      }));
      if (rows.length) choices.sort((a, b) => b.score - a.score);
      const pick = choices[0],
        plan = pick.plan;
      pending.splice(pending.indexOf(plan), 1);
      const progress = (message) =>
        emit({ message, plan, step: rows.length + 1, total });
      progress("Checking RTL and both firmware paths");
      let row, files;
      try {
        const { artifacts, ...facts } = await trial(a, plan, tools, progress);
        files = artifacts;
        row = { ...pick, ...facts, ...evaluate(facts, cfg) };
      } catch (e) {
        row = {
          ...pick,
          reward: -1,
          reasons: [String(e.message || e).slice(-520)],
          confidence: null,
        };
      }
      policyRun.update(plan, row.reward);
      rows.push(row);
      emit({ row, files });
    }
    return rows;
  }
  const winner = (rows) =>
    rows
      .filter((x) => !x.reasons.length)
      .sort(
        (x, y) =>
          y.reward - x.reward || x.area - y.area || x.r.cycles - y.r.cycles,
      )[0];
  return { trial, map, library, policy, compile, evaluate, search, winner };
})();
if (typeof module !== "undefined") module.exports = Explore;

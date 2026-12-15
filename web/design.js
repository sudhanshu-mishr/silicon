// Hardware briefs compile to a closed vocabulary. Never execute prompt text.
const Design = (() => {
  const browser = typeof module === "undefined";
  const F = browser ? Forge : require("./forge"),
    C = browser ? Challenge : require("./challenge"),
    S = browser ? SynthCore : require("./synthesis-core"),
    I = browser ? Inspect : require("./inspect"),
    R = browser ? RTL : require("./rtl-core");
  const P = browser ? Probe : require("./probe");
  const goals = {
    balanced: "Balanced",
    levels: "Short path",
    cells: "Small area",
    activity: "Low switching",
  };
  const examples = [
    "Find the largest of four 8-bit sensor readings, prioritize speed",
    "Sum six unsigned 6-bit inputs for low power",
    "Build a 5-input 4-bit XOR with at most 30 cells",
  ];
  function parse(text) {
    let s = text
      .toLowerCase()
      .replace(/\band\s+(?=prioritize|minimize|optimize|at most)/g, "")
      .replace(
        /\b(three|four|five|six|seven|eight|two)\b/g,
        (v) =>
          ({ two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 })[
            v
          ],
      );
    function take(re) {
      const hits = [...s.matchAll(re)];
      if (hits.length > 1)
        throw Error("Specify one " + hits[0][0] + " request.");
      s = s.replace(re, " ");
      return hits[0]?.[1];
    }
    const cap = take(
      /\b(?:within|at most|up to|no more than|limit of|maximum of)\s+(\d+)\s*(?:generic )?cells?\b/g,
    );
    if (/-\s*\d|\d\.\d/.test(s))
      throw Error("Use positive whole numbers for count and width.");
    const bits = take(/\b(\d+)[ -]*bits?\b/g);
    const n = take(/\b(\d+)\b/g);
    const goal = take(
      /\b(low[ -]power|low[ -]switching|power|switching|speed|fast|delay|latency|area|small|balanced|compact)\b/g,
    );
    const kind = take(
      /\b(sum|add|adder|total|largest|greatest|maximum|max|smallest|minimum|min|xor|or|and)\b/g,
    );
    const rest = s
      .replace(/-(?=inputs?\b)/g, " ")
      .replace(
        /\b(?:a|an|the|build|design|make|create|generate|find|of|for|my|that|takes|select|return|from|unsigned|numbers?|values?|sensor|readings?|samples?|inputs?|operands?|choose|prioritize|minimize|optimize|with|bitwise|reduction|tree|combinational|please|rtl|circuit|module)\b/g,
        " ",
      )
      .replace(/[,.:\s]/g, "")
      .trim();
    if (
      rest ||
      !kind ||
      !n ||
      !bits ||
      (cap && (!Number(cap) || Number(cap) > 100000))
    )
      throw Error(
        "Use one unsigned sum, min, max, XOR, AND or OR with 3–6 inputs of 2–8 bits. Try “" +
          examples[0] +
          "”.",
      );
    const op =
      {
        add: "sum",
        adder: "sum",
        total: "sum",
        largest: "max",
        greatest: "max",
        maximum: "max",
        smallest: "min",
        minimum: "min",
      }[kind] || kind;
    const spec = op + " " + n + " " + bits + "-bit";
    return {
      ...F.parse(spec),
      spec,
      cap: cap ? Number(cap) : null,
      goal:
        !goal || goal === "balanced"
          ? "balanced"
          : /power|switching/.test(goal)
            ? "activity"
            : /area|compact|small/.test(goal)
              ? "cells"
              : "levels",
    };
  }
  function files(d) {
    const { op, n, bits } = d.spec,
      w = "[" + (bits - 1) + ":0]",
      oper = F.ops[op];
    const primitive = `module combine(input ${w} a,b, output ${w} y);
  assign y = a ${oper} b${["min", "max"].includes(op) ? " ? a : b" : ""};
endmodule
`;
    const lines = [
      `module candidate(input [${n * bits - 1}:0] x, output ${w} y);`,
    ];
    for (const v of d.nodes) {
      if (!v.ids.length) lines.push(`  wire ${w} ${v.name} = ${v.expression};`);
      else
        lines.push(
          `  wire ${w} ${v.name};`,
          `  combine u_${v.name}(${v.ids.map((i) => d.nodes[i].name).join(", ")}, ${v.name});`,
        );
    }
    lines.push("  assign y = " + d.nodes.at(-1).name + ";", "endmodule", "");
    return { "candidate.v": lines.join("\n"), "combine.v": primitive };
  }
  function graph(files) {
    const mods = I.parse(files);
    return Array.from(mods.values(), (m) => ({
      name: m.name,
      file: m.file,
      line: m.line,
      children: m.instances.map((i) => ({
        name: i.child.name,
        instance: i.instance,
        file: i.child.file,
        line: i.line,
      })),
    }));
  }
  function pick(rows, brief) {
    const ok = rows.filter(
      (r) =>
        r.proved &&
        (!brief.cap || r.cells <= brief.cap) &&
        (!r.measurement || r.measurement.matched === r.measurement.total),
    );
    if (
      brief.goal === "activity" &&
      ok.length &&
      ok.every((r) => r.measurement?.energy > 0)
    ) {
      const min = Math.min(...ok.map((r) => r.measurement.energy));
      return F.rank(
        ok.filter((r) => r.measurement.energy === min),
        brief.goal,
      )[0];
    }
    return F.rank(ok, brief.goal)[0];
  }
  function replay(d, tests) {
    const w = d.spec.n * d.spec.bits;
    return `module tb;
  reg [${w - 1}:0] x;
  wire [${d.spec.bits - 1}:0] y;
  candidate dut(x,y);
  initial begin
${tests
  .map(
    (t, i) => `    x=${w}'b${t.x}; #1;
    $display("CHECK %0d %0d y %0d %0d", ${i}, $time, ${t.y}, y);
    if (y !== ${d.spec.bits}'d${t.y}) $fatal(1, "Vector ${i}");`,
  )
  .join("\n")}
    $display("PASS"); $finish;
  end
endmodule
`;
  }
  async function build(
    run,
    iv,
    brief,
    model,
    progress = () => {},
    feedback = {},
  ) {
    const rows = [];
    for (const shape of F.shapes) {
      progress("Proving and synthesizing " + shape + "…");
      const d = F.make(brief.spec, shape),
        src = files(d);
      const proof = await F.prove(run, {
        ...d,
        rtl: Object.values(src).join("\n"),
      });
      const row = { shape, ...proof };
      if (proof.proved) {
        const syn = await S.run(run, {
          files: src,
          top: "candidate",
          units: Object.keys(src),
        });
        Object.assign(row, {
          cells: syn.after.cells,
          levels: syn.after.levels,
          activity: F.trace(d).activity,
        });
      }
      row.id = P.identity({ files: src });
      row.measurement = feedback.boards?.find(
        (m) => m.id === row.id && m.profile === feedback.profile,
      );
      rows.push(row);
    }
    const winner = pick(rows, brief);
    const best = feedback.calibrate
      ? rows.find(
          (r) =>
            r.proved &&
            r.shape === feedback.calibrate &&
            (!brief.cap || r.cells <= brief.cap),
        )
      : winner;
    const eligible = rows.filter(
      (r) =>
        r.proved &&
        (!brief.cap || r.cells <= brief.cap) &&
        (!r.measurement || r.measurement.matched === r.measurement.total),
    );
    const basis = feedback.calibrate
      ? "Manual calibration build"
      : brief.goal === "activity" &&
          eligible.length &&
          eligible.every((r) => r.measurement?.energy > 0)
        ? "Measured energy per operation"
        : "Generic synthesis and switching estimates";
    const review = {
      basis,
      profile: feedback.profile,
      excluded: rows
        .filter(
          (r) => r.measurement && r.measurement.matched !== r.measurement.total,
        )
        .map((r) => r.shape),
    };
    if (!best) return { brief, rows, review };
    const d = F.make(brief.spec, best.shape),
      src = files(d);
    progress("Simulating single-operator faults…");
    const xs = C.corpus(d);
    const { files: h, ids } = C.harness(d, xs, true);
    const output = await iv.run(R.options({ ...h, ...src }, "tb", false));
    if (
      output.compile.exitCode ||
      !output.sim ||
      output.sim.exitCode ||
      output.sim.timedOut
    )
      throw Error("Mutation simulation failed.");
    const observations = C.results(d, xs, ids, output.sim.stdout);
    // Keep actual Icarus responses to distinguish faults with the same pass/fail pattern.
    const signatures = Array.from(
      output.sim.stdout.matchAll(/^OUTPUT (\d+) ([01]+)$/gm),
      ([, i, b], k) => {
        const t = observations[k];
        if (+i !== k || !t || b.length !== brief.bits * ids.length)
          throw Error("Missing fault responses.");
        const outputs = b
          .match(new RegExp(".{" + brief.bits + "}", "g"))
          .map((v) => parseInt(v, 2));
        if (ids.some((id, j) => (outputs[j] !== t.y) !== t.detect.includes(id)))
          throw Error("Fault response disagrees with coverage.");
        return { x: t.x, y: t.y, outputs };
      },
    );
    if (signatures.length !== xs.length)
      throw Error("Incomplete diagnosis matrix.");
    const suite = C.refine(d, observations, ids, model);
    progress("Rechecking the compact testbench…");
    src["tb.sv"] = replay(d, suite.tests);
    const check = R.analyze(await iv.run(R.options(src, "tb", false)));
    if (check.status !== "Passed" || check.checks.length !== suite.tests.length)
      throw Error("Refined testbench failed replay.");
    return {
      brief,
      rows,
      best,
      review,
      suite,
      diagnosis: { ids, signatures },
      files: src,
      model: {
        name: model.name,
        validation: model.validation,
        train: model.train,
        sha256: model.sha256,
      },
    };
  }
  return { examples, goals, parse, files, graph, pick, replay, build };
})();
if (typeof module !== "undefined") module.exports = Design;

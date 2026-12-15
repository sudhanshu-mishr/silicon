// Small unsigned combinational reduction language. Commands are fixed, never user-supplied scripts.
const Forge = (() => {
  const ops = { sum: "+", xor: "^", and: "&", or: "|", max: ">", min: "<" };
  const shapes = ["Serial", "Balanced", "Outside in"];
  function parse(text) {
    const m =
      /^(?:(?:build|generate|make)\s+)?(sum|add|xor|and|or|max|min)\s+(\d+)\s+(?:unsigned\s+)?(\d+)[ -]?bit(?:\s+(?:inputs|numbers|values))?$/i.exec(
        text.trim(),
      );
    if (!m || +m[2] < 3 || +m[2] > 6 || +m[3] < 2 || +m[3] > 8)
      throw Error(
        "Use sum, xor, and, or, max or min with 3–6 inputs of 2–8 bits. Example: sum 4 8-bit inputs.",
      );
    return {
      op: m[1].toLowerCase().replace(/^add$/, "sum"),
      n: +m[2],
      bits: +m[3],
    };
  }
  function make(text, shape, change) {
    const spec = parse(text),
      { bits, n, op } = spec;
    if (!shapes.includes(shape)) throw Error("Unknown architecture");
    const nodes = Array.from({ length: n }, (_, i) => ({
      name: "in" + i,
      expression: "x[" + (bits * i + bits - 1) + ":" + bits * i + "]",
      ids: [],
    }));
    function combine(a, b) {
      const i = nodes.length,
        kind = change?.id === i ? change.op : op;
      if (!Object.hasOwn(ops, kind)) throw Error("Unsupported operator");
      const l = nodes[a].name,
        r = nodes[b].name;
      const expression =
        l +
        " " +
        ops[kind] +
        " " +
        r +
        (["max", "min"].includes(kind) ? " ? " + l + " : " + r : "");
      nodes.push({ name: "s" + (i - n), expression, ids: [a, b], kind });
      return i;
    }
    let work = nodes.map((_, i) => i);
    while (work.length > 1) {
      const a = work.shift(),
        b = shape === "Outside in" ? work.pop() : work.shift();
      const next = combine(a, b);
      if (shape === "Serial") work.unshift(next);
      else work.push(next);
    }
    const w = "[" + (bits - 1) + ":0]",
      bus = "[" + (bits * n - 1) + ":0]";
    const rtl =
      "module candidate(input " +
      bus +
      " x, output " +
      w +
      " y);\n" +
      nodes
        .map((r) => "  wire " + w + " " + r.name + " = " + r.expression + ";")
        .join("\n") +
      "\n  assign y = " +
      nodes.at(-1).name +
      ";\nendmodule\n";
    const lines = [
      "module check(input " +
        bus +
        " x,output " +
        w +
        " got,expected,output mismatch);",
      "candidate dut(x,got);",
      "integer i; reg " + w + " acc;",
      "always @* begin",
      "acc=x[" + (bits - 1) + ":0];",
      "for(i=1;i<" + n + ";i=i+1)begin",
    ];
    const v = "x[i*" + bits + " +: " + bits + "]";
    lines.push(
      op === "max" || op === "min"
        ? "if(" + v + ops[op] + "acc)acc=" + v + ";"
        : "acc=acc" + ops[op] + v + ";",
      "end end",
      "assign expected=acc; assign mismatch=got!=expected; endmodule",
    );
    return { spec, shape, nodes, rtl, reference: lines.join("\n") };
  }
  function trace(d, witness) {
    const {
        spec: { n, bits, op },
        nodes,
      } = d,
      mask = (1 << bits) - 1;
    let seed = 500;
    const rng = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return (seed >>> 16) & mask;
    };
    const rows = [];
    for (let i = 0; i < 64; i++) {
      const values = Array.from({ length: n }, (_, j) =>
        i === 0 && witness
          ? parseInt(witness.x.slice((n - 1 - j) * bits, (n - j) * bits), 2)
          : i === 1
            ? 0
            : i === 2
              ? mask
              : rng(),
      );
      const x = values
        .slice()
        .reverse()
        .map((v) => v.toString(2).padStart(bits, "0"))
        .join("");
      const fn = (kind, a, b) =>
        ({
          sum: (a + b) & mask,
          xor: a ^ b,
          and: a & b,
          or: a | b,
          max: Math.max(a, b),
          min: Math.min(a, b),
        })[kind];
      const expected = values.reduce((a, b) => fn(op, a, b));
      for (const r of nodes.slice(n))
        values.push(fn(r.kind, ...r.ids.map((j) => values[j])));
      rows.push({ values, x, expected });
    }
    let flips = 0;
    for (let i = 1; i < rows.length; i++)
      for (let j = n; j < nodes.length; j++) {
        let z = rows[i].values[j] ^ rows[i - 1].values[j];
        while (z) {
          flips++;
          z &= z - 1;
        }
      }
    return { rows, activity: flips / 63 };
  }
  function files(d, witness) {
    const { rows } = trace(d, witness),
      { bits, n } = d.spec;
    return {
      "candidate.v": d.rtl,
      "tb.sv": `module tb;
reg [${bits * n - 1}:0] x;wire [${bits - 1}:0] y;
candidate dut(x,y);
initial begin
${rows.map((r, i) => "x=" + n * bits + "'b" + r.x + '; #1; $display("CHECK %0d %0d y %0d %0d",' + i + ",$time," + r.expected + ",y);").join("\n")}
$finish;end
endmodule`,
    };
  }
  async function prove(run, d) {
    const decoder = new TextDecoder();
    let log = "";
    const output = await run(
      [
        "-Q",
        "-T",
        "-p",
        "read_verilog -sv check.sv; prep -top check -flatten; sat -timeout 12 -prove mismatch 0 -show x,got,expected -dump_json witness.json",
      ],
      { "check.sv": d.rtl + d.reference },
      {
        stdout: (b) => {
          if (b) log = (log + decoder.decode(b)).slice(-4096);
        },
        stderr: () => {},
        fetchProgress: () => {},
      },
    );
    if (
      log.toLowerCase().includes("timeout!") ||
      log.includes("SAT solving finished - timeout")
    )
      return { proved: false, unknown: true };
    if (log.includes("SAT proof finished - no model found: SUCCESS!"))
      return { proved: true };
    const raw = output["witness.json"];
    if (!raw || !log.includes("SAT proof finished - model found: FAIL!"))
      throw Error("Solver returned no conclusive evidence.");
    const vars = JSON.parse(
      typeof raw === "string" ? raw : decoder.decode(raw),
    ).signal;
    const witness = Object.fromEntries(vars.map((v) => [v.name, v.data[0]]));
    const first = trace(d, witness).rows[0];
    if (
      ![witness.x, witness.got, witness.expected].every((v) =>
        /^[01]+$/.test(v),
      ) ||
      first.x !== witness.x ||
      first.expected !== parseInt(witness.expected, 2) ||
      first.values.at(-1) !== parseInt(witness.got, 2) ||
      first.expected === first.values.at(-1)
    )
      throw Error("Witness could not be reproduced");
    return { proved: false, witness };
  }
  function rank(rows, goal) {
    const keys = ["activity", "levels", "cells"];
    if (![...keys, "balanced"].includes(goal)) throw Error("Unknown goal");
    const ok = rows.filter(
      (r) => r.proved && keys.every((k) => Number.isFinite(r[k]) && r[k] >= 0),
    );
    const score = (r) =>
      goal === "balanced"
        ? keys.reduce(
            (s, k) => s + r[k] / Math.max(1, ...ok.map((o) => o[k])),
            0,
          ) / 3
        : r[goal];
    return ok.sort(
      (a, b) =>
        score(a) - score(b) ||
        a.cells - b.cells ||
        a.levels - b.levels ||
        a.activity - b.activity,
    );
  }
  return { make, parse, shapes, ops, trace, files, prove, rank };
})();
if (typeof module !== "undefined") module.exports = Forge;

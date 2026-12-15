// A vector is useful when it distinguishes a correct design from plausible mistakes.
const Challenge = (() => {
  const F = typeof module === "undefined" ? Forge : require("./forge");
  const ops = Object.keys(F.ops);
  function variants(d) {
    const out = [],
      { op, n, bits } = d.spec;
    for (const node of d.nodes.slice(n))
      for (const alt of ops)
        if (alt !== op)
          out.push({
            id: node.name + "→" + alt,
            rtl: F.make(op + " " + n + " " + bits + "-bit", d.shape, {
              id: d.nodes.indexOf(node),
              op: alt,
            }).rtl,
          });
    return out;
  }
  function corpus(d) {
    const { n, bits } = d.spec,
      m = (1 << bits) - 1;
    const pool = F.trace(d)
      .rows.slice(1)
      .map((r) => r.x);
    for (let i = 0; i < n; i++)
      for (const [base, single] of [
        [0, m],
        [m, 0],
        [m, m - 1],
        [0, 1],
        [1, m],
        [m, 1],
      ]) {
        const values = Array(n).fill(base);
        values[i] = single;
        pool.push(
          values.map((v) => v.toString(2).padStart(bits, "0")).join(""),
        );
      }
    pool.push("0".repeat(n * bits - 1) + "1");
    return [...new Set(pool)];
  }
  function feature(d, x) {
    const { op, bits, n } = d.spec,
      mask = 2 ** bits - 1;
    const a = x
      .match(new RegExp(".{" + bits + "}", "g"))
      .map((z) => parseInt(z, 2));
    const count = (v) => a.filter((i) => i === v).length / n;
    const f = [
      1,
      count(0),
      count(mask),
      count(1),
      new Set(a).size / n,
      (Math.max(...a) - Math.min(...a)) / mask,
      x.split("1").length / x.length - 1 / x.length,
      Number(a.every((i) => i === a[0])),
      a.reduce((p, q) => p & q) / mask,
      a.reduce((p, q) => p | q) / mask,
      Number(a.reduce((p, q) => p + q) >= 2 ** bits),
    ];
    return [...f, ...ops.flatMap((o) => f.map((v) => (o === op ? v : 0)))];
  }
  function score(model, d, x) {
    return feature(d, x).reduce((s, v, i) => s + v * model.weights[i], 0);
  }
  function harness(d, xs, fingerprints = false) {
    const { n, bits } = d.spec,
      mut = variants(d);
    const modules = mut
      .map((v, i) =>
        v.rtl.replace("module candidate(", "module mutant_" + i + "("),
      )
      .join("\n");
    const code = `module tb;
 reg [${n * bits - 1}:0] x;
 wire [${bits - 1}:0] y;
 candidate original(x,y);
 wire [${mut.length - 1}:0] differs;
 ${mut.map((v, i) => `wire [${bits - 1}:0] r${i}; mutant_${i} m${i}(x,r${i}); assign differs[${i}]=(r${i}!=y);`).join("\n")}
 initial begin
 ${xs.map((x, i) => `x=${n * bits}'b${x}; #1; $display("VECTOR ${i} %0d %b", y, differs); ${fingerprints ? `$display("OUTPUT ${i} %b", {${mut.map((_, j) => "r" + j).join(",")}});` : ""}`).join("\n")}
 $finish;
 end
endmodule`;
    return {
      files: { "candidate.v": d.rtl, "mutants.v": modules, "tb.sv": code },
      ids: mut.map((v) => v.id),
    };
  }
  function results(d, xs, ids, log) {
    const rows = Array.from(
      log.matchAll(/^VECTOR (\d+) (\d+) ([01]+)$/gm),
      ([, i, y, b], k) => {
        const x = xs[k];
        if (
          +i !== k ||
          !x ||
          b.length !== ids.length ||
          F.trace(d, { x }).rows[0].expected !== +y
        )
          throw Error("Original failed its independent arithmetic check.");
        return {
          x,
          y: +y,
          detect: ids.filter((_, j) => b[b.length - j - 1] === "1"),
        };
      },
    );
    if (rows.length !== xs.length)
      throw Error("Incomplete simulation evidence.");
    return rows;
  }
  function refine(d, rows, ids, model) {
    const selected = [],
      covered = new Set(),
      ranked = rows
        .map((r) => ({ ...r, priority: score(model, d, r.x) }))
        .sort((a, b) => b.priority - a.priority);
    const append = (r) => {
      const added = r.detect.filter((k) => !covered.has(k));
      added.forEach((k) => covered.add(k));
      selected.push({ ...r, added });
    };
    append(ranked[0]);
    while (covered.size < ids.length) {
      let gain = 0,
        best;
      for (const row of ranked) {
        const g = row.detect.filter((k) => !covered.has(k)).length;
        if (g > gain) {
          best = row;
          gain = g;
        }
      }
      if (!best) break;
      append(best);
    }
    // Remove redundant tests while retaining the full observed fault coverage.
    for (let i = selected.length - 1; i >= 0; i--) {
      if (
        selected.length > 1 &&
        new Set(selected.filter((_, j) => i !== j).flatMap((r) => r.detect))
          .size === covered.size
      )
        selected.splice(i, 1);
    }
    covered.clear();
    const tests = selected.map((r) => {
      const added = r.detect.filter((k) => !covered.has(k));
      added.forEach((k) => covered.add(k));
      return { ...r, added };
    });
    return {
      tests,
      detected: covered.size,
      total: ids.length,
      remaining: ids.filter((k) => !covered.has(k)),
      seed: ranked[0].detect.length,
      initial: rows[0].detect.length,
      pool: rows.length,
    };
  }
  return { variants, corpus, feature, score, harness, results, refine };
})();
if (typeof module !== "undefined") module.exports = Challenge;

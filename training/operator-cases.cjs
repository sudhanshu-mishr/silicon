// Build separate counterexamples with ordinary operator substitutions, no Atlas wrappers.
const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib"),
  D = require("../web/diagnosis"),
  meta = require("../web/failure-data.json");
const bytes = Buffer.from(
  Array.from({ length: meta.chunks }, (_, i) =>
    fs.readFileSync(require.resolve("../web/failure-" + i + ".txt"), "utf8"),
  ).join(""),
  "base64",
);
const { projects, probe } = JSON.parse(zlib.gunzipSync(bytes));
async function main() {
  const iv = await (await import("iverilog-wasm")).Icarus.load(),
    rows = [];
  try {
    for (const p of projects) {
      let seed = 33,
        rand = () =>
          ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      const { nodes } = D.nodesOf(p.files);
      const choices = nodes
        .flatMap((n) =>
          D.edits(n.rhs)
            .filter((c) => c.rule.includes(" to "))
            .map((c) => ({ n, c, rank: rand() })),
        )
        .sort((a, b) => a.rank - b.rank);
      const used = new Set(),
        traces = new Set([p.reference, ...p.mutants.map((m) => m.trace)]);
      for (const { n, c } of choices.slice(0, 18)) {
        if (used.size >= 5) break;
        if (used.has(n.id)) continue;
        try {
          const trace = await D.observe(
            iv,
            D.change(p.files, n, c.to),
            probe,
            p.macro,
          );
          if (traces.has(trace)) continue;
          traces.add(trace);
          used.add(n.id);
          const line = p.files[n.file].slice(0, n.rhsStart).split("\n").at(-1);
          rows.push({
            macro: p.macro,
            module: n.module,
            file: n.file,
            line: n.line,
            column: Array.from(line).length,
            rhs: n.rhs,
            replacement: c.to,
            rule: c.rule,
            failed: D.different(p.reference, trace),
          });
        } catch {}
      }
    }
  } finally {
    iv.terminate();
  }
  fs.writeFileSync(
    path.resolve(__dirname, "../web/operator-cases.json"),
    JSON.stringify(rows) + "\n",
  );
  console.log(rows.length);
}
main();

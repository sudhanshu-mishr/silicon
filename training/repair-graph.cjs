const { execFileSync } = require("node:child_process"),
  fs = require("node:fs"),
  G = require("../web/repair-graph");
const sources = [
  ["alexforencich/verilog-axis", "48ff7a7e2ef782cf778d47910cf85835c64b1bce"],
  [
    "alexforencich/verilog-ethernet",
    "77320a9471d19c7dd383914bc049e02d9f4f1ffb",
  ],
];
const samples = [],
  changes = [],
  patterns = {};
for (const [i, [repo, head]] of sources.entries()) {
  const git = (...a) =>
    execFileSync("git", ["-C", process.argv[2 + i], ...a], {
      encoding: "utf8",
      maxBuffer: 32000000,
    });
  for (const sha of git(
    "log",
    head,
    "--no-merges",
    "--format=%H",
    "-i",
    "--grep=fix\\|correct\\|bug",
    "--",
    "rtl/*.v",
  )
    .trim()
    .split("\n")) {
    const diff = git(
      "show",
      "--format=",
      "-U0",
      "--no-renames",
      sha,
      "--",
      "rtl/*.v",
    );
    for (const part of diff.split("diff --git ").slice(1)) {
      const path = part.split(" ")[0].slice(2);
      if (!part.includes("--- a/") || !part.includes("+++ b/")) continue;
      const labels = new Set();
      for (const h of part.matchAll(
        /^@@ -(\d+)(?:,(\d+))? \+.*?@@.*\n((?:[-+].*\n)*)/gm,
      )) {
        const size = Number(h[2] ?? 1);
        if (size > 10) continue;
        for (let j = 0; j < size; j++) labels.add(Number(h[1]) + j);
        const minus = h[3].split("\n").filter((s) => s.startsWith("-")),
          plus = h[3].split("\n").filter((s) => s.startsWith("+"));
        if (minus.length !== plus.length) continue;
        minus.forEach((a, j) => {
          const b = plus[j].slice(1).split("//")[0];
          a = a.slice(1).split("//")[0];
          if (!a.includes("=") || !b.includes("=")) return;
          for (const [name, op] of Object.entries({
            and: /&/g,
            or: /\|/g,
            invert: /[!~]/g,
            mux: /\?/g,
            concat: /\{/g,
          })) {
            const d = (b.match(op) || []).length - (a.match(op) || []).length;
            if (d) {
              const key = (d > 0 ? "add" : "drop") + name;
              patterns[key] = (patterns[key] || 0) + 1;
            }
          }
        });
      }
      if (!labels.size) continue;
      const nodes = G.graph(git("show", sha + "^:" + path)),
        pos = nodes.filter((n) => labels.has(n.line));
      if (!pos.length || pos.length === nodes.length) continue;
      changes.push([i, sha, path, pos.map((n) => n.line)]);
      for (const n of nodes) samples.push([n.features, +labels.has(n.line)]);
    }
  }
}
let seed = 39;
const rnd = () =>
  ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296 - 0.5) *
  0.45;
const model = {
  sources,
  changes,
  patterns,
  count: samples.length,
  positive: samples.filter((s) => s[1]).length,
  w: Array.from({ length: 12 }, () =>
    Array.from({ length: samples[0][0].length }, rnd),
  ),
  v: Array.from({ length: 12 }, rnd),
};
for (let epoch = 0; epoch < 90; epoch++) {
  const dw = model.w.map((row) => row.map(() => 0)),
    dv = model.v.map(() => 0);
  for (const [x, y] of samples) {
    const { h, score } = G.forward(model, x),
      err = (y - score) / (y ? model.positive : model.count - model.positive);
    for (let j = 0; j < h.length; j++) {
      dv[j] += err * h[j];
      const g = err * model.v[j] * (1 - h[j] * h[j]);
      for (let k = 0; k < x.length; k++) dw[j][k] += g * x[k];
    }
  }
  for (let j = 0; j < dv.length; j++) {
    model.v[j] += dv[j] * 0.8;
    model.w[j].forEach((_, k) => (model.w[j][k] += dw[j][k] * 0.8));
  }
}
console.log(model.count, model.positive, changes.length, patterns);
fs.writeFileSync(
  __dirname + "/../web/repair-graph.json",
  JSON.stringify(model) + "\n",
);

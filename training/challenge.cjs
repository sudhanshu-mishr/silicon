// Reproduce with native Icarus Verilog and Node from the repository root.
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { execFileSync } = require("node:child_process"),
  C = require("../web/challenge"),
  F = require("../web/forge");
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "silicon-tests-"));
const model = {
  name: "Silicon Vector 1",
  weights: [],
  train: 0,
  test: 0,
  comparisons: 0,
  detected: 0,
  heldOut: [],
  designs: 0,
};
const examples = [],
  hash = crypto.createHash("sha256");
try {
  for (const n of [3, 4, 5, 6])
    for (let bits = 2; bits <= 8; bits++)
      for (const op of Object.keys(F.ops))
        for (const shape of F.shapes) {
          const d = F.make(op + " " + n + " " + bits + "-bit", shape),
            xs = C.corpus(d);
          const { files, ids } = C.harness(d, xs);
          for (const [file, code] of Object.entries(files))
            fs.writeFileSync(path.join(cwd, file), code);
          execFileSync(
            "iverilog",
            ["-g2012", "-s", "tb", "-o", "sim", ...Object.keys(files)],
            { cwd },
          );
          const log = execFileSync("vvp", ["sim"], { cwd, encoding: "utf8" });
          const rows = C.results(d, xs, ids, log);
          hash.update(JSON.stringify([d.spec, shape, rows]));
          model.designs++;
          model.comparisons += ids.length * rows.length;
          model.detected += rows.reduce((s, r) => s + r.detect.length, 0);
          if (n === 6) {
            model.test += rows.length;
            model.heldOut.push({ d, rows, ids });
            continue;
          }
          model.train += rows.length;
          for (const r of rows)
            examples.push({
              x: C.feature(d, r.x),
              y: r.detect.length / ids.length,
            });
        }
  model.weights = examples[0].x.map(() => 0);
  let seed = 29;
  for (let epoch = 0; epoch < 24; epoch++) {
    for (let i = examples.length - 1; i > 0; i--) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const j = seed % (i + 1);
      [examples[i], examples[j]] = [examples[j], examples[i]];
    }
    for (const { x, y } of examples) {
      const err = x.reduce((s, v, i) => s + model.weights[i] * v, 0) - y;
      for (let i = 0; i < x.length; i++)
        model.weights[i] -= (0.013 / (1 + epoch / 5)) * err * x[i];
    }
  }
  let learned = 0,
    zero = 0,
    random = 0,
    total = 0;
  for (const { d, rows, ids } of model.heldOut) {
    learned += C.refine(d, rows, ids, model).seed;
    zero += rows[0].detect.length;
    random += rows.reduce((s, r) => s + r.detect.length, 0) / rows.length;
    total += ids.length;
  }
  model.validation = {
    layouts: model.heldOut.length,
    learned,
    zero,
    random,
    total,
  };
  delete model.heldOut;
  model.sha256 = hash.digest("hex");
  fs.writeFileSync("web/challenge.json", JSON.stringify(model, null, 2) + "\n");
  console.log({ ...model, weights: model.weights.length });
} finally {
  fs.rmSync(cwd, { recursive: true, force: true });
}

const fs = require("node:fs"),
  A = require("../web/attention"),
  S = require("../web/structure"),
  Synth = require("../web/synthesis-core"),
  crypto = require("node:crypto");
const dir = process.argv[2],
  seen = new Set(),
  sources = {},
  train = [],
  validation = [],
  test = [];
for (const file of fs.readdirSync(dir).sort()) {
  const [repo, sha, path, m] = JSON.parse(fs.readFileSync(dir + "/" + file));
  const g = Synth.graph(m);
  let r;
  try {
    r = S.encode(g);
  } catch {
    continue;
  }
  if (r.depth < 2 || r.ids.length < 3) continue;
  // Name-independent fingerprint of operator types, levels and directed connections.
  const labels = g.nodes.map((n) => n.type);
  r.ids.forEach((id, i) => (labels[id] += "@" + r.levels[i]));
  const sig = JSON.stringify([
    g.edges.map((e) => [labels[e.from], labels[e.to], e.bits]).sort(),
    labels.slice().sort(),
  ]);
  const hash = crypto.createHash("sha256").update(sig).digest("hex");
  if (seen.has(hash)) continue;
  seen.add(hash);
  const holdout = repo.endsWith("/verilog-pcie"),
    dev = repo.endsWith("/verilog-ethernet");
  (holdout ? test : dev ? validation : train).push(r);
  (sources[repo] ??= { sha, holdout, dev, files: [] }).files.push(path);
}
let seed = 26;
const random = () =>
  (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
const model = A.init(random);
for (let e = 0; e < 18; e++) {
  for (let i = train.length - 1; i > 0; i--) {
    let k = Math.floor(random() * (i + 1));
    [train[i], train[k]] = [train[k], train[i]];
  }
  for (const r of train) A.predict(model, r, 0.04 / (1 + e / 10));
}
const metrics = {
  train: train.length,
  test: test.length,
  validation: validation.length,
  devHits: validation.filter((r) => r.target[A.predict(model, r).index] > 0)
    .length,
  hits: 0,
  baseline: 0,
};
for (const r of test) {
  const fan = r.tokens.map((t) => t.x[2]);
  metrics.hits += Number(r.target[A.predict(model, r).index] > 0);
  metrics.baseline += Number(r.target[fan.indexOf(Math.max(...fan))] > 0);
}
console.log(
  metrics,
  Object.entries(sources).map(([k, v]) => [k, v.files.length]),
);
fs.writeFileSync(
  "web/structure.json",
  JSON.stringify({ model, metrics, sources }, null, 2) + "\n",
);

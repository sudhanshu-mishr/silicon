// Deterministic CPU trainer. Keep projects isolated across all stages.
const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib"),
  crypto = require("node:crypto"),
  D = require("../web/diagnosis"),
  meta = require("../web/failure-data.json"),
  ops = require("../web/operator-cases.json");
const bytes = Buffer.from(
  Array.from({ length: meta.chunks }, (_, i) =>
    fs.readFileSync(require.resolve("../web/failure-" + i + ".txt"), "utf8"),
  ).join(""),
  "base64",
);
if (crypto.createHash("sha256").update(bytes).digest("hex") !== meta.sha256)
  throw Error("Atlas integrity error");
const { projects } = JSON.parse(zlib.gunzipSync(bytes));
let seed = 35;
const rand = () =>
  ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
const zeros = (n) => Array(n).fill(0),
  init = (n) => zeros(n).map(() => 0.2 * (rand() - 0.5)),
  H = 12;
const model = {
  version: "3.5",
  digest: meta.sha256,
  encoder: zeros(H).map(() => init(66)),
  readout: init(H * 3),
};
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[j], a[i]] = [a[i], a[j]];
  }
  return a;
}
function step(w, x, d) {
  for (let j = 0; j < w.length; j++) w[j] -= d * x[j];
}
function back(x, h, grad, lr) {
  for (let j = 0; j < H; j++)
    step(model.encoder[j], x, lr * grad[j] * (1 - h[j] * h[j]));
}
// Self-supervision: hide the assignment's own attributes; infer operator tags from neighbors.
function pretrain() {
  const head = zeros(8).map(() => init(H)),
    examples = [];
  for (const p of projects.filter((p) => p.split === "train")) {
    for (const n of D.graph(p.files, p.macro))
      if (n.up.length + n.down.length) {
        examples.push({
          x: zeros(21).concat(n.x.slice(21)),
          target: n.attr.slice(0, 8),
        });
      }
  }
  const losses = [];
  for (let epoch = 0; epoch < 6; epoch++) {
    let total = 0;
    for (const { x, target } of shuffle(examples)) {
      const h = D.encode(model, x),
        g = zeros(H);
      for (let j = 0; j < 8; j++) {
        const p = 1 / (1 + Math.exp(-D.dot(head[j], h))),
          error = p - target[j];
        total -= Math.log(Math.max(1e-8, target[j] ? p : 1 - p));
        for (let k = 0; k < H; k++) g[k] += error * head[j][k];
        step(head[j], h, 0.012 * error);
      }
      back(x, h, g, 0.012);
    }
    losses.push(total / examples.length / 8);
  }
  return { nodes: examples.length, losses };
}
function examples(split) {
  const rows = [];
  for (const p of projects.filter((p) => p.split === split)) {
    for (const m of [...p.mutants, ...ops.filter((x) => x.macro === p.macro)]) {
      const files = D.atlasFiles(p, m),
        outputs = m.failed || D.different(p.reference, m.trace);
      const nodes = D.graph(files, p.macro, outputs);
      const index = nodes.findIndex(
        (n) =>
          n.file === m.file && n.line === m.line && n.rhs === m.replacement,
      );
      rows.push({
        nodes: nodes.map(({ x, up, down, file, line, module, distance }) => ({
          x,
          up,
          down,
          file,
          line,
          module,
          distance,
        })),
        index,
        file: m.file,
        line: m.line,
        module: m.module,
        kind: m.rule ? "operators" : "atlas",
      });
    }
  }
  return rows;
}
function fit({ nodes, index }, lr) {
  if (index < 0 || nodes.length < 2) return;
  const reps = D.forward(model, nodes),
    max = Math.max(...reps.map((r) => r.score)),
    probs = reps.map((r) => Math.exp(r.score - max)),
    sum = probs.reduce((a, b) => a + b);
  const grad = nodes.map(() => zeros(H)),
    dw = zeros(3 * H);
  for (const [i, n] of nodes.entries()) {
    const e = probs[i] / sum - Number(i === index);
    step(dw, reps[i].v, -e);
    for (let j = 0; j < H; j++) grad[i][j] += e * model.readout[j];
    for (const [s, ids] of [n.up, n.down].entries()) {
      for (const k of ids)
        for (let j = 0; j < H; j++)
          grad[k][j] += (e * model.readout[(s + 1) * H + j]) / ids.length;
    }
  }
  for (const [i, n] of nodes.entries()) back(n.x, reps[i].v, grad[i], lr);
  step(model.readout, dw, lr);
}
function score(rows) {
  const out = {};
  for (const row of rows) {
    const s = (out[row.kind] ??= {
      n: 0,
      covered: 0,
      top1: 0,
      top5: 0,
      module: 0,
      mrr: 0,
      coneTop1: 0,
      multi: 0,
      multiHit: 0,
    });
    const reps = D.forward(model, row.nodes);
    const order = row.nodes
      .map((n, i) => ({ ...n, score: reps[i].score }))
      .sort((a, b) => b.score - a.score);
    const correct = (n) => n.file === row.file && n.line === row.line;
    s.n++;
    if (order[0]?.module === row.module) s.module++;
    if (new Set(order.map((n) => n.module)).size > 1) {
      s.multi++;
      s.multiHit += +(order[0]?.module === row.module);
    }
    const unique = new Map();
    for (const n of order) {
      const k = n.file + ":" + n.line;
      if (!unique.has(k)) unique.set(k, n);
    }
    const rank = Array.from(unique.values()).findIndex(correct);
    if (rank >= 0) {
      s.covered++;
      s.top1 += +(rank === 0);
      s.top5 += +(rank < 5);
      s.mrr += 1 / (rank + 1);
    }
    if (
      correct(
        [...row.nodes].sort(
          (a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity),
        )[0],
      )
    )
      s.coneTop1++;
  }
  return out;
}
model.pretrain = pretrain();
console.log(model.pretrain);
const train = examples("train"),
  val = examples("validation");
model.train = {
  n: train.length,
  used: train.filter((r) => r.index >= 0 && r.nodes.length > 1).length,
};
let best = -1,
  checkpoint;
for (let e = 0; e < 7; e++) {
  for (const row of shuffle(train)) fit(row, 0.018 / (1 + e * 0.4));
  const scores = score(val),
    quality = Object.values(scores).reduce((s, r) => s + r.mrr / r.n, 0);
  console.log(e, quality);
  if (quality > best) {
    best = quality;
    checkpoint = JSON.stringify({ ...model, validation: scores, epoch: e + 1 });
  }
}
Object.assign(model, JSON.parse(checkpoint));
model.test = score(examples("test"));
console.log(model.train, model.test);
fs.writeFileSync(
  path.resolve(__dirname, "../web/diagnosis-model.json"),
  JSON.stringify(model, null, 2) + "\n",
);

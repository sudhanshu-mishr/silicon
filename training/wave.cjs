const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib"),
  D = require("../web/diagnosis"),
  meta = require("../web/failure-data.json"),
  base = require("../web/diagnosis-model.json"),
  ops = require("../web/operator-cases.json"),
  W = require("../web/wave-rank");
const bytes = Buffer.from(
  Array.from({ length: meta.chunks }, (_, i) =>
    fs.readFileSync(require.resolve("../web/failure-" + i + ".txt"), "utf8"),
  ).join(""),
  "base64",
);
const { projects, probe } = JSON.parse(zlib.gunzipSync(bytes));
let seed = 364;
const rand = () =>
  ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
async function main() {
  const rows = [],
    iv = await (await import("iverilog-wasm")).Icarus.load();
  try {
    for (const p of projects) {
      for (const m of [
        ...p.mutants,
        ...ops.filter((o) => o.macro === p.macro),
      ]) {
        const files = D.atlasFiles(p, m),
          trace = m.trace || (await D.observe(iv, files, probe, p.macro));
        const w = W.features(W.packed(p.reference, trace)),
          ranked = D.rank(
            base,
            D.graph(files, p.macro, D.different(p.reference, trace)),
          );
        rows.push({
          split: p.split,
          kind: m.trace ? "atlas" : "operators",
          target: m.file + ":" + m.line,
          items: ranked.map((n) => ({
            x: W.input(n, w),
            score: n.score,
            line: n.file + ":" + n.line,
            hit:
              n.file === m.file && n.line === m.line && n.rhs === m.replacement,
          })),
        });
      }
    }
  } finally {
    iv.terminate();
  }
  const init = () => Array.from({ length: 16 }, () => rand() * 0.4 - 0.2),
    model = {
      W: init().map(() => rows[0].items[0].x.map(() => rand() * 0.4 - 0.2)),
      v: init(),
    };
  function evaluate(net, split) {
    const stats = {
      atlas: { n: 0, first: 0, five: 0 },
      operators: { n: 0, first: 0, five: 0 },
    };
    for (const row of rows.filter((r) => r.split === split)) {
      const order = row.items
        .map((n) => ({ line: n.line, y: n.score + W.forward(net, n.x).y }))
        .sort((a, b) => b.y - a.y);
      const i = [...new Set(order.map((o) => o.line))].indexOf(row.target),
        s = stats[row.kind];
      s.n++;
      s.first += +(i === 0);
      s.five += +(i >= 0 && i < 5);
    }
    return stats;
  }
  const train = rows.filter(
    (r) =>
      r.split === "train" && r.items.some((n) => n.hit) && r.items.length > 1,
  );
  let best = -1,
    checkpoint;
  for (let epoch = 1; epoch <= 22; epoch++) {
    for (let i = train.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [train[i], train[j]] = [train[j], train[i]];
    }
    for (const row of train) {
      const lr = (row.kind === "atlas" ? 0.003 : 0.025) / (1 + epoch * 0.06);
      const reps = row.items.map((n) => W.forward(model, n.x)),
        logits = reps.map((r, i) => r.y + row.items[i].score),
        max = Math.max(...logits),
        exp = logits.map((y) => Math.exp(y - max)),
        sum = exp.reduce((a, b) => a + b);
      const dv = model.v.map(() => 0),
        dw = model.W.map((r) => r.map(() => 0));
      for (const [i, n] of row.items.entries()) {
        const d = exp[i] / sum - Number(n.hit);
        for (const [j, h] of reps[i].h.entries()) {
          dv[j] += h * d;
          const grad = d * model.v[j] * (1 - h * h);
          for (let k = 0; k < n.x.length; k++) dw[j][k] += grad * n.x[k];
        }
      }
      model.v.forEach((_, j) => {
        model.v[j] -= lr * dv[j];
        model.W[j].forEach((_, k) => (model.W[j][k] -= lr * dw[j][k]));
      });
    }
    const validation = evaluate(model, "validation"),
      quality = Object.values(validation).reduce(
        (s, v) => s + (v.first + v.five * 0.3) / v.n,
        0,
      );
    if (quality > best) {
      best = quality;
      checkpoint = structuredClone({
        ...model,
        epoch,
        validation,
        trained: train.length,
      });
    }
  }
  checkpoint.test = evaluate(checkpoint, "test");
  console.log(checkpoint.epoch, checkpoint.validation, checkpoint.test);
  fs.writeFileSync(
    path.resolve(__dirname, "../web/wave-model.json"),
    JSON.stringify(checkpoint) + "\n",
  );
}
main();

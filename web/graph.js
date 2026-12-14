// One directed graph convolution with separate incoming and outgoing mean pools.
const GraphLab = (() => {
  const C = typeof module !== "undefined" ? require("./circuits") : Circuits;
  const families = Object.keys(C.designs);
  const arr = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const best = (v) => v.indexOf(Math.max(...v));
  function messages(r) {
    const edges = C.designs[r.family][1];
    const pool = (ids) =>
      arr(
        4,
        (j) => ids.reduce((s, k) => s + r.x[k][j], 0) / Math.max(1, ids.length),
      );
    return r.x.map((x, i) => [
      ...x.slice(0, 3),
      Math.sqrt(x[3]),
      ...pool(edges[i]),
      ...pool([0, 1, 2, 3].filter((k) => edges[k].includes(i))),
      1,
    ]);
  }
  function evaluate(m, row, rate = 0) {
    const z = row.z || messages(row);
    const h = z.map((v) => m.w.map((w) => Math.tanh(dot(w, v))));
    const scores = h.map((v) => dot(v, m.out)),
      mx = Math.max(...scores);
    const e = scores.map((s) => Math.exp(s - mx)),
      total = e.reduce((a, b) => a + b);
    const p = e.map((x) => x / total);
    if (rate) {
      for (let j = 0; j < m.out.length; j++) {
        const old = m.out[j];
        for (let i = 0; i < 4; i++) {
          const d = rate * (p[i] - Number(i === row.label)),
            v = h[i][j];
          m.out[j] -= d * v;
          for (let k = 0; k < 13; k++)
            m.w[j][k] -= d * old * (1 - v * v) * z[i][k];
        }
      }
    }
    return p;
  }
  function metrics(m, rows) {
    let correct = 0,
      baseline = 0,
      loss = 0;
    for (const row of rows) {
      const p = evaluate(m, row);
      correct += best(p) === row.label;
      baseline += best(row.x.map((v) => v[0])) === row.label;
      loss -= Math.log(Math.max(1e-12, p[row.label]));
    }
    return {
      count: rows.length,
      accuracy: correct / rows.length,
      baseline: baseline / rows.length,
      loss: loss / rows.length,
    };
  }
  function valid(cp, family) {
    const finite = (x) => Number.isFinite(x) && Math.abs(x) < 1e4;
    return (
      cp?.schema === "graph-1" &&
      cp.family === family &&
      families.includes(family) &&
      [1, 2, 3].includes(cp.round) &&
      Array.isArray(cp.model?.out) &&
      [6, 12].includes(cp.model.out.length) &&
      cp.model.out.every(finite) &&
      Array.isArray(cp.model.w) &&
      cp.model.w.length === cp.model.out.length &&
      cp.model.w.every(
        (w) => Array.isArray(w) && w.length === 13 && w.every(finite),
      ) &&
      Array.isArray(cp.history) &&
      cp.history.length === cp.round &&
      cp.history.every((v) => [v.accuracy, v.loss, v.baseline].every(finite))
    );
  }
  function split(rows, family, round) {
    if (!families.includes(family) || ![1, 2, 3].includes(round))
      throw Error("Invalid experiment");
    return {
      train: rows.filter((r) => r.family !== family && r.seed < round * 8),
      val: rows.filter(
        (r) => r.family !== family && r.seed >= 24 && r.seed < 32,
      ),
      test: rows.filter((r) => r.family === family && r.seed >= 32),
    };
  }
  function train(rows, family, cp, progress = () => {}) {
    if (cp && !valid(cp, family))
      throw Error("Checkpoint does not match this split");
    const round = (cp?.round || 0) + 1;
    const { train, val, test } = split(rows, family, round);
    const examples = train.map((r) => ({ ...r, z: messages(r) }));
    const validation = val.map((r) => ({ ...r, z: messages(r) }));
    const trials = [];
    let winner = cp
      ? {
          model: cp.model,
          loss: metrics(cp.model, validation).loss,
          epoch: 0,
          rate: 0,
        }
      : null;
    for (const width of cp ? [cp.model.w.length] : [6, 12])
      for (const rate of [0.025, 0.1]) {
        let state = 77 + round;
        const random = () =>
          (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
        const init = () => random() - 0.5;
        const m = cp
          ? structuredClone(cp.model)
          : { w: arr(width, () => arr(13, init)), out: arr(width, init) };
        const order = examples.slice();
        let candidate = { loss: Infinity };
        for (let epoch = 1; epoch <= 12; epoch++) {
          for (let j = order.length - 1; j > 0; j--) {
            const k = Math.floor(random() * (j + 1));
            [order[k], order[j]] = [order[j], order[k]];
          }
          for (const r of order) evaluate(m, r, rate);
          const { loss } = metrics(m, validation);
          if (loss < candidate.loss)
            candidate = { loss, epoch, model: structuredClone(m), rate };
        }
        trials.push({
          width,
          rate,
          loss: candidate.loss,
          epoch: candidate.epoch,
        });
        if (!winner || winner.loss > candidate.loss) winner = candidate;
        progress(trials.length);
      }
    const result = metrics(winner.model, test);
    return {
      schema: "graph-1",
      family,
      round,
      ...winner,
      trials,
      history: [...(cp?.history || []), result],
      training: train.length,
      validation: val.length,
    };
  }
  return { families, train, metrics, evaluate, valid, messages, split, best };
})();
if (typeof module !== "undefined") module.exports = GraphLab;

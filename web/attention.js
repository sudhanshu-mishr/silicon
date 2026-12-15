// Shared node embeddings, directed self-attention and residual feed-forward node scores.
const Attention = (() => {
  const C = typeof module === "undefined" ? Circuits : require("./circuits");
  const families = Object.keys(C.designs);
  const array = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const dot = (a, b) => {
    let v = 0;
    for (let j = 0; j < a.length; j++) v += a[j] * b[j];
    return v;
  };
  const soft = (x) => {
    const m = Math.max(...x),
      e = x.map((v) => Math.exp(v - m)),
      s = e.reduce((a, b) => a + b);
    return e.map((v) => v / s);
  };
  const bits = (x) => {
    let n = 0;
    while (x) {
      n++;
      x &= x - 1;
    }
    return n;
  };
  const best = (p) => p.indexOf(Math.max(...p));
  function record(bytes, family, seed, label) {
    if (
      bytes.byteLength !== 4200 * 64 ||
      !families.includes(family) ||
      !Number.isInteger(seed) ||
      seed < 0 ||
      seed >= 4200 ||
      !Number.isInteger(label) ||
      label < 0 ||
      label >= 4
    )
      throw Error("Invalid corpus index");
    const view = new DataView(
      bytes.buffer,
      bytes.byteOffset + 64 * seed + label * 16,
      16,
    );
    return {
      family,
      seed,
      label,
      masks: array(4, (i) => view.getUint32(i * 4, true)),
    };
  }
  function encode(r) {
    const parents = C.designs[r.family][1];
    return r.masks.map((v, i) => {
      const ids = [...new Set([i, ...parents[i]])];
      const counts = array(4, (k) => bits((v >>> (k * 8)) & 255) / 8);
      const x = [
        1,
        bits(v) / 32,
        ...counts,
        bits((v ^ (v >>> 1)) & 0x7fffffff) / 31,
        (32 - Math.clz32((v & -v) >>> 0)) / 32,
        parents[i].length / 3,
        parents.filter((a) => a.includes(i)).length / 3,
      ];
      return { ids, x };
    });
  }
  function init(random) {
    const mat = (n, m) =>
      array(n, () => array(m, () => (random() - 0.5) * 0.6));
    return {
      q: mat(4, 10),
      k: mat(4, 10),
      v: mat(6, 10),
      skip: mat(6, 10),
      out: mat(1, 6)[0],
    };
  }
  function predict(m, row, lr = 0) {
    const nodes = row.tokens ?? encode(row);
    const project = (w, x) => w.map((a) => dot(a, x));
    for (const n of nodes) {
      n.q = project(m.q, n.x);
      n.k = project(m.k, n.x);
      n.v = project(m.v, n.x);
    }
    for (const n of nodes) {
      n.a = soft(n.ids.map((j) => dot(n.q, nodes[j].k) / 2));
      n.h = project(m.skip, n.x).map((s, i) =>
        Math.tanh(n.ids.reduce((v, j, t) => v + n.a[t] * nodes[j].v[i], s)),
      );
    }
    const p = soft(nodes.map((n) => dot(m.out, n.h)));
    if (lr) {
      const head = m.out.slice();
      function update(w, d, x) {
        for (let i = 0; i < d.length; i++)
          for (let j = 0; j < x.length; j++) w[i][j] -= lr * d[i] * x[j];
      }
      nodes.forEach((n, i) => {
        const err = p[i] - (row.target?.[i] ?? Number(i === row.label));
        const dh = n.h.map((v, j) => err * head[j] * (1 - v * v));
        update([m.out], [err], n.h);
        update(m.skip, dh, n.x);
        const da = n.ids.map((j) => dot(dh, nodes[j].v)),
          mean = dot(n.a, da);
        n.ids.forEach((j, t) => {
          const src = nodes[j],
            d = (n.a[t] * (da[t] - mean)) / 2;
          update(
            m.v,
            dh.map((v) => v * n.a[t]),
            src.x,
          );
          update(
            m.k,
            n.q.map((v) => v * d),
            src.x,
          );
          update(
            m.q,
            src.k.map((v) => v * d),
            n.x,
          );
        });
      });
    }
    return {
      p,
      attention: nodes.map(({ ids, a }) => ({ ids, a })),
      index: best(p),
    };
  }
  function score(m, rows) {
    let loss = 0,
      correct = 0,
      baseline = 0;
    for (const r of rows) {
      const y = predict(m, r);
      correct += y.index === r.label;
      baseline += best(r.masks.map(bits)) === r.label;
      loss -= Math.log(Math.max(1e-12, y.p[r.label]));
    }
    return { n: rows.length, correct, baseline, loss: loss / rows.length };
  }
  function split(seed) {
    return seed < 3360 ? "train" : seed < 3780 ? "validation" : "test";
  }
  function train(data, epochs, progress = () => {}) {
    let state = 42;
    const random = () =>
      (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
    let model = init(random),
      winner,
      curve = [];
    const train = [],
      validation = [],
      test = [];
    for (const family of families) {
      for (let seed = 0; seed < 4200; seed++)
        for (let label = 0; label < 4; label++) {
          const row = record(data[family], family, seed, label);
          ({ train, validation, test })[split(seed)].push(row);
        }
    }
    for (let e = 1; e <= epochs; e++) {
      for (let i = train.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [train[i], train[j]] = [train[j], train[i]];
      }
      for (const r of train) predict(model, r, 0.02 / Math.sqrt(e));
      const metrics = score(model, validation);
      curve.push(metrics);
      progress({ e, ...metrics });
      if (!winner || winner.loss > metrics.loss)
        winner = {
          loss: metrics.loss,
          epoch: e,
          model: structuredClone(model),
        };
    }
    // Filter exact feature duplicates against both earlier splits and within test.
    const key = (r) => r.family + ":" + r.masks.join(",");
    const seen = new Set([...train, ...validation].map(key));
    const distinct = test.filter((r) => {
      const k = key(r);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return {
      ...winner,
      distinct: score(winner.model, distinct),
      curve,
      train: train.length,
      test: score(winner.model, test),
      byFamily: Object.fromEntries(
        families.map((f) => [
          f,
          score(
            winner.model,
            test.filter((r) => r.family === f),
          ),
        ]),
      ),
    };
  }
  return { families, record, predict, score, split, train, init };
})();
if (typeof module !== "undefined") module.exports = Attention;

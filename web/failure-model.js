const FaultModels = (() => {
  const F = typeof module === "undefined" ? Failure : require("./failure");
  // Features read only observable port values. Every mutation has one vote.
  const pop = (x) => {
    let n = 0;
    while (x) {
      x &= x - 1;
      n++;
    }
    return n;
  };
  function features(a, b) {
    const v = Array(16).fill(0);
    let bits = 0,
      n = 0,
      mask = 0;
    for (let i = 0; i < a.length; i++) {
      const x = a[i],
        y = b[i],
        d = x ^ y;
      if (!d) continue;
      const width = pop(d);
      mask |= d;
      n++;
      bits += width;
      v[0] += width === 1;
      v[1] += d === 1;
      v[2] += y === 0;
      v[3] += !(y & 1);
      v[4] += pop(x & d);
      v[5] += pop(y & d);
      v[6] += ((x << 1) & 255) === (y & 255);
      v[7] += (x & y) === 0;
      v[8] += pop(y) > pop(x);
      v[9] += pop(y) === pop(x);
      v[10] += i > 0 && d === (a[i - 1] ^ b[i - 1]);
      v[11] += !!(d & 0xffff00);
      v[12] += !(d & (d + 1));
      v[13] += width / 24;
    }
    if (!n) throw Error("Empty failure signature");
    for (let i = 0; i < 14; i++) v[i] /= i === 4 || i === 5 ? bits : n;
    v[14] = n / a.length;
    v[15] = pop(mask) / 24;
    return v;
  }
  const argmax = (a) => a.indexOf(Math.max(...a));
  function vote(rows) {
    const counts = [0, 0, 0, 0];
    for (const r of rows) counts[r.y]++;
    return argmax(counts);
  }
  function nearest(rows, k) {
    return (x) =>
      vote(
        rows
          .map(({ v, y }) => ({
            y,
            d: v.reduce((s, z, i) => s + (z - x[i]) ** 2, 0),
          }))
          .sort((a, b) => a.d - b.d)
          .slice(0, k),
      );
  }
  function forest(rows, depth) {
    let state = 234;
    const rand = () =>
      ((state = Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
    function grow(r, h) {
      const most = vote(r);
      if (!h || r.length < 6 || r.every((x) => x.y === most)) return () => most;
      let best;
      for (let t = 0; t < 20; t++) {
        const i = Math.floor(rand() * 16),
          cut = r[Math.floor(rand() * r.length)].v[i];
        const l = [],
          g = [],
          a = [0, 0, 0, 0],
          b = [0, 0, 0, 0];
        for (const z of r)
          if (z.v[i] <= cut) {
            l.push(z);
            a[z.y]++;
          } else {
            g.push(z);
            b[z.y]++;
          }
        if (!g.length || !l.length) continue;
        const score = a.reduce(
          (s, v, j) => s + (v * v) / l.length + (b[j] * b[j]) / g.length,
          0,
        );
        if (!best || score > best.score) best = { l, g, i, cut, score };
      }
      if (!best) return () => most;
      const { l, g, i, cut } = best,
        left = grow(l, h - 1),
        right = grow(g, h - 1);
      return (x) => (x[i] <= cut ? left(x) : right(x));
    }
    const trees = Array.from({ length: 31 }, () =>
      grow(
        rows.map(() => rows[Math.floor(rand() * rows.length)]),
        depth,
      ),
    );
    return (v) => vote(trees.map((t) => ({ y: t(v) })));
  }
  function score(fn, rows) {
    const matrix = F.kinds.map(() => [0, 0, 0, 0]);
    let hits = 0;
    for (const { v, y } of rows) {
      const guess = fn(v);
      matrix[y][guess]++;
      if (guess === y) hits++;
    }
    const f1 =
      matrix.reduce(
        (s, row, i) =>
          s +
          (2 * row[i]) /
            Math.max(
              1,
              row.reduce((a, b) => a + b, 0) +
                matrix.reduce((n, r) => n + r[i], 0),
            ),
        0,
      ) / 4;
    return { matrix, hits, n: rows.length, f1, accuracy: hits / rows.length };
  }
  function evaluate(projects) {
    const train = [],
      validation = [],
      test = [],
      owners = new Set(),
      refs = new Set();
    for (const p of projects) {
      const owner = p.repo.split("/")[3].toLowerCase();
      if (owners.has(owner) || refs.has(p.reference))
        throw Error("Duplicate owner or reference trace.");
      owners.add(owner);
      refs.add(p.reference);
      const a = F.trace(p.reference);
      for (const m of p.mutants) {
        const v = features(a, F.trace(m.trace));
        ({ train, validation, test })[p.split].push({ v, y: m.kind });
      }
    }
    if (!train.length || !test.length || !validation.length)
      throw Error("Missing partition.");
    const base = vote(train);
    const entries = [
      ["Majority class", () => base],
      ["5 nearest traces", nearest(train, 5)],
      ["Forest · depth 4", forest(train, 4)],
      ["Forest · depth 9", forest(train, 9)],
    ]
      .map(([name, fn]) => ({ name, fn, validation: score(fn, validation) }))
      .sort((a, b) => b.validation.f1 - a.validation.f1);
    return {
      train: train.length,
      board: entries.map(({ name, fn, validation }) => ({
        name,
        validation,
        test: score(fn, test),
      })),
    };
  }
  return { features, evaluate, score };
})();
if (typeof module !== "undefined") module.exports = FaultModels;

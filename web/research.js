const Research = (() => {
  const D = typeof module !== "undefined" ? require("./reduction") : Reduction;
  const arr = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  function random(seed) {
    let a = seed | 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let z = Math.imul(a ^ (a >>> 15), 1 | a);
      z ^= z + Math.imul(z ^ (z >>> 7), 61 | z);
      return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
    };
  }
  const faults = ["invert", "increment", "stuck low", "stuck high"];
  const shift = (v) => 1 + (v & 1);
  const rot = (x, n) => ((x << n) | (x >> (8 - n))) & 255;
  function evaluate(c, x, stage = -1, kind = 0) {
    for (let j = 0; j < 4; j++) {
      x = (rot(x, shift(c[j])) + c[j]) & 255;
      if (j === stage) x = [x ^ 1, (x + 1) & 255, x & 254, x | 1][kind];
    }
    return x;
  }
  // Paired output words and nominal rotation distances enter the localizer. Stage labels never enter the features.
  function features(golden, observed, constants) {
    if (
      !golden.length ||
      golden.length !== observed.length ||
      [...golden, ...observed].some(
        (x) => !Number.isInteger(x) || x < 0 || x > 255,
      )
    )
      throw Error("Provide matching byte traces.");
    const v = Array(17).fill(0);
    for (let i = 0; i < golden.length; i++) {
      const xor = golden[i] ^ observed[i],
        diff = (observed[i] - golden[i]) & 255;
      for (let j = 0; j < 8; j++) {
        v[j] += (xor >> j) & 1;
        v[8 + j] += (diff >> j) & 1;
      }
      v[16] += +(xor !== 0);
    }
    return v
      .map((x) => x / golden.length)
      .concat(
        constants
          .slice(1)
          .map(shift)
          .map((x) => x - 1),
      );
  }
  function dataset(count, seed) {
    return Array.from(stream(count, seed));
  }
  function* stream(count, seed) {
    if (
      ![1024, 4096, 8192, 100000].includes(count) ||
      !Number.isInteger(seed) ||
      seed < 1 ||
      seed > 999999
    )
      throw Error("Choose a valid size and seed.");
    const rng = random(seed),
      seen = new Set();
    for (let group = 0; group < count / 4; group++) {
      let c, key;
      do {
        c = arr(4, () => Math.floor(rng() * 256));
        key = c.join(".");
      } while (seen.has(key));
      seen.add(key);
      const split =
        group % 20 < 14 ? "train" : group % 20 < 17 ? "validation" : "test";
      const inputs = arr(32, (i) => (i * 73 + c[0]) & 255);
      const expected = inputs.map((x) => evaluate(c, x));
      const kind = Math.floor(group / 20 + (group % 20)) % 4;
      for (let stage = 0; stage < 4; stage++) {
        const actual = inputs.map((x) => evaluate(c, x, stage, kind));
        if (actual.every((a, i) => a === expected[i]))
          throw Error("Unobservable injected fault");
        yield {
          id: 4 * group + stage,
          group,
          split,
          stage,
          kind,
          constants: c,
          inputs,
          expected,
          actual,
          x: features(expected, actual, c),
        };
      }
    }
  }
  function rtl(row, clean = false) {
    const code = ["module pipeline(input [7:0] x, output [7:0] y);"];
    let prev = "x";
    row.constants.forEach((v, j) => {
      const expr =
        (shift(v) === 1
          ? "{" + prev + "[6:0]," + prev + "[7]}"
          : "{" + prev + "[5:0]," + prev + "[7:6]}") +
        " + 8'd" +
        v;
      const mutation = [" ^ 8'd1", " + 8'd1", " & 8'hfe", " | 8'd1"][row.kind];
      code.push(
        " wire [7:0] s" +
          j +
          " = (" +
          expr +
          ")" +
          (!clean && row.stage === j ? mutation : "") +
          ";",
      );
      prev = "s" + j;
    });
    code.push(" assign y = s3;", "endmodule", "");
    return code.join("\n");
  }
  function faultFiles(r, clean = false) {
    const lines = r.inputs.map(
      (x, i) =>
        " x=8'd" +
        x +
        '; #1; $display("CHECK ' +
        i +
        " %0d y " +
        r.expected[i] +
        ' %0d",$time,y);',
    );
    return {
      "pipeline.sv": rtl(r, clean),
      "tb.sv": [
        "module tb; reg [7:0] x; wire [7:0] y; pipeline dut(x,y); initial begin",
        ...lines,
        " $finish; end endmodule",
      ].join("\n"),
    };
  }
  const matrix = (m, n, f) => arr(m, () => arr(n, f));
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  const mv = (a, x) => a.map((r) => dot(r, x));
  const transposeMV = (w, x) =>
    arr(w[0].length, (i) => w.reduce((s, r, j) => s + r[i] * x[j], 0));
  function layer(m, n, rng) {
    return {
      w: matrix(m, n, () => (rng() - 0.5) * Math.sqrt(6 / n)),
      b: arr(m, () => 0),
    };
  }
  function adapter(l, rank, rng) {
    return {
      ...l,
      A: matrix(rank, l.w[0].length, () => (rng() - 0.5) * 0.4),
      B: matrix(l.w.length, rank, () => 0),
    };
  }
  function forward(l, x) {
    const a = l.A ? mv(l.A, x) : null;
    return l.w.map((r, j) => dot(r, x) + l.b[j] + (a ? dot(l.B[j], a) : 0));
  }
  function predict(m, x) {
    const h = forward(m[0], x).map(Math.tanh);
    const logits = forward(m[1], h),
      max = Math.max(...logits);
    const ex = logits.map((v) => Math.exp(v - max)),
      s = ex.reduce((a, b) => a + b);
    return { h, p: ex.map((v) => v / s), stage: logits.indexOf(max) };
  }
  function outer(w, d, x, lr) {
    for (let i = 0; i < w.length; i++)
      for (let j = 0; j < x.length; j++) w[i][j] -= lr * d[i] * x[j];
  }
  function update(l, d, x, lr) {
    if (l.A) {
      const z = mv(l.A, x),
        g = transposeMV(l.B, d);
      outer(l.B, d, z, lr);
      outer(l.A, g, x, lr);
    } else {
      outer(l.w, d, x, lr);
      d.forEach((v, i) => (l.b[i] -= lr * v));
    }
  }
  function step(m, r, lr) {
    const { p, h } = predict(m, r.x);
    p[r.stage]--;
    const g = transposeMV(m[1].w, p);
    if (m[1].A) {
      const a = transposeMV(m[1].A, transposeMV(m[1].B, p));
      a.forEach((v, j) => (g[j] += v));
    }
    const dh = g.map((v, j) => v * (1 - h[j] * h[j]));
    update(m[1], p, h, lr);
    update(m[0], dh, r.x, lr);
  }
  function metrics(m, rows) {
    let hits = 0,
      loss = 0;
    const confusion = matrix(4, 4, () => 0);
    for (const r of rows) {
      const y = predict(m, r.x);
      hits += +(y.stage === r.stage);
      confusion[r.stage][y.stage]++;
      loss -= Math.log(Math.max(y.p[r.stage], 1e-12));
    }
    return {
      count: rows.length,
      hits,
      accuracy: hits / rows.length,
      loss: loss / rows.length,
      confusion,
    };
  }
  function train(rows, { seed, epochs, rank }, progress = () => {}) {
    if (
      ![1, 2, 4].includes(rank) ||
      !Number.isInteger(epochs) ||
      epochs < 1 ||
      epochs > 30
    )
      throw Error("Invalid training settings");
    const groups = (name) => rows.filter((r) => r.split === name),
      data = groups("train"),
      val = groups("validation"),
      test = groups("test");
    const rng = random(seed + 73);
    function run(name, m, set, validation) {
      let best = structuredClone(m),
        min = metrics(m, validation).loss,
        epoch = 0;
      const shuffle = random(seed + 17),
        order = set.slice();
      for (let e = 1; e <= epochs; e++) {
        for (let i = order.length - 1; i; i--) {
          const j = Math.floor(shuffle() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
        const lr = 0.035 / (1 + e * 0.15);
        for (const r of order) step(m, r, lr);
        const score = metrics(m, validation);
        if (score.loss < min) {
          best = structuredClone(m);
          min = score.loss;
          epoch = e;
        }
        progress({ name, e, loss: score.loss });
      }
      return { name, model: best, epoch };
    }
    const source = (r) => r.kind === 0;
    const base = run(
      "Base",
      [layer(16, 20, rng), layer(4, 16, rng)],
      data.filter(source),
      val.filter(source),
    );
    const tuned = run("Full", structuredClone(base.model), data, val);
    const lora = run(
      "LoRA",
      base.model.map((l) => adapter(l, rank, rng)),
      data,
      val,
    );
    const versions = [base, tuned, lora];
    for (const v of versions) {
      v.validation = metrics(v.model, val);
      v.test = metrics(v.model, test);
      v.trainable = v.name === "LoRA" ? rank * (20 + 16 + 16 + 4) : 404;
    }
    const best = versions.reduce((a, b) =>
      a.validation.loss <= b.validation.loss ? a : b,
    );
    return { versions, best: best.name };
  }
  // Multi-output ridge regression on explicit geometry and pipeline features.
  function geometry({ bits: b, n, tree, pipe }) {
    const a = n - 1,
      l = Math.ceil(Math.log2(n)),
      chain = tree ? l : n / 2;
    return [
      1,
      b / 16,
      a / 8,
      (b * a) / 128,
      chain / 8,
      Math.log2(b) / 4,
      pipe ? 1 : 0,
      pipe ? b / 16 : 0,
      pipe ? chain / 8 : 0,
      tree ? 1 : 0,
      tree ? (b * a) / 128 : 0,
      (Math.log2(b) * chain) / 32,
    ];
  }
  function fit(rows, labels = ["activity", "levels", "cells"]) {
    const x = rows.map(geometry),
      n = x[0].length;
    const a = arr(n, (i) =>
      arr(n + 3, (j) =>
        x.reduce(
          (s, r, k) => s + r[i] * (j < n ? r[j] : rows[k][labels[j - n]]),
          i === j ? 0.001 : 0,
        ),
      ),
    );
    for (let i = 0; i < n; i++) {
      const pivot = a[i][i];
      for (let j = i; j < n + 3; j++) a[i][j] /= pivot;
      for (let k = 0; k < n; k++)
        if (k !== i) {
          const v = a[k][i];
          for (let j = i; j < n + 3; j++) a[k][j] -= v * a[i][j];
        }
    }
    return Object.fromEntries(
      labels.map((key, j) => [key, a.map((r) => r[n + j])]),
    );
  }
  function estimate(model, c) {
    const x = geometry(c);
    return Object.fromEntries(
      Object.entries(model).map(([key, w]) => [
        key,
        Math.max(key === "carry" ? 0 : 1, dot(w, x)),
      ]),
    );
  }
  function benchmark(rows, labels) {
    const model = fit(
        rows.filter((r) => r.bits !== 16),
        labels,
      ),
      test = rows.filter((r) => r.bits === 16);
    return {
      n: test.length,
      mae: Object.fromEntries(
        Object.keys(model).map((k) => [
          k,
          test.reduce((s, r) => s + Math.abs(estimate(model, r)[k] - r[k]), 0) /
            test.length,
        ]),
      ),
      model: fit(rows, labels),
    };
  }
  function discover(model, bits, n, goal) {
    const options = D.configs(bits, n).map((c) => ({
      ...c,
      ...estimate(model, c),
      latency: c.pipe ? 2 : 1,
    }));
    return rank(options, goal);
  }
  function rank(options, goal) {
    const keys = ["cells", "levels", "activity", "latency"];
    for (const x of options)
      x.front = !options.some(
        (y) => keys.every((k) => y[k] <= x[k]) && keys.some((k) => y[k] < x[k]),
      );
    return options.sort(
      (a, b) =>
        Number(b.front) - Number(a.front) ||
        a[goal] - b[goal] ||
        a.cells - b.cells,
    );
  }
  return {
    rank,
    dataset,
    stream,
    features,
    rtl,
    faultFiles,
    predict,
    metrics,
    train,
    fit,
    benchmark,
    discover,
    estimate,
    faults,
  };
})();
if (typeof module !== "undefined") module.exports = Research;

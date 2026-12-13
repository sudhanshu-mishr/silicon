const MLCore = (() => {
  const { count } =
    typeof module !== "undefined" ? require("./model-reader") : ModelReader;
  const unary = new Set([
    "Identity",
    "Relu",
    "Sigmoid",
    "Softmax",
    "Tanh",
    "Dropout",
    "BatchNormalization",
    "LeakyRelu",
    "Clip",
    "Cast",
  ]);
  function analyze(m) {
    const shapes = new Map(m.shapes),
      live = new Map(),
      uses = new Map(),
      sources = new Map();
    const size = (n) => count(shapes.get(n));
    let peak = 0,
      traffic = 0,
      macs = 0,
      unknown = 0;
    for (const node of m.nodes)
      for (const n of node.ins) uses.set(n, (uses.get(n) || 0) + 1);
    for (const n of m.inputs) live.set(n, size(n) || 0);
    for (const n of m.outputs) uses.set(n, (uses.get(n) || 0) + 1);
    const layers = m.nodes.map(({ ins, outs, op, a, name }, i) => {
      const [input, weight] = ins,
        x = shapes.get(input),
        w = shapes.get(weight);
      let y = shapes.get(outs[0]),
        ops = 0,
        matrix = null,
        supported = true;
      if (unary.has(op)) y = x || y;
      else if (["Add", "Mul", "Sub", "Div"].includes(op)) {
        if (x && w) {
          const len = Math.max(x.length, w.length);
          y = Array.from({ length: len }, (_, j) => {
            const a = x.at(j - len) ?? 1,
              b = w.at(j - len) ?? 1;
            return a === b || a === 1 || b === 1 ? Math.max(a, b) : null;
          });
        }
      } else if (op === "Flatten" && x) {
        let axis = a.axis ?? 1;
        if (axis >= 0 && axis <= x.length)
          y = [count(x.slice(0, axis)), count(x.slice(axis))];
      } else if (op === "GlobalAveragePool" && x)
        y = [...x.slice(0, 2), ...x.slice(2).map(() => 1)];
      else if (
        (op === "Gemm" || op === "MatMul") &&
        count(x) &&
        count(w) &&
        w.length === 2 &&
        x.length >= 2
      ) {
        const trans = op === "Gemm" && !!a.transB;
        const k = trans ? w[1] : w[0],
          n = trans ? w[0] : w[1];
        const inputK = a.transA ? x[0] : x.at(-1);
        if (inputK === k && (!a.transA || x.length === 2)) {
          y = a.transA ? [x[1], n] : [...x.slice(0, -1), n];
          ops = count(y) * k;
          matrix = { k, n, weight, trans, rows: count(y) / n };
        } else supported = false;
      } else if (
        op === "Conv" &&
        x?.length === 4 &&
        w?.length === 4 &&
        count(x) &&
        count(w)
      ) {
        const strides = a.strides || [1, 1],
          pads = a.pads || [0, 0, 0, 0],
          dil = a.dilations || [1, 1];
        y = [
          x[0],
          w[0],
          ...[0, 1].map((j) =>
            a.auto_pad?.startsWith("SAME")
              ? Math.ceil(x[j + 2] / strides[j])
              : Math.floor(
                  (x[j + 2] +
                    pads[j] +
                    pads[j + 2] -
                    dil[j] * (w[j + 2] - 1) -
                    1) /
                    strides[j],
                ) + 1,
          ),
        ];
        const k = count(w.slice(1));
        if (x[1] !== w[1] * (a.group || 1) || !count(y)) supported = false;
        else {
          ops = count(y) * k;
          if ((a.group || 1) === 1)
            matrix = { k, n: w[0], weight, trans: true, rows: count(y) / w[0] };
        }
      } else supported = false;
      if (count(y)) shapes.set(outs[0], y);
      const dependencies = [
        ...new Set(
          ins.map((n) => sources.get(n)).filter((n) => n !== undefined),
        ),
      ];
      const weights = [...new Set(ins)]
        .filter((n) => m.tensors.has(n))
        .reduce((s, n) => s + size(n), 0);
      const act = ins.filter((n) => n && !m.tensors.has(n));
      let complete =
        supported &&
        Number.isSafeInteger(ops) &&
        outs.length === 1 &&
        count(y) &&
        act.every(size);
      for (const n of outs) {
        sources.set(n, i);
        live.set(n, size(n) || 0);
      }
      const allocation = [...live.values()].reduce((a, b) => a + b, 0);
      peak = Math.max(peak, allocation);
      traffic += act.reduce((s, n) => s + (size(n) || 0), 0) + (count(y) || 0);
      for (const n of ins) {
        uses.set(n, uses.get(n) - 1);
        if (!uses.get(n)) live.delete(n);
      }
      if (!complete) unknown++;
      if (Number.isSafeInteger(ops)) macs += ops;
      return {
        name,
        op,
        ins,
        outs,
        x,
        y,
        dependencies,
        weights,
        matrix,
        ops: complete ? ops : null,
        allocation,
      };
    });
    const params = [...m.tensors.values()].reduce(
      (s, t) => s + count(t.shape),
      0,
    );
    if (
      !Number.isSafeInteger(params) ||
      !Number.isSafeInteger(macs) ||
      !Number.isSafeInteger(traffic * 4)
    )
      throw Error("Model size exceeds safe analysis limits.");
    return {
      ...m,
      layers,
      shapes,
      params,
      macs,
      unknown,
      peak,
      traffic,
      complete: !!layers.length && !unknown && macs > 0,
      allFloat: [...m.tensors.values()].every((t) => t.dtype === "F32"),
    };
  }
  function quant(t, bits) {
    if (!t?.data) return null;
    const data = t.data;
    let max = 0;
    for (const v of data) max = Math.max(max, Math.abs(v));
    const scale = bits === 32 ? 1 : max / (2 ** (bits - 1) - 1) || 1;
    const q = new Float32Array(data.length);
    let sq = 0;
    for (let i = 0; i < data.length; i++) {
      q[i] = bits === 32 ? data[i] : Math.round(data[i] / scale);
      sq += (data[i] - q[i] * scale) ** 2;
    }
    return { q, scale, sq };
  }
  function evaluate(m, bits, examples = []) {
    const weights = new Map();
    let sq = 0,
      sampled = 0,
      bytes = 0;
    for (const t of m.tensors.values()) {
      const n = count(t.shape),
        precision = t.shape.length >= 2 ? bits : 32;
      bytes += Math.ceil((n * precision) / 8) + (precision < 32 ? 4 : 0);
      const result = quant(t, precision);
      if (!result) continue;
      if (t.shape.length >= 2) {
        sq += result.sq;
        sampled += n;
      }
      if (examples.length) weights.set(t.name, result);
    }
    let correct = 0;
    for (const { x, label } of examples) {
      let values = x;
      for (const layer of m.layers) {
        if (layer.op === "Relu") values = values.map((x) => Math.max(0, x));
        if (!layer.matrix) continue;
        const { k, n, trans, weight } = layer.matrix;
        const b = weights.get(weight),
          bias = weights.get(layer.ins[2]);
        const out = [];
        for (let j = 0; j < n; j++) {
          let sum = bias ? bias.q[j] : 0;
          for (let p = 0; p < k; p++)
            sum += values[p] * b.q[trans ? j * k + p : p * n + j] * b.scale;
          if (!Number.isFinite(sum)) throw Error("Non-finite model output.");
          out.push(sum);
        }
        values = out;
      }
      if (
        values.reduce((idx, x, i) => (x > values[idx] ? i : idx), 0) === label
      )
        correct++;
    }
    return {
      bits,
      bytes,
      rmse: sampled ? Math.sqrt(sq / sampled) : null,
      sampled,
      accuracy: examples.length ? (100 * correct) / examples.length : null,
      correct,
      samples: examples.length,
    };
  }
  function classifier(m) {
    if (
      !m.complete ||
      m.inputs.length !== 1 ||
      m.outputs.length !== 1 ||
      !m.allFloat
    )
      return false;
    let last = m.inputs[0];
    if (m.shapes.get(last)?.length !== 2 || m.shapes.get(last)[0] !== 1)
      return false;
    for (const [i, l] of m.layers.entries()) {
      const a = m.nodes[i].a;
      if (l.ins[0] !== last) return false;
      if (l.matrix) {
        const { n, weight } = l.matrix;
        if (
          !m.tensors.get(weight)?.data ||
          a.transA ||
          (a.alpha ?? 1) !== 1 ||
          (a.beta ?? 1) !== 1
        )
          return false;
        if (l.ins[2] && m.tensors.get(l.ins[2])?.data?.length !== n)
          return false;
      } else if (
        !["Relu", "Identity"].includes(l.op) &&
        !(
          l.op === "Softmax" &&
          i === m.layers.length - 1 &&
          [undefined, 1, -1].includes(a.axis)
        )
      )
        return false;
      last = l.outs[0];
    }
    return last === m.outputs[0];
  }
  function csv(m, s) {
    if (!classifier(m))
      throw Error("Requires a single-input dense FP32 classifier.");
    const lines = s.trim().split(/\r?\n/),
      n = m.shapes.get(m.inputs[0])[1],
      classes = m.layers.at(-1).y[1];
    if (!lines.length || lines.length > 2000 || m.macs * lines.length > 1e7)
      throw Error("Use up to 2,000 rows and 10 million MACs per evaluation.");
    return lines.map((line, i) => {
      const cells = line.split(",");
      const [label, ...x] = cells.map(Number);
      if (
        x.length !== n ||
        !Number.isInteger(label) ||
        label < 0 ||
        label >= classes ||
        cells.some((s) => !s.trim()) ||
        !x.every(Number.isFinite)
      )
        throw Error(
          "Invalid CSV row " +
            (i + 1) +
            ". Use label followed by " +
            n +
            " numeric features.",
        );
      return { x, label };
    });
  }
  // User-editable workload budgets, not vendor benchmark numbers.
  const targets = [
    { name: "Arduino Uno", flash: 24, ram: 1, rate: 1, bw: 1 },
    { name: "Pico", flash: 1536, ram: 192, rate: 25, bw: 15 },
    { name: "ESP32", flash: 2048, ram: 256, rate: 60, bw: 25 },
  ];
  function rank(m, results, profiles, board, settings) {
    const rows = [];
    for (const target of profiles)
      for (const r of results) {
        const { name, rate, bw, flash, ram } = target;
        const scratch = classifier(m)
          ? 2 * Math.max(...m.layers.map((l) => l.y[1])) +
            m.shapes.get(m.inputs[0])[1]
          : 0;
        const arena = Math.max(m.peak, scratch) * 4 + settings.reserve * 1024;
        const compute = m.macs / (rate * 1000),
          memory = (r.bytes + m.traffic * 4) / (bw * 1000);
        const ms = Math.max(compute, memory);
        const gaps = [];
        if (!m.complete || !m.allFloat) gaps.push("Incomplete graph");
        if (arena > ram * 1024) gaps.push("RAM");
        if (r.bytes > flash * 1024) gaps.push("Storage");
        if (ms > settings.limit) gaps.push("Delay");
        if (
          settings.accuracy > 0 &&
          (r.accuracy === null || r.accuracy < settings.accuracy)
        )
          gaps.push("Accuracy");
        const hw = board(name);
        if (hw.errors.length) gaps.push("Wiring");
        const energy = (hw.active * ms) / 1000;
        rows.push({
          ...r,
          name,
          arena,
          ms,
          energy,
          cost: hw.cost,
          area: hw.area,
          bottleneck: memory > compute ? "Bandwidth" : "Compute",
          gaps,
        });
      }
    const valid = rows.filter((r) => !r.gaps.length);
    const keys = ["ms", "energy", "bytes", "cost", "area"];
    const weights =
      settings.goal === "Balanced"
        ? [0.3, 0.25, 0.2, 0.15, 0.1]
        : keys.map((k) => +(settings.goal === k));
    for (const r of valid) {
      r.score = keys.reduce((sum, k, i) => {
        const lo = Math.min(...valid.map((x) => x[k])),
          hi = Math.max(...valid.map((x) => x[k]));
        return sum + 100 * weights[i] * (1 - (r[k] - lo) / (hi - lo || 1));
      }, 0);
      r.pareto = !valid.some(
        (o) => keys.every((k) => o[k] <= r[k]) && keys.some((k) => o[k] < r[k]),
      );
    }
    return rows.sort(
      (a, b) =>
        (b.score ?? -1) - (a.score ?? -1) ||
        Number(!!b.pareto) - Number(!!a.pareto) ||
        (b.accuracy ?? 0) - (a.accuracy ?? 0) ||
        b.bits - a.bits,
    );
  }
  function llm({
    params,
    bits,
    layers,
    heads,
    dim,
    context,
    batch,
    cache,
    overhead,
  }) {
    const weights = (params * 1e9 * bits) / 8,
      kv = (2 * layers * heads * dim * context * batch * cache) / 8;
    return { weights, kv, total: (weights + kv) * (1 + overhead / 100) };
  }
  return { analyze, quant, evaluate, classifier, csv, targets, rank, llm };
})();
if (typeof module !== "undefined") module.exports = MLCore;

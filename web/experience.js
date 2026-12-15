const Experience = (() => {
  const B = typeof module === "undefined" ? Evidence : require("./evidence");
  const browser = typeof module === "undefined";
  const C = browser ? Clocked : require("./clocked"),
    R = browser ? RTL : require("./rtl-core"),
    G = browser ? GraphLab : require("./graph");
  function encode(checks) {
    const x = C.signals.map((name) => {
      const a = checks.filter((c) => c.signal === name),
        i = a.findIndex((c) => !c.ok);
      return [
        +(i >= 0),
        i < 0 ? 0 : 1 - i / a.length,
        a.filter((c) => !c.ok).length / a.length,
        a.filter((c) => /[xz]/i.test(c.actual)).length / a.length,
      ];
    });
    // Directed convolution along guard → register bank → decoder → output.
    const blank = [0, 0, 0, 0];
    return x.map((a, i) => [
      ...a,
      ...(x[i - 1] || blank),
      ...(x[i + 1] || blank),
      1,
    ]);
  }
  function train(rows) {
    let seed = 311;
    const rand = () =>
      (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296 - 0.5;
    const m = {
      w: Array.from({ length: 8 }, () => Array.from({ length: 13 }, rand)),
      out: Array.from({ length: 8 }, rand),
    };
    for (let i = 0; i < 22; i++)
      for (const row of rows) G.evaluate(m, row, 0.06);
    return m;
  }
  function predict(model, z) {
    return G.evaluate(model, { z });
  }
  function rank(model, z) {
    const p = predict(model, z);
    return p
      .map((score, id) => ({ id, score }))
      .sort((a, b) => b.score - a.score);
  }
  async function simulate(iv, files, rows) {
    const inputs = { ...files, "tb.sv": C.bench(rows) };
    const run = await iv.run(R.options(inputs, "tb", false)),
      r = R.analyze(run);
    if (
      run.compile.exitCode ||
      !run.sim ||
      run.sim.exitCode ||
      run.sim.timedOut ||
      r.checks.length !== rows.length * 4 ||
      r.checks.some(
        (c, i) =>
          c.signal !== C.signals[i % 4] ||
          Number(c.cycle) !== i >> 2 ||
          Number(c.expected) !== rows[i >> 2].expected[i % 4],
      ) ||
      (!r.bad.length && r.status !== "Passed")
    )
      throw Error("Incomplete replay. " + r.log.slice(-350));
    return r;
  }
  function adapt(base, cases) {
    const model = structuredClone(base.model);
    const loss = (m, rows) =>
      rows.reduce(
        (s, r) => s - Math.log(Math.max(1e-10, predict(m, r.z)[r.label])),
        0,
      ) / Math.max(1, rows.length);
    const accuracy = (m) =>
      base.validation.filter((r) => G.best(predict(m, r.z)) === r.label).length;
    const old = accuracy(model),
      start = loss(model, cases);
    let best = structuredClone(model),
      bestLoss = start;
    for (let k = 0; cases.length && k < 10; k++) {
      for (const r of cases) G.evaluate(model, r, 0.025);
      const score = loss(model, cases);
      if (
        score < bestLoss &&
        accuracy(model) >= old &&
        loss(model, base.validation) <=
          loss(base.model, base.validation) + 0.005
      ) {
        best = structuredClone(model);
        bestLoss = score;
      }
    }
    return {
      model: best,
      used: cases.length,
      adapted: bestLoss < start,
      start,
      bestLoss,
      correct: accuracy(best),
      total: base.validation.length,
    };
  }
  // Store a portable edit category, never the source line.
  const reasons = {
    gate: "The inverted enable accepts blocked requests and rejects valid advances.",
    reset:
      "Reset polarity is reversed. Storage skips initialization during reset and clears during normal operation.",
    decode:
      "The decoder flips bit 0 even when storage holds the expected word.",
    wiring: "The wrapper shifts the result right, discarding bit 0.",
    count:
      "An accepted push decrements occupancy, making the FIFO count wrap at zero.",
  };
  function rule(spec, id, src) {
    const f = C.files[id],
      clean = C.generate(spec)[f];
    const category = ["gate", "reset", "decode", "wiring"][id];
    const broken = C.generate(spec, id)[f].split("\n"),
      correct = clean.split("\n");
    const i = broken.findIndex((l, j) => l !== correct[j]);
    if (i >= 0 && src.split("\n").includes(broken[i]))
      return { category, from: broken[i], to: correct[i] };
    if (
      spec.kind === "FIFO" &&
      id === 1 &&
      src.includes("count <= count - 1;") &&
      src.includes("wr <= wr") &&
      src.includes("count <= count - 1;\n    end else")
    )
      return {
        category: "count",
        from: "count <= count - 1;\n    end else",
        to: "count <= count + 1;\n    end else",
      };
  }
  function warnings(spec, files, cases) {
    const matches = [];
    C.files.forEach((file, id) => {
      const v = rule(spec, id, files[file]);
      if (!v) return;
      const saved = cases.filter(
        (c) => c.label === id && c.category === v.category,
      );
      if (saved.length)
        matches.push({
          file,
          line: files[file].slice(0, files[file].indexOf(v.from)).split("\n")
            .length,
          count: saved.length,
          reason: reasons[v.category],
        });
    });
    return matches;
  }
  async function diagnose(
    iv,
    spec,
    input,
    base,
    cases = [],
    progress = () => {},
    history = [],
  ) {
    const golden = C.generate(spec),
      rows = C.vectors(spec, 17, 48),
      extra = C.vectors(spec, 991, 96);
    const files = Object.fromEntries(C.files.map((f) => [f, input[f]]));
    const suites = B.regressions(spec, history);
    async function replay(src) {
      const records = [];
      for (const { r, rows: stim } of suites) {
        const trial = await simulate(iv, src, stim);
        records.push({ r, checks: trial.checks.length, fail: trial.bad[0] });
      }
      return records;
    }
    progress("Replaying saved regressions and signal boundaries…");
    const first = await simulate(iv, files, rows);
    const { model, ...learning } = adapt(base, cases);
    const out = {
      spec,
      regressions: await replay(files),
      learning,
      contract: C.describe(spec),
      fail: first.bad[0],
      checks: first.checks.length,
      attempts: [],
    };
    let failure = first;
    if (!first.bad.length) {
      const next = await simulate(iv, files, extra);
      out.checks += next.checks.length;
      if (!next.bad.length) {
        const regression = out.regressions.find((r) => r.fail);
        if (regression) return { ...out, regressionFailure: regression.fail };
        return { ...out, verified: true };
      }
      out.fail = next.bad[0];
      failure = next;
    }

    const z = encode(failure.checks);
    out.ranked = rank(model, z);
    out.boundaries = C.signals.map(
      (s) => failure.bad.find((c) => c.signal === s) || null,
    );
    const seed = first.bad.length ? 17 : 991;
    const changed = out.ranked
      .map((r) => r.id)
      .filter((i) => files[C.files[i]] !== golden[C.files[i]]);
    async function verify(patched) {
      const a = await simulate(iv, patched, rows);
      if (a.bad.length) return false;
      const b = await simulate(iv, patched, extra);
      if (b.bad.length) return false;
      return !(await replay(patched)).some((r) => r.fail);
    }
    for (const { id } of out.ranked) {
      const f = C.files[id];
      if (files[f] === golden[f]) continue;
      const change = rule(spec, id, files[f]);
      const prior =
        change &&
        cases.find((c) => c.category === change.category && c.label === id);
      const trials = [];
      if (prior)
        trials.push({
          text: files[f].replace(change.from, change.to),
          reuse: true,
        });
      if (trials[0]?.text !== golden[f])
        trials.push({ text: golden[f], reuse: false });
      for (const trial of trials) {
        progress(
          "Checking " +
            (trial.reuse ? "remembered edit in " : "replacement of ") +
            f,
        );
        const patched = { ...files, [f]: trial.text };
        const ok = await verify(patched);
        out.attempts.push({ file: f, ok, reused: trial.reuse });
        if (!ok) continue;
        const lines = files[f].split("\n"),
          gold = trial.text.split("\n");
        let line = 0;
        while (lines[line] === gold[line]) line++;
        const record = {
          kind: spec.kind,
          width: spec.width,
          size: spec.size,
          label: id,
          category:
            change && files[f].replace(change.from, change.to) === trial.text
              ? change.category
              : "module",
          z,
          cycle: Number(out.fail.cycle),
          signal: out.fail.signal,
          checks: 576,
        };
        return {
          ...out,
          recipe: B.recipe(spec, out.fail, seed, [id]),
          repair: {
            file: f,
            line: line + 1,
            before: lines[line] || "",
            after: gold[line] || "",
            why: reasons[record.category] || C.why[id],
            replacement: trial.text,
            reused: trial.reuse,
            record,
          },
        };
      }
    }
    // Every changed module was already tested alone. Joint success requires both edits.
    for (let i = 0; i < changed.length; i++)
      for (const j of changed.slice(i + 1)) {
        const ids = [changed[i], j],
          names = ids.map((k) => C.files[k]);
        progress("Checking joint repair · " + names.join(" + "));
        const replacements = Object.fromEntries(
          names.map((f) => [f, golden[f]]),
        );
        const ok = await verify({ ...files, ...replacements });
        out.attempts.push({ file: names.join(" + "), ok });
        if (ok)
          return {
            ...out,
            recipe: B.recipe(spec, out.fail, seed, ids),
            pair: {
              names,
              replacements,
              causes: ids.map((k) => {
                const change = rule(spec, k, files[C.files[k]]);
                return change ? reasons[change.category] : C.why[k];
              }),
            },
          };
      }
    return out;
  }
  function valid(r) {
    return (
      r?.checks === 576 &&
      C.kinds.includes(r.kind) &&
      (!r.category ||
        r.category === "module" ||
        Object.hasOwn(reasons, r.category)) &&
      Number.isInteger(r.label) &&
      r.label >= 0 &&
      r.label < 4 &&
      C.signals.includes(r.signal) &&
      Number.isInteger(r.cycle) &&
      r.cycle >= 0 &&
      r.cycle < 96 &&
      Array.isArray(r.z) &&
      r.z.length === 4 &&
      r.z.every(
        (a) =>
          Array.isArray(a) &&
          a.length === 13 &&
          a.every((x) => Number.isFinite(x) && x >= 0 && x <= 1),
      )
    );
  }
  // For imported designs, keep the original bench and require the same CHECK transcript shape.
  async function localize(iv, { files, top }, progress = () => {}) {
    R.validate(files);
    const mods = R.modules(files),
      bench = mods.find((m) => m.name === top);
    if (!bench) throw Error("Select a testbench top.");
    const run = async (f) => R.analyze(await iv.run(R.options(f, top, false)));
    const before = await run(files);
    if (before.status !== "Failed" || !before.bad.length)
      throw Error(
        "Use a failing bench with CHECK cycle time signal expected actual records.",
      );
    const edits = [],
      pairs = {
        "+": "-",
        "-": "+",
        "&": "|",
        "|": "&",
        "^": "|",
        "==": "!=",
        "!=": "==",
        "&&": "||",
        "||": "&&",
        ">": "<",
        "<": ">",
      };
    for (const file of Object.keys(files)) {
      if (file === bench.file || !/\.s?v$/.test(file)) continue;
      const source = files[file];
      if (/\$(?:display|monitor|write|finish|fatal|error)\b/.test(source))
        continue;
      const mask = source.replace(
        /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"/g,
        (s) => " ".repeat(s.length),
      );
      for (const m of mask.matchAll(
        /===|!==|<=|>=|>>|<<|\+\+|--|==|!=|&&|\|\||[+\-&|^<>]/g,
      )) {
        const op = m[0],
          to = pairs[op];
        if (!to) continue;
        const line = source.slice(0, m.index).split("\n").length;
        edits.push({ file, line, op, to, at: m.index });
        if (edits.length >= 24) break;
      }
    }
    const matches = [],
      joint = [];
    const candidates = edits.slice(0, 24);
    const patched = (e) =>
      files[e.file].slice(0, e.at) +
      e.to +
      files[e.file].slice(e.at + e.op.length);
    function passes(t) {
      return (
        t.status === "Passed" &&
        t.checks.length === before.checks.length &&
        t.checks.every((c, k) =>
          ["signal", "cycle", "time", "expected"].every(
            (a) => c[a] === before.checks[k][a],
          ),
        )
      );
    }
    for (const [i, e] of candidates.entries()) {
      progress(
        "Testing operator " +
          (i + 1) +
          " of " +
          candidates.length +
          " · " +
          e.file,
      );
      if (passes(await run({ ...files, [e.file]: patched(e) })))
        matches.push(e);
    }
    let pairCount = 0;
    if (!matches.length) {
      outer: for (let i = 0; i < candidates.length; i++)
        for (const b of candidates.slice(i + 1)) {
          const a = candidates[i];
          if (a.file === b.file) continue;
          if (pairCount >= 36) break outer;
          progress("Checking cross-file pair " + ++pairCount);
          if (
            passes(
              await run({
                ...files,
                [a.file]: patched(a),
                [b.file]: patched(b),
              }),
            )
          )
            joint.push([a, b]);
        }
    }
    return {
      fail: before.bad[0],
      checks: before.checks.length,
      tried: candidates.length,
      pairCount,
      joint,
      matches,
    };
  }
  return {
    warnings,
    reasons,
    localize,
    encode,
    train,
    predict,
    rank,
    simulate,
    adapt,
    diagnose,
    valid,
  };
})();
if (typeof module !== "undefined") module.exports = Experience;

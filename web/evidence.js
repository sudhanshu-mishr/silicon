// Shared evidence tools. Regression recipes only retain deterministic generator parameters.
const Evidence = (() => {
  const C = typeof module === "undefined" ? Clocked : require("./clocked");
  function compatible(r, s) {
    return r.kind === s.kind && r.width === s.width && r.size === s.size;
  }
  function valid(r) {
    try {
      C.describe(r);
    } catch {
      return false;
    }
    return (
      [17, 991].includes(r.seed) &&
      Number.isInteger(r.length) &&
      r.length >= 1 &&
      r.length <= (r.seed === 17 ? 48 : 96) &&
      Array.isArray(r.labels) &&
      [1, 2].includes(r.labels.length) &&
      r.labels.every((i) => Number.isInteger(i) && i >= 0 && i < 4) &&
      r.labels.length === new Set(r.labels).size &&
      C.signals.includes(r.signal)
    );
  }
  function recipe(spec, fail, seed, labels) {
    return {
      kind: spec.kind,
      width: spec.width,
      size: spec.size,
      seed,
      length: +fail.cycle + 1,
      signal: fail.signal,
      labels,
    };
  }
  function regressions(spec, history) {
    // Each prefix starts at synchronous reset. Run a different deterministic stress trace too.
    return history
      .filter((r) => valid(r) && compatible(r, spec))
      .map((r) => ({
        r,
        rows: [
          ...(r.labels.length === 2
            ? [...C.vectors(spec, 17, 48), ...C.vectors(spec, 991, 96)]
            : C.vectors(spec, r.seed, r.length)),
          ...C.vectors(
            spec,
            4000 + r.length + 31 * r.labels.reduce((a, b) => a + b, 0),
            40,
          ),
        ],
      }));
  }
  function features(x) {
    const bits = Array.from({ length: 8 }, (_, i) => (x >> i) & 1);
    const ones = bits.reduce((s, v) => s + v, 0);
    return [
      1,
      ...bits,
      ones / 8,
      +(ones === 1),
      +(ones === 0),
      ...bits.slice(1).map((v, i) => v ^ bits[i]),
      ...bits.slice(1).map((v, i) => v * bits[i]),
    ];
  }
  function train(data, epochs = 32) {
    if (
      data.masks.length !== 256 ||
      data.labels.length !== 8 ||
      !data.masks.every((x) => Number.isInteger(x) && x >= 0 && x <= 255)
    )
      throw Error("Invalid simulation records");
    const table = data.masks.map((mask, x) => ({
      x,
      f: features(x),
      mask,
      hits: mask.toString(2).split("1").length - 1,
    }));
    const test = table.filter((r) => (r.x * 73 + 19) % 256 < 64);
    const fit = table.filter((r) => !test.includes(r));
    const w = Array.from({ length: 8 }, () => features(0).map(() => 0));
    function probability(weights, f) {
      return 1 / (1 + Math.exp(-weights.reduce((s, v, i) => s + v * f[i], 0)));
    }
    for (let e = 0; e < epochs; e++)
      for (const r of fit)
        for (let j = 0; j < w.length; j++) {
          const d = (probability(w[j], r.f) - ((r.mask >> j) & 1)) * 0.04;
          for (let i = 0; i < r.f.length; i++) w[j][i] -= d * r.f[i];
        }
    const score = (r) => w.reduce((s, v) => s + probability(v, r.f), 0);
    const ranked = test
      .map((r) => ({ ...r, score: score(r) }))
      .sort((a, b) => b.score - a.score);
    return {
      weights: w,
      trained: fit.length,
      tested: test.length,
      ranking: ranked.map(({ f, ...r }) => r),
      baseline: test.reduce((s, v) => s + v.hits, 0) / test.length,
    };
  }
  function audit(p, t) {
    const at = (op, address) =>
      t.events.filter((e) => e.op === op && e.address === address);
    const start = at("W", 0x408).find((e) => e.value === 1),
      ready = at("R", 0x408).find(
        (e) => e.value === 1 && e.cycle > start?.cycle,
      );
    const notes = [];
    function add(text, event) {
      notes.push({
        text,
        cycle: event?.cycle,
        line: p.listing[(event?.pc ?? t.pc) / 4]?.line,
      });
    }
    if (t.trap)
      add(
        "CPU trap. Inspect the instruction and address alignment at the halted PC.",
      );
    if (!start) add("No accelerator start write of 1 at 0x408.");
    else {
      p.inputs.forEach((x, i) => {
        const writes = at("W", 0x500 + 4 * i).filter(
          (e) => e.cycle < start.cycle,
        );
        if (!writes.length)
          add("Missing input " + i + " before launch.", start);
        else if (writes.at(-1).value !== x)
          add(
            "Input " + i + " differs from the selected vector.",
            writes.at(-1),
          );
      });
      if (!ready)
        add(
          "No successful completion read after launch. Check the polling loop.",
          start,
        );
    }
    p.scores.forEach((v, i) => {
      const e = at("R", 0x700 + 4 * i)[0];
      if (!e) add("Missing score read " + i + ".", ready);
      else if (
        !start ||
        e.cycle < start.cycle ||
        !ready ||
        e.cycle < ready.cycle
      )
        add("Score " + i + " read before observed completion.", e);
      else if (e.value !== v)
        add(
          "Score " +
            i +
            " differs from the reference. Inspect the MAC and signed format.",
          e,
        );
      const stored = at("W", 0x200 + 4 * i).at(-1);
      if (!stored || stored.value !== v)
        add("RAM result " + i + " missing or incorrect.", stored || e);
    });
    const gpio = at("W", 0x404).at(-1);
    if (!gpio || gpio.value !== p.gpio)
      add("Final GPIO write missing or incorrect.", gpio);
    const wait = start && ready ? ready.cycle - start.cycle : null;
    return {
      notes,
      wait,
      launch: start?.cycle,
      ready: ready?.cycle,
      other: wait && t.cycles ? t.cycles - wait : null,
    };
  }
  return { compatible, valid, recipe, regressions, train, audit };
})();
if (typeof module !== "undefined") module.exports = Evidence;

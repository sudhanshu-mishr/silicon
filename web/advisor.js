const Advisor = (() => {
  const D = typeof module !== "undefined" ? require("./dense") : Dense;
  function pop(x) {
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }
  // Observe the products presented to each active multiplier, including zero padding.
  function observe(bits) {
    const mask = 2 ** (2 * bits) - 1;
    const banks = [1, 2, 4, 8].map((n) => ({
      prev: new Int32Array(n),
      changes: 0,
    }));
    const classes = [];
    return {
      banks,
      classes,
      result: (ref, q) => {
        classes.push([ref, q]);
        for (const b of banks) b.prev.fill(0);
      },
      layer(a, l) {
        for (let j = 0; j < l.n; j++) {
          for (let k = 0; k < Math.ceil(l.k / 8) * 8; k++) {
            const v = k < l.k ? a[k] * l.w[j * l.k + k] : 0;
            for (const b of banks) {
              const n = b.prev.length;
              if (k >= Math.ceil(l.k / n) * n) continue;
              const i = k % n;
              b.changes += pop((v ^ b.prev[i]) & mask);
              b.prev[i] = v;
            }
          }
        }
      },
    };
  }
  function scan(layers, samples) {
    const rows = [],
      skipped = [];
    for (const bits of [8, 12, 16]) {
      const plans = D.plans(layers, bits);
      for (let frac = 0; frac < bits; frac++) {
        const trace = observe(bits);
        let report;
        try {
          report = D.build(layers, bits, frac, plans[0], samples, trace).report;
        } catch (e) {
          if (!e.message.startsWith("Bias exceeds")) throw e;
          skipped.push({ bits, frac, reason: e.message });
          continue;
        }
        const {
          count,
          agreement,
          accuracy,
          floatAccuracy,
          rmse,
          parameterClips,
          inputClips,
          saturations,
          input,
          output,
        } = report;
        const changes = trace.classes.flatMap(([ref, q], i) =>
          ref === q ? [] : [{ row: i + 1, ref, q }],
        );
        for (const p of plans)
          for (const sync of [false, true]) {
            rows.push({
              ...p,
              bits,
              frac,
              sync,
              count,
              agreement,
              accuracy,
              floatAccuracy,
              rmse,
              parameterClips,
              inputClips,
              saturations,
              changes,
              input,
              output,
              activity: trace.banks[Math.log2(p.lanes)].changes / count,
              area: p.lanes * bits * bits,
            });
          }
      }
    }
    if (!rows.length) throw Error("No representable bias at any precision.");
    return { rows, skipped };
  }
  function rank(rows, c) {
    const { baud, mhz } = c;
    const wireUs = (120e6 * (rows[0].input + rows[0].output + 4)) / baud;
    const ordered = rows
      .map((r) => {
        const gaps = {};
        if (r.lanes > c.lanes) gaps.lanes = r.lanes - c.lanes;
        if (r.cycles > c.cycles) gaps.cycles = r.cycles - c.cycles;
        if (r.rom > c.rom) gaps.bytes = r.rom - c.rom;
        if (r.agreement < c.agree) gaps.agreement = c.agree - r.agreement;
        if (r.accuracy != null && r.accuracy < c.accuracy)
          gaps.accuracy = c.accuracy - r.accuracy;
        return {
          ...r,
          coreUs: r.cycles / mhz,
          gaps,
          violations: Object.keys(gaps).length,
        };
      })
      .filter(
        (r) =>
          (c.memory === "auto" || +c.memory === +r.sync) &&
          (c.pipeline === "auto" || +c.pipeline === +r.pipe),
      );
    ordered.sort(
      (a, b) =>
        a.violations - b.violations ||
        a[c.goal] - b[c.goal] ||
        a.area - b.area ||
        a.cycles - b.cycles ||
        a.rom - b.rom ||
        b.agreement - a.agreement ||
        (b.accuracy ?? 0) - (a.accuracy ?? 0) ||
        a.rmse - b.rmse ||
        a.activity - b.activity,
    );
    const valid = ordered.filter((x) => !x.violations);
    const frontier = valid.filter(
      (a) =>
        !valid.some((b) => {
          const d = [
            a.area - b.area,
            a.cycles - b.cycles,
            a.rom - b.rom,
            a.activity - b.activity,
            a.rmse - b.rmse,
            b.agreement - a.agreement,
            (b.accuracy ?? 0) - (a.accuracy ?? 0),
          ];
          return d.every((x) => x >= 0) && d.some((x) => x > 0);
        }),
    );
    const best = valid[0];
    const witness =
      best &&
      ordered
        .filter(
          (x) =>
            x.bits < best.bits ||
            (x.bits === best.bits && x.frac !== best.frac),
        )
        .filter((x) =>
          x.changes.some((y) => !best.changes.some((z) => z.row === y.row)),
        )
        .sort((a, b) => a.bits - b.bits || b.agreement - a.agreement)[0];
    const flip = witness?.changes.find(
      (y) => !best.changes.some((z) => z.row === y.row),
    );
    const repairs = {};
    if (!best)
      for (const x of ordered)
        if (x.violations === 1) {
          const [key] = Object.keys(x.gaps);
          if (!repairs[key] || repairs[key] > x.gaps[key])
            repairs[key] = x.gaps[key];
        }
    return { ordered, valid, frontier, best, witness, flip, repairs, wireUs };
  }
  return { scan, rank };
})();
if (typeof module !== "undefined") module.exports = Advisor;

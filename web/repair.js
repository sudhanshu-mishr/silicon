const Repair = (() => {
  const D = typeof module !== "undefined" ? require("./dense") : Dense;
  const A = typeof module !== "undefined" ? require("./advisor") : Advisor;
  const E =
    typeof module !== "undefined" ? require("./electronics") : Electronics;
  const key = (r) => [r.bits, r.frac, r.lanes, +r.pipe, +r.sync].join("-");
  function split(layers, data) {
    const samples = data.slice(
      0,
      Math.min(100, Math.floor(1000 / layers.at(-1).n)),
    );
    const n = samples.length < 5 ? 0 : Math.ceil(samples.length / 5);
    return {
      train: samples.slice(0, samples.length - n),
      test: samples.slice(samples.length - n),
    };
  }
  function worse(base, r) {
    return ["inputClips", "parameterClips", "saturations", "rmse"].filter(
      (k) => r[k] > base[k],
    );
  }
  function plan(rows, original, limits, votes = {}) {
    const { ordered, valid, repairs } = A.rank(rows, {
      ...limits,
      memory: "auto",
      pipeline: "auto",
      mhz: 12,
      baud: 115200,
    });
    const base = ordered.find((r) => key(r) === key(original));
    if (!base)
      throw Error(
        "Baseline bias overflow. Reduce fractional bits in Accelerator Studio.",
      );
    const seen = new Set(base.changes.map((x) => x.row));
    const eligible = valid.filter(
      (r) =>
        r.changes.every((x) => seen.has(x.row)) &&
        (!limits.guard || !worse(base, r).length),
    );
    // Saved preferences may break ties only after the objective and numeric gates.
    const prefer = (r) =>
      Number.isSafeInteger(votes[key(r)]) ? votes[key(r)] : 0;
    eligible.sort(
      (a, b) =>
        a[limits.goal] - b[limits.goal] ||
        b.agreement - a.agreement ||
        b.accuracy - a.accuracy ||
        b.rmse - a.rmse ||
        prefer(b) - prefer(a),
    );
    const choices = [base];
    for (const r of eligible) {
      if (choices.some((x) => key(x) === key(r))) continue;
      if (
        choices.length === 2 &&
        choices[1].bits === r.bits &&
        choices[1].lanes === r.lanes
      )
        continue;
      choices.push(r);
      if (choices.length === 3) break;
    }
    if (choices.length < 3) {
      const extra = eligible.find(
        (x) => !choices.some((y) => key(y) === key(x)),
      );
      if (extra) choices.push(extra);
    }
    const whatIf = [
      [
        "Half the lanes",
        (r) =>
          r.lanes === base.lanes / 2 &&
          r.bits === base.bits &&
          r.frac === base.frac,
      ],
      [
        "Narrower word",
        (r) =>
          r.lanes === base.lanes &&
          r.bits === base.bits - 4 &&
          r.frac === Math.min(base.frac, r.bits - 1),
      ],
      [
        "Toggle product stage",
        (r) =>
          r.pipe !== base.pipe &&
          r.lanes === base.lanes &&
          r.bits === base.bits &&
          r.frac === base.frac,
      ],
    ]
      .map(([name, match], i) => ({
        name,
        row: ordered.find(
          (r) =>
            match(r) &&
            r.sync === base.sync &&
            (i === 2 || r.pipe === base.pipe),
        ),
      }))
      .filter((x) => x.row);
    return { choices, eligible: eligible.length, repairs, whatIf };
  }
  function evaluate(layers, rows, r) {
    const classes = [];
    const p = D.build(layers, r.bits, r.frac, r, rows, {
      layer() {},
      result(ref, q) {
        classes.push({ ref, q });
      },
    });
    return { p, classes };
  }
  function gate(ref, trial, limits) {
    const { report: r } = trial.p;
    const regressions = [],
      fixed = [];
    trial.classes.forEach(({ ref: f, q }, i) => {
      const before = ref.classes[i].q;
      if (before === f && q !== f) regressions.push(i + 1);
      if (before !== f && q === f) fixed.push(i + 1);
    });
    const degraded = worse(ref.p.report, r);
    return {
      degraded,
      rmse: r.rmse,
      saturations: r.saturations,
      agreement: r.agreement,
      accuracy: r.accuracy,
      regressions,
      fixed,
      count: r.count,
      ok:
        (!limits.guard || !degraded.length) &&
        !regressions.length &&
        r.agreement >= limits.agree &&
        (r.accuracy == null || r.accuracy >= limits.accuracy),
    };
  }
  function select(trials, c) {
    return trials
      .filter(
        (t) =>
          t.check.ok &&
          t.sim.ok &&
          t.r.violations === 0 &&
          (!c.map ||
            (t.mapping &&
              !t.mapping.gaps.length &&
              t.mapping.use.lut <= c.lut)),
      )
      .sort(
        (a, b) =>
          (c.map && c.goal === "area"
            ? a.mapping.use.lut - b.mapping.use.lut
            : 0) ||
          a.r[c.goal] - b.r[c.goal] ||
          b.r.agreement - a.r.agreement ||
          a.r.rmse - b.r.rmse ||
          b.votes - a.votes,
      )[0];
  }
  function quotes(text, names) {
    const map = new Map();
    for (const row of text.trim().split(/\r?\n/)) {
      if (!row.trim()) continue;
      const fields = row.split(",").map((s) => s.trim());
      const [name, price, stock, days] = fields;
      if (
        !names.includes(name) ||
        fields.length !== 4 ||
        map.has(name) ||
        !/^\d+(\.\d{1,2})?$/.test(price) ||
        +price > 1e6 ||
        ![stock, days].every((s) => /^\d{1,7}$/.test(s))
      )
        throw Error(
          "Check quote name, INR price, integer stock and lead days. Use one row per part.",
        );
      map.set(name, { price: +price, stock: +stock, days: +days });
    }
    return map;
  }
  function catalog(c) {
    return [
      ...Object.keys(E.boards),
      ...E.parts(c).flatMap((p) => E.list(c, p.i).map((a) => a[0])),
    ];
  }
  function source(c, text, limits) {
    const prices = quotes(text, catalog(c)),
      lab = E.config(c);
    for (const [name, q] of prices) lab.prices[name] = q.price;
    const trial = {
      ...c,
      lab: { ...lab, alternatives: true, goal: "Low cost" },
    };
    const options = E.optimize(trial).filter(
      (r) => r.period === Math.min(lab.period, lab.deadline),
    );
    const results = options.map((r) => {
      const board = {
        ...trial,
        chip: r.chip,
        lab: { ...trial.lab, period: r.period, choices: r.choices },
      };
      const names = [r.chip, ...E.parts(board).map((x) => x.name)];
      const missing = names.filter((name) => !prices.has(name));
      const blocked = names.filter((name) => {
        const q = prices.get(name);
        return q ? q.stock < limits.qty || q.days > limits.days : limits.strict;
      });
      const total =
        Math.round((r.cost + limits.assembly) * limits.qty * 100) / 100;
      return {
        board,
        names,
        missing,
        blocked,
        total,
        area: r.area,
        power: r.power,
        ok: !blocked.length && total <= limits.budget && r.area <= limits.area,
      };
    });
    return results.sort(
      (a, b) =>
        Number(b.ok) - Number(a.ok) || a.total - b.total || a.power - b.power,
    );
  }
  function readings(text) {
    const lines = text.trim().split(/\r?\n/);
    if (!text.trim() || lines.length > 32)
      throw Error("Provide 1–32 sensor rows.");
    return lines.map((line) => {
      const fields = line.split(",").map((x) => x.trim());
      if (
        fields.length > 4 ||
        !/^\d+$/.test(fields[0]) ||
        +fields[0] > 65535 ||
        fields.slice(1).some((x) => x !== "" && !/^\d{1,8}$/.test(x)) ||
        +fields[1] > 1 ||
        +fields[2] > 255
      )
        throw Error(
          "Expected reading, optional 0/1 LED, class and cycle count.",
        );
      const [value, led, prediction, cycles] = fields.map((x) =>
        x === "" ? null : +x,
      );
      return { value, led, prediction, cycles };
    });
  }
  function twin(layers, r, trace, channel, offset, scale, features) {
    const inputs = trace.map(({ value }) => {
      const x = features ? features.slice() : Array(layers[0].k).fill(0);
      x[channel] = (value - offset) / scale;
      return { x };
    });
    const out = evaluate(layers, inputs, r);
    if (out.p.report.count !== trace.length)
      throw Error("Reduce rows to stay within 1,000 output checks.");
    return out;
  }
  return {
    plan,
    split,
    gate,
    select,
    evaluate,
    key,
    source,
    catalog,
    readings,
    twin,
  };
})();
if (typeof module !== "undefined") module.exports = Repair;

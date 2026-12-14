// A bounded compiler. No prompt fragments are interpolated into HDL or build scripts.
const Architect = (() => {
  const D = typeof module !== "undefined" ? require("./dense") : Dense;
  const F = typeof module !== "undefined" ? require("./fpga") : FPGA;
  const examples = [
    "Build a water filter alarm at 500 L, 12-bit on UP5K, within 10 cycles",
    "Build an 8-sample moving average, 12-bit, 2 lanes on HX8K",
    "Dot product with weights [1, -2, 3, 1], 16-bit, minimize area",
    "Accelerate my classifier on UP5K, 12-bit F6, within 100 cycles, minimize latency",
  ];
  function parse(text) {
    let s = text
      .toLowerCase()
      .trim()
      .replace(/(\d)(liters?|litres?|l|°c|%)(?=\s|[.,;]|$)/g, "$1 $2")
      .replace(/\b(?:reaches|reaching|trigger at|goes to)\b|>=|≥/g, " at ")
      .replace(/\b(?:int|signed)(8|12|16)\b/g, "$1-bit")
      .replace(/\b(?:maximum|max) latency (?:of )?/g, "within ")
      .replace(/\b(?:on|for) (?:an? )?ice40[- ]/g, "on ");
    if (!s || s.length > 600)
      throw Error("Enter a design brief up to 600 characters.");
    function take(re) {
      const hits = [...s.matchAll(re)];
      if (hits.length > 1)
        throw Error("Multiple values for " + hits[0][0] + ". Specify one.");
      s = s.replace(re, " ");
      return hits[0]?.[1];
    }
    if (
      /-\d/.test(s.replace(/\[[^\]]*\]/g, "")) ||
      /\b0[ -]*(lanes?|multipliers?)\b/.test(s)
    )
      throw Error("Use positive limits.");
    const kind = take(
      /\b(moving average|window average|dot product|classifier|alarm)\b/g,
    );
    if (!kind)
      throw Error(
        "Choose an alarm, moving average, dot product or classifier.",
      );
    const target = take(/\b(up5k|hx8k)\b/g) || "up5k";
    const bits = Number(take(/\b(\d+)[ -]*bits?\b/g) ?? 12);
    const frac = Number(
      take(/\bf(\d+)\b/g) ?? (kind === "classifier" ? Math.floor(bits / 2) : 0),
    );
    const lanes = Number(take(/\b(\d+)[ -]*(?:lanes?|multipliers?)\b/g) ?? 0);
    const cycles = Number(
      take(/\b(?:within\s+|max\s+|at most\s+)?(\d+)\s*cycles?\b/g) ?? 1000000,
    );
    const us = Number(
      take(
        /\b(?:within\s+|max\s+|at most\s+)?(\d+(?:\.\d+)?)\s*(?:us|µs|μs|microseconds?)\b/g,
      ) ?? 1000000,
    );
    const deadline = Math.min(cycles, Math.floor(us * 12));
    const goal = take(/\b(area|latency|speed|storage)\b/g) || "latency";
    const pipe = take(/\b(registered|direct|pipelined)\b/g);
    const sync = take(/\b(prefetch|async)\b/g) === "prefetch";
    if (
      ![8, 12, 16].includes(bits) ||
      frac >= bits ||
      ![0, 1, 2, 4, 8].includes(lanes) ||
      deadline < 1 ||
      cycles > 1000000 ||
      us > 1000000
    )
      throw Error(
        "Use 8/12/16 bits, F below the width, 1/2/4/8 lanes and a positive deadline up to 1M cycles.",
      );
    let weights, threshold, unit, n;
    if (kind === "alarm") {
      threshold = Number(take(/\b(?:at least|at|threshold)\s*(\d+)\b/g));
      unit =
        take(/(?:^|\s)(litres?|liters?|l|°c|c|%)\s*(?=,|\.| |$)/g) || "counts";
      if (
        !Number.isInteger(threshold) ||
        threshold < 1 ||
        threshold >= 2 ** (bits - 1) ||
        frac
      )
        throw Error(
          "Use an integer alarm threshold from 1 to " +
            (2 ** (bits - 1) - 1) +
            " and F0.",
        );
    } else if (kind === "dot product") {
      const list = take(/\[([^\]]+)\]/g);
      if (
        !list ||
        !list.split(",").every((x) => /^\s*-?\d+(?:\.\d+)?\s*$/.test(x))
      )
        throw Error("Provide fixed weights such as [1, -2, 3].");
      weights = list.split(",").map(Number);
      n = weights.length;
      if (
        n > 64 ||
        weights.some(
          (x) =>
            !Number.isInteger(x * 2 ** frac) ||
            x * 2 ** frac < -(2 ** (bits - 1)) ||
            x * 2 ** frac >= 2 ** (bits - 1),
        )
      )
        throw Error(
          "Use up to 64 weights exactly representable at this precision. Adjust F for decimals.",
        );
    } else if (kind !== "classifier") {
      n = Number(take(/\b(\d+)[ -]*(?:samples?|taps?)\b/g));
      if (![2, 4, 8, 16, 32, 64].includes(n) || frac)
        throw Error(
          "Choose 2, 4, 8, 16, 32 or 64 samples and integer inputs (F0).",
        );
    }
    const rest = s
      .replace(
        /\b(build|create|generate|design|make|a|an|the|for|on|at|my|with|and|using|use|of|in|minimize|optimise|optimize|low|fast|accelerate|accelerator|fpga|uart|axi4-lite|signed|weights|coefficients|dense|sensor|filter|water|purifier|temperature|flow|service|hardware|please|me|when|it|level|volume)\b/g,
        " ",
      )
      .replace(/[\s,.;]+/g, " ")
      .trim();
    if (rest)
      throw Error(
        "Unrecognized requirement: " +
          rest +
          ". Try a template. Only supported constraints can be compiled.",
      );
    return {
      kind,
      target,
      bits,
      frac,
      lanes,
      deadline,
      goal,
      pipe,
      sync,
      weights,
      threshold,
      unit,
      n,
    };
  }
  function compile(prompt, model, samples = []) {
    const spec = parse(prompt),
      { bits, frac, kind, threshold, n } = spec;
    let layers,
      description,
      rows = [],
      expected = [];
    const hi = 2 ** (bits - 1) - 1,
      lo = -hi - 1;
    if (kind === "classifier") {
      layers = D.network(model);
      rows = samples;
      description = "Dense classifier · " + model.name;
    } else {
      const alarm = kind === "alarm",
        avg = kind.includes("average");
      const k = alarm ? 1 : n;

      const weights = alarm ? [0, 1] : avg ? Array(n).fill(1) : spec.weights;
      layers = [
        {
          k,
          n: alarm ? 2 : 1,
          weights,
          bias: alarm ? [0, 1 - threshold] : [0],
          relu: false,
          outputShift: avg ? Math.log2(n) : 0,
          scalar: !alarm,
        },
      ];
      description = alarm
        ? "Class 1 when input ≥ " + threshold + " " + spec.unit
        : avg
          ? "Floor of the mean of " + n + " supplied samples"
          : "Signed dot product · " + n + " constant weights";
      const scale = 2 ** frac;
      const vectors = alarm
        ? [
            lo,
            0,
            threshold - 1,
            threshold,
            Math.min(hi, threshold + 1),
            hi,
          ].map((x) => [x])
        : [
            Array(k).fill(0),
            Array(k).fill(hi),
            Array(k).fill(lo),
            ...Array.from({ length: 9 }, (_, i) =>
              Array.from(
                { length: k },
                (_, j) => ((i * 17 + j * 11) % 27) - 13,
              ),
            ),
          ];
      rows = vectors.map((v) => {
        const value = alarm
          ? Number(v[0] >= threshold)
          : Math.min(
              hi,
              Math.max(
                lo,
                Math.floor(
                  v.reduce((s, x, i) => s + x * weights[i], 0) / (avg ? n : 1),
                ),
              ),
            );
        expected.push(value);
        return { x: v.map((x) => x / scale), label: alarm ? value : 0 };
      });
    }
    const f = frac;
    const plans = D.plans(layers, bits)
      .filter(
        (p) =>
          (!spec.pipe || p.pipe === (spec.pipe !== "direct")) &&
          (!spec.lanes || p.lanes === spec.lanes),
      )
      .map((p) => ({ ...p, sync: spec.sync }));
    const metric = (p) =>
      spec.goal === "area"
        ? p.lanes
        : spec.goal === "storage"
          ? p.rom
          : p.cycles;
    plans.sort(
      (a, b) =>
        metric(a) - metric(b) || a.cycles - b.cycles || a.lanes - b.lanes,
    );
    const eligible = plans.filter((p) => p.cycles <= spec.deadline);
    if (!eligible.length)
      throw Error(
        "Deadline infeasible. Fastest allowed schedule needs " +
          Math.min(...plans.map((p) => p.cycles)) +
          " cycles.",
      );
    function build(plan) {
      const core = D.build(layers, bits, f, plan, rows);
      if (kind !== "classifier") {
        const scores = core.files[
          kind === "alarm" ? "classes.hex" : "expected.hex"
        ]
          .trim()
          .split("\n")
          .map((x) => parseInt(x, 16));
        if (expected.some((v, i) => scores[i] !== (v < 0 ? v + 2 ** bits : v)))
          throw Error(
            "Independent arithmetic reference disagrees. Project withheld.",
          );
      }
      return { core, board: F.design(core, spec.target, 12, 115200) };
    }
    return {
      spec,
      description,
      layers,
      rows,
      plans,
      eligible,
      build,
      f,
      expected,
    };
  }
  function budget(qty, kit, assembly, setup) {
    if (
      !Number.isInteger(qty) ||
      qty < 1 ||
      qty > 1e5 ||
      ![kit, assembly, setup].every(
        (x) => Number.isFinite(x) && x >= 0 && x <= 1e7,
      )
    )
      throw Error("Invalid cost inputs.");
    const total = Math.round(((kit + assembly) * qty + setup) * 100) / 100;
    return {
      qty,
      kit,
      assembly,
      setup,
      total,
      perUnit: total / qty,
      currency: "INR",
    };
  }
  return { parse, compile, examples, budget };
})();
if (typeof module !== "undefined") module.exports = Architect;

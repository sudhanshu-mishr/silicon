const Engineer40 = (() => {
  const R = typeof module === "undefined" ? PCBRoute : require("./pcb-route");
  const samples = [
    "Scale a 5 V sensor signal to 3.3 V for an ADC, 4 layers, 42 x 30 mm",
    "Remove high frequency noise with a 1 kHz low pass filter at 3.3 V",
    "Block DC with a 120 Hz high pass at 5 V",
    "Low power water purifier alarm after 500 L with ESP32, LED and buzzer",
  ];
  const parts = {
    R: {
      name: "Vishay MRS25",
      url: "https://www.vishay.com/docs/28724/mrs16m25.pdf",
      pitch: 12,
      limit: "0.6 W at 70 °C · 1% · axial",
    },
    C: {
      name: "WIMA MKS 2",
      url: "https://wima.de/wp-content/uploads/media/e_WIMA_MKS_2.pdf",
      pitch: 5,
      limit: "Select 63 VDC · 5% · radial",
    },
    J: {
      name: "Samtec TSW-102-07-G-S",
      url: "https://suddendocs.samtec.com/prints/tsw-xxx-xx-x-x-xx-xxx-footprint.pdf",
      pitch: 2.54,
      limit: "1 × 2 · PTH · 1.02 mm drill",
    },
  };
  const num = (s, re) => Number(s.match(re)?.[1]);
  function parse(text, previous) {
    const s = text
      .toLowerCase()
      .replace(/(\d)\s*kilohertz/g, "$1 khz")
      .replace(/(\d)\s*hertz/g, "$1 hz")
      .replace(/(\d)\s*microamps?/g, "$1 ua")
      .replace(/\btwo[ -]layer/g, "2 layer")
      .replace(/\bfour[ -]layer/g, "4 layer")
      .replace(
        /\b(ghatao|kam karo|step down signal|reduce voltage|potential divider)\b/g,
        "divider",
      )
      .replace(
        /\b(AC coupling|ac coupled|cut bass|dc blocking|reject low frequencies)\b/gi,
        "highpass",
      )
      .replace(
        /\b(suppress noise|filter out noise|clean up|remove noise|reduce noise|reject high frequencies|noise hatao)\b/g,
        "lowpass",
      )
      .replace(/(\d)\s*volts?\b/g, "$1v")
      .replace(
        /low[- ]?pass|lpf|smooth(?:ing)?|remove high frequency|noise filter|low cut-off/gi,
        "lowpass",
      )
      .replace(/high[- ]?pass|hpf|block dc|remove dc/gi, "highpass");
    const volts = Array.from(
      s.matchAll(/(\d+(?:\.\d+)?)\s*v(?:dc)?\b/g),
      (m) => +m[1],
    );
    if (
      /mains|medical|power supply|charger|battery pack|motor|relay|inverter|regulator|buck|boost|power converter|transformer|230v|high voltage|lithium|pump|pacemaker|gas leak|fire alarm/.test(
        s,
      ) ||
      volts.some((x) => x > 12 || x < 0.5)
    )
      throw Error(
        "Use a 0.5–12 V signal circuit. Power conversion and hazardous applications are outside this tool.",
      );
    if (/\d,\d|\d\s*(?:mv|kv|vac|vpp)\b/.test(s))
      throw Error("Use decimal volts and no thousands separators.");
    if (previous) {
      const next = { ...previous },
        changed = [];
      const apply = (key, value) => {
        next[key] = +value;
        changed.push(key);
      };
      let rest = s
        .replace(
          /(input|output|ceiling|vin|vout)\s*(?:voltage)?\s*(?:is|to|of|=|:)?\s*(\d+(?:\.\d+)?)\s*v\b/g,
          (_, name, v) => {
            if (
              name !== "input" &&
              name !== "vin" &&
              previous.kind !== "divider"
            )
              throw Error("Use cutoff in Hz for this filter.");
            apply(["input", "vin"].includes(name) ? "input" : "target", v);
            return " ";
          },
        )
        .replace(/(\d+(?:\.\d+)?)\s*([km]?)hz\b/g, (_, n, u) => {
          if (previous.kind === "divider")
            throw Error("Select a filter for a frequency target.");
          apply("target", n * { "": 1, k: 1000, m: 1000000 }[u]);
          return " ";
        })
        .replace(/(\d+)\s*(?:mm)?\s*[x×*]\s*(\d+)\s*mm/g, (_, a, b) => {
          apply("width", a);
          apply("height", b);
          return " ";
        })
        .replace(/(\d+)[ -]*layers?\b/g, (_, n) => {
          apply("layers", n);
          return " ";
        })
        .replace(/(\d+(?:\.\d+)?)\s*(?:ua|µa|μa)\b/g, (_, n) => {
          if (previous.kind !== "divider")
            throw Error("Current limit is for dividers only.");
          apply("limit", n);
          return " ";
        })
        .replace(
          /\b(make|keep|it|use|same|but|set|change|board|the|limit|and|a|to|please|cutoff|at|of|with|on|now|current|size|instead|only|ka|kar|do)\b|[,.!]/g,
          "",
        )
        .trim();
      if (rest || !changed.length || new Set(changed).size !== changed.length)
        throw Error(
          "Specify a change like “input 5 V”, “4 layers”, “40 × 32 mm” or “cutoff 200 Hz”.",
        );
      return next;
    }
    const analog =
      /divider|divide|scale|attenuat|level shift|adc|voltage drop|v\s*(?:to|→|->|se)\s*\d/.test(
        s,
      );
    const kinds = [
      s.includes("lowpass") && "low",
      s.includes("highpass") && "high",
      analog && !/lowpass|highpass/.test(s) && "divider",
    ].filter(Boolean);
    if (!kinds.length) {
      if (
        /filter|temperature|soil|moisture|water|paani|pani|tank|purifier|alarm|mitti|therm|plant|irrigat|heat|garden|temp|cartridge|\bro\b|flow|garmi|garam/.test(
          s,
        ) &&
        !/\bhz\b|\d\s*[km]?hz/.test(s)
      )
        return { kind: "alarm" };
      throw Error(
        "What should the board do? Choose a signal divider, low-pass, high-pass or sensor alarm. Other circuit families are unsupported.",
      );
    }
    if (
      kinds.length !== 1 ||
      /band.pass|amplif|audio speaker|usb|i2c|uart|bidirectional|digital level|oled|led\b|buzzer|purifier|moisture|stm32|wifi|bluetooth|multi.channel|second.order|active filter|negative rail|-\d+\s*v/.test(
        s,
      ) ||
      volts.length > 2
    )
      throw Error(
        "Specify one passive signal stage. Active electronics, digital translation and extra peripherals need separate design.",
      );
    if (
      kinds[0] === "divider" &&
      /\d+(?:\.\d+)?\s*v\s*(?:output|out|from)|(?:output|vout|ceiling)\s*(?:of|is|=|:)?\s*\d+(?:\.\d+)?\s*v/.test(
        s,
      ) &&
      !/(?:input|vin|from)\s*(?:of|is|=|:)?\s*\d+(?:\.\d+)?\s*v.*(?:output|vout|ceiling)|\d+(?:\.\d+)?\s*v.*\d+(?:\.\d+)?\s*v\s*(?:output|out)/.test(
        s,
      )
    ) {
      if (volts.length === 2) volts.reverse();
      else if (volts.length === 1) volts.unshift(null);
    }
    if ((s.match(/\d+\s*[km]?hz\b/g) || []).length > 1)
      throw Error("Specify one cutoff frequency.");
    const kind = kinds[0],
      f = s.match(/(\d+(?:\.\d+)?)\s*([km]?)hz\b/);
    const cutoff = f ? Number(f[1]) * { k: 1000, m: 1e6, "": 1 }[f[2]] : null;
    const size = s.match(
      /(\d+(?:\.\d+)?)\s*(?:mm)?\s*[x×*]\s*(\d+(?:\.\d+)?)\s*mm/,
    );
    const layers = num(s, /(\d+)[ -]*(?:layers?|copper layers?)\b/);
    const limit = num(s, /(\d+(?:\.\d+)?)\s*(?:ua|µa|μa)\b/);
    if (
      (kind === "divider" && cutoff !== null) ||
      (kind !== "divider" && volts.length > 1)
    )
      throw Error(
        "Combining attenuation and a frequency target requires a different topology. Choose one goal.",
      );
    if (
      /(?:₹|inr|budget|ma\b|watts?|ohms?|[µu]f\b|nf\b|db\b|tolerance|impedance|load\s*\d)/.test(
        s,
      ) ||
      (!size && /\d\s*mm/.test(s))
    )
      throw Error(
        "Unsupported constraint. Use signal voltages, cutoff, layers and width × height in mm. Dividers also accept a µA current limit.",
      );
    if (!Number.isNaN(limit) && kind !== "divider")
      throw Error("The current constraint is available for dividers only.");
    return {
      kind,
      input: volts[0] ?? null,
      target: kind === "divider" ? (volts[1] ?? null) : cutoff,
      width: size ? +size[1] : 42,
      height: size ? +size[2] : 32,
      layers: Number.isNaN(layers) ? 2 : layers,
      limit: Number.isNaN(limit)
        ? /low power|battery/.test(s)
          ? 50
          : 500
        : limit,
    };
  }
  const series = [
    10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56,
    62, 68, 75, 82, 91,
  ].flatMap((x) => [10, 100, 1000, 10000].map((m) => x * m));
  function design(spec) {
    const { kind, input, target, width, height, layers, limit } = spec,
      div = kind === "divider";
    if (
      !["divider", "low", "high"].includes(kind) ||
      !Number.isFinite(input) ||
      input < 0.5 ||
      input > 12
    )
      throw Error("Enter the maximum input in volts, from 0.5 to 12.");
    if (
      !Number.isFinite(target) ||
      target <= 0 ||
      (div ? target >= input : target < 2 || target > 100000)
    )
      throw Error(
        div
          ? "Set the output ceiling below the input. This is an unloaded divider, not a supply."
          : "Set a cutoff between 2 Hz and 100 kHz.",
      );
    if (div && (!Number.isFinite(limit) || limit < 1 || limit > 2000))
      throw Error("Set the current budget from 1 to 2000 µA.");
    const candidates = [];
    let rejected = 0,
      nominal;
    for (const r of series)
      for (const b of div ? series : [1e-8, 2.2e-8, 4.7e-8, 1e-7]) {
        const result = div ? (input * b) / (r + b) : 1 / (2 * Math.PI * r * b);
        const low = div
          ? (input * b * 0.99) / (r * 1.01 + b * 0.99)
          : result / (1.01 * 1.05);
        const high = div
          ? (input * b * 1.01) / (r * 0.99 + b * 1.01)
          : result / (0.99 * 0.95);
        const current = input / (div ? r + b : r) / 0.99;
        const difference = Math.abs(result - target);
        if (
          !nominal ||
          difference < nominal.difference ||
          (difference === nominal.difference && current < nominal.current)
        )
          nominal = { r, b, high, current, result, difference };
        if (
          (div && (high > target || current * 1e6 > limit)) ||
          (!div && current > 0.02)
        ) {
          rejected++;
          continue;
        }
        const error = Math.abs(result - target) / target;
        candidates.push({
          r,
          b,
          result,
          low,
          high,
          current,
          error,
          score:
            error +
            (div
              ? 0.001 * Math.log10(r + b)
              : 0.0005 * Math.abs(Math.log10(r / 10000))),
        });
      }
    candidates.sort((a, b) => a.score - b.score);
    const pick = candidates[0];
    if (!pick || pick.error > 0.1)
      throw Error(
        "No suitable stock-value pair within 10% of target. Review the limit or change the target.",
      );
    const { r, b } = pick;
    const comp = (ref, value, a, b) => ({ ref, value, nets: [a, b] });
    const list = [
      comp("J1", "Input", "IN", "GND"),
      comp("J2", "Output", "OUT", "GND"),
      comp(kind === "high" ? "C1" : "R1", kind === "high" ? b : r, "IN", "OUT"),
      comp(
        div ? "R2" : kind === "high" ? "R1" : "C1",
        kind === "low" ? b : div ? b : r,
        "OUT",
        "GND",
      ),
    ];
    const layout = R.solve(list, width, height, layers);
    const loads = list
      .filter((x) => x.ref[0] === "R")
      .map((x) => {
        const watts = pick.current ** 2 * x.value * 1.01;
        return { ref: x.ref, watts, temp: 25 + watts * 150 };
      });
    const drop =
      (pick.current * 0.0175 * layout.length) / 1000 / (0.35 * 0.035);
    return {
      spec,
      list,
      pick,
      layouts: layout,
      loads,
      drop,
      rejected,
      correction:
        (div && (nominal.high > target || nominal.current * 1e6 > limit)) ||
        (!div && nominal.current > 0.02)
          ? nominal
          : null,
      options: candidates.length,
      alternatives: candidates.slice(1, 4),
    };
  }
  function deck(d) {
    const { spec: s, list, pick } = d;
    const f = s.kind === "divider" ? 1000 : pick.result;
    return `* Silicon AI passive signal stage
Vin IN 0 DC ${s.input} AC 1
${list
  .slice(2)
  .map(
    (x) =>
      x.ref +
      " " +
      x.nets.map((n) => (n === "GND" ? "0" : n)).join(" ") +
      " " +
      x.value,
  )
  .join("\n")}
.control
op
wrdata /dc.dat v(out)
ac dec 20 ${f / 100} ${f * 100}
wrdata /ac.dat vm(out)
quit
.endc
.end
`;
  }
  async function runDeck(create, netlist) {
    const m = await create({
      noInitialRun: true,
      print: () => {},
      printErr: () => {},
    });
    m.FS.writeFile(
      "/proc/meminfo",
      "MemTotal:        1048576 kB\nMemFree:         512000 kB\nMemAvailable:    512000 kB\n",
    );
    m.FS.writeFile("/stage.cir", netlist);
    const argv = ["ngspice", "-b", "/stage.cir"],
      ptr = m.stackAlloc(16);
    argv.forEach((s, i) => (m.HEAP32[ptr / 4 + i] = m.stringToUTF8OnStack(s)));
    m.HEAP32[ptr / 4 + 3] = 0;
    try {
      const exit = m._main(3, ptr);
      if (exit) throw Error("ngspice failed");
    } catch (e) {
      if (e.status !== 0) throw e;
    }
    function data(f) {
      return m.FS.readFile(f, { encoding: "utf8" })
        .trim()
        .split("\n")
        .map((l) => l.trim().split(/\s+/).map(Number));
    }
    return data;
  }
  async function simulate(create, d) {
    const data = await runDeck(create, deck(d));
    const dc = data("/dc.dat")[0].at(-1),
      ac = data("/ac.dat");
    return { dc, ac, netlist: deck(d), pass: matches(d, { dc, ac }) };
  }
  function matches(d, { dc, ac }) {
    if (!Array.isArray(ac) || ac.length !== 81) return false;
    const div = d.spec.kind === "divider";
    const expected =
      d.spec.kind === "divider"
        ? d.pick.result
        : d.spec.kind === "high"
          ? 0
          : d.spec.input;
    return (
      Math.abs(dc - expected) < 1e-5 &&
      ac.every(([f, gain], i) => {
        const ratio = 10 ** (i / 20 - 2);
        const target = div
          ? d.pick.result / d.spec.input
          : (d.spec.kind === "high" ? ratio : 1) / Math.hypot(1, ratio);
        return (
          Math.abs(f / ((div ? 1000 : d.pick.result) * ratio) - 1) < 1e-5 &&
          Math.abs(gain - target) < 1e-5
        );
      })
    );
  }
  return { parse, design, parts, samples, deck, simulate, runDeck, matches };
})();
if (typeof module !== "undefined") module.exports = Engineer40;

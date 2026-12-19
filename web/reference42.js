const Reference42 = (() => {
  const node = typeof module !== "undefined",
    packs = node ? require("./packs42") : Packs42,
    model = node ? require("./language42") : Language42;
  const profiles = {
    rp: {
      name: "RP2040",
      base: "/GPIO",
      chip: "U3",
      power: "J1.2",
      ground: "J1.1",
      pins: { i2c: [4, 5], uart: [0, 1], spi: [2, 3, 0, 1], gpio: [4] },
    },
    esp: {
      name: "ESP32-C3FH4",
      base: "IO",
      chip: "U1",
      power: "J2.8",
      ground: "J3.7",
      pins: { i2c: [4, 5], uart: [0, 1], spi: [4, 5, 0, 1], gpio: [4] },
    },
  };
  const roles = {
    i2c: ["SDA", "SCL"],
    uart: ["TX", "RX"],
    spi: ["SCK", "MOSI", "MISO", "CS"],
    gpio: ["INPUT"],
  };
  const cache = {};
  function source(key) {
    if (!Object.hasOwn(profiles, key)) throw Error("Choose a supported chip.");
    if (!cache[key]) {
      let raw = node
        ? require("node:zlib").gunzipSync(Buffer.from(packs[key], "base64"))
        : fflate.gunzipSync(
            Uint8Array.from(atob(packs[key]), (c) => c.charCodeAt(0)),
          );
      cache[key] = JSON.parse(new TextDecoder().decode(raw));
    }
    return cache[key];
  }
  const docs = Object.entries(model.counts).map(([topic, counts]) => ({
    topic,
    counts,
    total: Object.values(counts).reduce((a, b) => a + b, 0),
  }));
  const vocabulary = new Set(docs.flatMap((d) => Object.keys(d.counts)));
  function interpret(text) {
    const q = text.toLowerCase().replaceAll("i²c", "i2c");
    const words = [...new Set(q.match(/[a-z][a-z0-9]{1,23}/g) || [])].filter(
      (w) => vocabulary.has(w),
    );
    const explicit = Object.keys(roles).filter((t) =>
      new RegExp("\\b" + t + "\\b").test(q),
    );
    const ranked = docs
      .map(({ topic, counts, total }) => ({
        topic,
        score: words.reduce(
          (a, w) =>
            a +
            Math.log(
              ((Object.hasOwn(counts, w) ? counts[w] : 0) + 1) /
                (total + vocabulary.size),
            ),
          0,
        ),
      }))
      .sort((a, b) => b.score - a.score);
    const chosen =
      explicit.length === 1
        ? explicit[0]
        : explicit.length > 1 ||
            !words.length ||
            ranked[0].score - ranked[1].score < 1
          ? null
          : ranked[0].topic;
    const last = words.at(-1);
    return {
      chosen,
      words,
      next: Object.hasOwn(model.next, last)
        ? model.next[last].map(([w]) => w)
        : [],
      ranked,
    };
  }
  // A bounded reader for KiCad S-expressions. Keep the original source on export.
  function parse(text, kind) {
    if (text.length > 8e6) throw Error("KiCad file exceeds 8 MB.");
    const stack = [[]],
      tokens = /\s+|[()]|"(?:\\.|[^"\\])*"|[^()\s"]+/gy;
    let m,
      i = 0,
      n = 0;
    while (i < text.length) {
      m = tokens.exec(text);
      if (!m || ++n > 1500000 || stack.length > 96)
        throw Error("Malformed or oversized KiCad document.");
      i = tokens.lastIndex;
      const t = m[0];
      if (t === "(") {
        const a = [];
        stack.at(-1).push(a);
        stack.push(a);
      } else if (t === ")") {
        if (stack.length < 2) throw Error("Unexpected closing parenthesis.");
        stack.pop();
      } else if (!/^\s/.test(t))
        stack
          .at(-1)
          .push(t[0] === '"' ? t.slice(1, -1).replace(/\\(["\\])/g, "$1") : t);
    }
    if (
      stack.length !== 1 ||
      stack[0].length !== 1 ||
      stack[0][0]?.[0] !== kind
    )
      throw Error("Expected " + kind);
    return stack[0][0];
  }
  const many = (a, k) => a.filter((t) => Array.isArray(t) && t[0] === k),
    one = (a, k) => many(a, k)[0] || [];
  const prop = (a, k) =>
    many(a, "property").find((t) => t[1] === k)?.[2] ??
    many(a, "fp_text").find((t) => t[1] === k.toLowerCase())?.[2];
  function readBoard(pcb) {
    const board = parse(pcb, "kicad_pcb"),
      nets = new Map(many(board, "net").map((t) => [t[1], t[2] ?? t[1]]));
    const graph = new Map(),
      parts = new Map(),
      traces = [],
      issues = [];
    const net = (a) => {
      const t = one(a, "net");
      return t[2] ?? nets.get(t[1]) ?? t[1];
    };
    for (const f of many(board, "footprint")) {
      const ref = prop(f, "Reference"),
        value = prop(f, "Value"),
        at = one(f, "at").slice(1).map(Number);
      if (!ref || parts.has(ref))
        issues.push("Duplicate or unnamed footprint " + ref);
      parts.set(ref, { value, at, footprint: f[1] });
      for (const p of many(f, "pad")) {
        if (!p[1]) continue;
        const id = ref + "." + p[1],
          v = net(p);
        if (graph.has(id) && graph.get(id) !== v)
          issues.push(id + " has conflicting copper nets");
        graph.set(id, v);
      }
    }
    for (const t of many(board, "segment"))
      traces.push({
        a: one(t, "start").slice(1).map(Number),
        b: one(t, "end").slice(1).map(Number),
        net: net(t),
        layer: one(t, "layer")[1],
      });
    return { graph, parts, traces, issues };
  }
  function plan(key, topic) {
    const p = profiles[key],
      src = source(key);
    if (!Object.hasOwn(roles, topic)) throw Error("Select one interface.");
    return roles[topic].map((role, i) => {
      const gpio = p.pins[topic][i],
        original = p.base + gpio,
        links = src.graph[original];
      return {
        gpio,
        role,
        original,
        label: original + "_" + role,
        chip: links.find((l) => l.startsWith(p.chip + ".")),
        header: links.find((l) => l.startsWith("J")),
      };
    });
  }
  function generate(key, topic) {
    const src = source(key),
      bindings = plan(key, topic);
    let pcb = src.files[src.name + ".kicad_pcb"],
      sch = src.files[src.name + ".kicad_sch"];
    for (const b of bindings) {
      pcb = pcb.replaceAll('"' + b.original + '"', '"' + b.label + '"');
      const from = b.original.replace("/", ""),
        to = b.label.replace("/", "");
      for (const tag of ["label", "global_label"])
        sch = sch.replaceAll(
          "(" + tag + ' "' + from + '"',
          "(" + tag + ' "' + to + '"',
        );
    }
    return { key, topic, bindings, pcb, sch };
  }
  function inspect(d) {
    const src = source(d.key),
      p = profiles[d.key],
      b = readBoard(d.pcb),
      sheet = parse(d.sch, "kicad_sch"),
      issues = [...b.issues],
      changes = [];
    const symbols = new Map();
    for (const f of many(sheet, "symbol")) {
      const ref = prop(f, "Reference");
      if (!ref || ref.startsWith("#")) continue;
      symbols.set(ref, prop(f, "Value"));
    }
    const original = readBoard(src.files[src.name + ".kicad_pcb"]);
    const remap = new Map(d.bindings.map((x) => [x.original, x.label]));
    for (const [id, n] of original.graph) {
      const want = remap.get(n) ?? n;
      if (b.graph.get(id) !== want || !b.graph.has(id))
        issues.push(
          id +
            " expected " +
            (want || "unused") +
            " · found " +
            (b.graph.get(id) || "missing"),
        );
    }
    for (const [ref, part] of original.parts) {
      const current = b.parts.get(ref);
      if (!current) {
        issues.push("Missing " + ref);
        continue;
      }
      if (current.value !== part.value)
        issues.push(
          ref +
            " changed from " +
            part.value +
            " to " +
            current.value +
            " · requalify before reuse",
        );
      if (current.footprint !== part.footprint)
        issues.push(ref + " footprint changed");
      if (current.at.join() != part.at.join())
        changes.push(ref + " moved or rotated");
      if (symbols.has(ref) && symbols.get(ref) !== current.value)
        issues.push(ref + " schematic and board values differ");
      if (!symbols.has(ref) && !ref.startsWith("H"))
        issues.push("Schematic missing " + ref);
    }
    for (const [ref] of b.parts)
      if (!original.parts.has(ref))
        issues.push("New footprint " + ref + " outside reference");
    for (const ref of symbols.keys())
      if (!b.parts.has(ref))
        issues.push("Symbol " + ref + " without footprint");
    const labels = ["label", "global_label"].flatMap((tag) =>
      many(sheet, tag).map((t) => t[1]),
    );
    for (const binding of d.bindings) {
      if (
        labels.filter((l) => l === binding.label.replace("/", "")).length !== 2
      )
        issues.push("Check schematic labels for " + binding.role);
      for (const id of [binding.chip, binding.header])
        if (b.graph.get(id) !== binding.label)
          issues.push("Disconnected " + binding.role + " at " + id);
    }
    if (b.graph.get(p.power) !== "+3V3" || b.graph.get(p.ground) !== "GND")
      issues.push("Check header supply and ground");
    if (b.traces.length !== original.traces.length)
      changes.push(
        "Segment count changed by " +
          (b.traces.length - original.traces.length),
      );
    if (d.imported)
      changes.push(
        "External revision · repeat KiCad ERC, DRC and schematic parity before reuse",
      );
    return {
      ...b,
      issues,
      changes,
      baseline: src.files["baseline.drc"],
      blocked: d.key === "esp" || d.imported || issues.length > 0,
    };
  }
  function firmware(d) {
    const pins = d.bindings.map((x) => x.gpio),
      [a, b, c, e] = pins;
    return (
      "# MicroPython bench check only. Confirm 3.3 V wiring first.\nfrom machine import Pin, SoftI2C, SoftSPI, UART\n" +
      {
        i2c: `# External pull-ups required\nbus = SoftI2C(sda=Pin(${a}), scl=Pin(${b}), freq=100000)\nprint(bus.scan())`,
        uart: `port = UART(${d.key === "esp" ? 1 : 0}, baudrate=115200, tx=Pin(${a}), rx=Pin(${b}))\nprint(port.any())`,
        spi: `cs = Pin(${e}, Pin.OUT, value=1)\nbus = SoftSPI(baudrate=100000, sck=Pin(${a}), mosi=Pin(${b}), miso=Pin(${c}))\nprint(bus)`,
        gpio: `signal = Pin(${a}, Pin.IN, Pin.PULL_UP)\nprint(signal.value())`,
      }[d.topic] +
      "\n"
    );
  }
  function bundle(d) {
    const src = source(d.key),
      review = inspect(d),
      p = profiles[d.key];
    if (review.issues.length)
      throw Error("Resolve reference mismatches before export.");
    return {
      ...src.files,
      [src.name + ".kicad_pcb"]: d.pcb,
      [src.name + ".kicad_sch"]: d.sch,
      "bench.py": firmware(d),
      "bindings.csv": [
        "Signal,GPIO,MCU pin,Header pin",
        ...d.bindings.map((t) => [t.role, t.gpio, t.chip, t.header].join(",")),
        "3V3,,," + p.power,
        "GND,,," + p.ground,
      ].join("\n"),
      "review.json": JSON.stringify(
        {
          key: d.key,
          topic: d.topic,
          bindings: d.bindings,
          changes: review.changes,
          source: src.url,
          imported: !!d.imported,
          release: false,
        },
        null,
        2,
      ),
      "READ_FIRST.txt": `Engineering review only. No manufacturing clearance. Derived from ${src.url}. See LICENSE.txt. Baseline reports cover the supplied source adaptation only. Run fresh ERC and DRC with zone refill and schematic parity after every edit. Review external wiring, pin multiplexing, component sourcing, RF and power before testing.
${d.key === "esp" ? "BLOCKED. ESP32-C3 antenna shorts and USB connector hole clearances. Reconcile UO versus U0 serial labels and verify PS1 regulator identity. Do not fabricate." : "Modified board edge, zone priorities, thermal connections, footprint attributes and two reference labels. Verify enclosure and USB fit."}
Silicon AI bound ${d.topic} to existing header nets. No external sensor or load is fitted. Bench script assumes compatible MicroPython firmware. Keep the project and local libraries together.`,
    };
  }
  return {
    profiles,
    roles,
    source,
    interpret,
    generate,
    inspect,
    readBoard,
    bundle,
    firmware,
  };
})();
if (typeof module !== "undefined") module.exports = Reference42;

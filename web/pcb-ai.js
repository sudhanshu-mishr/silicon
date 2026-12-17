const BoardAI = (() => {
  const node = typeof module !== "undefined",
    B = node ? require("./board-core") : Board,
    E = node ? require("./electronics") : Electronics,
    I = node ? require("./pcb-intent") : PCBIntent,
    M = node ? require("./pcb-weights") : PCBWeights;
  function plan(text, goal = "Auto", chip = "Auto") {
    const s = text.trim().toLowerCase();
    if (
      /mains|medical|life.support|charger|motor|pump|relay|inverter|lithium|lipo|battery management|high voltage|rf antenna|power supply|amplifier|fire alarm|gas leak|smoke detector|defibrillator/.test(
        s,
      )
    )
      throw Error(
        "This mode supports low-voltage signal interfaces only. Remove power switching and safety-critical functions.",
      );
    if (
      /\b(?:stm32\w*|esp8266|nrf\w+|atmega\w+|esp32-[a-z]\w+|arduino nano|arduino mega|i2c|spi|uart|usb|display|oled|lcd|bluetooth|wifi)\b|\d+\s*mm\b/.test(
        s,
      )
    )
      throw Error(
        "The adapter supports ESP32, Uno or Pico with one signal per module. Custom dimensions, protocols and extra peripherals require manual design.",
      );
    if (
      /\d,\d{3}/.test(s) ||
      /\d+\s*(?:l|litres?|liters?|%|°?c)\s*(?:to|[-–])\s*\d+/.test(s)
    )
      throw Error("Use a single threshold and omit thousands separators.");
    const t = I.infer(
        M.task,
        s.replace(/\b(hotter|overheated|hot)\b/g, "temperature"),
      ),
      g = I.infer(M.goal, s);
    if (t.label === "other" || t.score < 0.8)
      throw Error(
        "Describe a filter reminder, temperature alert or soil moisture alarm. Other circuits need a manual design.",
      );
    const hint = {
      flow: "water filter",
      soil: "soil moisture",
      heat: "temperature",
    }[t.label];
    const normalized = s
      .replace(/watering/g, "plant")
      .replace(/(\d+)\s*(?:degrees?\s*)?(?:celsius|degrees? c)\b/g, "$1 C")
      .replace(/(\d+)\s*°\s*c\b/g, "$1 C");
    if (
      (
        normalized.match(
          /\d+\s*(?:litres?\b|liters?\b|l\b|°?c\b|%|percent\b)/gi,
        ) || []
      ).length > 1
    )
      throw Error("Use one threshold per board.");
    const c = B.generate(normalized + " " + hint);
    if (
      (/\b(above|higher|exceed|over)\b/.test(s) && c.type === "soil") ||
      (/\b(below|under|lower)\s+\d+\s*°?c\b/i.test(normalized) &&
        c.type === "heat")
    )
      throw Error(
        "Supported triggers are high temperature and low soil moisture.",
      );
    if (/\d+\s*(?:°?f\b|fahrenheit|gallons?|ml\b|kelvin)/.test(s))
      throw Error("Use litres, °C or percent.");
    const explicit = [
      /esp32/.test(s) && "ESP32",
      /pico|rp2040/.test(s) && "Pico",
      /arduino|\buno\b/.test(s) && "Arduino Uno",
    ].filter(Boolean);
    if (explicit.length > 1 && chip === "Auto")
      throw Error("Pick a single controller.");
    const target = chip === "Auto" ? explicit[0] : chip;
    const v = Array.from(
      s.matchAll(/(\d+(?:\.\d+)?)\s*v(?:olts?)?\b/g),
      (m) => +m[1],
    );
    const cap = s.match(
      /(?:₹|inr|rs\.?)\s*(\d+(?:\.\d+)?)\b|(\d+)\s*(?:inr|rupees|rs)\b/,
    );
    const budget = cap ? Number(cap[1] || cap[2]) : null;
    c.lab = {
      ...E.defaults(),
      alternatives: true,
      goal: goal === "Auto" ? (g.score > 0.7 ? g.label : "Balanced") : goal,
    };
    const choices = E.optimize(c).filter(
      (x) =>
        (!target || x.chip === target) &&
        v.every((n) => n === E.boards[x.chip].v),
    );
    if (!choices.length)
      throw Error(
        "The controller and rail conflict. Use 3.3 V for ESP32 or Pico, 5 V for Uno.",
      );
    const fit = choices.filter((x) => budget === null || x.cost <= budget);
    if (!fit.length)
      throw Error(
        "Below the module estimate. Minimum ₹" +
          Math.min(...choices.map((x) => x.cost)) +
          " before PCB and assembly.",
      );
    const pick = fit[0];
    c.chip = pick.chip;
    c.lab.period = pick.period;
    c.lab.choices = pick.choices;
    return {
      c,
      goal: c.lab.goal,
      budget,
      count: fit.length,
      pick,
      checks: B.verify(c),
      layout: layout(c),
      alternatives: fit.filter(
        (x, i) => fit.findIndex((y) => y.chip === x.chip) === i,
      ),
    };
  }
  // A passive interconnect. External controller and conditioned sensor/indicator modules.
  function layout(c) {
    const errors = E.checks(c);
    if (errors.length) throw Error(errors.join(" "));
    const parts = E.parts(c),
      width = 44,
      height = parts.length * 13 + 6,
      rail = E.boards[c.chip].v === 5 ? "5V" : "3V3";
    const footprints = [],
      traces = [],
      labels = [],
      nets = [rail, "GND", ...parts.map((p) => p.signal)];
    const wire = (net, x, y, u, v, back = false) =>
      traces.push({
        net,
        x,
        y,
        u,
        v,
        back,
        w: net === "GND" || net === rail ? 0.6 : 0.35,
      });
    parts.forEach((p, i) => {
      const y = 7 + i * 13;
      for (const [j, x] of [10, 34].entries()) {
        const ref = "J" + (2 * i + j + 1);
        footprints.push({
          ref,
          x,
          y,
          value: "Header_1x03_P2.54",
          pitch: 2.54,
          nets: [rail, p.signal, "GND"],
        });
        labels.push([
          x,
          y - 2.5,
          ref + " " + (j ? p.role.toUpperCase() : p.pin),
        ]);
      }
      footprints.push({
        ref: "C" + (i + 1),
        x: 22,
        y,
        value: "100nF_16V_P5.08",
        pitch: 5.08,
        nets: [rail, "GND"],
      });
      labels.push(
        [22, y - 2.5, "C" + (i + 1)],
        [6.8, y, "+"],
        [6.8, y + 2.54, "S"],
        [6.8, y + 5.08, "-"],
        [37, y, "+"],
        [37, y + 2.54, "S"],
        [37, y + 5.08, "-"],
      );
      for (const [net, dy] of [
        [rail, 0],
        ["GND", 5.08],
      ]) {
        wire(net, 10, y + dy, 22, y + dy);
        wire(net, 22, y + dy, 34, y + dy);
      }
      wire(p.signal, 10, y + 2.54, 34, y + 2.54);
      if (parts.length > 1) {
        wire("GND", 10, y + 5.08, 4, y + 5.08, true);
        wire(rail, 34, y, 40, y, true);
        if (i) {
          wire("GND", 4, y - 13 + 5.08, 4, y + 5.08, true);
          wire(rail, 40, y - 13, 40, y, true);
        }
      }
    });
    labels.push([22, height - 2, "SILICON   /   " + rail]);
    footprints.forEach(
      (f, i) =>
        (f.uuid = "70abde19-4e4b-49e3-87db-" + String(i + 1).padStart(12, "0")),
    );
    return { width, height, rail, parts, footprints, traces, labels, nets };
  }
  function inspect(d) {
    const pins = d.footprints.flatMap((f) =>
      f.nets.map((net, i) => ({ x: f.x, y: f.y + i * f.pitch, net })),
    );
    const errors = new Set(),
      key = (x, y) => x.toFixed(3) + "," + y.toFixed(3);
    const all = [
      ...pins.map((p) => ({ ...p, u: p.x, v: p.y, w: 1.8 })),
      ...d.traces,
    ];
    const gap = (a, b, c, e) =>
      Math.max(
        0,
        Math.min(a, b) - Math.max(c, e),
        Math.min(c, e) - Math.max(a, b),
      );
    for (const [i, a] of all.entries()) {
      if (
        !d.nets.includes(a.net) ||
        Math.min(
          a.x,
          a.y,
          a.u,
          a.v,
          d.width - a.x,
          d.width - a.u,
          d.height - a.y,
          d.height - a.v,
        ) <
          a.w / 2 + 0.5
      )
        errors.add("Invalid net or edge clearance");
      if (a.x !== a.u && a.y !== a.v)
        errors.add("Only orthogonal tracks supported");
      for (const b of all.slice(i + 1)) {
        if (
          a.net === b.net ||
          (a.back !== undefined && b.back !== undefined && a.back !== b.back)
        )
          continue;
        if (
          Math.hypot(gap(a.x, a.u, b.x, b.u), gap(a.y, a.v, b.y, b.v)) <
          (a.w + b.w) / 2 + 0.25
        )
          errors.add(a.net + " too close to " + b.net);
      }
    }
    for (const net of d.nets) {
      const points = pins
          .filter((p) => p.net === net)
          .map((p) => key(p.x, p.y)),
        seen = new Set(points.slice(0, 1));
      for (const pt of seen)
        for (const t of d.traces.filter((t) => t.net === net)) {
          const a = key(t.x, t.y),
            b = key(t.u, t.v);
          if (pt === a) seen.add(b);
          if (pt === b) seen.add(a);
        }
      if (points.length < 2 || points.some((p) => !seen.has(p)))
        errors.add(net + " disconnected");
    }
    return [...errors];
  }
  function kicad(d) {
    const errors = inspect(d);
    if (errors.length) throw Error(errors.join(", "));
    const id = (n) => d.nets.indexOf(n) + 1,
      at = (x, y) => `${+(x + 80).toFixed(3)} ${+(y + 60).toFixed(3)}`;
    const font = "(effects (font (size 0.85 0.85) (thickness 0.14)))";
    return `(kicad_pcb (version 20211014) (generator silicon_ai)
(general (thickness 1.6))
(paper "A4")
(layers (0 "F.Cu" signal) (31 "B.Cu" signal) (36 "B.SilkS" user "B.Silkscreen") (37 "F.SilkS" user "F.Silkscreen") (38 "B.Mask" user) (39 "F.Mask" user) (44 "Edge.Cuts" user))
(setup (pad_to_mask_clearance 0))
${d.nets.map((n) => `(net ${id(n)} "/${n}")`).join("\n")}
(gr_rect (start ${at(0, 0)}) (end ${at(d.width, d.height)}) (layer "Edge.Cuts") (width 0.05) (fill none))
${d.footprints
  .map(
    (f) => `(footprint "Silicon:${f.value}" (layer "F.Cu") (at ${at(f.x, f.y)})
(path "/${f.uuid}")
(attr through_hole)
(fp_rect (start -1.75 -1.75)(end 1.75 6.83)(layer "F.CrtYd")(width 0.05)(fill none))
(fp_text reference "${f.ref}" (at 0 -2.5) (layer "F.SilkS") hide ${font})
(fp_text value "${f.value}" (at 0 0) (layer "F.Fab") hide ${font})
${f.nets.map((n, i) => `(pad "${i + 1}" thru_hole ${i ? "circle" : "rect"} (at 0 ${i * f.pitch}) (size 1.8 1.8) (drill 1) (layers "*.Cu" "*.Mask") (net ${id(n)} "/${n}"))`).join("\n")})`,
  )
  .join("\n")}
${d.traces.map((t) => `(segment (start ${at(t.x, t.y)}) (end ${at(t.u, t.v)}) (width ${t.w}) (layer "${t.back ? "B" : "F"}.Cu") (net ${id(t.net)}))`).join("\n")}
${d.labels.map(([x, y, s]) => `(gr_text "${s}" (at ${at(x, y)}) (layer "F.SilkS") ${font})`).join("\n")}
)`;
  }
  function bundle(p) {
    const d = p.layout,
      pcb = kicad(d);
    const libraries = {
      "sym-lib-table":
        '(sym_lib_table (version 7)(lib (name "Silicon")(type "KiCad")(uri "${KIPRJMOD}/Silicon.kicad_sym")(options "")(descr "")))',
      "fp-lib-table":
        '(fp_lib_table (version 7)(lib (name "Silicon")(type "KiCad")(uri "${KIPRJMOD}/Silicon.pretty")(options "")(descr "")))',
      "interface.kicad_pro": "{}",
    };
    const sch = (node ? require("./schematic") : schematic)(p.c, E, {
      ...d,
      libraries,
    });
    for (const f of d.footprints) {
      const name = f.value;
      libraries["Silicon.pretty/" + name + ".kicad_mod"] =
        `(footprint "${name}" (version 20211014) (generator silicon_ai) (layer "F.Cu")
(attr through_hole)
(fp_rect (start -1.75 -1.75)(end 1.75 6.83)(layer "F.CrtYd")(width 0.05)(fill none))
(fp_text reference "REF**" (at 0 -2.5) (layer "F.SilkS") hide (effects (font (size 0.85 0.85) (thickness 0.14))))
(fp_text value "${name}" (at 0 0) (layer "F.Fab") hide (effects (font (size 0.85 0.85) (thickness 0.14))))
${f.nets.map((n, i) => `(pad "${i + 1}" thru_hole ${i ? "circle" : "rect"} (at 0 ${i * f.pitch}) (size 1.8 1.8) (drill 1) (layers "*.Cu" "*.Mask"))`).join("\n")})`;
    }
    return {
      ...libraries,
      "interface.kicad_pcb": pcb,
      "interface.kicad_sch": sch,
      "board.json": JSON.stringify({ version: 1, design: p.c }, null, 2),
      "bom.csv":
        "Reference,Part,Pitch_mm\n" +
        d.footprints.map((f) => [f.ref, f.value, f.pitch].join(",")).join("\n"),
      "connections.csv":
        "Controller header,GPIO,Module header,Role,External module,Signal\n" +
        d.parts
          .map((a, i) =>
            [
              "J" + (2 * i + 1),
              a.pin,
              "J" + (2 * i + 2),
              a.role,
              a.name,
              a.signal,
            ].join(","),
          )
          .join("\n"),
      "review.txt": `Passive interface only. Controller and conditioned modules are external.
Use one regulated ${d.rail} source. All + pins share a rail. All - pins share ground.
Each paired header carries 1 power, 2 signal, 3 ground. Use compatible logic levels.
Confirm pinout, driver, pull-ups, power budget, physical fit and sensor calibration.
Use external buffered indicators and conditioned digital signals. No direct load drive.
Verify footprints, current, tolerances and DRC with your fabricator before manufacture.
Alarm simulation uses abstract readings. No firmware or sensor protocol is implied.
${p.checks.map(([k, v]) => (v ? "PASS " : "REVIEW ") + k).join("\n")}`,
    };
  }
  return { plan, layout, inspect, kicad, bundle };
})();
if (typeof module !== "undefined") module.exports = BoardAI;

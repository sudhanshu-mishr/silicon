// Offline planning assumptions, not measured device specifications or supplier quotes.
const Electronics = (() => {
  const boards = {
    "Arduino Uno": {
      pins: ["D2", "D3", "D4", "D5", "D6", "D7"],
      v: 5,
      active: 32,
      idle: 18,
      area: 3650,
      price: 480,
    },
    ESP32: {
      pins: ["IO16", "IO17", "IO18", "IO19", "IO21", "IO22"],
      v: 3.3,
      active: 75,
      idle: 6,
      area: 1450,
      price: 390,
    },
    Pico: {
      pins: ["GP2", "GP3", "GP4", "GP5", "GP6", "GP7"],
      v: 3.3,
      active: 23,
      idle: 1.5,
      area: 1070,
      price: 410,
    },
  };
  // name, nominal rail (0 = dual), active mA, occupied mm², planning INR
  const library = {
    flow: [
      ["Dual-rail flow interface", 0, 6, 400, 230],
      ["5 V flow module", 5, 12, 380, 135],
      ["3.3 V pulse adapter", 3.3, 2, 260, 265],
    ],
    heat: [
      ["Dual-rail temperature interface", 0, 1, 180, 110],
      ["3.3 V temperature module", 3.3, 0.4, 120, 140],
      ["5 V thermostat module", 5, 9, 370, 80],
    ],
    soil: [
      ["Dual-rail soil interface", 0, 6, 420, 150],
      ["3.3 V capacitive probe", 3.3, 4, 310, 180],
      ["5 V resistive probe", 5, 14, 380, 65],
    ],
    reset: [
      ["Reset switch", 0, 0, 36, 5],
      ["Panel pushbutton", 0, 0, 144, 25],
    ],
    led: [
      ["LED module", 0, 3, 48, 15],
      ["Low-current LED module", 0, 0.8, 25, 28],
      ["5 V beacon · direct", 5, 28, 170, 45],
    ],
    buzzer: [
      ["Buffered piezo", 0, 14, 175, 48],
      ["Quiet piezo module", 0, 5, 110, 60],
      ["5 V magnetic · direct", 5, 32, 210, 25],
    ],
  };
  const roles = ["sensor", "reset", "led", "buzzer"];
  const signals = ["VALID", "RESET", "LED", "SOUND"];
  const periods = [5, 50, 500];
  function defaults() {
    return {
      pins: [0, 1, 2, 3],
      choices: [0, 0, 0, 0],
      period: 50,
      duty: 10,
      prices: {},
      alternatives: false,
      goal: "Balanced",
      deadline: 500,
    };
  }
  const list = (c, i) => library[i === 0 ? c.type : roles[i]];
  function config(c) {
    const x = c.lab || defaults();
    const prices = {};
    for (const [name, p] of Object.entries(x.prices || {})) {
      if (
        !Number.isFinite(p) ||
        p < 0 ||
        p > 1000000 ||
        ![
          ...Object.keys(boards),
          ...Object.values(library)
            .flat()
            .map((z) => z[0]),
        ].includes(name)
      )
        throw Error("Invalid component price.");
      prices[name] = p;
    }
    if (
      ![x.pins, x.choices].every(
        (a) => Array.isArray(a) && a.length === 4 && a.every(Number.isInteger),
      ) ||
      x.pins.some((n) => n < -1 || n > 5) ||
      x.choices.some((n, i) => !list(c, i)[n]) ||
      !periods.includes(x.period) ||
      !periods.includes(x.deadline) ||
      !Number.isInteger(x.duty) ||
      x.duty < 0 ||
      x.duty > 100 ||
      !Object.keys(goals).includes(x.goal)
    )
      throw Error("Invalid lab settings.");
    return {
      pins: [...x.pins],
      choices: [...x.choices],
      period: x.period,
      deadline: x.deadline,
      duty: x.duty,
      goal: x.goal,
      prices,
      alternatives: x.alternatives === true,
    };
  }
  function parts(c) {
    const x = config(c);
    return roles
      .map((role, i) => {
        if (!c[role]) return null;
        const [name, v, ma, area, price] = list(c, i)[x.choices[i]];
        return {
          role,
          i,
          name,
          v,
          ma,
          area,
          price: x.prices[name] ?? price,
          signal: signals[i],
          pin: boards[c.chip].pins[x.pins[i]],
          index: x.pins[i],
          drive: name.includes("direct") ? ma : 0.2,
        };
      })
      .filter(Boolean);
  }
  function checks(c) {
    const m = boards[c.chip],
      seen = new Set(),
      errors = [];
    if (!c.sensor) errors.push("Add a sensor in Design.");
    if (!c.led && !c.buzzer) errors.push("Add an indicator in Design.");
    if (c.type === "flow" && !c.reset)
      errors.push("Add the service reset in Design.");
    for (const a of parts(c)) {
      if (!a.pin) errors.push(a.name + " has no signal connection.");
      else if (seen.has(a.pin))
        errors.push(a.pin + " is assigned twice. Use a free GPIO.");
      else seen.add(a.pin);
      if (a.v && a.v !== m.v)
        errors.push(
          a.name +
            " needs " +
            a.v +
            " V on a " +
            m.v +
            " V profile. Change module or controller.",
        );
      if (a.drive > 8)
        errors.push(
          a.name +
            " exceeds the 8 mA direct-drive planning limit. Choose a buffered module.",
        );
    }
    return errors;
  }
  function masks(c) {
    const errors = checks(c);
    if (errors.length) throw Error(errors.join(" "));
    return roles.map((k, i) => (c[k] ? 1 << (config(c).pins[i] + 2) : 0));
  }
  function firmware(c, image) {
    const x = config(c),
      [s, r, l, b] = masks(c);
    const ports = parts(c)
      .map((a) => "// " + a.signal + " = " + a.pin + " (" + a.name + ")")
      .join("\n");
    const head =
      "// " +
      c.chip +
      " · target sample interval " +
      x.period +
      " ms\n" +
      ports +
      "\n";
    if (c.chip === "Arduino Uno")
      return (
        head +
        "#define F_CPU 16000000UL\n#include <util/delay.h>\n#include <stdint.h>\nextern uint16_t read_decoded_sensor(void); // supply on target\n" +
        image.source
          .replace(
            "#define bus (*(volatile sample_t *)0x100)",
            "static volatile sample_t bus;",
          )
          .replace("    bus.done = 1;", "    _delay_ms(" + x.period + ");")
          .replace("    while (bus.done) {}", "")
          .replace(
            "    sample();",
            "    bus.reading = read_decoded_sensor();\n    sample();",
          )
          .replace(
            "// CONFIG",
            [
              "bus.limit = " + c.threshold + ";",
              "bus.low = " + Number(c.type === "soil") + ";",
              "bus.valid = " + s + ";",
              "bus.reset = " + r + ";",
              "bus.led = " + l + ";",
              "bus.sound = " + b + ";",

              "bus.done = 0;",
            ].join("\n  "),
          )
      );
    return (
      head +
      [
        "// C99 application logic. Supply the GPIO, sensor and timer HAL on target.",
        "#include <stdint.h>",
        "extern uint32_t read_decoded_sensor(void);",
        "extern int read_gpio(unsigned pin);",
        "extern void write_gpio(unsigned pin,int high);",
        "extern void wait_ms(unsigned ms);",
        "int main(void) {",
        "  for (;;) {",
        "    uint32_t x = read_decoded_sensor();",
        ...parts(c)
          .filter((a) => a.i === 1)
          .map(
            (a) =>
              "    if (read_gpio(" + a.pin.replace(/\D/g, "") + ")) x = 0;",
          ),
        "    int active = !read_gpio(" +
          parts(c)[0].pin.replace(/\D/g, "") +
          ") || x " +
          (c.type === "soil" ? "<=" : ">=") +
          " " +
          c.threshold +
          ";",
        ...parts(c)
          .filter((a) => a.i > 1)
          .map(
            (a) => "    write_gpio(" + a.pin.replace(/\D/g, "") + ", active);",
          ),
        "    wait_ms(" + x.period + ");",
        "  }",
        "}",
        "",
      ].join("\n")
    );
  }
  function simulate(c, image, avr, points, fault = "none") {
    const [s, r, l, b] = masks(c),
      program = new Uint16Array(16384);
    image.image.forEach((v, i) => (program[i >> 1] |= v << ((i % 2) * 8)));
    const cpu = new avr.CPU(program, 2048),
      d = cpu.data;
    const u16 = (i, v) => {
      d[i] = v;
      d[i + 1] = v >> 8;
    };
    u16(258, c.threshold);
    d.set([Number(c.type === "soil"), s, r, l, b], 260);
    return points.map((value, index) => {
      const reading = Math.min(65535, Math.max(0, Math.round(value)));
      u16(256, reading);
      d[265] = 0;
      d[0x29] = (fault === "sensor" ? 0 : s) | (fault === "reset" ? r : 0);
      const before = cpu.cycles;
      if (fault !== "power")
        while (!d[265]) {
          if (cpu.cycles - before > 2000)
            throw Error("AVR execution exceeded the instruction budget.");
          avr.avrInstruction(cpu);
          cpu.tick();
        }
      const bits = d[0x2b];
      return {
        time: index * config(c).period,
        reading,
        cycles: cpu.cycles - before,
        led: !!(bits & l) && fault !== "led",
        buzzer: !!(bits & b) && fault !== "buzzer",
      };
    });
  }
  const goals = {
    Balanced: [0.35, 0.3, 0.2, 0.15],
    "Low power": [1, 0, 0, 0],
    "Fast response": [0, 1, 0, 0],
    "Small area": [0, 0, 1, 0],
    "Low cost": [0, 0, 0, 1],
  };
  function estimate(c) {
    const x = config(c),
      m = boards[c.chip],
      loads = parts(c);
    const average =
      m.idle +
      ((m.active - m.idle) * 2) / x.period +
      loads.reduce((s, a) => s + a.ma * (a.i >= 2 ? x.duty / 100 : 1), 0);
    return {
      chip: c.chip,
      period: x.period,
      power: average * m.v,
      ma: average,
      area: m.area + loads.reduce((s, a) => s + a.area, 0),
      cost:
        (x.prices[c.chip] ?? m.price) + loads.reduce((s, a) => s + a.price, 0),
    };
  }
  function optimize(c) {
    const x = config(c),
      rows = [],
      keys = ["power", "period", "area", "cost"];
    let sets = [x.choices];
    if (x.alternatives) {
      for (const { i } of parts(c))
        sets = sets.flatMap((set) =>
          list(c, i).map((_, index) => {
            const copy = set.slice();
            copy[i] = index;
            return copy;
          }),
        );
    }
    for (const chip in boards)
      for (const choices of sets) {
        const next = { ...c, chip, lab: { ...x, choices } };
        if (checks(next).length) continue;
        const changes = parts(next)
          .filter((a) => choices[a.i] !== x.choices[a.i])
          .map((a) => a.name);
        for (const period of periods)
          if (period <= x.deadline) {
            next.lab.period = period;
            rows.push({ ...estimate(next), choices, changes });
          }
      }
    const bounds = keys.map((k) => [
      Math.min(...rows.map((r) => r[k])),
      Math.max(...rows.map((r) => r[k])),
    ]);
    for (const r of rows) {
      r.score =
        100 *
        keys.reduce((total, k, i) => {
          const [lo, hi] = bounds[i];
          return total + goals[x.goal][i] * (1 - (r[k] - lo) / (hi - lo || 1));
        }, 0);
      r.pareto = !rows.some(
        (o) => keys.every((k) => o[k] <= r[k]) && keys.some((k) => o[k] < r[k]),
      );
    }
    return rows.sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.pareto) - Number(a.pareto) ||
        a.power - b.power ||
        a.period - b.period ||
        a.cost - b.cost ||
        a.area - b.area,
    );
  }
  return {
    boards,
    roles,
    signals,
    library,
    periods,
    goals,
    defaults,
    list,
    config,
    parts,
    checks,
    firmware,
    simulate,
    estimate,
    optimize,
  };
})();
if (typeof module !== "undefined") module.exports = Electronics;

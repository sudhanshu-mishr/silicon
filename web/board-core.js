// A deterministic behavioral model. Ports are abstract, with no physical pin claims.
const Board = (() => {
  const profiles = {
    flow: {
      name: "Filter service alarm",
      sensor: "Flow meter",
      unit: "L",
      threshold: 500,
      max: 10000,
      start: 0,
      prompt:
        "Build a water purifier alarm after 500 L with ESP32, LED and buzzer",
    },
    heat: {
      name: "Temperature alert",
      sensor: "Temperature",
      unit: "°C",
      threshold: 40,
      max: 125,
      start: 22,
      prompt: "Temperature alarm above 40 C with Pico and LED only",
    },
    soil: {
      name: "Soil moisture alert",
      sensor: "Soil moisture",
      unit: "%",
      threshold: 30,
      max: 100,
      start: 55,
      prompt: "Soil moisture alarm below 30% on Arduino Uno with buzzer",
    },
  };
  const chips = ["ESP32", "Arduino Uno", "Pico"];
  const locations = {
    sensor: [116, 117],
    reset: [116, 300],
    chip: [360, 208],
    led: [605, 117],
    buzzer: [605, 300],
  };
  const faults = {
    none: ["Normal operation", "All installed blocks are available."],
    sensor: [
      "Sensor disconnected",
      "The reading is unavailable. Check the sensor link and restore it before trusting readings.",
    ],
    power: [
      "Power loss",
      "Outputs go dark and flow counting pauses. Restoring power retains the previous count in this model.",
    ],
    led: [
      "LED open",
      "The alarm can trigger without a visual indication. Compare the command and observed LED.",
    ],
    buzzer: [
      "Buzzer open",
      "An active alarm may be silent. Check the output path independently from the sensor.",
    ],
    reset: [
      "Reset stuck",
      "The usage counter stays at zero. Release the reset before checking flow.",
    ],
  };
  function generate(text) {
    const s = text.toLowerCase();
    const types = [
      /water|purifier|filter|flow|paani|pani/.test(s) && "flow",
      /temp|heat|therm/.test(s) && "heat",
      /soil|moisture|irrigat/.test(s) && "soil",
    ].filter(Boolean);
    if (types.length !== 1)
      throw Error(
        "Choose one template in the prompt — water filter, temperature or soil moisture.",
      );
    const type = types[0],
      p = profiles[type];
    const numeric = s.match(
      /(-?\d+(?:\.\d+)?)\s*(litres?|liters?|l\b|°?c\b|%|percent\b)/,
    );
    if (
      numeric &&
      !(type === "flow" ? /^l/ : type === "heat" ? /c$/ : /%|percent/).test(
        numeric[2],
      )
    )
      throw Error("The reading unit does not match this template.");
    const threshold = numeric ? Number(numeric[1]) : p.threshold;
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > p.max)
      throw Error(
        "Use a whole threshold from 1 to " + p.max + " " + p.unit + ".",
      );
    const chip = /pico|rp2040/.test(s)
      ? "Pico"
      : /arduino|\buno\b/.test(s)
        ? "Arduino Uno"
        : "ESP32";
    const led = !/(?:without|no)\s+(?:an?\s+)?led|buzzer only/.test(s);
    const buzzer = !/(?:without|no)\s+(?:a\s+)?buzzer|led only|silent/.test(s);
    if (!led && !buzzer) throw Error("Choose at least one output.");
    return {
      type,
      chip,
      threshold,
      led,
      buzzer,
      sensor: true,
      reset: type === "flow",
      positions: structuredClone(locations),
    };
  }
  function validate(c) {
    if (
      !c ||
      !Object.hasOwn(profiles, c.type) ||
      !chips.includes(c.chip) ||
      !Number.isInteger(c.threshold) ||
      c.threshold < 1 ||
      c.threshold > profiles[c.type].max
    )
      throw Error("Invalid profile, controller or threshold.");
    for (const k of ["led", "sensor", "reset", "buzzer"])
      if (typeof c[k] !== "boolean")
        throw Error("Invalid component configuration.");
    if (c.type !== "flow" && c.reset)
      throw Error("Reset is only supported for flow meters.");
    const positions = {};
    for (const k of Object.keys(locations)) {
      const a = c.positions?.[k];
      if (
        !Array.isArray(a) ||
        a.length !== 2 ||
        !a.every(Number.isFinite) ||
        a[0] < 72 ||
        a[0] > 648 ||
        a[1] < 72 ||
        a[1] > 340
      )
        throw Error("Invalid layout.");
      positions[k] = [...a];
    }
    return {
      type: c.type,
      chip: c.chip,
      threshold: c.threshold,
      led: c.led,
      buzzer: c.buzzer,
      sensor: c.sensor,
      reset: c.reset,
      positions,
    };
  }
  function parts(c) {
    return {
      sensor: profiles[c.type].sensor,
      reset: "Reset switch",
      chip: c.chip,
      led: "Status LED",
      buzzer: "Buzzer",
    };
  }
  function nets(c) {
    return [
      ["sensor", "SENSE", "IN0"],
      ["reset", "CLEAR", "IN1"],
      ["led", "ALERT", "OUT0"],
      ["buzzer", "SOUND", "OUT1"],
    ].filter(([id]) => c[id]);
  }
  function issues(c) {
    const out = [];
    if (!c.sensor)
      out.push("Missing sensor. The controller cannot read the environment.");
    if (!c.buzzer && !c.led) out.push("No indicator can report an alarm.");
    if (c.type === "flow" && !c.reset)
      out.push("No way to reset usage after filter service.");
    return out;
  }
  function rescue(c) {
    return {
      ...c,
      sensor: true,
      led: c.led || !c.buzzer,
      reset: c.type === "flow",
    };
  }
  function evaluate(c, value, fault = "none") {
    const powered = fault !== "power",
      valid = c.sensor && fault !== "sensor";
    const reading = fault === "reset" && c.reset ? 0 : value;
    const alarm =
      powered &&
      (!valid ||
        (c.type === "soil" ? reading <= c.threshold : reading >= c.threshold));
    return {
      reading: powered && valid ? reading : null,
      alarm,
      led: alarm && c.led && fault !== "led",
      buzzer: alarm && c.buzzer && fault !== "buzzer",
      status: !powered
        ? "Offline"
        : !valid
          ? "Sensor fault"
          : alarm
            ? "Alarm active"
            : "Monitoring",
    };
  }
  function advance(c, value, delta, fault) {
    if (
      c.type !== "flow" ||
      fault === "power" ||
      fault === "sensor" ||
      !c.sensor
    )
      return value;
    return fault === "reset" && c.reset ? 0 : value + delta;
  }
  function verify(c) {
    const near = c.threshold + (c.type === "soil" ? 1 : -1),
      at = c.threshold;
    const on = evaluate(c, at);
    const cases = [
      ["Idle before threshold", !evaluate(c, near).alarm],
      ["Alarm at threshold", on.alarm && (on.led || on.buzzer)],
      [
        "Sensor loss indicated",
        c.sensor &&
          ["led", "buzzer"].some((k) => evaluate(c, near, "sensor")[k]),
      ],
      ["Power off silences outputs", !evaluate(c, at, "power").alarm],
    ];
    if (c.type === "flow")
      cases.push([
        "Reset clears alarm",
        c.reset && !evaluate(c, at, "reset").alarm,
      ]);
    if (c.led)
      cases.push(["Backup if LED fails", evaluate(c, at, "led").buzzer]);
    if (c.buzzer)
      cases.push(["Backup if buzzer fails", evaluate(c, at, "buzzer").led]);
    return cases;
  }
  function compare(a, b) {
    const changes = [];
    for (const k of [
      "type",
      "chip",
      "threshold",
      "sensor",
      "reset",
      "led",
      "buzzer",
    ])
      if (a[k] !== b[k]) changes.push(k + " · " + a[k] + " → " + b[k]);
    for (const k in locations)
      if (String(a.positions[k]) !== String(b.positions[k]))
        changes.push(k + " moved");
    return changes;
  }
  function replay(c, text) {
    const lines = text.trim().split(/\r?\n/);
    if (
      lines.shift()?.trim() !== "reading,led,buzzer" ||
      !lines.length ||
      lines.length > 1000
    )
      throw Error("Expected reading,led,buzzer and 1–1000 rows.");
    return lines.map((line, i) => {
      const fields = line.split(",").map((x) => x.trim());
      if (
        fields.length !== 3 ||
        !/^\d+(?:\.\d+)?$/.test(fields[0]) ||
        !fields.slice(1).every((x) => /^[01]$/.test(x))
      )
        throw Error("Invalid CSV row " + (i + 2));
      const [value, l, b] = fields.map(Number);
      if (
        !Number.isFinite(value) ||
        (c.type !== "flow" && value > profiles[c.type].max)
      )
        throw Error("Reading out of range on row " + (i + 2));
      const expected = evaluate(c, value);
      return {
        line: i + 2,
        value,
        errors: ["led", "buzzer"]
          .filter((k, j) => Number(expected[k]) !== [l, b][j])
          .map((k) => k + " expected " + Number(expected[k])),
      };
    });
  }
  function report(c) {
    const p = profiles[c.type],
      names = parts(c);
    return [
      "# " + p.name,
      "",
      "Behavioral prototype only. Verify controller pins, electrical limits, power, firmware and physical safety independently. Flow tracks maintenance usage only. It cannot assess water quality.",
      "",
      "## Behavior",
      "Alarm when " +
        p.sensor +
        " " +
        (c.type === "soil" ? "≤" : "≥") +
        " " +
        c.threshold +
        " " +
        p.unit +
        ". Sensor loss commands an alarm.",
      "",
      "## Blocks and logical nets",
      "- Controller · " + c.chip,
      ...nets(c).map(
        ([id, n, port]) => "- " + names[id] + " · " + n + " · " + port,
      ),
      "",
      "## Design review",
      ...(issues(c).length ? issues(c) : ["Required blocks present."]),
      "",
      "## Model checks",
      ...verify(c).map(([n, v]) => "- " + (v ? "PASS" : "GAP") + " · " + n),
      "",
      "## Failure notes",
      ...Object.entries(faults)
        .filter(([id]) => id !== "none" && (id === "power" || c[id]))
        .map(([, a]) => "- " + a.join(" · ")),
    ].join("\n");
  }

  // The measured value is supplied by the environment, including accumulated flow.
  function rtl(c) {
    const lines = [
      "// " +
        profiles[c.type].name +
        " · Behavioral alarm logic with testbench",
      "// Input is a whole reading (" +
        profiles[c.type].unit +
        "), already accumulated for flow.",
      "module alarm_logic(input [31:0] reading, input powered, sensor_ok, led_ok, buzzer_ok, reset_stuck, output led, buzzer);",
      "  wire [31:0] measured = " +
        (c.reset ? "reset_stuck ? 32'd0 : " : "") +
        "reading;",
      "  wire active = powered && (" +
        (c.sensor ? "!sensor_ok" : "1'b1") +
        " || measured " +
        (c.type === "soil" ? "<=" : ">=") +
        " 32'd" +
        c.threshold +
        ");",
      "  assign led = " + (c.led ? "active && led_ok" : "1'b0") + ";",
      "  assign buzzer = " + (c.buzzer ? "active && buzzer_ok" : "1'b0") + ";",
      "endmodule",
      "",
      "module tb;",
      "  reg [31:0] reading;",
      "  reg powered, sensor_ok, led_ok, buzzer_ok, reset_stuck;",
      "  wire led, buzzer;",
      "  alarm_logic dut(.*);",
      "  initial begin",
    ];
    let cycle = 0;
    for (const fault of Object.keys(faults)) {
      if (!["none", "power"].includes(fault) && !c[fault]) continue;
      for (const v of [c.threshold - 1, c.threshold, c.threshold + 1]) {
        const expected = evaluate(c, v, fault);
        const vector =
          ["power", "sensor", "led", "buzzer"]
            .map((k) => Number(k !== fault))
            .join("") + Number(fault === "reset");
        lines.push(
          "    // " + faults[fault][0],
          "    reading = " + v + ";",
          "    {powered,sensor_ok,led_ok,buzzer_ok,reset_stuck} = 5'b" +
            vector +
            "; #1;",
        );
        for (const k of ["led", "buzzer"])
          lines.push(
            '    $display("CHECK ' +
              cycle +
              " %0d " +
              k +
              " " +
              Number(expected[k]) +
              ' %0d", $time, ' +
              k +
              ");",
          );
        cycle++;
      }
    }
    lines.push("    $finish;", "  end", "endmodule", "");
    return lines.join("\n");
  }

  return {
    rtl,
    profiles,
    chips,
    locations,
    faults,
    generate,
    validate,
    parts,
    nets,
    issues,
    rescue,
    evaluate,
    advance,
    verify,
    compare,
    replay,
    report,
  };
})();
if (typeof module !== "undefined") module.exports = Board;

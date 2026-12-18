const Carrier41 = (() => {
  const route =
    typeof module === "undefined" ? PCBRoute : require("./pcb-route");
  const profiles = {
    pico: {
      name: "Raspberry Pi Pico (RP2040)",
      rows: 20,
      span: 17.78,
      sda: 4,
      scl: 5,
      led: 6,
      start: 6,
      source: "https://datasheets.raspberrypi.com/pico/pico-datasheet.pdf",
    },
    esp: {
      name: "ESP32-C3-DevKitM-1",
      rows: 15,
      span: 22.86,
      sda: 0,
      scl: 1,
      led: 10,
      start: 9,
      source:
        "https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c3/esp32-c3-devkitm-1/user_guide.html",
    },
  };
  const sample =
    "Monitor room temperature with an SHT31 on a Pico. Light a red LED above 32 °C. Sample every 5 seconds at 400 kHz.";
  function discuss(prev, text) {
    const q = text
      .toLowerCase()
      .replaceAll("°", "")
      .replace(
        /\b(?:instead of|rather than) (?:the )?(?:pico|rp2040|esp32(?:-c3)?)(?=\s|$|[.,])/g,
        "",
      )
      .replace(
        /\b(?:two|five|ten|thirty|sixty) seconds?\b/g,
        (m) =>
          ({ two: 2, five: 5, ten: 10, thirty: 30, sixty: 60 })[
            m.split(" ")[0]
          ] + " s",
      )
      .trim();
    const s = { period: 5, khz: 100, pf: 100, ...prev };
    const pico = /\bpico\b|rp2040/.test(q),
      esp = /esp32/.test(q);
    if (pico || esp) s.board = pico && esp ? null : pico ? "pico" : "esp";
    if (/sht[- ]?31\b/.test(q)) s.sensor = true;
    if (/\bled\b|indicator/.test(q))
      s.led =
        !/(?:no|without|remove|omit|drop|disable|don't want)(?: the| a| an| red| status)* (?:led|indicator)/.test(
          q,
        );
    const match = (re, key) => {
      let m = q.match(re);
      if (m) s[key] = Number(m[1]);
    };
    match(/(-?\d+(?:\.\d+)?)\s*(?:c\b|celsius|degrees)/, "limit");
    match(/(?:every|interval(?: of)?|period)\s*(-?[\d.]+)\s*s/, "period");
    match(/(-?[\d.]+)\s*khz/, "khz");
    match(/(-?[\d.]+)\s*pf/, "pf");
    if (/\b(below|under|colder)\b/.test(q)) s.low = true;
    if (/\b(above|over|hotter)\b/.test(q)) s.low = false;
    const minute = q.match(/every\s*([\d.]+)\s*min/);
    if (minute) s.period = Number(minute[1]) * 60;
    if (/0x4[45]/.test(q)) s.address = q.match(/0x4[45]/)[0];
    const unsupported = q.match(
      /battery|lipo|li-ion|relay|mains|motor|pump|buzzer|fan\b|bluetooth|\bble\b|wi-?fi|mqtt|display|oled|solar|charger|usb-c|dht\d+|bme\d+|esp32[- ]?(?:s[23]|wroom|c6)|pico\s+(?:w|2)\b|(?<![\d.])(?!3\.3\s*v\b)\d+(?:\.\d+)?\s*v\b|\d+\s*mm|fahrenheit|\d+\s*f\b|humidity alarm|ethernet|esp8266|camera|gps\b|wireless|sd card|flash storage|logging|lora\b|servo|rgb\b|waterproof|touchscreen|accelerometer|\b(?:no|without|remove) (?:the )?(?:sht31|pico|esp32|sensor)\b/g,
    );
    if (unsupported)
      s.pending = [...new Set([...(prev?.pending || []), ...unsupported])];
    if (q === "use supported scope") s.pending = [];
    const recognized =
      pico ||
      esp ||
      unsupported ||
      /\bsht[- ]?31\b|\bled\b|indicator|0x4[45]|\d\s*(?:pf|khz|c\b|celsius|degrees|min|s\b|seconds)/.test(
        q,
      );
    if (!recognized && q !== "use supported scope") s.unread = text;
    else delete s.unread;
    return s;
  }
  function needs(s) {
    const out = [];
    if (!Object.hasOwn(profiles, s.board))
      out.push(
        "Which USB development board should I use, Pico or ESP32-C3-DevKitM-1?",
      );
    if (!s.sensor)
      out.push(
        "Can you use a wired SHT31 temperature sensor with no onboard pull-ups? Reply SHT31 to select it.",
      );
    if (s.led === undefined) out.push("Add a red LED or use no LED?");
    if (s.led && !(s.limit >= -40 && s.limit <= 125))
      out.push(
        "When should the LED turn on? Give a threshold such as above 32 C.",
      );
    if (!(s.period >= 1 && s.period <= 3600))
      out.push("Choose a sample period from every 1 s to every 3600 s.");
    if (![100, 400].includes(s.khz)) out.push("Choose 100 kHz or 400 kHz.");
    if (!(s.pf >= 10 && s.pf <= 400))
      out.push("Enter 10–400 pF total bus capacitance.");
    if (s.pending?.length)
      out.push(
        "Outside this carrier design — " +
          s.pending.join(", ") +
          ". To discard these requirements, reply “use supported scope”.",
      );
    if (s.unread)
      out.push(
        "I could not apply that change. Try “above 28 C”, “no LED” or “every 10 s”.",
      );
    return out;
  }
  function extract(text) {
    const fields = [];
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim().slice(0, 320);
      if (/absolute|stress|storage/i.test(line)) continue;
      const m = line.match(
        /(?:supply voltage|VDD|VCC)[^\d-]{0,45}(\d+(?:\.\d+)?)\s*V?\s*(?:to|[-–…~]|\.{2,})\s*(\d+(?:\.\d+)?)\s*V\b/i,
      );
      if (m) fields.push({ kind: "supply", min: +m[1], max: +m[2], line });
      const a = line.match(/(?:i2c|address).*?\b(0x4[45])\b/i);
      if (a && !(/0x44/i.test(line) && /0x45/i.test(line)))
        fields.push({ kind: "address", value: a[1].toLowerCase(), line });
      const k = line.match(
        /(?:scl|i2c|bus).*?(?:max(?:imum)?\.?|up to)\s*[:=]?\s*(\d+)\s*khz/i,
      );
      if (k) fields.push({ kind: "clock", value: +k[1], line });
      if (fields.length >= 24) break;
    }
    return fields;
  }
  function build(s, fields = [], rules = {}) {
    const errors = needs(s);
    if (errors.length) throw Error(errors.join(" "));
    if (
      !Number.isFinite(s.period) ||
      !Number.isFinite(s.pf) ||
      (s.led && !Number.isFinite(s.limit))
    )
      throw Error("Invalid numeric input.");
    const desc = profiles[s.board],
      pico = s.board === "pico",
      changes = [];
    const width = Math.max(0.3, Number(rules.trace ?? 0.3)),
      drill = Math.max(1, Number(rules.hole ?? 1));
    if (!(
      Number(rules.trace ?? 0.3) > 0 &&
      Number(rules.hole ?? 1) > 0 &&
      width <= 0.45 &&
      drill <= 1.1
    ))
      throw Error(
        "Process outside the reviewed range. Maximum trace 0.45 mm and minimum drill requirement up to 1.10 mm.",
      );
    if (width > 0.3 || drill > 1)
      changes.push(
        "Updated copper and drill geometry for shop limits. Check lead fit.",
      );
    let khz = s.khz,
      address = s.address || "0x44";
    for (const f of fields) {
      if (f.kind === "supply" && !(f.min <= 3.3 && 3.3 <= f.max))
        throw Error("Sensor supply range conflicts with the 3.3 V rail.");
      if (f.kind === "address") address = f.value;
      if (f.kind === "clock" && khz > f.value) khz = 100;
      if (f.kind === "clock" && khz > f.value)
        throw Error("Clock limit below supported range.");
    }
    if (
      !["0x44", "0x45"].includes(address) ||
      new Set(fields.filter((f) => f.kind === "address").map((f) => f.value))
        .size > 1
    )
      throw Error("Select exactly one supported sensor address.");
    if (khz !== s.khz)
      changes.push(
        "Reduced clock to 100 kHz for the selected datasheet limit.",
      );
    const candidates = [4700, 3300, 2200, 1500, 1200].map((r) => ({
      r,
      ns: (0.8473 * r * 1.01 * s.pf) / 1000,
      ma: 3300 / (0.99 * r),
    }));
    let best = candidates.find(
      (c) => c.ns <= (khz === 400 ? 300 : 1000) && c.ma < 3,
    );
    if (!best) {
      khz = 100;
      best = candidates.find((c) => c.ns <= 1000 && c.ma < 3);
      changes.push("400 kHz misses the rise-time budget. Reverted to 100 kHz.");
    }
    if (best.r !== 4700)
      changes.push(
        "Changed both pull-ups from 4700 Ω to " +
          best.r +
          " Ω to meet the rise-time target.",
      );
    const n = desc.rows,
      X = 23,
      Y = 2.54,
      H = +(n * 2.54 + 2.54).toFixed(2),
      W = X + desc.span + 3.5,
      y = desc.start * 2.54;
    const parts = [],
      tracks = [];
    const pt = (x, y) => [+x.toFixed(3), +y.toFixed(3)];
    function part(ref, value, pads) {
      parts.push({
        ref,
        value,
        pads: pads.map(([x, y, net], i) => ({ xy: pt(x, y), net, num: i + 1 })),
      });
    }
    function wire(net, layer, ...points) {
      for (let i = 1; i < points.length; i++)
        tracks.push({
          net,
          layer,
          a: pt(...points[i - 1]),
          b: pt(...points[i]),
        });
    }
    const left = { [desc.start]: "SDA", [desc.start + 1]: "SCL", 8: "GND" };
    if (!pico) left[3] = "3V3";
    if (s.led) left[pico ? 9 : 11] = "ALERT";
    const row = (x, nets) =>
      Array.from({ length: n }, (_, i) => [x, Y + i * 2.54, nets[i + 1]]);
    part("J2", "Socket 1x" + n + " left", row(X, left));
    part(
      "J3",
      "Socket 1x" + n + " right",
      row(X + desc.span, pico ? { 5: "3V3" } : {}),
    );
    const g = y + (pico ? 5.08 : -2.54),
      v = y - (pico ? 2.54 : 5.08);
    const j = [
      [4, v, "3V3"],
      [4, g, "GND"],
      [4, y, "SDA"],
      [4, y + 2.54, "SCL"],
    ].sort((a, b) => a[1] - b[1]);
    part("J1", "Sensor header 1x4", j);
    for (const [x, h, net] of j.slice(1)) wire(net, "F.Cu", [x, h], [X, h]);
    const pairs = [9, 10, 11]
      .map((x) => ({
        x,
        score:
          route.prior("R", x / W, (y - 3.81) / H) +
          route.prior("R", (x + 5) / W, (y - 1.27) / H),
      }))
      .sort((a, b) => b.score - a.score);
    // Cross above the first socket pad. Passing between pads fails 0.20 mm clearance at maximum trace width.
    const top = y - 10.16;
    wire("3V3", "F.Cu", [4, v], [4, top], [pico ? pairs[0].x + 5 : 19, top]);
    if (pico)
      wire(
        "3V3",
        "B.Cu",
        [X + desc.span, v],
        [X + 4, v],
        [X + 4, 2.5],
        [X + 2.5, 1],
        [19, 1],
        [19, top],
        [4, top],
        [4, v],
      );
    else wire("3V3", "F.Cu", [X, 7.62], [19, 7.62], [19, top]);
    for (let i = 0; i < 2; i++) {
      const x = pairs[0].x + i * 5,
        h = y + i * 2.54,
        net = i ? "SCL" : "SDA";
      part("R" + (i + 1), best.r + "R 1% axial", [
        [x, h - 7.62, "3V3"],
        [x, h, net],
      ]);
      wire("3V3", "F.Cu", [x, top], [x, h - 7.62]);
    }
    if (s.led) {
      const h = y + (pico ? 7.62 : 5.08),
        z = h + 5.08;
      part("R3", "1000R 1% axial", [
        [17.5, z, "ALERT"],
        [9.88, z, "LED_A"],
      ]);
      part("D1", "Red LED 3 mm", [
        [4, z, "GND"],
        [6.54, z, "LED_A"],
      ]);
      wire("ALERT", "F.Cu", [X, h], [17.5, h], [17.5, z]);
      wire("LED_A", "F.Cu", [9.88, z], [6.54, z]);
      // Offset the return to avoid other through holes on the header.
      wire("GND", "B.Cu", [4, z], [1.8, z], [1.8, g], [4, g]);
    }
    return {
      s,
      desc,
      fields,
      changes,
      width,
      drill,
      address,
      khz,
      best,
      candidates,
      parts,
      tracks,
      W,
      H,
      pairs,
    };
  }
  function footprint(b, { ref, value, pads }, id) {
    const [x, y] = pads[0].xy;
    return `(footprint "${id ? "Silicon:" : ""}${ref}" (version 20221018)(generator silicon)(layer "F.Cu")${id ? `(at ${x} ${y})` : ""}(attr through_hole)
 (fp_text reference "${ref}" (at 0 -1.65)(layer "F.SilkS")(effects(font(size 0.85 0.85)(thickness 0.12))))
 (fp_text value "${value}" (at 0 0)(layer "F.Fab") hide (effects(font(size 1 1)(thickness 0.15))))
 ${pads.map(({ xy, num, net }) => `(pad "${num}" thru_hole ${num === 1 ? "rect" : "circle"} (at ${(xy[0] - x).toFixed(3)} ${(xy[1] - y).toFixed(3)})(size 1.8 1.8)(drill ${b.drill})(layers "*.Cu" "*.Mask") ${net && id ? `(net ${id(net)} "${net}")` : ""})`).join("\n")})`;
  }
  function pcb(b) {
    const nets = [
      ...new Set(
        b.parts.flatMap((p) => p.pads.map((q) => q.net)).filter(Boolean),
      ),
    ];
    const id = (n) => nets.indexOf(n) + 1;
    return `(kicad_pcb (version 20221018) (generator silicon)
 (general (thickness 1.6)) (paper "A4")
 (layers (0 "F.Cu" signal)(31 "B.Cu" signal)(36 "B.SilkS" user "b.silkscreen")(37 "F.SilkS" user "f.silkscreen")(44 "Edge.Cuts" user))
 (setup (pad_to_mask_clearance 0))
 ${nets.map((n) => `(net ${id(n)} "${n}")`).join("\n")}
 (gr_rect (start 0 0)(end ${b.W} ${b.H})(layer "Edge.Cuts")(width 0.05)(fill none))
 ${b.parts.map((p) => footprint(b, p, id)).join("\n")}
 ${b.tracks.map((t) => `(segment(start ${t.a.join(" ")})(end ${t.b.join(" ")})(width ${b.width})(layer "${t.layer}")(net ${id(t.net)}))`).join("\n")})`;
  }

  function firmware(b) {
    const { desc, s } = b;
    return `# MicroPython | ${desc.name} | SHT31 single shot
from machine import Pin, SoftI2C
from time import sleep_ms
bus = SoftI2C(sda=Pin(${desc.sda}), scl=Pin(${desc.scl}), freq=${b.khz * 1000})
addr = ${b.address}
${s.led ? `led = Pin(${desc.led}, Pin.OUT, value=0)` : ""}
def crc(data):
    value = 255
    for byte in data:
        value ^= byte
        for _ in range(8):
            value = ((value << 1) ^ (0x31 if value & 128 else 0)) & 255
    return value

def read_sensor():
    bus.writeto(addr, bytes([0x24, 0]))
    sleep_ms(20)
    data = bus.readfrom(addr, 6)
    if len(data) != 6 or crc(data[:2]) != data[2] or crc(data[3:5]) != data[5]:
        raise OSError("SHT31 CRC")
    return (-45 + 175 * int.from_bytes(data[:2], 'big') / 65535,
            100 * int.from_bytes(data[3:5], 'big') / 65535)

while True:
    try:
        temperature, humidity = read_sensor()
        print("C", temperature, "RH", humidity)
        ${s.led ? `led.value(int(temperature ${s.low ? "<" : ">"} ${s.limit}))` : ""}
    except OSError as err:
        ${s.led ? "led.off()" : ""}
        print("Sensor fault", err)
    sleep_ms(${Math.round(s.period * 1000) - 20})
`;
  }
  function deck(b) {
    return `SHT31 single line rise with worst-case pull-up tolerance
V1 vcc 0 3.3
R1 vcc bus ${b.best.r * 1.01}
C1 bus 0 ${b.s.pf}p IC=0
.control
tran 1n 6u uic
wrdata /rise.dat v(bus)
quit
.endc
.end
`;
  }
  function check(b, data) {
    const time = (v) => data.find((row) => row.at(-1) >= v)?.[0];
    const ns = (time(2.31) - time(0.99)) * 1e9;
    if (
      !Number.isFinite(ns) ||
      Math.abs(ns - b.best.ns) > 2 ||
      ns > (b.khz === 400 ? 300 : 1000)
    )
      throw Error("SPICE rise time outside budget or model disagreement.");
    return ns;
  }
  function bundle(b, ns) {
    return {
      "carrier.kicad_pro": "{}",
      "fp-lib-table":
        '(fp_lib_table (lib (name "Silicon")(type "KiCad")(uri "${KIPRJMOD}/Silicon.pretty")(options "")(descr "Carrier prototypes")))',
      ...Object.fromEntries(
        b.parts.map((p) => [
          "Silicon.pretty/" + p.ref + ".kicad_mod",
          footprint(b, p),
        ]),
      ),
      "carrier.kicad_pcb": pcb(b),
      "main.py": firmware(b),
      "rise.cir": deck(b).replace("/rise.dat", "rise.dat"),
      "bom.csv": [
        "Ref,Description",
        "U1," + b.desc.name,
        "EXT1,SHT31 3.3V breakout without pull-ups",
        ...b.parts.map((p) => p.ref + "," + p.value),
      ].join("\n"),
      "pins.csv": [
        "Reference,Pin,Net,X_mm,Y_mm",
        ...b.parts.flatMap((p) =>
          p.pads.map((q) => [p.ref, q.num, q.net || "", ...q.xy].join(",")),
        ),
      ].join("\n"),
      "review.json": JSON.stringify({ ...b, simulatedRiseNs: ns }, null, 2),
      "ASSEMBLY.txt": `Engineering review only. No production approval. Open carrier.kicad_pcb in KiCad and run DRC. Standalone PCB, no linked schematic.
Fit ${b.desc.name} across J2 and J3 (2.54 mm sockets, ${b.desc.span} mm apart). Top view, ${b.s.board === "esp" ? "antenna overhangs top, USB at bottom" : "USB at top"}. Check actual headers, antenna clearance, body fit, USB access and pin 1 against ${b.desc.source}.
USB power only. J1 top down: ${b.parts
        .find((p) => p.ref === "J1")
        .pads.map((p) => p.net)
        .join(
          ", ",
        )}. Wire individually to a locally decoupled 3.3 V SHT31 breakout, address ${b.address}, no additional pull-ups. Confirm supply, I/O levels, address straps, sink current, bus capacitance, noise and cable length. D1 square pad is cathode if fitted. Resistor pitch 7.62 mm. Verify lead and socket fit before ordering.
Install matching MicroPython, copy main.py and observe serial output. Sensor errors clear the LED if fitted. No safety function. Only the ideal pull-up RC transient has been simulated. Check real timing and firmware on hardware.`,
    };
  }
  return {
    sample,
    profiles,
    discuss,
    needs,
    extract,
    build,
    pcb,
    firmware,
    deck,
    check,
    bundle,
  };
})();
if (typeof module !== "undefined") module.exports = Carrier41;

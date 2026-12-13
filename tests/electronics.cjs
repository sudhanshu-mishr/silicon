const { test } = require("node:test");
const assert = require("node:assert/strict");
const B = require("../web/board-core");
const E = require("../web/electronics");
const image = require("../web/avr-image");
const avr = require("avr8js");
const schematic = require("../web/schematic");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const make = (prompt = "water filter alarm on Arduino Uno") => ({
  ...B.generate(prompt),
  lab: E.defaults(),
});
test("AVR execution matches the model for all alarm types, fault states and alternate pin assignments", () => {
  assert.equal(
    image.source,
    fs.readFileSync(path.join(__dirname, "../firmware/alarm.c"), "utf8"),
  );
  for (const p of Object.values(B.profiles)) {
    const c = make(p.prompt);
    c.lab.pins = [5, 4, 0, 1];
    for (const f in B.faults) {
      for (const a of E.simulate(
        c,
        image,
        avr,
        [0, c.threshold - 1, c.threshold, c.threshold + 1, 10000],
        f,
      )) {
        const expected = B.evaluate(c, a.reading, f);
        assert.equal(a.led, expected.led);
        assert.equal(a.buzzer, expected.buzzer);
        assert.equal(a.cycles > 0, f !== "power");
      }
    }
  }
});
test("wiring, rails, unsupported settings and drive constraints", () => {
  const c = make();
  assert.deepEqual(E.checks(c), []);
  c.lab.pins[0] = -1;
  assert.throws(() => schematic(c, E), /no signal/);
  c.lab.pins[0] = 1;
  assert.throws(() => E.firmware(c, image), /assigned twice/);
  assert.equal(E.optimize(c).length, 0);
  c.lab = E.defaults();
  c.lab.choices[2] = 2;
  assert.match(E.checks(c).join(" "), /direct-drive/);
  c.lab.choices[2] = 0;
  c.lab.choices[0] = 2;
  assert.match(E.checks(c).join(" "), /profile/);
  assert.ok(E.optimize(c).every((a) => a.chip !== "Arduino Uno"));
  c.lab.pins[1] = 18;
  assert.throws(() => E.config(c));
});
test("board objective, current, price, Pareto and deadline", () => {
  const c = make();
  assert.equal(E.optimize(c).length, 9);
  const before = E.estimate(c);
  assert.equal(before.cost, 778);
  c.lab.prices["Arduino Uno"] = 40;
  assert.equal(E.estimate(c).cost, 338);
  c.lab.alternatives = true;
  c.lab.goal = "Low power";
  const rows = E.optimize(c);
  assert.equal(rows.length, 144);
  assert.ok(rows[0].pareto);
  assert.ok(rows.every((r) => r.power >= rows[0].power));
  c.lab.goal = "Low cost";
  assert.equal(E.optimize(c)[0].chip, "Arduino Uno");
  c.lab.deadline = 5;
  assert.ok(E.optimize(c).every((r) => r.period === 5));
  c.lab.duty = 100;
  assert.ok(E.estimate(c).power > before.power);
});
const available = (cmd) => spawnSync(cmd, ["--version"]).status === 0;
test(
  "C export compiles to objects for all profiles",
  { skip: !available("avr-gcc") || !available("gcc") },
  () => {
    for (const chip of B.chips) {
      const c = { ...make(), chip };
      const uno = chip === "Arduino Uno";
      execFileSync(
        uno ? "avr-gcc" : "gcc",
        [
          ...(uno ? ["-mmcu=atmega328p"] : []),
          "-std=c99",
          "-Os",
          "-Wall",
          "-Werror",
          "-x",
          "c",
          "-c",
          "-",
          "-o",
          os.devNull,
        ],
        { input: E.firmware(c, image) },
      );
    }
  },
);
test(
  "KiCad reads symbols and connects remapped nets",
  { skip: !available("kicad-cli") },
  (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "silicon-sch-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const c = make();
    c.lab.pins = [5, 4, 3, 2];
    const file = path.join(dir, "alarm.kicad_sch"),
      net = path.join(dir, "alarm.net");
    fs.writeFileSync(file, schematic(c, E));
    execFileSync("kicad-cli", ["sch", "export", "netlist", "-o", net, file]);
    const exported = fs.readFileSync(net, "utf8");
    for (const a of E.parts(c)) {
      const section = exported
        .split("(net\n")
        .find((s) => s.includes('"/' + a.signal + '"'));
      assert.ok(
        section &&
          section.includes('"' + a.pin + "_") &&
          section.includes('"J' + (a.i + 1) + '"'),
      );
    }
  },
);

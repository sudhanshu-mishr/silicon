const test = require("node:test"),
  a = require("node:assert/strict"),
  c = require("../web/carrier41"),
  e = require("../web/engineer40");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { execFileSync: exec, spawnSync } = require("node:child_process");
const base = c.discuss({}, c.sample);
test("follow-ups retain state, reject missing or unsupported requirements", () => {
  let s = c.discuss({}, "build a temperature monitor");
  a.ok(c.needs(s).length);
  for (const q of ["ESP32", "SHT31", "LED below 9 C", "every 20 s"])
    s = c.discuss(s, q);
  a.equal(s.period, 20);
  a.match(c.firmware(c.build(s)), /temperature < 9/);
  a.throws(() => c.build(c.discuss(s, "add battery and relay")), /relay/);
  a.throws(() => c.build(c.discuss(s, "every 0 seconds")));
  a.throws(() => c.build(c.discuss(s, "replace this with xyz")));
  a.equal(c.build(c.discuss(s, "no LED")).parts.length, 5);
});
test("datasheet evidence and fabrication constraints", () => {
  const fields = c.extract(
    "VDD 2.15 to 5.5 V\nI2C address 0x45\nSCL maximum 100 kHz\nAbsolute max VDD 0 to 10 V",
  );
  a.equal(fields.length, 3);
  const b = c.build(base, fields);
  a.equal(b.khz, 100);
  a.match(c.firmware(b), /addr = 0x45/);
  a.throws(() => c.build(base, c.extract("Supply voltage 4.5–5.5 V")));
  a.throws(() => c.build(base, [], { trace: 0.8 }));
  a.throws(() => c.build(base, [], { hole: 1.2 }));
});
test("ngspice transient across pull-up repairs and clock fallback", async () => {
  const create = (await import("@o.z/ngspice-wasm")).default;
  for (const pf of [10, 100, 200, 400]) {
    const b = c.build({ ...base, pf });
    const read = await e.runDeck(create, c.deck(b));
    const ns = c.check(b, read("/rise.dat"));
    a.ok(ns > 0 && ns <= (b.khz === 400 ? 300 : 1000));
    a.equal(b.khz, pf === 400 ? 100 : 400);
  }
  a.throws(() => c.check(c.build(base), []));
});
const hasCad = spawnSync("kicad-cli", ["version"]).status === 0;
for (const board of ["pico", "esp"])
  for (const led of [true, false])
    for (const trace of [0.3, 0.45]) {
      test(`${board} led ${led} trace ${trace} routing and firmware`, () => {
        const b = c.build({ ...base, board, led }, [], {
          trace,
          hole: trace === 0.3 ? 1 : 1.1,
        });
        const files = c.bundle(b, null);
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "carrier-"));
        try {
          for (const [name, s] of Object.entries(files)) {
            const f = path.join(dir, name);
            fs.mkdirSync(path.dirname(f), { recursive: true });
            fs.writeFileSync(f, s);
          }
          a.equal(b.parts[0].pads[board === "esp" ? 8 : 5].net, "SDA");
          a.equal(
            b.parts[board === "esp" ? 0 : 1].pads[board === "esp" ? 2 : 4].net,
            "3V3",
          );
          a.equal(files["main.py"].includes("led.value"), led);
          exec("python", ["-m", "py_compile", "main.py"], { cwd: dir });
          exec(
            "python",
            [
              path.join(__dirname, "carrier_firmware.py"),
              "main.py",
              board,
              String(led),
            ],
            { cwd: dir },
          );
          if (hasCad) {
            exec(
              "kicad-cli",
              ["pcb", "drc", "-o", "report.txt", "carrier.kicad_pcb"],
              { cwd: dir },
            );
            const report = fs.readFileSync(
              path.join(dir, "report.txt"),
              "utf8",
            );
            a.match(report, /Found 0 unconnected/);
            a.match(report, /Found 0 DRC violations/);
          }
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      });
    }

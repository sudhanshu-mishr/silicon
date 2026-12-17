const test = require("node:test"),
  a = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { spawnSync } = require("node:child_process");
const E = require("../web/engineer40"),
  F = require("../web/fab40"),
  M = require("../web/placement");
test("Brief interpretation preserves units, recognizes reversed roles and asks for missing information", () => {
  const x = E.parse("3.3 volts output from 5V voltage divider");
  a.equal(x.input, 5);
  a.equal(x.target, 3.3);
  a.equal(E.parse("input 5 V to output 3.3 V divider").target, 3.3);
  a.equal(E.parse("AC coupling cutoff 120 hertz").input, null);
  a.equal(E.parse("remove noise at 2 kilohertz from 5v").target, 2000);
  a.equal(E.parse("5V se 3.3V divider bana do").target, 3.3);
  a.equal(E.parse("output 3.3 V divider").input, null);
  a.equal(E.parse(E.samples[3]).kind, "alarm");
  a.deepEqual(E.parse("make it four layers and 40 x 28 mm, limit 80 µA", x), {
    ...x,
    layers: 4,
    width: 40,
    height: 28,
    limit: 80,
  });
  for (const q of [
    "mains low pass",
    "5 V to 3.3 V regulator",
    "voltage divider with OLED",
    "robot arm",
    "low pass 200 Hz or 400 Hz",
    "level shift bidirectional",
    "filter 5v lowpass 10kHz 220nF",
  ])
    a.throws(() => E.parse(q), undefined, q);
  a.throws(() => E.parse("and power the ESP32", x));
  a.throws(() => E.design({ ...x, layers: 3 }));
  a.throws(() => E.design({ ...x, target: 6 }));
  a.throws(() => E.design({ ...x, width: 10 }));
});
test("Adafruit placement provenance and disjoint evaluation", () => {
  a.equal(M.train, 130);
  a.equal(M.held, 26);
  const training = new Set(M.boards.filter((x) => !x.held).map((x) => x.repo));
  a.equal(training.size, 7);
  a.ok(!training.has("Metro-M0-Express"));
  a.equal(M.wins, 21);
});
test("Local gates block shorts, opens, stale evidence and thermal violations", () => {
  const d = E.design(E.parse(E.samples[0]));
  a.throws(() => F.bundle(d, null, true));
  a.throws(() => F.bundle(d, { pass: false }, true));
  a.ok(d.pick.high <= d.spec.target);
  const x = structuredClone(d);
  x.layouts.tracks.push({ ...x.layouts.tracks[0], net: "short" });
  a.match(F.inspect(x, { pass: true }).join(" "), /clearance/);
  const y = structuredClone(d);
  y.layouts.tracks = y.layouts.tracks.filter((t) => t.net !== "OUT");
  a.match(F.inspect(y, { pass: true }).join(" "), /open/);
  d.loads[0].temp = 100;
  a.throws(() => F.bundle(d, { pass: true }, true), /Power/);
});
test("Real ngspice sweeps, KiCad ERC, matching layouts and prototype exports", async (t) => {
  const create = (await import("@o.z/ngspice-wasm")).default,
    cli = spawnSync("kicad-cli", ["version"]).status === 0;
  if (!cli) t.diagnostic("kicad-cli unavailable, external checks omitted");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pcb40-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const s of E.samples.slice(0, 3))
    for (const layers of [2, 4]) {
      const d = E.design({ ...E.parse(s), layers }),
        sim = await E.simulate(create, d);
      a.ok(sim.pass);
      a.throws(() => F.bundle(d, { ...sim, netlist: "other" }, true));
      const changed = structuredClone(sim);
      changed.ac[1][1] += 1;
      a.throws(() => F.bundle(d, changed, true));
      a.equal(sim.ac.length, 81);
      a.deepEqual(F.inspect(d, sim), []);
      const pack = F.bundle(d, sim, true);
      a.equal((pack["fab/PTH.drl"].match(/^X/gm) || []).length, 8);
      a.ok(pack["fab/F.Mask.gbr"].endsWith("M02*\n"));
      for (const l of F.names(layers))
        a.equal(pack["fab/" + l + ".gbr"].match(/D03\*/g).length, 8);
      for (const [file, content] of Object.entries(pack)) {
        const f = path.join(dir, file);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, content);
      }
      if (cli)
        for (const [cmd, sub, extra] of [
          ["sch", "erc", []],
          ["pcb", "drc", ["--schematic-parity"]],
        ]) {
          const r = spawnSync(
            "kicad-cli",
            [
              cmd,
              sub,
              ...extra,
              "--exit-code-violations",
              "-o",
              "report.txt",
              "interface.kicad_" + cmd,
            ],
            { cwd: dir, encoding: "utf8" },
          );
          a.equal(
            r.status,
            0,
            s +
              " " +
              layers +
              " " +
              r.stderr +
              " " +
              (fs.existsSync(dir + "/report.txt")
                ? fs.readFileSync(dir + "/report.txt", "utf8").slice(0, 700)
                : ""),
          );
        }
    }
});

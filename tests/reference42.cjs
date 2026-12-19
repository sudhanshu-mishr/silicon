const test = require("node:test"),
  a = require("node:assert/strict"),
  r = require("../web/reference42");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { execFileSync: run, spawnSync } = require("node:child_process");
const cli = spawnSync("kicad-cli", ["version"]).status === 0;
for (const key of ["rp", "esp"])
  for (const topic of Object.keys(r.roles)) {
    test(key + " " + topic + " editable reference and KiCad parity", (t) => {
      const d = r.generate(key, topic),
        scan = r.inspect(d),
        files = r.bundle(d),
        name = r.source(key).name;
      a.deepEqual(scan.issues, []);
      a.equal(scan.blocked, key === "esp");
      a.ok(scan.traces.length > 300);
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), "k42-"));
      try {
        for (const [f, s] of Object.entries(files)) {
          const p = path.join(folder, f);
          fs.mkdirSync(path.dirname(p), { recursive: true });
          fs.writeFileSync(p, s);
        }
        run("python", ["-m", "py_compile", "bench.py"], { cwd: folder });
        if (!cli) {
          t.diagnostic("KiCad desktop checks omitted");
          return;
        }
        const check = (...args) =>
          run("kicad-cli", args, { cwd: folder, stdio: "pipe" });
        check(
          "sch",
          "erc",
          "--severity-error",
          "--exit-code-violations",
          "-o",
          "erc.txt",
          name + ".kicad_sch",
        );
        check(
          "pcb",
          "drc",
          "--refill-zones",
          "--schematic-parity",
          "--severity-error",
          "-o",
          "drc.txt",
          name + ".kicad_pcb",
        );
        const report = fs.readFileSync(path.join(folder, "drc.txt"), "utf8");
        a.match(report, /Found 0 unconnected pads/);
        a.match(report, /Found 0 Footprint errors/);
        if (key === "rp") a.match(report, /Found 0 DRC violations/);
        else {
          a.match(report, /Found 11 DRC violations/);
          a.match(report, /shorting_items/);
        }
      } finally {
        fs.rmSync(folder, { recursive: true, force: true });
      }
    });
  }
test("lossless placement round trip, broken binding rejected", () => {
  const d = r.generate("rp", "i2c");
  const moved = {
    ...d,
    imported: true,
    pcb: d.pcb.replace("(at 100 100)", "(at 100 100.5)"),
  };
  a.ok(r.inspect(moved).changes.some((x) => x.includes("U3 moved")));
  a.equal(r.bundle(moved)["RP2040_minimal.kicad_pcb"], moved.pcb);
  a.throws(() => r.bundle({ ...d, pcb: d.pcb.replaceAll("GPIO4_SDA", "bad") }));
  a.throws(() => r.bundle({ ...d, sch: d.sch.replaceAll("GPIO4_SDA", "bad") }));
  a.throws(() => r.readBoard("(kicad_pcb"));
});
test("local language routing abstains on unknown or conflicting protocols", () => {
  a.equal(r.interpret("I²C device").chosen, "i2c");
  a.equal(r.interpret("UART and SPI").chosen, null);
  a.equal(r.interpret("zzzzzz").chosen, null);
  a.equal(r.interpret("two wire bus serial data clock").chosen, "i2c");
});

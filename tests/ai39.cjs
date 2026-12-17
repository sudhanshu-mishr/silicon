const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { spawnSync } = require("node:child_process");
const A = require("../web/pcb-ai"),
  B = require("../web/board-core"),
  E = require("../web/electronics"),
  S = require("../web/structural"),
  V = require("../web/validation"),
  suite = require("../web/repair-suite"),
  weights = require("../web/repair-graph.json");
test("PCB intent, goals and hard limits", () => {
  for (const [s, type, threshold, chip, goal] of [
    [
      "Low power paani filter reminder after 670 L on Pico",
      "flow",
      670,
      "Pico",
      "Low power",
    ],
    [
      "Cheap temperature alert above 56 C on Arduino Uno",
      "heat",
      56,
      "Arduino Uno",
      "Low cost",
    ],
    [
      "Compact soil moisture alert below 32% using ESP32",
      "soil",
      32,
      "ESP32",
      "Small area",
    ],
    ["Fast RO filter at 124 L ESP32", "flow", 124, "ESP32", "Fast response"],
    ["Battery plant watering on Pico", "soil", 30, "Pico", "Low power"],
  ]) {
    const p = A.plan(s);
    assert.deepEqual(
      [p.c.type, p.c.threshold, p.c.chip, p.goal],
      [type, threshold, chip, goal],
    );
    assert.deepEqual(E.checks(p.c), []);
    assert.ok(p.count > 0);
  }
  for (const text of [
    "robot camera",
    "filter with a mains pump",
    "heat alert at 220 C",
    "soil moisture 200%",
    "temperature on Pico 5 V",
    "filter under ₹20",
    "soil and heat alert",
    "drone",
    "medical alarm",
    "temperature 90 F",
    "temperature below 30 Celsius",
    "filter at 500 L and 600 L",
    "soil alert with STM32",
  ])
    assert.throws(() => A.plan(text), undefined, text);
});
function combinations() {
  const out = [];
  for (const [type, profile] of Object.entries(B.profiles))
    for (const chip of B.chips)
      for (const outputs of ["LED only", "buzzer only", "LED and buzzer"]) {
        const p = A.plan(type + " " + outputs, "Balanced", chip);
        assert.equal(p.c.chip, chip);
        assert.equal(p.c.led, outputs !== "buzzer only");
        assert.equal(p.c.buzzer, outputs !== "LED only");
        out.push(p);
      }
  return out;
}
test("All 27 adapter combinations pass local net and geometry checks", () => {
  for (const p of combinations()) {
    const d = p.layout;
    assert.deepEqual(A.inspect(d), []);
    const z = A.bundle(p);
    assert.ok(z["interface.kicad_pcb"].includes("(segment"));
    assert.deepEqual(
      B.validate(JSON.parse(z["board.json"]).design),
      B.validate(p.c),
    );
    const broken = structuredClone(d);
    broken.traces = broken.traces.filter((t) => t.net !== d.parts[0].signal);
    assert.throws(() => A.kicad(broken), /disconnected/);
    const short = structuredClone(d);
    short.traces.push({ ...d.traces[0], net: "GND" });
    assert.throws(() => A.kicad(short), /too close/);
  }
});
test(
  "KiCad CLI checks every physical adapter variant",
  { skip: spawnSync("kicad-cli", ["version"]).status !== 0 },
  () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pcb39-"));
    try {
      for (const [i, p] of combinations().entries()) {
        const f = path.join(tmp, "interface.kicad_pcb"),
          log = f + ".txt";
        fs.mkdirSync(path.join(tmp, "Silicon.pretty"), { recursive: true });
        for (const [name, data] of Object.entries(A.bundle(p)))
          fs.writeFileSync(path.join(tmp, name), data);
        const erc = spawnSync(
          "kicad-cli",
          [
            "sch",
            "erc",
            "--exit-code-violations",
            "-o",
            log,
            path.join(tmp, "interface.kicad_sch"),
          ],
          { encoding: "utf8" },
        );
        assert.equal(erc.status, 0, erc.stdout + erc.stderr);
        const r = spawnSync(
          "kicad-cli",
          [
            "pcb",
            "drc",
            "--schematic-parity",
            "--exit-code-violations",
            "-o",
            log,
            f,
          ],
          { encoding: "utf8" },
        );
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.match(fs.readFileSync(log, "utf8"), /Found 0 unconnected/);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  },
);
test("Graph data provenance, expanded checks and reproducible engine comparison", async () => {
  assert.deepEqual(
    weights.sources.map((x) => x[0]),
    ["alexforencich/verilog-axis", "alexforencich/verilog-ethernet"],
  );
  const iv = await (await import("iverilog-wasm")).Icarus.load();
  const baseline = {
    model: {
      ...require("../web/diagnosis-model.json"),
      wave: require("../web/wave-model.json"),
    },
    rows: require("../web/history.json").rows,
  };
  try {
    const demo = await S.solve(iv, suite.demo(), weights);
    assert.ok(demo.rejected[0].first);
    assert.ok(demo.winner);
    const wins = [],
      old = [];
    for (const j of suite.jobs(require("../web/validation.json"), V)) {
      const r = await S.solve(iv, j, weights, baseline);
      assert.ifError(r.baselineError);
      if (r.winner) wins.push(j.key);
      if (r.previous) old.push(j.key);
    }
    assert.deepEqual(wins, [
      "imm",
      "rf",
      "rx",
      "test0",
      "test1",
      "test2",
      "test5",
    ]);
    assert.deepEqual(old, []);
  } finally {
    iv.terminate();
  }
});

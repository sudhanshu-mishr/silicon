const { test } = require("node:test");
const assert = require("node:assert/strict");
const B = require("../web/board-core.js");
const R = require("../web/rtl-core.js");
const flow = B.generate("Water purifier alarm at 20 L on Arduino Uno");
test("prompt templates and project import", () => {
  assert.equal(flow.threshold, 20);
  assert.equal(flow.chip, "Arduino Uno");
  for (const p of Object.values(B.profiles)) {
    const c = B.generate(p.prompt);
    assert.deepEqual(B.validate(JSON.parse(JSON.stringify(c))), c);
  }
  assert.throws(() => B.generate("Unrecognized task"));
  assert.throws(() => B.generate("soil alarm 112%"));
  assert.throws(() => B.generate("flow at 10%"));
  assert.throws(() => B.validate({ ...flow, chip: "<svg>" }));
  assert.throws(() => B.validate({ ...flow, positions: {} }));
});
test("threshold, power, reset and missing component recovery", () => {
  let v = B.advance(flow, 0, 10, "none");
  assert.equal(B.evaluate(flow, v).led, false);
  assert.equal(B.advance(flow, v, 10, "power"), 10);
  assert.equal(B.advance(flow, v, 10, "sensor"), 10);
  assert.equal(B.evaluate(flow, v, "sensor").alarm, true);
  v = B.advance(flow, v, 10, "none");
  assert.equal(B.evaluate(flow, v).led, true);
  assert.equal(B.evaluate(flow, v, "power").buzzer, false);
  assert.equal(B.evaluate(flow, v, "led").buzzer, true);
  assert.equal(B.advance(flow, v, 10, "reset"), 0);
  const broken = {
    ...flow,
    sensor: false,
    led: false,
    buzzer: false,
    reset: false,
  };
  assert.equal(B.issues(broken).length, 3);
  assert.equal(B.issues(B.rescue(broken)).length, 0);
  assert.equal(B.compare(flow, broken).length, 4);
  assert.ok(B.verify(flow).every((x) => x[1]));
  assert.match(B.report(flow), /Arduino Uno/);
  const soil = B.generate("Soil moisture at 30% LED only");
  assert.equal(B.evaluate(soil, 31).alarm, false);
  assert.equal(B.evaluate(soil, 30).led, true);
  assert.equal(B.evaluate(soil, 30).buzzer, false);
  assert.ok(B.verify(soil).some((x) => !x[1]));
});
test("measurement replay flags unexpected outputs", () => {
  const rows = B.replay(flow, "reading,led,buzzer\n19,0,0\n20,1,0");
  assert.deepEqual(rows[0].errors, []);
  assert.deepEqual(rows[1].errors, ["buzzer expected 1"]);
  assert.throws(() => B.replay(flow, "reading,led,buzzer\n19,X,1"));
});
test("generated alarm RTL matches each behavioral model", async (t) => {
  const { Icarus } = await import("iverilog-wasm");
  const engine = await Icarus.load();
  t.after(() => engine.terminate());
  for (const p of Object.values(B.profiles)) {
    const c = B.generate(p.prompt);
    const src = B.rtl(c);
    const out = R.analyze(
      await engine.run(R.options({ "alarm.sv": src }, "tb", true)),
    );
    assert.equal(out.status, "Passed", out.log.slice(0, 300));
    assert.equal(out.checks.length, 6 * (2 + B.nets(c).length));
  }
});

const { test } = require("node:test"),
  assert = require("node:assert/strict");
const M = require("../web/ml-core"),
  D = require("../web/dense"),
  RTL = require("../web/rtl-core"),
  demo = require("../web/ml-demo"),
  R = require("../web/model-reader");
const m = M.analyze(R.parse("m.onnx", Buffer.from(demo.onnx, "base64")));
const A = require("../web/architect");
test("parse numeric constraints and reject unsupported requests", () => {
  const x = A.compile("12-bit classifier within 5.5 us, 4 lanes on HX8K", m);
  assert.equal(x.spec.target, "hx8k");
  assert.equal(A.parse("Make a water purifier alarm when it reaches 500L").threshold, 500);
  assert.equal(x.eligible.length, 1);
  assert.equal(x.eligible[0].cycles, 63);
  for (const s of [
    "build CPU", "alarm at 200, 8-bit", "alarm at 10 with SPI",
    "moving average 3 samples", "classifier within 1 cycle", "classifier 32-bit",
    "classifier -4 lanes", "dot product [1.5]", "alarm at 5, 8-bit 12-bit",
  ]) assert.throws(() => A.compile(s, m), s);
  assert.equal(A.budget(10, 2000, 300, 100).total, 23100);
  assert.throws(() => A.budget(-1, 0, 0, 0));
});
test("integer window averages floor negative results, dot products saturate and threshold is inclusive", () => {
  for (const s of ["64 sample moving average 8-bit", "dot product [0.5, -2] 8-bit F2", A.examples[0]]) {
    const a = A.compile(s, m);
    const p = a.build(a.eligible[0]);
    assert.ok(p.core.report.count);
    if (s.includes("alarm")) assert.deepEqual(a.expected, [0,0,0,1,1,1]);
    if (s.includes("dot")) assert.deepEqual(a.expected.slice(0,3), [0,-128,127]);
    if (s.includes("average")) assert.equal(p.core.report.outputShift, 6);
  }
});
test("simulate core alternatives and board interfaces for all four prompt families", async t => {
  const { Icarus } = await import("iverilog-wasm");
  const iv = await Icarus.load();
  t.after(() => iv.terminate());
  const run = async files => RTL.analyze(await iv.run(RTL.options(files, "tb", false)));
  for (const prompt of [...A.examples, "64 samples moving average 8-bit registered prefetch", "dot product [1] 8-bit"]) {
    const a = A.compile(prompt, m);
    for (const plan of a.eligible.slice(0,3)) {
      const { core, board } = a.build(plan);
      const result = D.verdict(core.report, await run(core.files));
      assert.ok(result.ok, prompt + " " + result.message);
      if (plan === a.eligible[0]) {
        const out = await run({...board.files, ...board.test});
        assert.equal(out.status, "Passed", prompt + " " + out.log.slice(-320));
        assert.equal(out.checks.length, core.report.input + core.report.output + 6);
      }
    }
  }
});

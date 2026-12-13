const { test } = require("node:test"),
  assert = require("node:assert/strict");
const D = require("../web/dense"),
  M = require("../web/ml-core"),
  R = require("../web/model-reader"),
  demo = require("../web/ml-demo"),
  RTL = require("../web/rtl-core"),
  S = require("../web/synthesis-core"),
  zip = require("fflate");
const m = M.analyze(R.parse("demo.onnx", Buffer.from(demo.onnx, "base64")));
const samples = M.csv(m, demo.rows.join("\n")),
  layers = D.network(m),
  plans = D.plans(layers, 12);
const A = require("../web/advisor");
const scan = A.scan(layers, samples);
const limits = {
  goal: "area",
  lanes: 4,
  cycles: 100,
  rom: 4096,
  memory: "auto",
  pipeline: "auto",
  agree: 100,
  accuracy: 95,
  mhz: 12,
  baud: 115200,
};
test("reproducible reference mismatch, wire floor and feasible frontier", () => {
  const { best, flip, wireUs, frontier, witness } = A.rank(scan.rows, limits);
  assert.equal(scan.rows.length, 576);
  assert.equal(best.agreement, 100);
  assert.equal(best.bits, 12);
  assert.equal(witness.bits, 8);
  assert.deepEqual(flip, { row: 43, ref: 2, q: 0 });
  assert.equal(wireUs, 15625);
  assert.ok(frontier.includes(best));
  assert.ok(best.activity > 0);
  assert.equal(
    A.rank(scan.rows, { ...limits, baud: 57600 }).wireUs,
    wireUs * 2,
  );
});
test("impossible constraints report exact single-limit fixes and never pick a failed candidate", () => {
  const a = A.rank(scan.rows, { ...limits, cycles: 60 });
  assert.equal(a.best, undefined);
  assert.equal(a.repairs.cycles, 3);
  const b = A.rank(scan.rows, { ...limits, cycles: 1, rom: 1 });
  assert.deepEqual(b.repairs, {});
});
test("activity counts transitions from zero and ignores unused cycles", () => {
  const x = A.scan(
    [{ k: 2, n: 1, weights: [1, 1], bias: [0], relu: false }],
    [{ x: [1, 3], label: 0 }],
  );
  assert.equal(x.rows[0].activity, 2);
  assert.equal(x.rows.find((r) => r.lanes === 2).activity, 3);
});
test("prefetched ROM and prediction witness replay match all reference scores in hardware simulation", async (t) => {
  const { Icarus } = await import("iverilog-wasm");
  const iv = await Icarus.load();
  t.after(() => iv.terminate());
  const { best, witness } = A.rank(scan.rows, limits);
  for (const r of [
    best,
    witness,
    ...plans.map((p) => ({ ...p, frac: 6, bits: 12, sync: true })),
  ]) {
    const project = D.build(layers, r.bits, r.frac, r, samples);
    const out = RTL.analyze(
      await iv.run(RTL.options(project.files, "tb", false)),
    );
    const result = D.verdict(project.report, out);
    assert.ok(result.ok, result.message);
    if (r === best || r === witness)
      assert.equal(
        +out.checks.find((c) => +c.cycle === 42 && c.signal === "class").actual,
        r === best ? 2 : 0,
      );
  }
});

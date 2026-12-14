const { test } = require("node:test"),
  assert = require("node:assert/strict");
const E = require("../web/explorer"),
  A = require("../web/architect");
test("exclude failed, dominated and unpriced designs under a budget", () => {
  const a = { cycles: 40, peak: 0.5, activity: 200, state: "Fits", price: 800 };
  const b = { ...a, cycles: 45, peak: 0.4, price: 600 };
  const rows = [
    a,
    b,
    { ...a, cycles: 44 },
    { ...a, cycles: 1, state: "Over lut" },
    { ...a, cycles: 2, state: "Failed" },
  ];
  assert.deepEqual(E.rank(rows, "cycles"), [a, b]);
  assert.equal(E.rank(rows, "peak")[0], b);
  assert.equal(E.rank(rows, "price")[0], b);
  assert.deepEqual(E.rank([...rows, { ...a, price: 0 }], "cycles", 700), [b]);
  assert.deepEqual(E.rank(rows, "cycles", 500), []);
});
test("competing SoCs pass the same reference and measure switching", async (t) => {
  const { Icarus } = await import("iverilog-wasm");
  const iv = await Icarus.load();
  t.after(() => iv.terminate());
  const d = A.compile(A.examples[0]),
    plans = E.shortlist(d, 4);
  assert.equal(plans.length, 2);
  for (const p of plans) {
    const { metrics } = await E.measure(d, p, iv, () => {});
    assert.equal(metrics.checks, 60);
    assert.ok(metrics.activity > 0);
    assert.equal(metrics.cycles, p.pipe ? 41 : 39);
  }
  assert.equal(
    E.shortlist(A.compile("dot product [1, 2] 2 lanes direct"), 3).length,
    1,
  );
});

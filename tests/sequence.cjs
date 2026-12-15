const test = require("node:test"),
  assert = require("node:assert/strict"),
  S = require("../web/sequence"),
  R = require("../web/rtl-core"),
  G = require("../web/structure"),
  weights = require("../web/structure.json");
test("Check a fault, search edits at 24 steps and independently replay in Icarus", async (t) => {
  const { runYosys } = await import("@yowasp/yosys"),
    { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  for (const key of Object.keys(S.specs)) {
    const [gold, bad] = S.specs[key][2];
    const fail = await S.check(runYosys, key, bad, 12);
    assert.ok(fail.fail >= 1, key);
    const fixed = await S.repair(
      runYosys,
      key,
      bad,
      12,
      key === "FIFO" ? {} : { [gold]: 1 },
    );
    assert.equal(fixed.n, 24);
    assert.equal(fixed.proved, true);
    assert.equal(fixed.op, gold);
    assert.equal(fixed.tried.length, key === "FIFO" ? 3 : 1);
    // Independent reference checks for the example stimulus (byte A5 or ADDI +5).
    const y = fixed.rows.map((r) => r.got);
    if (key === "FIFO")
      assert.deepEqual(y.slice(2, 6), [0x1a5, 0x2a5, 0x1a5, 0]);
    if (key === "FSM") assert.deepEqual(y.slice(2, 5), [1, 2, 0]);
    if (key === "RV32I") assert.ok(y.slice(2).every((v) => v === 5));
    if (key === "UART")
      assert.deepEqual(
        y.slice(2, 13).map((v) => v & 1),
        [0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1],
      );
    if (key === "SPI") {
      assert.deepEqual(
        y
          .slice(2, 18)
          .filter((_, i) => i % 2)
          .map((v) => v & 7),
        [3, 2, 3, 2, 2, 3, 2, 3],
      );
      assert.equal(y[18], 4);
    }
    if (key === "I2C") {
      assert.deepEqual(
        y
          .slice(2, 20)
          .filter((_, i) => i % 2)
          .map((v) => v & 15),
        [8, 10, 8, 10, 10, 8, 10, 8, 8],
      );
      assert.equal(y[20], 5);
    }
    for (const r of [fail, fixed]) {
      const run = R.analyze(await iv.run(R.options(S.files(r), "tb", false)));
      assert.equal(
        run.status,
        r.proved ? "Passed" : "Failed",
        key + " " + run.log.slice(-200),
      );
      assert.equal(run.checks.length, r.n - 1);
      run.checks.forEach((c, i) =>
        assert.equal(+c.actual, r.rows[i + 1].got, key + " step " + (i + 2)),
      );
    }
  }
});
test("graph ranking honors sequential cuts and rejects loops", () => {
  const g = {
    nodes: ["input", "$add", "$mux", "$dff", "$not", "output"].map((type) => ({
      type,
    })),
    edges: [0, 1, 2, 3, 4].map((from) => ({ from, to: from + 1, bits: 4 })),
  };
  const r = G.rank(g, weights.model);
  assert.equal(r.depth, 2);
  assert.equal(r.deepest, 2);
  assert.ok(r.picks.every((p) => Number.isFinite(p.score)));
  g.edges.push({ from: 2, to: 1, bits: 1 });
  assert.throws(() => G.encode(g), /Feedback/);
  assert.equal(
    Object.values(weights.sources).reduce((a, c) => a + c.files.length, 0),
    weights.metrics.train + weights.metrics.test + weights.metrics.validation,
  );
});

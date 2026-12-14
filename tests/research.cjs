const { test } = require("node:test"),
  assert = require("node:assert/strict");
const R = require("../web/research"),
  D = require("../web/reduction"),
  RTL = require("../web/rtl-core"),
  P = require("../web/reductions.json");
test("unique faulty RTL, stable seeds, grouped splits and trace features", () => {
  const rows = R.dataset(8192, 42);
  assert.equal(new Set(rows.map((r) => R.rtl(r))).size, 8192);
  const groups = new Map();
  for (const r of rows) {
    const k = r.constants.join();
    if (groups.has(k)) assert.equal(groups.get(k), r.split);
    groups.set(k, r.split);
    assert.ok(r.x[16] > 0);
    assert.deepEqual(r.x, R.features(r.expected, r.actual, r.constants));
  }
  assert.equal(groups.size, 2048);
  assert.deepEqual(R.dataset(1024, 42), rows.slice(0, 1024));
  assert.throws(() => R.dataset(123, 123));
});
test("LoRA freezes both affine layers, learns nonzero deltas and round trips through JSON", () => {
  const rows = R.dataset(1024, 42),
    settings = { rank: 2, seed: 42, epochs: 6 };
  const { versions, best } = R.train(rows, settings);
  const [base, full, adapter] = versions;
  assert.equal(adapter.trainable, 112);
  assert.equal(full.trainable, 404);
  assert.equal(
    best,
    versions.slice().sort((a, b) => a.validation.loss - b.validation.loss)[0]
      .name,
  );
  for (const [i, l] of adapter.model.entries()) {
    assert.deepEqual(l.w, base.model[i].w);
    assert.deepEqual(l.b, base.model[i].b);
    assert.ok(l.B.flat().some((v) => v !== 0));
    assert.equal(l.A.length, 2);
  }
  assert.ok(adapter.test.loss < base.test.loss);
  assert.deepEqual(
    R.metrics(
      JSON.parse(JSON.stringify(adapter.model)),
      rows.filter((r) => r.split === "test"),
    ),
    adapter.test,
  );
  assert.throws(() => R.train(rows, { ...settings, rank: 0 }));
});
test("Icarus checks each fault type at each stage and all four reduction architectures", async (t) => {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  const run = async (files) =>
    RTL.analyze(await iv.run(RTL.options(files, "tb", false)));
  for (const r of R.dataset(1024, 42).slice(0, 16))
    for (const clean of [false, true]) {
      const tr = await run(R.faultFiles(r, clean));
      assert.equal(tr.status, clean ? "Passed" : "Failed", tr.log.slice(-240));
      assert.deepEqual(
        tr.checks.map((x) => +x.actual),
        clean ? r.expected : r.actual,
      );
    }
  for (const c of D.configs(10, 12)) {
    const tr = await run(D.make(c));
    assert.equal(tr.status, "Passed");
    assert.equal(tr.checks.length, 64);
  }
});
test("PPA labels, held-out width metrics, Pareto search and numeric bounds", () => {
  assert.equal(P.rows.length, 120);
  const b = R.benchmark(P.rows);
  assert.equal(b.n, 20);
  assert.ok(b.mae.cells < 10 && b.mae.activity < 1 && b.mae.levels < 2);
  for (const bits of D.widths)
    for (const n of D.sizes)
      for (const goal of ["cells", "levels", "activity", "latency"]) {
        const options = R.discover(b.model, bits, n, goal);
        assert.equal(options.length, 4);
        assert.ok(options[0].front);
        assert.equal(
          options[0][goal],
          Math.min(...options.map((x) => x[goal])),
        );
      }
  assert.throws(() => D.make({ bits: 3, n: 9, tree: false, pipe: true }));
});
test("portable scoring uses only paired traces and circuit constants", () => {
  const score = require("../training/predict.cjs");
  const rows = R.dataset(1024, 7),
    trace = rows.find((r) => r.split === "test");
  const bundle = JSON.parse(
    JSON.stringify({
      format: "silicon-stage-v1",
      ...R.train(rows, { seed: 7, epochs: 2, rank: 2 }),
    }),
  );
  const results = score(bundle, { ...trace, stage: -1, x: null });
  assert.equal(results.length, 3);
  assert.deepEqual(
    results[2].probabilities,
    R.predict(bundle.versions[2].model, trace.x).p,
  );
  assert.throws(() => score(bundle, { ...trace, actual: trace.expected }));
  assert.throws(() => score(bundle, { ...trace, constants: [256] }));
});

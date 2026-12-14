const test = require("node:test"),
  assert = require("node:assert/strict");
const L = require("../web/intelligence"),
  A = require("../web/architect"),
  E = require("../web/explorer");
const { models } = require("../training/ranker.json");
const b = {
  checks: [{}, {}],
  bad: [{ actual: "3", expected: "7", signal: "private_signal" }],
};
const fail = {
    reason: "Change operator",
    from: "|",
    to: "&",
    score: 1,
    verdict: "Still fails",
    regressions: 1,
    preferred: true,
  },
  win = {
    ...fail,
    to: "^",
    verdict: "Candidate",
    regressions: 0,
    preferred: false,
  };
test("calibration trains on 3-bit trials and ranks unseen 4-bit faults", async (t) => {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  const r = await L.lab(iv, () => {}, models);
  assert.equal(r.samples.length, 12);
  assert.equal(r.tests, 6);
  assert.equal(r.trained, 6);
  assert.ok(r.trained > r.base);
  assert.equal(L.merge(r.samples, r.samples).length, 12);
});
test("failure history changes order without changing candidate set, hides source and excludes ambiguous evidence", () => {
  const rows = L.repairRows(b, {
    repair: true,
    results: [
      fail,
      win,
      { ...win, pair: fail },
      { ...win, verdict: "Inconclusive" },
      {
        reason: "Invert branch condition",
        from: "secret_branch",
        verdict: "Candidate",
      },
    ],
  });
  assert.equal(rows.length, 3);
  assert.doesNotMatch(JSON.stringify(rows), /secret|private_signal/);
  const edits = [fail, win];
  assert.deepEqual(
    L.teachOrder(rows, b, edits).map((x) => x.to),
    ["^", "&"],
  );
  assert.equal(L.teachOrder([], b, edits), edits);
  assert.deepEqual(L.repairRows(b, { repair: false, results: [win] }), []);
});
test("FPGA evidence respects precision, device, constraints, failed fits and user priorities", () => {
  const d = A.compile("dot product [1,2,3,4] 12-bit on up5k"),
    plans = E.shortlist(d, 3);
  const rows = L.designRows(
    plans.map((plan, i) => ({
      design: d,
      plan,
      state: i === 0 ? "Over lut" : "Fits",
      checks: 10,
      count: 1,
      use: { lut: 10 },
      cycles: 30 + i,
      activity: 200,
      peak: [1.4, 0.8, 0.4][i],
    })),
  );
  assert.equal(L.prioritize(rows, d, plans, "cycles")[0].plan, plans[1]);
  assert.equal(L.prioritize(rows, d, plans, "peak")[0].plan, plans[2]);
  for (const change of [{ bits: 8 }, { target: "hx8k" }])
    assert.ok(
      L.prioritize(
        rows,
        { ...d, spec: { ...d.spec, ...change } },
        plans,
        "peak",
      ).every((x) => !x.estimate),
    );
  assert.equal(L.prioritize(rows, d, [plans[0]], "cycles").length, 1);
  assert.deepEqual(L.designRows([{ state: "Failed", checks: 1 }]), []);
});
test("learning requires consent, can pause and forget, and records repeat faults without retaining logs", () => {
  let value;
  global.localStorage = {
    getItem: () => value,
    setItem: (k, v) => (value = v),
  };
  const d = { spec: { kind: "alarm" } },
    tr = { ok: false, cycles: 9, checks: 4, trap: true, log: "private" };
  assert.equal(L.firmware(tr, d), "");
  assert.equal(value, undefined);
  L.persist({ enabled: true, rows: [] });
  assert.match(L.firmware(tr, d), /alignment/);
  assert.match(L.firmware(tr, d), /Seen before/);
  assert.equal(L.memory().length, 1);
  assert.doesNotMatch(value, /private/);
  L.persist({ ...L.state(), enabled: false });
  assert.deepEqual(L.memory(), []);
  assert.equal(L.state().rows.length, 1);
  assert.equal(L.record([{ ok: true }]), false);
  L.persist({ enabled: false, rows: [] });
  assert.equal(L.state().rows.length, 0);
  assert.equal(
    L.merge(
      [],
      Array.from({ length: 300 }, (_, i) => ({ i })),
    ).length,
    256,
  );
});
test("real adder repair moves ahead of rejected edits and still requires simulation", async (t) => {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  const I = require("../web/inspect"),
    R = require("../web/rtl-core");
  const run = async (files) =>
    R.analyze(await iv.run(R.options(files, "tb", false)));
  const baseline = await run(R.demo);
  const search = (rows) =>
    I.experiment(
      R.demo,
      I.parse(R.demo).get("tb"),
      baseline,
      run,
      () => {},
      models,
      (changes) => L.teachOrder(rows, baseline, changes),
    );
  const original = await search([]);
  const evidence = L.repairRows(baseline, original);
  const repeat = await search(evidence);
  assert.equal(original.results[0].verdict, "Still fails");
  assert.equal(repeat.results[0].verdict, "Candidate");
  assert.equal(repeat.results[0].matched, 16);
  assert.equal(repeat.results.length, original.results.length);
  assert.equal(
    L.merge(evidence, L.repairRows(baseline, repeat)).length,
    evidence.length,
  );
});

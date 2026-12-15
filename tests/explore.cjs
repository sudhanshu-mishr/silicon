const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  X = require("../web/explore"),
  S = require("../web/soc"),
  db = require("../web/sky-cells.json");
const cfg = {
  brief: "Dot product with weights [1, -2, 3, 1], 8-bit",
  goal: "balanced",
  limit: 100000,
  deadline: 100,
  trials: 3,
};
test("CUSTOM-0 bounds and isolation", () => {
  assert.deepEqual(
    S.assemble("xpush x4, 3\nxstart\nxwait x6", 4).listing.map((x) => x.hex),
    ["0032000b", "0000100b", "0000230b"],
  );
  assert.throws(() => S.assemble("xpush x1,4", 4));
  assert.throws(() => S.assemble("xwait x3"));
  assert.throws(() => S.assemble("xstart x2", 4));
});
test("LinUCB learns from rejection, reduces uncertainty and changes preference", () => {
  const a = X.compile(cfg),
    p = X.policy(),
    [first, last] = [a.plans[0], a.plans.at(-1)],
    before = p.predict(first);
  p.update(first, -1);
  assert.ok(p.predict(first).bonus < before.bonus);
  assert.ok(p.predict(first).mean < 0);
  assert.ok(p.predict(last).score > p.predict(first).score);
  assert.throws(() =>
    X.compile({ ...cfg, brief: "classifier 8-bit within 200 cycles" }),
  );
});
test("search includes gate simulation, audited CPU runs, evidence and budget checks", async (t) => {
  const iv = await (await import("iverilog-wasm")).Icarus.load();
  t.after(() => iv.terminate());
  const run = (await import("@yowasp/yosys")).runYosys;
  const rows = await X.search(cfg, null, { iv, run, db }, (x) => {
    if (x.files) assert.match(x.files["custom/firmware.S"], /xstart/);
  });
  assert.equal(rows.length, 3);
  assert.equal(
    new Set(rows.map((r) => [r.plan.pipe, r.plan.lanes].join())).size,
    3,
  );
  for (const x of rows) {
    assert.deepEqual(x.reasons, []);
    assert.equal(x.confidence, 100);
    assert.equal(x.checks.gates, x.checks.rtl);
    assert.ok(x.traces[1].cycles < x.traces[0].cycles);
    assert.ok(x.hist.sky130_fd_sc_hd__dfxtp_1 > 0);
    assert.equal(X.evaluate(x, { ...cfg, limit: 1 }).reward, -1);
    assert.equal(
      X.evaluate({ ...x, checks: { ...x.checks, gates: 0 } }, cfg).confidence,
      75,
    );
  }
  assert.equal(X.winner(rows).reward, Math.max(...rows.map((x) => x.reward)));
  assert.equal(
    X.winner(rows.map((x) => X.evaluate(x, { ...cfg, deadline: 1 }))),
    undefined,
  );
});

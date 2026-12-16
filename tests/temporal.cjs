const test = require("node:test"),
  assert = require("node:assert/strict"),
  T = require("../web/temporal"),
  L = require("../web/repair-loop"),
  B = require("../web/benchmark"),
  db = require("../web/benchmarks.json"),
  history = require("../web/history.json").rows,
  model = {
    ...require("../web/diagnosis-model.json"),
    wave: require("../web/wave-model.json"),
  };
async function setup(t) {
  const iv = await (await import("iverilog-wasm")).Icarus.load();
  t.after(() => iv.terminate());
  const { runYosys } = await import("@yowasp/yosys");
  return {
    iv,
    runYosys,
    solve: (j) => T.solve(iv, model, j, () => {}, [], history, runYosys),
  };
}
test("CEGIS rejects an OR overfit and adds a replayable distinguishing vector", async (t) => {
  const { solve, iv } = await setup(t),
    job = T.challenge(),
    r = await solve(job);
  assert.equal(r.edit.to, "a & b");
  assert.deepEqual(
    r.proofs.map((x) => x.proved),
    [false, true],
  );
  assert.equal(r.added, 1);
  assert.equal(
    (await L.benches(iv, { ...r.fixed, ...r.extra }, ["tb_witness_1"])).passed,
    true,
  );
  const weak = T.challenge();
  weak.files["pair.v"] = weak.files["pair.v"].replace("^", "|");
  const result = await solve(weak);
  assert.equal(result.added, 1);
  assert.equal(result.proofs.at(-1).proved, true);
  assert.ok(result.fixed);
});
test("temporal register activity, transitions and bounded proof", async (t) => {
  const { solve } = await setup(t),
    r = await solve(T.fsm());
  assert.deepEqual(
    r.temporal.edges.map((e) => [e.from, e.to]),
    [
      ["IDLE", "BUSY"],
      ["BUSY", "IDLE"],
    ],
  );
  assert.ok(r.temporal.drivers.some((d) => d.name.endsWith(".state")));
  assert.equal(r.proofs.at(-1).steps, 8);
  assert.equal(r.proofs.at(-1).proved, true);
});
test("transfer requires a matching historical context", async (t) => {
  const { solve } = await setup(t),
    job = T.transfer(),
    src = L.design(job.files).src;
  assert.equal(T.propose(src, job.top, []).length, 0);
  const r = await solve(job);
  assert.equal(r.edit.origin.repo, "openhwgroup/cv32e40p");
  assert.equal(r.proofs[0].proved, true);
  assert.equal(
    T.transitions({ "x.v": "// case (s)\n// A: s<=B;\n// endcase" }).length,
    0,
  );
});
test("pre-fix AXI hypotheses run without access to upstream patches and pass separate tests", async (t) => {
  const { solve, iv, runYosys } = await setup(t);
  for (const k of ["frame", "keep", "mask", "pause"]) {
    const j = L.historical(db, k);
    const r = await solve({
      files: j.files,
      top: j.top,
      key: k,
      history: { project: j.history.project },
    });
    assert.ok(r.fixed, k);
    assert.equal(r.trials[0].remaining, 0);
    assert.equal(Object.keys(r.extra).length, 2);
    for (const top of r.tops)
      assert.equal(r.fixed[top + ".sv"], j.files[top + ".sv"]);
    const files = { ...r.fixed, ...r.extra },
      tops = B.projectTops(files);
    assert.equal((await L.benches(iv, files, tops)).passed, true);
    assert.equal(
      (await L.benches(iv, { ...files, ...j.gold }, tops)).passed,
      true,
    );
    if (k === "keep") {
      assert.equal((await T.audit(runYosys, j, r.fixed)).proved, true);
      assert.equal((await T.audit(runYosys, j, j.files)).proved, false);
    }
  }
});

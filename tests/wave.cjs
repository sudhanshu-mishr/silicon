const test = require("node:test"),
  assert = require("node:assert/strict"),
  L = require("../web/repair-loop"),
  W = require("../web/wave-rank"),
  D = require("../web/diagnosis"),
  E = require("../web/equivalence"),
  model = {
    ...require("../web/diagnosis-model.json"),
    wave: require("../web/wave-model.json"),
  };
test("wave features preserve ordering and normalized short windows", () => {
  const a = W.features([
      [0, 1],
      [0, 0],
    ]),
    b = W.features([
      [0, 0],
      [0, 1],
    ]);
  assert.equal(a.length, 15);
  assert.equal(a[7], 1);
  assert.equal(a[0], b[0]);
  assert.notDeepEqual(a, b);
  assert.equal(model.wave.test.operators.n, 52);
});
test("two-site repair passes unchanged benches and SAT while original yields counterexample", async (t) => {
  const iv = await (await import("iverilog-wasm")).Icarus.load();
  t.after(() => iv.terminate());
  const { runYosys } = await import("@yowasp/yosys");
  const job = L.dual(),
    r = await L.run(iv, model, job);
  assert.equal(r.edit.changes.length, 2);
  assert.equal(r.total, 64);
  assert.ok(r.negatives.length);
  for (const top of r.tops)
    assert.equal(r.fixed[top + ".sv"], job.files[top + ".sv"]);
  const graph = D.graph(L.design(job.files).src, job.top, ["y"]);
  const negative = r.negatives[0];
  assert.ok(
    D.rank(model, graph, [negative]).some((n) =>
      n.options.some((o) => o.boost < 0),
    ),
  );
  const reference = {
    top: job.top,
    files: {
      "ref.v":
        "module datapath(input [7:0] a,b,output [7:0] y); assign y=(a+b)^8'h5a; endmodule",
    },
  };
  for (const files of [job.files, r.fixed]) {
    const v = await E.analyze(runYosys, {
      reference,
      candidate: { top: job.top, files: L.design(files).src },
      settings: { steps: 8 },
    });
    assert.equal(v.proved, files === r.fixed);
    if (!v.proved)
      assert.notDeepEqual(v.rows[v.fail].expected, v.rows[v.fail].actual);
  }
});
test("historical regressions reproduce before replay and reconstruct upstream revisions", async (t) => {
  const db = require("../web/benchmarks.json"),
    iv = await (await import("iverilog-wasm")).Icarus.load();
  t.after(() => iv.terminate());
  for (const k of ["frame", "keep", "mask", "pause"]) {
    const j = L.historical(db, k);
    const r = await L.run(iv, model, { files: j.files, top: j.top });
    assert.ok(r.failed > 0);
    assert.ok(r.trials.length <= 36);
    const u = await L.investigate(iv, j);
    assert.equal(u.status, "Passed");
    assert.ok(u.kept.length > 0);
    if (k === "frame") assert.deepEqual(u.kept, [73, 81]);
  }
});

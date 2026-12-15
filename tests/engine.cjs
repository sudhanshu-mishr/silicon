const test = require("node:test"),
  assert = require("node:assert/strict"),
  F = require("../web/forge"),
  A = require("../web/attention"),
  C = require("../web/circuits"),
  RTL = require("../web/rtl-core"),
  weights = require("../web/attention.json"),
  z = require("node:zlib"),
  crypto = require("node:crypto");
test("SAT proofs and independent Icarus traces across the reduction language", async (t) => {
  const { runYosys } = await import("@yowasp/yosys"),
    { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  assert.throws(() => F.parse("sum 12 32-bit inputs"));
  assert.throws(() => F.parse("sum 4 4-bit; write_json"));
  for (const op of Object.keys(F.ops))
    for (const shape of F.shapes) {
      const d = F.make(op + " 4 4-bit inputs", shape);
      assert.ok((await F.prove(runYosys, d)).proved);
      const tr = RTL.analyze(
        await iv.run(RTL.options(F.files(d), "tb", false)),
      );
      assert.equal(tr.status, "Passed", tr.log.slice(-160));
      assert.equal(tr.checks.length, 64);
    }
  const error = F.make("sum 4 8-bit inputs", "Balanced", { id: 6, op: "xor" });
  const { proved, witness } = await F.prove(runYosys, error);
  assert.equal(proved, false);
  const tr = RTL.analyze(
    await iv.run(RTL.options(F.files(error, witness), "tb", false)),
  );
  assert.equal(tr.status, "Failed");
  assert.equal(tr.checks[0].ok, false);
  assert.equal(+tr.checks[0].actual, parseInt(witness.got, 2));
  assert.equal(+tr.checks[0].expected, parseInt(witness.expected, 2));
});
test("optimizer excludes unknown and counterexample results and respects each objective", () => {
  const rows = [
    { proved: true, levels: 2, cells: 12, activity: 4 },
    { proved: true, levels: 4, cells: 8, activity: 2 },
    { proved: false, levels: 1, cells: 1, activity: 1 },
    { proved: true, cells: 2, levels: null, activity: 1 },
  ];
  assert.equal(F.rank(rows, "levels")[0], rows[0]);
  assert.equal(F.rank(rows, "cells")[0], rows[1]);
  assert.equal(F.rank(rows, "balanced").length, 2);
});
test("trace archive integrity, injection observability, split sizes and full held-out scores", () => {
  const counts = { train: 0, validation: 0, test: 0 },
    testRows = [];
  for (const family of A.families) {
    const d = require("../web/traces-" + family + ".json"),
      bytes = z.gunzipSync(Buffer.from(d.gzip, "base64"));
    assert.equal(
      crypto.createHash("sha256").update(bytes).digest("hex"),
      d.sha256,
    );
    for (let j = 0; j < 4200; j++)
      for (let k = 0; k < 4; k++) {
        const r = A.record(bytes, family, j, k);
        assert.ok(r.masks[k]);
        counts[A.split(j)]++;
        if (j >= 3780) testRows.push(r);
      }
  }
  assert.deepEqual(counts, { train: 80640, validation: 10080, test: 10080 });
  const metrics = A.score(weights.model, testRows);
  assert.equal(metrics.correct, weights.test.correct);
  assert.equal(metrics.baseline, weights.test.baseline);
  assert.deepEqual(
    A.predict(weights.model, testRows[0]),
    A.predict(weights.model, { ...testRows[0], label: 3 }),
  );
});
test("Icarus WASM reproduces archived mismatch masks for all six families", async (t) => {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  for (const f of A.families) {
    const files = C.files(
      f,
      require("../web/graphs.json").encoder,
      3780,
      1,
      true,
    );
    const tr = RTL.analyze(await iv.run(RTL.options(files, "tb", false)));
    const bytes = z.gunzipSync(
      Buffer.from(require("../web/traces-" + f + ".json").gzip, "base64"),
    );
    const trace = tr.log.split("\n").filter((x) => x.startsWith("OBS "));
    assert.equal(trace.length, 128);
    trace.forEach((line, i) => {
      const [, j, k, a, b] = line.split(" ");
      const r = A.record(bytes, f, +j, +k);
      for (let n = 0; n < 4; n++)
        assert.equal(
          (r.masks[n] >>> (i % 32)) & 1,
          Number(
            a.slice(24 - n * 8, 32 - n * 8) !== b.slice(24 - n * 8, 32 - n * 8),
          ),
        );
    });
  }
});

const test = require("node:test"),
  assert = require("node:assert/strict");
const P = require("../web/pipeline"),
  C = require("../web/crossing"),
  V = require("../web/validation"),
  R = require("../web/rtl-core");
async function simulate(f) {
  const iv = await (await import("iverilog-wasm")).Icarus.load();
  try {
    await f(iv);
  } finally {
    iv.terminate();
  }
}
test("Replay both revisions of four historical cases and score frozen localization", () =>
  simulate(async (iv) => {
    const model = {
      ...require("../web/diagnosis-model.json"),
      wave: require("../web/wave-model.json"),
    };
    const rows = [];
    for (const d of require("../web/validation.json")) {
      const row = await V.evaluate(
        iv,
        d,
        model,
        require("../web/history.json").rows,
      );
      assert.ok(d.license && d.sites.length);
      assert.ifError(row.error);
      assert.ok(row.attempts > 0);
      rows.push([
        row.key,
        row.small,
        row.bad,
        row.count,
        row.source,
        row.cone,
        row.engine,
        row.verified,
      ]);
    }
    assert.deepEqual(rows, [
      ["imm", 2, 2, 8, 6, 2, 1, false],
      ["rf", 1, 31, 128, 19, 2, 6, false],
      ["tx", 3, 240, 256, 22, 24, 13, false],
      ["rx", 3, 240, 256, 31, 6, 4, false],
    ]);
  }));
test("Retirement comparison distinguishes three pipeline faults and invalid programs", () => {
  const p = P.run(P.demo);
  assert.equal(p.mismatch, null);
  assert.ok(p.cycles.some((x) => x.action === "Stall"));
  assert.ok(p.cycles.some((x) => x.action === "Flush"));
  assert.deepEqual(P.run(P.demo, "load").mismatch, {
    i: 4,
    field: "value",
    expected: 29,
    actual: 12,
  });
  assert.equal(P.run(P.demo, "bypass").mismatch.i, 1);
  assert.equal(P.run(P.demo, "flush").mismatch.field, "pc");
  assert.equal(P.compare(p.expected, P.trace(JSON.stringify(p.actual))), null);
  assert.equal(P.compare(p.expected, p.actual.slice(1)).field, "pc");
  assert.throws(() => P.trace('[{"pc":-1}]'));
  assert.throws(() => P.run("lw x1,1(x0)\nebreak"), /aligned/);
  assert.throws(() => P.run("loop: beq x0,x0,loop\nebreak"), /limit/);
});
test("Directed coverage expansion and backward branches agree with Icarus CPU", () =>
  simulate(async (iv) => {
    const e = P.expand(P.demo);
    assert.equal(P.run(P.demo).hit.length, 6);
    assert.deepEqual(new Set(e.covered), new Set(P.bins));
    for (const s of [
      P.demo,
      ...e.tests.map((t) => t.source),
      "addi x1,x0,3\nloop: addi x1,x1,-1\nbne x1,x0,loop\nebreak",
      "addi x1,x0,-1\nand x2,x1,x1\nor x3,x0,x2\nxor x4,x3,x2\nebreak",
    ]) {
      assert.equal(P.run(s).mismatch, null);
      const { files, expected } = P.rtl(s);
      const raw = await iv.run(R.options(files, "tb", false));
      assert.equal(P.readRTL(raw, expected).mismatch, null);
    }
  }));
test("Synthesized clock paths distinguish fanout, combinational logic, bus and same clock", async () => {
  const { runYosys } = await import("@yowasp/yosys");
  const check = (s) => C.run(runYosys, { "dut.sv": s }, "crossing");
  const r = await check(C.sample);
  assert.equal(r.domains.length, 2);
  assert.deepEqual(r.results.map((x) => x.status).sort(), [
    "Bus coherence",
    "Direct crossing",
    "Two-stage candidate",
  ]);
  assert.equal(
    (await check(C.sample.replace("posedge slow", "posedge fast"))).results
      .length,
    0,
  );
  const extra = await check(
    C.sample.replace(
      "event_out <= event_src",
      "event_out <= event_src ^ sync1",
    ),
  );
  assert.ok(extra.results.some((x) => x.status === "Combinational path"));
  assert.ok(!extra.results.some((x) => x.second));
  await assert.rejects(
    C.run(runYosys, { "dut.sv": C.sample }, "a; b"),
    /simple/,
  );
});

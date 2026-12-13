const assert = require("node:assert/strict");
const { test } = require("node:test");
const r = require("../web/rtl-core.js");
test("inputs and top detection", () => {
  assert.throws(() => r.validate({ "../bad.v": "" }));
  assert.throws(() => r.validate({ "large.sv": "a".repeat(1048577) }));
  assert.equal(r.modules(r.demo)[0].name, "tb");
  assert.ok(!r.demo["tb.sv"].includes("$dumpfile"));
});
test("browser simulator regression", async (t) => {
  const { Icarus } = await import("iverilog-wasm");
  const iv = await Icarus.load();
  t.after(() => iv.terminate());
  const run = (files, overrides = {}) =>
    iv.run({ ...r.options(files, "tb", true), ...overrides });
  const broken = await run(r.demo);
  const a = r.analyze(broken);
  assert.equal(a.bad.length, 3);
  assert.equal(a.bad[0].cycle, "13");
  const wave = r.parseVCD(broken.files["silicon.vcd"]);
  assert.equal(wave.time, 160);
  assert.ok(
    wave.signals.some((s) => s.name === "tb.sum" && s.events.length >= 16),
  );
  const fixed = r.analyze(
    await run({
      ...r.demo,
      "adder.v": r.demo["adder.v"].replace(" & 5'h0f", ""),
    }),
  );
  assert.equal(fixed.status, "Passed");
  assert.equal(fixed.checks.length, 16);
  const bench = async (statement) =>
    r.analyze(
      await run({
        "tb.sv": "module tb; initial begin " + statement + " end endmodule",
      }),
    ).status;
  assert.equal(await bench("broken syntax;"), "Compile error");
  assert.equal(await bench('$error("bad"); $display("PASS");'), "Failed");
  assert.equal(await bench('$fatal(1,"bad");'), "Failed");
  assert.equal(await bench('$display("CHECK 1 22 q x x");'), "Failed");
  assert.equal(await bench("$finish;"), "Ran · unchecked");
  const include = await run({
    "value.svh": "`define VALUE 2\n",
    "tb.sv":
      '`include "value.svh"\nmodule tb; initial if (`VALUE == 2) $display("PASS"); endmodule',
  });
  assert.equal(r.analyze(include).status, "Bench reported PASS");
  const timeout = await run(
    { "tb.v": "module tb; initial forever #1; endmodule" },
    { timeoutMs: 250 },
  );
  assert.equal(r.analyze(timeout).status, "Timed out");
  assert.equal(await bench('$display("PASS");'), "Bench reported PASS");
});

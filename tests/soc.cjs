const { test } = require("node:test"),
  assert = require("node:assert/strict");
const M = require("../web/ml-core"),
  D = require("../web/dense"),
  RTL = require("../web/rtl-core"),
  demo = require("../web/ml-demo"),
  R = require("../web/model-reader");
const m = M.analyze(R.parse("m.onnx", Buffer.from(demo.onnx, "base64")));
const A = require("../web/architect");
const S = require("../web/soc"),
  zip = require("fflate");
test("RV32 assembler encoding, ROM bounds and invalid operands", () => {
  const a = S.assemble("loop: addi x1,x0,-1 # comment\nbne x1,x0,loop\nebreak");
  assert.deepEqual(
    a.listing.map((x) => x.hex),
    ["fff00093", "fe009ee3", "00100073"],
  );
  assert.equal(a.rom.trim().split("\n").length, 128);
  for (const s of [
    "addi x32,x0,1",
    "addi x1,x0,2048",
    "beq x0,x0,end",
    "div x1,x2,x3",
    "x: ebreak\nx: ebreak",
    "ebreak\n".repeat(129),
  ])
    assert.throws(() => S.assemble(s));
});
test("boot RTL with each accelerator and reject faults, missing writes and hangs", async (t) => {
  const { Icarus } = await import("iverilog-wasm");
  const iv = await Icarus.load();
  t.after(() => iv.terminate());
  const run = async (p) =>
    S.verify(
      p,
      RTL.analyze(
        await iv.run(
          RTL.options({ ...p.files, "tb.sv": p.bench }, "tb", false),
        ),
      ),
    );
  for (const prompt of A.examples) {
    const a = A.compile(prompt, m),
      plan = a.eligible[0];
    const p = S.make(a, plan, prompt === A.examples[0] ? 3 : 0);
    const tr = await run(p);
    assert.ok(tr.ok, tr.log.slice(-800));
    assert.equal(
      tr.events.find((e) => e.address === 1028 && e.op === "W").value,
      p.gpio,
    );
    const f = zip.unzipSync(S.archive(zip, p, tr));
    assert.equal(zip.strFromU8(f["firmware.S"]), p.program);
    if (prompt !== A.examples[0]) continue;
    assert.equal(tr.cycles, 39);
    const probe = await run(
      S.make(
        a,
        plan,
        3,
        [
          "addi x11,x0,-15",
          "sw x11,4(x0)",
          "lw x12,4(x0)",
          "lw x13,0(x0)",
          "bne x11,x12,fault",
          "addi x14,x0,500",
          "bne x13,x14,fault",
          p.program,
          "fault: lw x1,1(x0)",
        ].join("\n"),
      ),
    );
    assert.ok(probe.ok, probe.log);
    assert.deepEqual(
      probe.events.slice(0, 3).map((e) => e.value),
      [-15, -15, 500],
    );
    assert.equal(p.gpio, 1);
    for (const code of [
      "lw x1, 1(x0)",
      "sw x1, 0x400(x0)",
      "lw x2, 0x480(x0)",
    ]) {
      const failed = await run(S.make(a, plan, 3, code + "\nebreak"));
      assert.ok(failed.trap && !failed.ok);
    }
    const hang = await run(S.make(a, plan, 3, "again: beq x0,x0,again"));
    assert.ok(!hang.ok && !hang.trap && hang.cycles >= 256);
    const missing = await run(
      S.make(a, plan, 2, p.program.replace("sw x7, 0(x2)", "addi x0,x0,0")),
    );
    assert.ok(!missing.ok);
    assert.match(missing.log, /result_writes 1 0/);
  }
});

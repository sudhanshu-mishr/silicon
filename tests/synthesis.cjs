const { test } = require("node:test");
const assert = require("node:assert/strict");
const S = require("../web/synthesis-core"),
  A = require("../web/accelerator"),
  D = require("../web/ml-demo"),
  M = require("../web/ml-core"),
  R = require("../web/model-reader");
const runtime = import("@yowasp/yosys");
async function synth(source, top = "dut") {
  const { runYosys } = await runtime;
  return S.run(runYosys, {
    top,
    units: ["source.sv"],
    files: { "source.sv": source },
  });
}
test("only simple top names and source units enter fixed scripts", () => {
  assert.throws(() => S.script("invalid top", ["a.sv"]));
  assert.throws(() => S.script("dut", ["two files.v"]));
  assert.throws(() => S.script("dut", []));
});
test("mapped flip-flop bits, inferred multipliers and path", async () => {
  const r = await synth(
    "module dut(input clk,input [7:0] a,b,output reg [15:0] y);always @(posedge clk)y<=a*b;endmodule",
  );
  assert.equal(r.multipliers, 1);
  assert.equal(r.after.registerBits, 16);
  assert.ok(r.after.levels > 0);
  assert.equal(
    r.after.cells,
    Object.values(r.after.types).reduce((a, b) => a + b, 0),
  );
  assert.equal(r.delta, r.after.cells - r.before.cells);
});
test("synthesis errors reach the caller", async () => {
  await assert.rejects(synth("module dut(input x;endmodule"), /ERROR|syntax/i);
});
test("all three generated INT8 architectures synthesize with increasing area proxies", async () => {
  const m = M.analyze(R.parse("demo.onnx", Buffer.from(D.onnx, "base64")));
  let prev = 0;
  for (const n of [2, 4, 8]) {
    const rtl = A.rtl(A.tile(m, 0, n, 8))["silicon_tile.sv"];
    const r = await synth(rtl, "silicon_tile");
    assert.equal(r.multipliers, n * n);
    assert.equal(r.after.registerBits, n * n * 32 + 2 * n * (n - 1) * 8);
    assert.ok(r.after.cells > prev);
    assert.ok(r.after.levels > 0);
    assert.equal(r.after.residual, 0);
    prev = r.after.cells;
  }
});
test("positive cell budgets require measured architectures", () => {
  const opts = {
    pe: 64,
    buffer: 1024,
    clock: 200,
    bw: 800,
    deadline: 100,
    goal: "us",
    floor: 0,
    cellCap: 3000,
  };
  const rows = A.sweep({ rows: 1, k: 8, n: 16 }, [], opts, (n, bits) =>
    bits === 8 ? { cells: n === 2 ? 2864 : 11520 } : null,
  );
  assert.equal(rows.filter((r) => !r.gaps.length).length, 3);
  assert.equal(
    rows.filter((r) => r.gaps.includes("Needs synthesis")).length,
    9,
  );
  assert.equal(rows.filter((r) => r.gaps.includes("Cells")).length, 6);
  assert.equal(rows[0].synthesis.cells, 2864);
});

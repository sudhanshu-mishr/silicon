const test = require("node:test"),
  assert = require("node:assert/strict"),
  Scout = require("../web/scout"),
  Inspect = require("../web/inspect");
const design = (src, top = "dispatch") => ({
  files: { "dispatch.sv": src },
  top,
  reset: "reset",
  limit: 48,
});
const demo = `
module dispatch(
  input clk, reset, request, ack,
  output reg [1:0] state
);
  always @(posedge clk) begin
    if (reset) state <= 0;
    else if (state == 0 && request) state <= 1;
    else if (state == 1 && ack) state <= 2;
    else if (state == 2 && (ack && !ack)) state <= 0;
  end
endmodule
`.trim();
test("exact reachability, self-checking trace, hypothesis, location, repair replay and mapping", async (t) => {
  const { runYosys } = await import("@yowasp/yosys"),
    { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  const d = design(demo);
  const r = await Scout.scanDesign(runYosys, iv, d);
  assert.equal(r.exact, true);
  assert.deepEqual(r.unreachable, [3]);
  assert.deepEqual(r.traps, [{ state: 2, path: [2, 1], states: [0, 1, 2] }]);
  assert.equal(r.reached, 3);
  assert.equal(r.tests.covered, 4);
  assert.match(r.tb, /assert /);
  assert.equal(r.checks, 48);
  assert.equal(r.repair.edit.line, 9);
  assert.ok(r.repair.confidence > 0 && r.repair.confidence < 100);
  assert.ok(r.before.cells > 0 && r.repair.after.cells > 0);
  const patched = Inspect.apply(d.files, r.repair.edit);
  const fixed = await Scout.scanDesign(runYosys, iv, { ...d, files: patched });
  assert.equal(fixed.traps.length, 0);
  assert.deepEqual(fixed.unreachable, [3]);
  assert.equal(fixed.repair, null);
});
test("full combinational domain and sampled wide state with active low reset", async (t) => {
  const { runYosys } = await import("@yowasp/yosys"),
    { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  const comb = await Scout.scanDesign(
    runYosys,
    iv,
    design(
      "module dispatch(input [3:0] a,b,output [4:0] sum);assign sum=a+b;endmodule",
    ),
  );
  assert.equal(comb.examined, 256);
  assert.equal(comb.tests.covered, 10);
  assert.equal(comb.traps.length, 0);
  const wide = {
    ...design(
      "module dispatch(input clk,reset,input [7:0] x,output reg [15:0] y);always @(posedge clk) if(!reset)y<=0;else y<=y+x;endmodule",
    ),
    low: true,
  };
  const r = await Scout.scanDesign(runYosys, iv, wide);
  assert.equal(r.exact, false);
  assert.deepEqual(r.unreachable, []);
  assert.equal(r.checks, 48);
  await assert.rejects(
    Scout.compile(runYosys, { ...wide, reset: "absent" }),
    /reset port/,
  );
});
test("coverage oracle targets a rare input and reports mutual exclusion", async () => {
  const { runYosys } = await import("@yowasp/yosys");
  const net = await Scout.compile(
    runYosys,
    design(
      "module dispatch(input [10:0] key,output a,b);assign a=key==11'd1457;assign b=key==11'd789;endmodule",
    ),
  );
  const graph = Scout.explore(net);
  const tests = Scout.generate(net, graph, 24);
  assert.equal(tests.covered, 4);
  assert.ok(tests.rows.some((t) => t.x === 1457));
  assert.ok(tests.rows.some((t) => t.x === 789));
  assert.ok(
    Scout.infer(net, graph.edges).some((p) => p.kind === "mutual exclusion"),
  );
});

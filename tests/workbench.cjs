const { test } = require("node:test"),
  assert = require("node:assert/strict");
const I = require("../web/inspect"),
  R = require("../web/rtl-core"),
  S = require("../web/synthesis-core"),
  F = require("../web/fpga"),
  { rows } = require("../web/history.json");
test("independent faulty modules require a cross-file pair, without editing the oracle", async (t) => {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  const files = {
    "one.v": "module one(input a,b,output y);assign y=a|b;endmodule",
    "two.v": "module two(input a,b,output y);assign y=a^b;endmodule",
    "tb.sv": `module tb;reg a,b;wire x,y;one u(a,b,x);two v(a,b,y);integer i;initial begin for(i=0;i<4;i=i+1)begin {a,b}=i;#1;$display("CHECK %0d %0d x %0d %0d",i,$time,a^b,x);$display("CHECK %0d %0d y %0d %0d",i,$time,a&b,y);end $finish;end endmodule`,
  };
  const run = async (f) => R.analyze(await iv.run(R.options(f, "tb", false)));
  const baseline = await run(files),
    root = I.parse(files).get("tb");
  assert.equal(I.diagnose(root, baseline.bad).length, 2);
  const study = await I.experiment(
    files,
    root,
    baseline,
    run,
    () => {},
    null,
    null,
    rows,
  );
  const c = study.results.find((x) => x.verdict === "Candidate");
  assert.ok(c?.pair);
  assert.notEqual(c.file, c.pair.file);
  const fixed = I.apply(files, c);
  assert.equal(fixed["tb.sv"], files["tb.sv"]);
  assert.equal((await run(fixed)).status, "Passed");
  assert.equal(I.evidence(study, baseline.checks).passing, 1);
  assert.match(
    I.evidence({ results: [c, c], total: 2 }, baseline.checks).state,
    /Ambiguous/,
  );
});
test("historical contexts generate edits absent from the fixed swap list", () => {
  const p = I.proposals("assign a = b && c;", rows).find((x) => x.to === "&");
  assert.ok(p.support > 0 && p.context >= 2 && p.sha.length === 40);
  assert.ok(new Set(rows.map((r) => r[0])).size >= 5);
});
test("synthesis exports connected operator graph and produces timing on both devices", async () => {
  const job = {
    files: {
      "counter.v":
        "module counter(input clk,output reg [7:0] q);always @(posedge clk)q<=q+1;endmodule",
    },
    units: ["counter.v"],
    top: "counter",
    extract: true,
  };
  const { runYosys } = await import("@yowasp/yosys"),
    tools = await import("@yowasp/nextpnr-ice40");
  const { graph: g } = await S.run(runYosys, job);
  assert.ok(
    g.edges.some(
      (e) => g.nodes[e.from].type === "$add" && g.nodes[e.to].type === "$dff",
    ),
  );
  for (const target of ["up5k", "hx8k"]) {
    const d = S.deviceJob(job, target, 12);
    const { netlist } = await F.map(runYosys, d);
    const { timing, bin } = await F.route(
      tools,
      { ...d, pcf: "", analysisOnly: true },
      netlist,
    );
    assert.equal(bin, undefined);
    assert.ok(Object.values(timing.fmax)[0].achieved > 0);
  }
  assert.throws(() => S.deviceJob({ ...job, top: "invalid;" }, "up5k", 12));
});
test("power interpolation rejects unbracketed or invalid measurements", () => {
  assert.equal(S.power(20, 10, 30, 20, 40, 3), 90);
  assert.throws(() => S.power(40, 10, 30, 20, 40, 3));
  assert.throws(() => S.power(20, 10, 30, 40, 20, 3));
});
test("a learned logical-to-bitwise replacement repairs a multi-bit output", async (t) => {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  const files = {
    "logic.v":
      "module logic_unit(input [1:0] b,c,output [1:0] a); assign a = b && c; endmodule",
    "tb.sv": `module tb;reg [1:0] b,c;wire [1:0] a;logic_unit u(b,c,a);integer i;initial begin for(i=0;i<16;i=i+1)begin {b,c}=i;#1;$display("CHECK %0d %0d a %0d %0d",i,$time,b&c,a);end $finish;end endmodule`,
  };
  const run = async (f) => R.analyze(await iv.run(R.options(f, "tb", false)));
  const study = await I.experiment(
    files,
    I.parse(files).get("tb"),
    await run(files),
    run,
    () => {},
    null,
    null,
    rows,
  );
  assert.ok(
    study.results.some(
      (x) => x.learned && x.verdict === "Candidate" && x.to === "&",
    ),
  );
});

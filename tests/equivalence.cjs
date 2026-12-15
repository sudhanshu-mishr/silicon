const test = require("node:test"),
  assert = require("node:assert/strict"),
  E = require("../web/equivalence"),
  R = require("../web/rtl-core"),
  I = require("../web/inspect");
const design = (code, top = "core") => ({ top, files: { "core.sv": code } });
const settings = { reset: "rst_n", low: true, steps: 8 };
const comb =
  "module core(input [7:0] a,b,output [7:0] y,output valid);assign valid=a!=b;assign y=a+b;endmodule";
const acc =
  "module core(input clk,rst_n,input [7:0] a,output reg [7:0] y);always @(posedge clk)if(!rst_n)y<=0;else y<=y+a;endmodule";
test("Separate elaboration, matching multiple ports, counterexample replay and repairs", async (t) => {
  const { runYosys } = await import("@yowasp/yosys"),
    { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  for (const src of [comb, acc]) {
    const reference = design(src.replace("core", "golden"), "golden"),
      candidate = design(src.replace("+", "-"));
    const r = await E.analyze(runYosys, {
      reference,
      candidate,
      settings,
      repair: true,
    });
    assert.ok(r.patch);
    assert.equal(r.proved, false);
    assert.equal(r.rows.length, src === acc ? 8 : 1);
    const bench = E.replay(r, "core");
    const fixed = I.apply(candidate.files, r.patch);
    for (const files of [candidate.files, fixed]) {
      const run = R.analyze(
        await iv.run(R.options({ ...files, "tb.sv": bench }, "tb", false)),
      );
      assert.equal(run.status, files === fixed ? "Passed" : "Failed", run.log);
      if (files !== fixed) assert.equal(+run.bad[0].cycle, r.fail + 1);
    }
    assert.equal(
      (
        await E.analyze(runYosys, {
          reference,
          candidate: { ...candidate, files: fixed },
          settings,
        })
      ).proved,
      true,
    );
  }
});
test("Different hierarchy, common child names, reordered ports and child edit", async () => {
  const { runYosys } = await import("@yowasp/yosys");
  const reference = design(comb),
    candidate = design(
      "module core(output valid,output [7:0] y,input [7:0] a,b);child u(a,b,y);assign valid=a!=b;endmodule",
    );
  candidate.files["child.v"] =
    "module child(input [7:0] a,b,output [7:0] y);assign y=a-b;endmodule";
  const r = await E.analyze(runYosys, {
    reference,
    candidate,
    settings,
    repair: true,
  });
  assert.equal(r.patch.file, "child.v");
});
test("Unsupported interfaces, invalid reset, mixed clocks and missing proof cannot pass", async () => {
  const { runYosys } = await import("@yowasp/yosys");
  const check = (a, b, s = settings) =>
    E.analyze(runYosys, {
      reference: design(a),
      candidate: design(b),
      settings: s,
    });
  await assert.rejects(
    check(comb, comb.replace("valid", "flag").replace("valid", "flag")),
    /widths must match/,
  );
  await assert.rejects(
    check(acc, acc, { ...settings, reset: "bogus" }),
    /reset input/,
  );
  await assert.rejects(
    check(acc, acc.replace("posedge clk", "posedge clk or negedge rst_n")),
    /Unsupported cell/,
  );
  await assert.rejects(
    check(acc, acc.replace("y+a", "y+clk")),
    /clock must only/,
  );
  await assert.rejects(
    check(
      acc,
      acc
        .replace(
          "endmodule",
          "reg r;always @(posedge rst_n)r<=a[0];assign extra=r;endmodule",
        )
        .replace("module core(", "module core(output extra,"),
    ),
    /direct scalar clock/,
  );
  await assert.rejects(
    E.elaborate(runYosys, design(comb, "core; help")),
    /module name/,
  );
  const ref = await E.elaborate(runYosys, design(comb));
  await assert.rejects(
    E.compare(async () => ({}), ref, ref, settings),
    /conclusive/,
  );
});

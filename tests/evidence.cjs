const test = require("node:test"),
  assert = require("node:assert/strict"),
  C = require("../web/clocked"),
  E = require("../web/experience"),
  base = require("../web/experience.json"),
  K = require("../web/knowledge"),
  B = require("../web/evidence"),
  R = require("../web/rtl-core");
test("both open sources have active mutations, unseen input splits and reproducible model fitting", () => {
  for (const d of require("../web/field.json")) {
    const m = B.train(d);
    assert.equal(m.trained, 192);
    assert.equal(m.tested, 64);
    assert.deepEqual(B.train(d), m);
    assert.ok(
      m.ranking.every(
        (r) => (73 * r.x + 19) % 256 < 64 && r.mask === d.masks[r.x],
      ),
    );
    assert.equal(m.ranking[0].hits, 8);
    assert.ok(m.baseline < 8);
  }
});
test("dual faults, independent regression, consent, preventive warning", async () => {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  try {
    const spec = { kind: "FIFO", width: 8, size: 4 };
    const reset = C.generate(spec, 1),
      src = { ...reset, "system.v": C.generate(spec, 3)["system.v"] };
    const d = await E.diagnose(iv, spec, src, base);
    assert.ok(d.pair && !d.repair);
    assert.deepEqual(d.pair.names.sort(), ["storage.v", "system.v"]);
    assert.equal(d.attempts.filter((a) => a.ok).length, 1);
    assert.equal(d.attempts.filter((a) => !a.ok).length, 2);
    let v;
    const store = {
      getItem: () => v,
      setItem: (k, x) => (v = x),
      removeItem: () => (v = null),
    };
    assert.throws(() => K.change(store, "regression", d));
    K.change(store, "allow");
    const m = K.change(store, "regression", d);
    assert.equal(m.cases.length, 0);
    assert.equal(m.recipes.length, 1);
    const stress = B.regressions(spec, m.recipes)[0].rows;
    assert.equal(stress.length, 184);
    const exported = C.bench(stress, true);
    const replay = async (source) =>
      iv.run(R.options({ ...source, "tb.sv": exported }, "tb", false));
    const faulty = await replay(src),
      repaired = await replay({ ...src, ...d.pair.replacements });
    assert.ok(faulty.sim.exitCode);
    assert.equal(repaired.sim.exitCode, 0);
    assert.equal(R.analyze(repaired).checks.length, 736);
    const bad = await E.diagnose(iv, spec, src, base, [], () => {}, m.recipes);
    assert.ok(bad.regressions[0].fail);
    const good = await E.diagnose(
      iv,
      spec,
      { ...src, ...d.pair.replacements },
      base,
      [],
      () => {},
      m.recipes,
    );
    assert.ok(good.verified && !good.regressions[0].fail);
    assert.equal(B.regressions({ ...spec, size: 5 }, m.recipes).length, 0);
    const single = await E.diagnose(iv, spec, reset, base);
    K.change(store, "case", {
      recipe: single.recipe,
      record: single.repair.record,
    });
    assert.ok(E.warnings(spec, reset, K.load(store).cases).length);
    assert.equal(
      E.warnings(spec, C.generate(spec), K.load(store).cases).length,
      0,
    );
    assert.equal(K.change(store, "forget").recipes.length, 0);
    assert.equal(E.warnings(spec, reset, K.load(store).cases).length, 0);
  } finally {
    iv.terminate();
  }
});
test("real imported sources with two independent faults need a joint trial", async () => {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  try {
    const files = {
      "a.v": "module a(input [3:0] i,j,output [3:0] y);assign y=i-j;endmodule",
      "b.v": "module b(input [3:0] i,j,output [3:0] y);assign y=i|j;endmodule",
      "tb.sv": `module tb;wire [3:0] x,y;a dut1(4'd3,4'd1,x);b dut2(4'd3,4'd1,y);
 initial begin #1;$display("CHECK 0 1 a 4 %0d",x);$display("CHECK 0 1 b 1 %0d",y);$finish;end endmodule`,
    };
    const r = await E.localize(iv, { files, top: "tb" });
    assert.equal(r.matches.length, 0);
    assert.equal(r.joint.length, 1);
    assert.deepEqual(
      r.joint[0].map((m) => m.to),
      ["+", "&"],
    );
  } finally {
    iv.terminate();
  }
});
test("RV32 boot compares MAC layouts, localizes missing launch", async () => {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  const S = require("../web/soc"),
    A = require("../web/architect");
  try {
    const a = A.compile(A.examples[2]);
    assert.ok(a.eligible.length > 1);
    const run = async (p) =>
      S.verify(
        p,
        R.analyze(
          await iv.run(
            R.options({ ...p.files, "tb.sv": p.bench }, "tb", false),
          ),
        ),
      );
    const first = S.make(a, a.eligible[0], 0);
    for (const choice of a.eligible) {
      const p = S.make(a, choice, 0, first.program),
        t = await run(p);
      assert.ok(t.ok);
      const review = B.audit(p, t);
      assert.deepEqual(review.notes, []);
      assert.ok(review.wait > 0);
    }
    const p = S.make(a, a.eligible[0], 0, "ebreak");
    assert.match(B.audit(p, await run(p)).notes[0].text, /start/);
  } finally {
    iv.terminate();
  }
});

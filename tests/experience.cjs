const test = require("node:test"),
  assert = require("node:assert/strict"),
  C = require("../web/clocked"),
  E = require("../web/experience"),
  base = require("../web/experience.json"),
  K = require("../web/knowledge"),
  D = require("../web/design"),
  P = require("../web/probe");
const fifo = { kind: "FIFO", width: 16, size: 5 };
test("generated RTL, faults, independent regression and model updates", async () => {
  const { Icarus } = await import("iverilog-wasm");
  const iv = await Icarus.load();
  try {
    for (const kind of C.kinds) {
      const spec = { kind, width: kind.startsWith("UART") ? 8 : 16, size: 5 };
      const clean = await E.diagnose(iv, spec, C.generate(spec), base);
      assert.ok(clean.verified, kind);
      assert.equal(clean.checks, 576);
      for (let i = 0; i < 4; i++) {
        const report = await E.diagnose(iv, spec, C.generate(spec, i), base);
        assert.equal(report.repair.file, C.files[i]);
        assert.ok(E.valid(report.repair.record));
      }
    }
    const edited = C.generate(fifo);
    edited["storage.v"] = edited["storage.v"].replace("count + 1", "count - 1");
    const r = await E.diagnose(iv, fifo, edited, base);
    assert.equal(r.repair.file, "storage.v");
    const update = E.adapt(base, [r.repair.record]);
    assert.ok(update.adapted);
    assert.ok(update.bestLoss < update.start);
    assert.equal(update.correct, 20);
    const held = E.diagnose(
      iv,
      { ...fifo, size: 7 },
      C.generate({ ...fifo, size: 7 }, 1),
      base,
      [r.repair.record],
    );
    assert.equal((await held).repair.file, "storage.v");
    assert.equal(r.repair.record.category, "count");
    const later = { ...fifo, size: 9, width: 8 };
    const next = C.generate(later);
    next["storage.v"] =
      next["storage.v"].replace("count + 1", "count - 1") +
      "// retain instrumentation\n";
    const learned = await E.diagnose(iv, later, next, base, [r.repair.record]);
    assert.equal(learned.repair.reused, true);
    assert.match(learned.repair.replacement, /retain instrumentation/);
    assert.equal(
      (await E.diagnose(iv, later, next, base)).repair.reused,
      false,
    );
    const dual = { ...edited, "decode.v": C.generate(fifo, 2)["decode.v"] };
    assert.equal((await E.diagnose(iv, fifo, dual, base)).repair, undefined);
    const input = {
      top: "tb",
      files: {
        "tb.sv": `module tb; reg [3:0] a,b; wire [3:0] y; outer dut(a,b,y);
 initial begin a=3; b=1; #1; $display("CHECK 0 1 sum 4 %0d",y); $finish; end endmodule`,
        "outer.v":
          "module outer(input [3:0] a,b,output [3:0] y);inner child(a,b,y);endmodule",
        "inner.v":
          "module inner(input [3:0] a,b,output [3:0] y); assign y=a-b;endmodule",
      },
    };
    const l = await E.localize(iv, input);
    assert.equal(l.matches[0].file, "inner.v");
    assert.equal(l.matches[0].to, "+");
    assert.match(input.files["inner.v"], /a-b/);
  } finally {
    iv.terminate();
  }
});
test("memory requires permission, deduplicates and erases", () => {
  let value;
  const store = {
    getItem: () => value,
    setItem: (k, v) => (value = v),
    removeItem: () => (value = null),
  };
  const row = {
    ...fifo,
    label: 1,
    checks: 576,
    z: base.validation[1].z,
    cycle: 3,
    signal: "state",
  };
  assert.throws(() => K.change(store, "repair", row));
  K.change(store, "allow");
  K.change(store, "repair", row);
  assert.equal(K.change(store, "repair", row).cases.length, 1);
  assert.throws(() => K.change(store, "repair", { ...row, checks: 0 }));
  K.change(store, "forget");
  assert.equal(K.load(store).enabled, false);
  assert.equal(value, null);
});
test("physical measurements exclude failed builds and require complete energy data", async () => {
  const { runYosys } = await import("@yowasp/yosys"),
    { Icarus } = await import("iverilog-wasm");
  const iv = await Icarus.load();
  try {
    const m = require("../web/challenge.json"),
      b = D.parse("max 4 8-bit for low power");
    const r = await D.build(runYosys, iv, b, m);
    const total = P.vectors(r).length;
    const fake = { mode: "Physical board", matched: total, total };
    assert.throws(() =>
      K.capture(r, { ...fake, mode: "UART simulation" }, "dev", 20),
    );
    const first = K.capture(r, fake, "dev", 20);
    assert.equal(first.id, r.best.id);
    const boards = r.rows.map((row) => ({
      ...first,
      id: row.id,
      energy: row.shape === "Outside in" ? 1 : 20,
    }));
    const measured = await D.build(runYosys, iv, b, m, () => {}, {
      boards,
      profile: "dev",
    });
    assert.equal(measured.best.shape, "Outside in");
    measured.best.measurement.matched = 0;
    assert.notEqual(D.pick(measured.rows, b).shape, "Outside in");
    const partial = await D.build(runYosys, iv, b, m, () => {}, {
      boards: [first],
      profile: "dev",
    });
    assert.equal(partial.best.shape, r.best.shape);
  } finally {
    iv.terminate();
  }
});
test("all five generated blocks synthesize to generic logic", async () => {
  const { runYosys } = await import("@yowasp/yosys"),
    S = require("../web/synthesis-core");
  for (const kind of C.kinds) {
    const files = C.generate({ kind, width: 8, size: 4 });
    const syn = await S.run(runYosys, {
      files,
      units: C.files,
      top: "system_top",
    });
    assert.ok(syn.after.cells > 0, kind);
  }
});

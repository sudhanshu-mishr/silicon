const { test } = require("node:test"),
  assert = require("node:assert/strict");
const G = require("../web/graph"),
  C = require("../web/circuits"),
  R = require("../web/research"),
  RTL = require("../web/rtl-core");
const { rows, encoder } = require("../web/graphs.json");
test("family and seed separation, incremental checkpoints and untouched test labels", () => {
  assert.equal(rows.length, 1536);
  for (const family of G.families) {
    let cp;
    for (const round of [1, 2, 3]) {
      const d = G.split(rows, family, round);
      assert.equal(d.train.length, 160 * round);
      assert.equal(d.val.length, 160);
      assert.equal(d.test.length, 128);
      assert.ok(
        [...d.train, ...d.val].every((r) => r.family !== family && r.seed < 32),
      );
      assert.ok(d.test.every((r) => r.family === family && r.seed >= 32));
      const next = G.train(rows, family, cp);
      assert.ok(G.valid(JSON.parse(JSON.stringify(next)), family));
      if (cp) assert.ok(next.loss <= cp.loss);
      cp = next;
    }
    assert.throws(() => G.train(rows, family, cp));
    console.log(
      family,
      cp.history.map((h) => h.accuracy),
      cp.history[0].baseline,
    );
  }
  const flipped = rows.map((r) =>
    r.family === "FIFO" ? { ...r, label: (r.label + 1) % 4 } : r,
  );
  const base = G.train(rows, "FIFO");
  assert.deepEqual(G.train(flipped, "FIFO").model, base.model);
  assert.throws(() => G.train(rows, "FSM", base));
});
test("browser simulator reproduces graph features for all circuit families", async () => {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  try {
    for (const f of G.families) {
      const files = C.files(f, encoder, 32, 1);
      const tr = RTL.analyze(await iv.run(RTL.options(files, "tb", false)));
      assert.equal(tr.status, "Bench reported PASS", tr.log.slice(-300));
      assert.deepEqual(
        C.parse(tr.log, f),
        rows.filter((r) => r.family === f && r.seed === 32),
      );
    }
  } finally {
    iv.terminate();
  }
});
test("iCE40 resource regression on a held out width", () => {
  const ice = require("../web/ice.json");
  assert.equal(ice.length, 120);
  const b = R.benchmark(ice, ["luts", "carry", "ffs"]);
  assert.equal(b.n, 20);
  assert.ok(b.mae.luts < 2 && b.mae.carry < 1 && b.mae.ffs < 0.1);
});

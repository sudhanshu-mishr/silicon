const test = require("node:test"),
  assert = require("node:assert/strict");
const D = require("../web/design"),
  P = require("../web/probe"),
  F = require("../web/forge"),
  C = require("../web/challenge"),
  model = require("../web/challenge.json");
test("brief grammar rejects silent changes of width, sign, counts or constraints", () => {
  const [max, sum, xor] = D.examples.map(D.parse);
  assert.deepEqual(max, {
    op: "max",
    n: 4,
    bits: 8,
    spec: "max 4 8-bit",
    cap: null,
    goal: "levels",
  });
  assert.equal(sum.goal, "activity");
  assert.equal(xor.cap, 30);
  assert.equal(
    D.parse("Build a 4-input 8-bit AND and prioritize area").goal,
    "cells",
  );
  for (const bad of [
    "max 3 signed 8-bit",
    "max 3 9-bit",
    "xor -3 5-bit",
    "sum 3 8-bit pipelined",
    "xor 4 5-bit at most 0 cells",
    "adder 4.1 3-bit",
    "min max 4 8-bit",
  ])
    assert.throws(() => D.parse(bad));
});
test("ranking excludes failed proofs and respects a hard budget", () => {
  const rows = [
    { shape: "bad", proved: false, cells: 1, levels: 1, activity: 1 },
    { shape: "A", proved: true, cells: 24, levels: 2, activity: 6 },
    { shape: "B", proved: true, cells: 20, levels: 4, activity: 2 },
  ];
  assert.equal(D.pick(rows, { goal: "levels" }).shape, "A");
  assert.equal(D.pick(rows, { goal: "levels", cap: 22 }).shape, "B");
  assert.equal(D.pick(rows, { goal: "cells", cap: 19 }), undefined);
});
test("hierarchy resolves instance sites across files and catches duplicates", () => {
  const src = D.files(F.make("min 6 5-bit", "Balanced"));
  const [root] = D.graph(src);
  assert.equal(root.children.length, 5);
  assert.equal(root.children[0].file, "combine.v");
  assert.match(src[root.file].split("\n")[root.children[0].line - 1], /u_s0/);
  assert.throws(
    () => D.graph({ ...src, "dup.v": src["combine.v"] }),
    /Duplicate/,
  );
});
test("refinement reports survivors and rejects incomplete evidence", () => {
  const d = F.make("or 3 2-bit", "Serial");
  assert.throws(() => C.results(d, ["111111"], ["m"], ""));
  assert.throws(() => C.results(d, ["111111"], ["m"], "VECTOR 0 0 1"));
  const r = C.refine(
    d,
    [
      { x: "000000", detect: [] },
      { x: "010001", detect: ["A"] },
    ],
    ["A", "B"],
    model,
  );
  assert.deepEqual(r.remaining, ["B"]);
  assert.equal(r.tests.length, 1);
  assert.equal(model.validation.total, 3150);
  assert.ok(model.validation.learned > model.validation.random);
});
test("real SAT, synthesis, mutation simulation, compact replay and UART", async () => {
  const { runYosys } = await import("@yowasp/yosys"),
    { Icarus } = await import("iverilog-wasm");
  const iv = await Icarus.load();
  try {
    const r = await D.build(runYosys, iv, D.parse(D.examples[0]), model);
    assert.equal(r.rows.filter((x) => x.proved).length, 3);
    assert.equal(r.best.shape, "Balanced");
    assert.ok(r.best.levels > 0);
    assert.equal(r.suite.detected, 15);
    assert.equal(r.suite.tests.length, 2);
    assert.equal((await P.simulate(iv, r)).matched, 4);
    const miss = await D.build(
      runYosys,
      iv,
      D.parse("xor 4 4-bit within 1 cell"),
      model,
    );
    assert.ok(!miss.best && !miss.files);
    const d = F.make("sum 6 8-bit", "Serial");
    const wide = {
      brief: d.spec,
      files: D.files(d),
      suite: { tests: [{ x: "1".repeat(48), y: 250, detect: ["s1→xor"] }] },
    };
    assert.equal((await P.simulate(iv, wide)).matched, 2);
    wide.diagnosis = {
      ids: ["s1→xor"],
      signatures: P.vectors(wide).map((t) => ({ ...t, outputs: [0] })),
    };
    let calls = 0;
    await assert.rejects(
      P.replay(wide, async () => {
        calls++;
        return P.identity(wide) ^ 1;
      }),
      /ID mismatch/,
    );
    assert.equal(calls, 1);
    for (const id of r.diagnosis.ids) {
      const trial = await P.inject(r, id);
      assert.equal(trial.suspects.length, 1);
      if (id === "s0→sum") assert.equal(trial.initial, 3);
      assert.ok(trial.diff.length && trial.suspects.includes(id));
      assert.ok(trial.extra.length <= 4);
    }
    const packets = [];
    const response = await P.replay(wide, async (bytes) => {
      packets.push([...bytes]);
      return bytes[1] === 0 ? P.identity(wide) : 0;
    });
    assert.deepEqual(packets[1], [87, 4, 0, 255, 255, 0, 0]);
    assert.equal(response.diff[0].expected, 250);
    assert.deepEqual(response.suspects, ["s1→xor"]);
  } finally {
    iv.terminate();
  }
});

const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  crypto = require("node:crypto"),
  zlib = require("node:zlib");
const F = require("../web/failure"),
  M = require("../web/failure-model"),
  R = require("../web/research"),
  meta = require("../web/failure-data.json"),
  proof = require("../web/synthetic-proof.json");
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const bytes = Buffer.from(
  Array.from({ length: meta.chunks }, (_, i) =>
    fs.readFileSync(require.resolve("../web/failure-" + i + ".txt"), "utf8"),
  ).join(""),
  "base64",
);
const { projects, probe } = JSON.parse(zlib.gunzipSync(bytes));
test("pinned source hashes, edit sites, unique traces, hierarchy and failing-cycle count", () => {
  assert.equal(sha(bytes), meta.sha256);
  assert.equal(projects.length, 118);
  let n = 0,
    h = 0,
    c = 0;
  for (const [i, p] of projects.entries()) {
    assert.equal(sha(JSON.stringify(p.files)), meta.projects[i].sourceHash);
    assert.equal(p.split, meta.projects[i].split);
    assert.match(p.repo, /^https:\/\/github.com\/[\w.-]+\/[\w.-]+\/?$/);
    assert.equal(new Set(p.mutants.map((m) => m.trace)).size, p.mutants.length);
    for (const m of p.mutants) {
      const f = F.fingerprint(p, m);
      n++;
      c += f.bad.length;
      if (m.path.length > 2) h++;
      assert.equal(m.path.at(-1)[1], m.module);
      assert.equal(m.path[1][1], p.macro);
      assert.ok(f.hist.some((x) => x > 0));
      assert.ok(F.bundle(p, probe, m)["expected.hex"]);
    }
  }
  assert.deepEqual([n, h, c], [1211, 764, 261761]);
  assert.equal(
    F.csv([projects[0]]).trim().split("\n").length - 1,
    meta.projects[0].examples,
  );
});
test("all 100,000 synthetic examples match the 250 simulated batch digests", () => {
  const seen = new Set(),
    iter = R.stream(proof.total, proof.seed);
  for (const batch of proof.batches) {
    const list = [];
    for (let i = 0; i < batch.rows; i++) {
      const r = iter.next().value;
      assert.equal(r.id, batch.start + i);
      assert.ok(r.actual.some((v, j) => v !== r.expected[j]));
      seen.add(r.constants.join(".") + "-" + r.stage);
      list.push([
        r.id,
        r.constants,
        r.kind,
        r.stage,
        r.inputs,
        r.expected,
        r.actual,
      ]);
    }
    assert.equal(sha(JSON.stringify(list)), batch.sha256);
  }
  assert.equal(seen.size, 100000);
  assert.equal(iter.next().done, true);
});
test("held-out projects get one vote per fault and no owner or reference leakage", () => {
  assert.throws(() => M.evaluate([...projects, projects[0]]), /Duplicate/);
  const { train, board } = M.evaluate(projects);
  assert.equal(train, 867);
  assert.equal(board.length, 4);
  assert.equal(board[0].validation.n, 130);
  assert.equal(board[0].test.n, 214);
  assert.deepEqual(
    board.map((m) => m.test.hits),
    [108, 115, 90, 65],
  );
  assert.deepEqual(M.evaluate(projects).board, board);
});
test("simulator checks both revisions and rejects corrupted trace", async (t) => {
  const iv = await (await import("iverilog-wasm")).Icarus.load();
  t.after(() => iv.terminate());
  for (const p of [projects[0], projects.at(-1)]) {
    const m = p.mutants[0];
    assert.equal(await F.replay(iv, p, probe), 384);
    assert.equal(await F.replay(iv, p, probe, m), 384);
    await assert.rejects(F.replay(iv, p, probe, { ...m, trace: p.reference }));
  }
});

const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { spawnSync } = require("node:child_process"),
  zip = require("fflate");
const B = require("../web/benchmark"),
  db = require("../web/benchmarks.json"),
  keys = Object.keys(db);
const native =
  spawnSync("iverilog", ["-V"]).status === 0 &&
  spawnSync("vvp", ["-V"]).status === 0;
test("corpus is pinned and directed CRC prefix agrees with standard check value", () => {
  assert.deepEqual(keys, Object.keys(B.catalog));
  for (const [key, d] of Object.entries(db)) {
    assert.match(d.commit || d.blob, /^[0-9a-f]{40}$/);
    if (d.before) assert.match(d.parent, /^[0-9a-f]{40}$/);
    const variants = B.variants(db, key);
    assert.equal(new Set(variants.map((v) => v.src)).size, variants.length);
    assert.deepEqual(B.bench(key, 1), B.bench(key, 1));
  }
  assert.equal(B.bench("crc", 3).checks[8].expected, "cbf43926");
  for (const seed of [0, -1, 1.5, 2 ** 32])
    assert.throws(() => B.bench("crc", seed));
  assert.throws(() => B.projectTops({ "top.v": "module foo;endmodule" }));
});
function raw(stdout, exitCode = 0) {
  return {
    compile: { exitCode: 0, stdout: "", stderr: "" },
    sim: { exitCode, stdout, stderr: "" },
  };
}
test("timeouts, compiler errors, early exits and corrupt traces cannot be scored", async () => {
  const checks = [{ expected: "0" }];
  for (const result of [
    { compile: { exitCode: 2 } },
    { compile: { exitCode: 0 }, sim: { timedOut: true } },
    raw("PASS"),
    raw("CHECK 0 1 output 0 0"),
    raw("CHECK 1 1 output 0 0\nCOMPLETE 1"),
    raw("CHECK 0 1 output 1 1\nCOMPLETE 1"),
    raw("CHECK 0 1 output 0 0\nCOMPLETE 1", 1),
  ])
    assert.ok(B.assess(result, checks).error);
  const bad = raw("CHECK 0 1 output 0 x\nCOMPLETE 1", 1);
  assert.equal(B.assess(bad, checks).first, 0);
  assert.equal(B.projectResult(bad).status, "Failed");
  assert.equal(
    B.projectResult(raw("CHECK 0 1 y 1 1\nCOMPLETE 2")).status,
    "Error",
  );
  let n = 0;
  const rows = await B.run(
    {
      run: async () => {
        n++;
        return raw("PASS");
      },
    },
    db,
    ["frame"],
    33,
  );
  assert.equal(n, 1);
  assert.equal(B.metrics(rows).errors, 6);
  assert.equal(B.metrics(rows).history.hits, 0);
});
async function simulator(t) {
  const iv = await (await import("iverilog-wasm")).Icarus.load();
  t.after(() => iv.terminate());
  return iv;
}
test("open RTL corpus catches real and injected bugs separately and exports executable sources", async (t) => {
  const iv = await simulator(t);
  for (const seed of [33, 4294967295]) {
    const rows = await B.run(iv, db, keys, seed);
    assert.deepEqual(B.metrics(rows), {
      reference: { total: 9, hits: 9 },
      history: { total: 4, hits: 4 },
      mutants: { total: 36, hits: 36 },
      errors: 0,
      checks: 4836,
    });
    if (seed === 33) {
      const data = zip.unzipSync(B.archive(zip, db, rows));
      assert.equal(
        zip.strFromU8(data["frame/history/axis_frame_len.v"]),
        db.frame.before,
      );
      assert.equal(
        JSON.parse(zip.strFromU8(data["results.json"])).results.length,
        49,
      );
      assert.ok(data["crc/M2/lfsr.v"]);
      assert.equal(rows[1].first, 1);
    }
  }
});
test("candidate and user suites run independently", async (t) => {
  const iv = await simulator(t);
  for (const [src, want] of [
    [db.frame.before, "Failed"],
    [db.frame.files[db.frame.main], "Passed"],
    ["broken syntax", "Error"],
  ]) {
    const rows = await B.run(iv, db, ["frame"], 34, () => {}, src);
    assert.equal(rows[1].status, want);
  }
  const rows = [];
  await B.project(iv, B.sample, (m) => {
    if (m.custom) rows.push(m.custom);
  });
  assert.deepEqual(
    rows.map((r) => [r.total, r.status]),
    [
      [256, "Passed"],
      [1, "Passed"],
    ],
  );
});
test(
  "native Icarus reproduces every browser trace independently",
  { skip: !native },
  async (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rtl33-"));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const iv = await simulator(t),
      rows = await B.run(iv, db, keys, 33);
    for (const row of rows) {
      const { key, id } = row,
        d = db[key],
        v = B.variants(db, key).find((v) => v.id === id),
        b = B.bench(key, 33),
        files = B.bundle(d, v.src, b.tb);
      for (const [name, s] of Object.entries(files))
        fs.writeFileSync(path.join(tmp, name), s);
      const call = (exe, args) => {
        const { status, stdout, stderr } = spawnSync(exe, args, {
          cwd: tmp,
          encoding: "utf8",
          timeout: 15000,
        });
        return { exitCode: status, stdout, stderr };
      };
      const compile = call("iverilog", [
        "-g2012",
        "-s",
        "tb",
        "-o",
        "sim",
        ...Object.keys(files),
      ]);
      assert.equal(compile.exitCode, 0, compile.stderr);
      const out = B.assess({ compile, sim: call("vvp", ["sim"]) }, b.checks);
      assert.ok(!out.error, key + " " + id + " " + out.log.slice(-300));
      assert.deepEqual(out.actual, row.actual);
    }
  },
);

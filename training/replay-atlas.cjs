// Offline release check. No upstream clones or network access needed.
const fs = require("node:fs"),
  crypto = require("node:crypto"),
  zlib = require("node:zlib"),
  assert = require("node:assert/strict"),
  F = require("../web/failure"),
  M = require("../web/failure-model"),
  meta = require("../web/failure-data.json");
const sha = (x) => crypto.createHash("sha256").update(x).digest("hex");
const bytes = Buffer.from(
  Array.from({ length: meta.chunks }, (_, i) =>
    fs.readFileSync(require.resolve("../web/failure-" + i + ".txt"), "utf8"),
  ).join(""),
  "base64",
);
assert.equal(sha(bytes), meta.sha256);
const { projects, probe } = JSON.parse(zlib.gunzipSync(bytes));
async function main() {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  let edits = 0,
    words = 0,
    cycles = 0;
  try {
    for (const [i, p] of projects.entries()) {
      const manifest = meta.projects[i];
      assert.equal(p.commit, manifest.commit);
      assert.equal(sha(JSON.stringify(p.files)), manifest.sourceHash);
      words += await F.replay(iv, p, probe);
      let differences = 0;
      for (const m of p.mutants) {
        words += await F.replay(iv, p, probe, m);
        differences += F.fingerprint(p, m).bad.length;
        edits++;
      }
      assert.equal(differences, manifest.examples);
      assert.equal(p.mutants.length, manifest.faults);
      cycles += differences;
    }
    console.log(
      JSON.stringify(
        {
          sha256: meta.sha256,
          projects: projects.length,
          edits,
          cycles,
          words,
          ...M.evaluate(projects),
        },
        null,
        2,
      ),
    );
  } finally {
    iv.terminate();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

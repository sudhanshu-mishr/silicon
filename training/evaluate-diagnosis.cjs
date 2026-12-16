// Simulate every held-out injection with the browser repair policy and no local memory.
const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib"),
  D = require("../web/diagnosis"),
  meta = require("../web/failure-data.json");
const bytes = Buffer.from(
  Array.from({ length: meta.chunks }, (_, i) =>
    fs.readFileSync(require.resolve("../web/failure-" + i + ".txt"), "utf8"),
  ).join(""),
  "base64",
);
const { projects, probe } = JSON.parse(zlib.gunzipSync(bytes));
const loop = require("../web/repair-loop"),
  ops = require("../web/operator-cases.json"),
  model = {
    ...require("../web/diagnosis-model.json"),
    wave: require("../web/wave-model.json"),
  };
async function main() {
  const iv = await (await import("iverilog-wasm")).Icarus.load();
  try {
    for (const kind of ["atlas", "operators"]) {
      let attempted = 0,
        passed = 0,
        exact = 0;
      for (const p of projects.filter((p) => p.split === "test")) {
        for (const m of kind === "atlas"
          ? p.mutants
          : ops.filter((o) => o.macro === p.macro)) {
          attempted++;
          const job = {
            files: D.atlasFiles(p, m),
            top: p.macro,
            reference: p.reference,
            clean: p.files,
            probe,
          };
          const r = await loop.run(iv, model, job);
          if (r.fixed) {
            passed++;
            exact += +Object.keys(p.files).every(
              (k) => r.fixed[k] === p.files[k],
            );
          }
          console.log(p.macro, r.trials.length, r.edit?.rule || "no match");
        }
      }
      console.log({ kind, attempted, passed, exact });
    }
  } finally {
    iv.terminate();
  }
}
main();

// CI entry point. Run from repository root with Node 22+ after npm ci.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const B = require("../web/benchmark"),
  db = require("../web/benchmarks.json");
const hash = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
function xml(s) {
  return String(s)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
function junit(rows) {
  const tests = rows.map((r) => {
    const expected =
      r.id === "history" || /^M\d+$/.test(r.id) ? "Detected" : "Passed";
    const result =
      r.status === expected
        ? ""
        : `<failure message="${xml(r.status)}">${xml(r.error || r.log || "Unexpected result")}</failure>`;
    return `<testcase classname="${xml(r.key || "local")}" name="${xml(r.id || r.top)}">${result}</testcase>`;
  });
  const failures = tests.filter((t) => t.includes("<failure ")).length;
  return {
    failures,
    report: `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="Silicon RTL" tests="${rows.length}" failures="${failures}">
${tests.join("\n")}
</testsuite>
`,
  };
}
async function main() {
  const [destination, mode = "33", ...paths] = process.argv.slice(2);
  if (
    !destination ||
    (!paths.length && mode === "--files") ||
    (paths.length && mode !== "--files")
  )
    throw Error(
      "Use node training/run-benchmark.cjs NEW_OUTPUT_DIR [SEED | --files files...]",
    );
  const local = mode === "--files",
    seed = local ? null : Number(mode);
  if (!local) B.bench("frame", seed);
  const files = {};
  if (local) {
    let bytes = 0;
    for (const file of paths) {
      const k = path.basename(file);
      if (
        Object.hasOwn(files, k) ||
        paths.length > 32 ||
        (bytes += fs.statSync(file).size) > 1048576
      )
        throw Error("Use up to 32 distinct files and 1 MiB of inputs.");
      files[k] = fs.readFileSync(file, "utf8");
    }
    B.projectTops(files);
  }
  fs.mkdirSync(destination);
  const write = (k, v) => fs.writeFileSync(path.join(destination, k), v);
  const { Icarus } = await import("iverilog-wasm");
  const iv = await Icarus.load();
  try {
    const rows = [];
    const emit = ({ row, custom }) => {
      const r = row || custom;
      if (r) {
        rows.push(r);
        console.log(r.key || "local", r.id || r.top, r.status);
      }
    };
    if (local) await B.project(iv, files, emit);
    else {
      await B.run(iv, db, Object.keys(db), seed, emit);
      write("evidence.zip", B.archive(require("fflate"), db, rows));
    }
    const { failures, report } = junit(rows);
    write("junit.xml", report);
    const hashes = local
      ? Object.fromEntries(Object.entries(files).map(([k, v]) => [k, hash(v)]))
      : {
          "benchmarks.json": hash(
            fs.readFileSync(require.resolve("../web/benchmarks.json")),
          ),
        };
    hashes["engine/benchmark.js"] = hash(
      fs.readFileSync(require.resolve("../web/benchmark")),
    );
    write(
      "summary.json",
      JSON.stringify(
        {
          version: "3.3",
          seed,
          sha256: hashes,
          failures,
          metrics: local ? undefined : B.metrics(rows),
          results: rows.map(({ log, actual, ...r }) => r),
        },
        null,
        2,
      ),
    );
    if (failures) process.exitCode = 1;
  } finally {
    iv.terminate();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 2;
});

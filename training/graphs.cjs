const C = require("../web/circuits"),
  fs = require("node:fs"),
  cp = require("node:child_process"),
  os = require("node:os"),
  path = require("node:path");
const encoder = fs.readFileSync("training/priority_encoder.v", "utf8");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "graph-"));
try {
  const rows = [];
  for (const family of Object.keys(C.designs)) {
    const files = C.files(family, encoder, 0, 64);
    for (const [k, v] of Object.entries(files))
      fs.writeFileSync(path.join(dir, k), v);
    cp.execFileSync("iverilog", ["-g2012", "-s", "tb", ...Object.keys(files)], {
      cwd: dir,
    });
    const log = cp.execFileSync("vvp", ["a.out"], {
      cwd: dir,
      encoding: "utf8",
    });
    const data = C.parse(log, family);
    if (data.length !== 256) throw Error(family);
    rows.push(...data);
    console.log(family, data.length);
  }
  fs.writeFileSync("web/graphs.json", JSON.stringify({ encoder, rows }) + "\n");
} finally {
  fs.rmSync(dir, { recursive: true });
}

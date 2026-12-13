const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
require("../web/logic.js");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "silicon-"));
try {
  for (const width of [4, 6, 8]) {
    for (const expr of ["a|b", "a^b", "(a | b) & ~(a & b)"]) {
      const data = { width, expressions: ["a+b", "a-b", expr, "a&b"] };
      const r = Logic.sweep(data);
      assert.equal(r.total, 4 * (1 << (2 * width)));
      assert.equal(r.failed, expr === "a|b" ? 4 ** width - 3 ** width : 0);
      fs.writeFileSync(path.join(tmp, "alu.sv"), Logic.emit(data));
      const compile = spawnSync(
        "iverilog",
        ["-g2012", "-DTEST", "-o", "sim", "alu.sv"],
        { cwd: tmp, encoding: "utf8" },
      );
      assert.equal(compile.status, 0, compile.stderr);
      const test = spawnSync("vvp", ["sim"], { cwd: tmp, encoding: "utf8" });
      assert.equal(test.status, r.failed ? 1 : 0, test.stdout);
      assert.equal(Number(/Failures (\d+)/.exec(test.stdout)[1]), r.failed);
      console.log(width, expr, r.failed, "mismatches confirmed");
    }
  }
  for (const bad of [
    "a || b",
    "a*b",
    "~",
    "(a+b",
    "a;",
    "fn(a)",
    "a b",
    "a".repeat(97),
  ])
    assert.throws(() => Logic.parse(bad));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

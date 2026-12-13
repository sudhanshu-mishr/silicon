const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const r = require("../web/rtl-core.js");
const i = require("../web/inspect.js");
const { models } = require("../training/ranker.json");
const design = {
  "core.sv":
    "module core(input [3:0] a,b, output [3:0] y); wire [3:0] mid; calc u1(.x(a),.z(b),.result(mid)); passthrough u2(mid,y); endmodule",
  "calc.v":
    "module calc(x,z,result); input [3:0] x,z; output [3:0] result;\nassign result = x | z; // comment + - \nendmodule",
  "pass.v":
    "module passthrough(input [3:0] in1, output [3:0] out1); assign out1=in1; endmodule",
};
function generate(files, name, mode) {
  return { ...files, "silicon_tb.sv": i.bench(i.parse(files).get(name), mode) };
}
test("local analysis integration", async (t) => {
  const { Icarus } = await import("iverilog-wasm");
  const engine = await Icarus.load();
  t.after(() => engine.terminate());
  const run = async (files) =>
    r.analyze(await engine.run(r.options(files, "silicon_tb", false)));
  const study = async (files, baseline) =>
    i.experiment(
      files,
      i.parse(files).get("silicon_tb"),
      baseline,
      run,
      () => {},
      models,
    );
  const files = generate(design, "core", "XOR");
  const root = i.parse(files).get("silicon_tb");
  assert.equal(i.tree(root).length, 4);
  assert.ok(i.cone(root, "y").some((d) => d.file === "calc.v" && d.line === 2));
  const failed = await run(files);
  assert.equal(failed.checks.length, 256, failed.log.slice(0, 100));
  assert.equal(failed.bad.length, 175);
  const changes = await study(files, failed);
  const e = changes.results.find((x) => x.verdict === "Candidate");
  assert.equal(e.file, "calc.v");
  assert.equal(e.verdict, "Candidate");
  assert.ok(changes.results.some((x) => x.preferred));
  assert.equal(e.to, "^");
  const fixed = i.apply(files, e);
  assert.deepEqual(files["calc.v"], design["calc.v"]);
  const pass = await run(fixed);
  assert.equal(pass.status, "Passed");
  assert.ok(
    (await study(fixed, pass)).results.every((x) => x.verdict === "Detected"),
  );
  const weak = {
    ...fixed,
    "silicon_tb.sv": fixed["silicon_tb.sv"].replace(
      "silicon_i<256",
      "silicon_i<1",
    ),
  };
  assert.ok(
    (await study(weak, await run(weak))).results.some(
      (x) => x.verdict === "Survived",
    ),
  );
  const mismatch = await i.experiment(
    files,
    root,
    failed,
    async () => ({ ...pass, checks: pass.checks.slice(1) }),
    () => {},
  );
  assert.ok(mismatch.results.every((x) => x.verdict === "Inconclusive"));
  assert.equal(
    (await run(generate(design, "core", "Stimulus"))).status,
    "Ran · unchecked",
  );
  const count = generate(
    { "counter.sv": fs.readFileSync("examples/counter/counter.sv", "utf8") },
    "counter",
    "Counter",
  );
  const baseline = await run(count);
  const repair = (await study(count, baseline)).results.find(
    (x) => x.verdict === "Candidate",
  );
  assert.equal(repair.from, "!enable");
  assert.equal((await run(i.apply(count, repair))).status, "Passed");
  for (const [mode, op] of Object.entries(i.ops)) {
    const d = generate(
      {
        "a.v":
          "module dut1(input [2:0] a,b, output [3:0] y);assign y=a" +
          op +
          "b;endmodule",
      },
      "dut1",
      mode,
    );
    assert.equal((await run(d)).status, "Passed");
  }
});

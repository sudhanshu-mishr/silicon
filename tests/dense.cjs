const { test } = require("node:test"),
  assert = require("node:assert/strict");
const D = require("../web/dense"),
  M = require("../web/ml-core"),
  R = require("../web/model-reader"),
  demo = require("../web/ml-demo"),
  RTL = require("../web/rtl-core"),
  S = require("../web/synthesis-core"),
  zip = require("fflate");
const m = M.analyze(R.parse("demo.onnx", Buffer.from(demo.onnx, "base64")));
const samples = M.csv(m, demo.rows.join("\n")),
  layers = D.network(m),
  plans = D.plans(layers, 12);
const project = D.build(layers, 12, 6, plans[4], samples);
test("architecture selection honors impossible deadlines and lane caps", () => {
  assert.equal(D.choose(plans, 4, 62, "fast", false), undefined);
  assert.equal(D.choose(plans, 4, 63, "fast", false).cycles, 63);
  assert.equal(D.choose(plans, 8, 140, "small", true).lanes, 2);
  assert.equal(project.report.accuracy, 96);
  assert.equal(project.report.floatAccuracy, 97);
  assert.equal(project.report.agreement, 99);
  assert.throws(() => D.build(layers, 8, 8, plans[0]));
  assert.throws(() => D.network({ ...m, macs: 16385 }));
});
test("TFLite weights and extracted ZIP reproduce the ONNX project", () => {
  const lite = M.analyze(R.parse("m.tflite", Buffer.from(demo.lite, "base64")));
  assert.deepEqual(
    D.build(D.network(lite), 12, 6, plans[4], samples).files,
    project.files,
  );
  const data = zip.unzipSync(D.archive(zip, project.files, project.report));
  for (const [n, s] of Object.entries(project.files))
    assert.equal(zip.strFromU8(data[n]), s);
  assert.deepEqual(
    JSON.parse(zip.strFromU8(data["report.json"])),
    project.report,
  );
});
test("all direct and pipelined classifiers execute in Icarus, including uneven, biased and saturating cases", async (t) => {
  const { Icarus } = await import("iverilog-wasm");
  const engine = await Icarus.load();
  t.after(() => engine.terminate());
  const run = async ({ files, report }) => {
    const out = RTL.analyze(await engine.run(RTL.options(files, "tb", false)));
    return D.verdict(report, out);
  };
  for (const p of plans) {
    const result = await run(D.build(layers, 12, 6, p, samples));
    assert.ok(result.ok, result.message);
    assert.equal(result.observed, 500);
  }
  const odd = [
    {
      k: 3,
      n: 2,
      weights: [1, -1, 0.5, -1, 1, 1],
      bias: [0.25, -1],
      relu: true,
    },
    {
      k: 2,
      n: 3,
      weights: [1, -1, 1, 1, -1, -1],
      bias: [-1, 1, -1],
      relu: false,
    },
  ];
  for (const b of [8, 16])
    for (const p of D.plans(odd, b).slice(-2)) {
      const pr = D.build(odd, b, b - 2, p, [
        { x: [-3, 1, 0], label: 1 },
        { x: [4, -1, 2], label: 0 },
      ]);
      assert.ok(pr.report.saturations);
      const result = await run(pr);
      assert.ok(result.ok, result.message);
    }
  const corrupted = {
    ...project,
    files: {
      ...project.files,
      "classes.hex": "ff" + project.files["classes.hex"].slice(2),
    },
  };
  assert.equal((await run(corrupted)).ok, false);
});
test("the generated dense processor maps in Yosys with four product lanes", async () => {
  const { runYosys } = await import("@yowasp/yosys");
  const result = await S.run(runYosys, {
    files: project.files,
    top: "silicon_dense",
    units: ["network.sv"],
  });
  assert.equal(result.multipliers, 4);
  assert.ok(result.after.cells > 0);
  assert.ok(result.after.levels > 0);
});

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const R = require("../web/model-reader"),
  M = require("../web/ml-core"),
  A = require("../web/accelerator"),
  D = require("../web/ml-demo"),
  RTL = require("../web/rtl-core");
const model = M.analyze(R.parse("demo.onnx", Buffer.from(D.onnx, "base64")));
const samples = M.csv(model, D.rows.join("\n")),
  results = [32, 8, 4].map((b) => M.evaluate(model, b, samples));
test("dense validation and quantized storage", () => {
  assert.equal(model.macs, 176);
  assert.deepEqual(
    results.map((r) => [r.bytes, r.correct]),
    [
      [704, 97],
      [184, 97],
      [96, 94],
    ],
  );
  assert.throws(() => M.csv(model, "1,3"));
  assert.throws(() => R.parse("bad.onnx", Buffer.from([12, 33])));
  assert.throws(() => R.parse("bad.pt", Buffer.from([0])));
});
test("weights without graph and invalid bounds", () => {
  const h = Buffer.from(
    JSON.stringify({
      m: { dtype: "F32", shape: [2, 2], data_offsets: [0, 16] },
    }),
  );
  const b = Buffer.concat([Buffer.alloc(8), h, Buffer.alloc(16)]);
  b.writeBigUInt64LE(BigInt(h.length));
  const m = M.analyze(R.parse("m.safetensors", b));
  assert.equal(m.params, 4);
  assert.equal(m.complete, false);
  assert.throws(() => R.parse("bad.safetensors", b.subarray(0, -1)));
});
test("grouped 2D convolution and incomplete operators", () => {
  const m = {
    nodes: [{ op: "Conv", ins: ["x", "w"], outs: ["y"], a: { group: 2 } }],
    inputs: ["x"],
    outputs: ["y"],
    shapes: new Map([
      ["x", [1, 4, 6, 6]],
      ["w", [8, 2, 3, 3]],
    ]),
    tensors: new Map([["w", { shape: [8, 2, 3, 3], dtype: "F32" }]]),
  };
  assert.equal(M.analyze(m).macs, 8 * 4 * 4 * 18);
  m.nodes[0].op = "Unknown";
  assert.equal(M.analyze(m).complete, false);
});
test("hardware filters precede scoring and cache scales with context", () => {
  const board = (name) => ({
    active: 100,
    cost: 200,
    area: 200,
    errors: name === "Pico" ? ["pin"] : [],
  });
  const run = (accuracy) =>
    M.rank(model, results, M.targets, board, {
      goal: "bytes",
      reserve: 8,
      limit: 100,
      accuracy,
    });
  assert.equal(run(95)[0].bits, 8);
  assert.equal(run(95)[0].name, "ESP32");
  assert.equal(run(90)[0].bits, 4);
  assert.ok(run(100).every((r) => r.score == null));
  assert.equal(
    M.llm({
      params: 7,
      bits: 4,
      layers: 32,
      heads: 8,
      dim: 128,
      context: 4096,
      batch: 1,
      cache: 16,
      overhead: 0,
    }).kv,
    2 ** 29,
  );
});
test("compiled C matches per-example predictions at all three precisions", (t) => {
  const cwd = mkdtempSync(tmpdir() + "/silicon-");
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const bits of [32, 8, 4]) {
    writeFileSync(
      cwd + "/test.c",
      A.header(model, bits) +
        '\n#include <stdio.h>\nint main(void){float x[8]; for(;;){for(int j=0;j<8;j++) if(scanf("%f",x+j)!=1)return 0;printf("%d\\n",silicon_predict(x));}}',
    );
    execFileSync("cc", ["-Wno-pragmas", "test.c", "-o", "predict"], {
      cwd,
      stdio: "pipe",
    });
    const predictions = execFileSync(cwd + "/predict", [], {
      input: samples.map((s) => s.x.join(" ")).join("\n"),
    })
      .toString()
      .trim()
      .split("\n")
      .map(Number);
    assert.equal(predictions.length, 100);
    samples.forEach(({ x }, i) =>
      assert.equal(
        M.evaluate(model, bits, [{ x, label: predictions[i] }]).correct,
        1,
      ),
    );
  }
});
test("generated RTL matches reference across sizes and precisions", async (t) => {
  const { Icarus } = await import("iverilog-wasm");
  const iv = await Icarus.load();
  t.after(() => iv.terminate());
  for (const n of [2, 4, 8])
    for (const bits of [4, 8]) {
      const tile = A.tile(model, 0, n, bits);
      assert.ok(tile.match);
      const out = RTL.analyze(
        await iv.run(RTL.options(A.rtl(tile), "tb", false)),
      );
      assert.equal(out.status, "Passed", out.log);
      assert.equal(out.checks.length, n * n);
    }
});
test("TFLite v3 dense import reproduces ONNX with fused ReLU", () => {
  const file = Buffer.from(D.lite, "base64");
  const lite = M.analyze(R.parse("demo.tflite", file));
  assert.equal(lite.macs, 176);
  assert.deepEqual(
    lite.layers.map((l) => l.op),
    ["Gemm", "Relu", "Gemm"],
  );
  for (const r of results) {
    const a = M.evaluate(lite, r.bits, samples);
    assert.equal(a.correct, r.correct);
    assert.equal(a.bytes, r.bytes);
  }
  assert.ok(A.tile(lite, 0, 4, 8).match);
  assert.throws(() => R.parse("broken.tflite", file.subarray(0, 30)));
  file[4] = 0;
  assert.throws(() => R.parse("broken.tflite", file));
});
const bounds = {
  pe: 64,
  buffer: 512,
  clock: 200,
  bw: 800,
  deadline: 100,
  floor: 95,
  goal: "us",
};
test("sweep filters before ranking, identifies unattainable targets and unknown accuracy", () => {
  const matrix = model.layers[0].matrix;
  const options = A.sweep(matrix, results, bounds);
  assert.equal(options.length, 18);
  assert.equal(options.filter((x) => !x.gaps.length).length, 9);
  assert.equal(options[0].bits, 8);
  assert.ok(options[0].pareto);
  assert.ok(
    A.sweep(matrix, results, { ...bounds, deadline: 0.001 }).every((r) =>
      r.gaps.includes("Deadline"),
    ),
  );
  assert.ok(
    A.sweep(matrix, [], bounds).every((r) =>
      r.gaps.includes("Weight accuracy"),
    ),
  );
  const small = A.sweep(matrix, results, {
    ...bounds,
    goal: "buffer",
    floor: 90,
  })[0];
  assert.deepEqual([small.bits, small.n], [4, 2]);
});
test("odd matrix dimensions include padded lanes, reset and K slice overhead", () => {
  const r = A.sweep({ rows: 5, n: 3, k: 17 }, results, bounds).find(
    (r) => r.n === 4 && r.bits === 8 && r.mhz === 100,
  );
  assert.equal(r.tiles, 4);
  assert.equal(r.cycles, 62);
  assert.equal(r.bytes, 528);
  assert.equal(r.buffer, 192);
  assert.equal(r.us, 0.66);
  assert.equal(r.bound, "I/O");
});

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
const A = require("../web/advisor");
const limits = {
  goal: "area",
  lanes: 4,
  cycles: 100,
  rom: 4096,
  memory: "auto",
  pipeline: "auto",
  agree: 100,
  accuracy: 95,
  mhz: 12,
  baud: 115200,
};
const P = require("../web/repair"),
  B = require("../web/board-core"),
  I = require("../web/inspect");
const base = { ...plans[4], bits: 12, frac: 6, sync: false };
const split = P.split(layers, samples),
  scan = A.scan(layers, split.train);
test("repair uses an unseen tail and refuses new disagreements", () => {
  assert.equal(split.test.length, 20);
  const { choices, whatIf } = P.plan(scan.rows, base, limits);
  assert.equal(choices.length, 3);
  assert.equal(whatIf.length, 3);
  const [before, after] = choices.map((r) =>
    P.evaluate(layers, split.train, r),
  );
  assert.deepEqual(P.gate(before, after, limits).fixed, [8]);
  assert.equal(P.gate(after, before, { agree: 0, accuracy: 0 }).ok, false);
  const withHistory = P.plan(scan.rows, base, limits, {
    [P.key({ ...choices[1], sync: true })]: 2,
  });
  assert.equal(withHistory.choices[1].sync, true);
  assert.equal(P.plan(scan.rows, base, { ...limits, cycles: 10 }).eligible, 0);
  assert.equal(P.split(layers, []).test.length, 0);
});
test("synthesis gates enforce LUT limits and actual resource fit", () => {
  const t = {
    r: { violations: 0, area: 1 },
    sim: { ok: true },
    check: { ok: true },
    mapping: { gaps: [], use: { lut: 25 } },
  };
  const c = { map: true, lut: 25, goal: "area" };
  assert.equal(P.select([t], c), t);
  assert.equal(P.select([t], { ...c, lut: 24 }), undefined);
  t.mapping.gaps.push("dsp");
  assert.equal(P.select([t], c), undefined);
});
test("sourcing enforces quote coverage, stock, lead, area and batch assembly", () => {
  const b = B.generate(B.profiles.flow.prompt),
    c = {
      strict: true,
      days: 4,
      qty: 10,
      assembly: 10,
      budget: 600,
      area: 5000,
    };
  const text = P.catalog(b)
    .map((n) => n + ",10,10,4")
    .join("\n");
  const plan = P.source(b, text, c)[0];
  assert.equal(plan.ok, true);
  assert.equal(plan.total, 600);
  for (const change of [
    { days: 3 },
    { qty: 11 },
    { budget: 599 },
    { area: 20 },
  ])
    assert.equal(P.source(b, text, { ...c, ...change })[0].ok, false);
  assert.equal(P.source(b, "", c)[0].ok, false);
  assert.throws(() => P.source(b, "ESP32,-1,1,2", c));
});
test("twin preserves zero observations and maps sensor input into the selected channel", () => {
  const trace = P.readings("499,0,0,63\n500\n501,1,,63");
  assert.equal(trace[0].prediction, 0);
  assert.equal(trace[2].prediction, null);
  assert.throws(() => P.readings("1,2,3,4"));
  const run = P.twin(layers, base, trace, 0, 500, 1, null);
  assert.equal(run.p.report.count, 3);
  assert.equal(run.p.files["vectors.hex"].split("\n")[2].slice(-3), "040");
});
test("two independent RTL defects require a paired repair, leaving the bench unchanged", async (t) => {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  const files = {
    "dut.v":
      "module dut(input [3:0] a,b,output [3:0] sum); assign sum=(a-b) & 4'h3; endmodule",
    "tb.sv": RTL.demo["tb.sv"]
      .replace("adder dut", "dut inst")
      .replace("[4:0] sum", "[3:0] sum")
      .replace("i < 16", "i < 13"),
  };
  const run = async (f) =>
    RTL.analyze(await iv.run(RTL.options(f, "tb", false)));
  const before = await run(files);
  const result = await I.experiment(
    files,
    I.parse(files).get("tb"),
    before,
    run,
    () => {},
  );
  const fix = result.results.find((x) => x.verdict === "Candidate");
  assert.ok(fix?.pair, JSON.stringify(result));
  const next = I.apply(files, fix);
  assert.equal(next["tb.sv"], files["tb.sv"]);
  assert.equal((await run(next)).status, "Passed");
});
test("class agreement alone cannot defeat score protection", () => {
  const strict = { ...limits, guard: true };
  const original = P.evaluate(layers, split.train, base);
  const clipped = P.evaluate(layers, split.train, { ...base, frac: 9 });
  assert.equal(clipped.p.report.agreement, 100);
  assert.equal(P.gate(original, clipped, strict).ok, false);
  const { choices } = P.plan(scan.rows, base, strict);
  assert.ok(choices.length > 1);
  for (const r of choices.slice(1)) {
    assert.equal(r.saturations, 0);
    assert.equal(
      P.gate(
        P.evaluate(layers, split.test, base),
        P.evaluate(layers, split.test, r),
        strict,
      ).ok,
      true,
    );
  }
});

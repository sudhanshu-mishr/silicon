const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  D = require("../web/diagnosis"),
  L = require("../web/repair-loop"),
  model = require("../web/diagnosis-model.json"),
  meta = require("../web/failure-data.json");
test("learned model matches Atlas and reports all held out faults including unsupported sites", () => {
  assert.equal(model.digest, meta.sha256);
  assert.ok(model.pretrain.losses.at(-1) < model.pretrain.losses[0]);
  assert.equal(model.test.atlas.n, 214);
  assert.equal(model.test.operators.n, 52);
  assert.ok(model.test.operators.top5 > model.test.operators.coneTop1);
});
test("dependency path crosses sibling ports and approved example changes only local ranking", () => {
  const { files, top } = L.demo(),
    nodes = D.graph(L.design(files).src, top, ["y"]);
  const line = D.rank(model, nodes).find((n) => n.module === "arithmetic");
  assert.deepEqual(line.path, ["arithmetic.sum", "mixer.z", "y"]);
  assert.equal(line.boost, 0);
  const learned = D.rank(model, nodes, [{ v: line.v, rule: "- to +" }]).find(
    (n) => n.module === "arithmetic",
  );
  assert.ok(learned.boost > 1);
  assert.equal(D.rank(model, nodes)[0].boost, 0);
  assert.throws(
    () => D.change({ ...files, "add.v": "stale" }, line, "new"),
    /changed/,
  );
  assert.throws(
    () => L.design({ "test.sv": Object.values(files).join("\n") }),
    /separate/,
  );
});
test("WASM repairs demo, preserves both benches and abstains on passing code", async () => {
  const iv = await (await import("iverilog-wasm")).Icarus.load();
  try {
    const job = L.demo(),
      r = await L.run(iv, model, job);
    assert.equal(r.total, 64);
    assert.equal(r.edit.to, "a + b");
    assert.equal(r.memory.v.length, 36);
    for (const top of r.tops)
      assert.equal(r.fixed[top + ".sv"], job.files[top + ".sv"]);
    assert.deepEqual(await L.run(iv, model, { ...job, files: r.fixed }), {
      passed: true,
      total: 64,
    });
    const failing = L.demo();
    failing.files["tb_wrap.sv"] = failing.files["tb_wrap.sv"].replace(
      "a+b",
      "a-b",
    );
    const conflict = await L.run(iv, model, failing);
    assert.ok(!conflict.fixed && !conflict.memory);
  } finally {
    iv.terminate();
  }
});
test("reject changing oracle, missing completion and unseen-seed regressions", async () => {
  const job = L.demo(),
    raw = (stdout) => ({
      compile: { exitCode: 0, stderr: "", stdout: "" },
      sim: { exitCode: 0, stdout, stderr: "" },
    });
  let n = 0;
  const r = await L.run(
    {
      run: async () =>
        raw("CHECK 0 0 y " + (n++ < 2 ? "1" : "0") + " 0\nCOMPLETE 1\n"),
    },
    model,
    job,
  );
  assert.ok(
    !r.fixed && r.trials.every((t) => t.status === "Check sequence changed"),
  );
  await assert.rejects(
    L.run({ run: async () => raw("CHECK 0 0 y 1 0\n") }, model, job),
    /incomplete/,
  );
  n = 0;
  const fake = {
    run: async ({ files }) => {
      const second = files["probe.sv"].includes("95ed37b1");
      const value =
        n++ === 0 || (second && files["add.v"] !== "oracle")
          ? "000001"
          : "000000";
      return raw(
        Array.from({ length: 384 }, (_, i) => "OBS " + i + " " + value).join(
          "\n",
        ) + "\nCOMPLETE 384\n",
      );
    },
  };
  const result = await L.run(fake, model, {
    ...job,
    probe: "51c034ab",
    clean: { "add.v": "oracle" },
    reference: "000000".repeat(384),
  });
  assert.ok(
    !result.fixed &&
      result.trials.length &&
      result.trials.every((t) => t.status === "Second trace mismatch"),
  );
});
test("My RTL starter carry defect can be diagnosed without editing the bench", async () => {
  const iv = await (await import("iverilog-wasm")).Icarus.load();
  try {
    const r = await L.run(iv, model, {
      files: require("../web/rtl-core").demo,
      top: "adder",
    });
    assert.equal(r.total, 16);
    assert.equal(r.edit.rule, "remove output mask");
  } finally {
    iv.terminate();
  }
});

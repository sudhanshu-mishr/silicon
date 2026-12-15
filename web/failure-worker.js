importScripts(
  "rtl-core.js",
  "reduction.js",
  "research.js",
  "benchmark.js",
  "failure.js",
  "failure-model.js",
);
onmessage = async ({ data: d }) => {
  let iv;
  try {
    if (d.action === "rank")
      return postMessage({ ranking: FaultModels.evaluate(d.projects) });
    if (d.action === "csv")
      return postMessage({ csv: Failure.csv(d.projects) });
    if (d.action === "synthetic") {
      const lines = [
        "id,group,partition,stage,kind,c0,c1,c2,c3,inputs_hex,reference_hex,observed_hex",
      ];
      const hex = (a) => a.map((n) => n.toString(16).padStart(2, "0")).join("");
      for (const r of Research.stream(d.total, d.seed))
        lines.push(
          [
            r.id,
            r.group,
            r.split,
            r.stage,
            Research.faults[r.kind],
            ...r.constants,
            hex(r.inputs),
            hex(r.expected),
            hex(r.actual),
          ].join(","),
        );
      return postMessage({ csv: lines.join("\n") + "\n" });
    }
    const { Icarus } = await import("./icarus/dist/browser.js");
    iv = await Icarus.load();
    if (d.action === "proof") {
      for (const clean of [true, false]) {
        const out = RTL.analyze(
          await iv.run(
            RTL.options(Research.faultFiles(d.row, clean), "tb", false),
          ),
        );
        if (
          out.checks.length !== 32 ||
          out.checks.some(
            (v, i) =>
              +v.expected !== d.row.expected[i] ||
              +v.actual !== (clean ? d.row.expected : d.row.actual)[i],
          ) ||
          (clean && out.status !== "Passed")
        )
          throw Error("Synthetic replay mismatch");
      }
      return postMessage({
        message: "Reproduced all 32 reference and 32 mutated outputs.",
      });
    }
    if (d.action === "history") {
      const pairs = [];
      for (const [key, dut] of Object.entries(d.db)) {
        if (!dut.before) continue;
        const [fixed, old] = await Benchmark.run(
          iv,
          d.db,
          [key],
          33,
          () => {},
          dut.before,
        );
        if (fixed.status !== "Passed" || old.status !== "Failed")
          throw Error(key + " did not reproduce.");
        pairs.push({
          key,
          first: old.first,
          total: old.total,
          expected: fixed.actual[old.first],
          observed: old.actual[old.first],
        });
      }
      return postMessage({ pairs });
    }
    const { p, probe, m } = d;
    await Failure.replay(iv, p, probe);
    await Failure.replay(iv, p, probe, m);
    postMessage({
      message: "Reproduced 768 / 768 output words across both revisions.",
    });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  } finally {
    iv?.terminate();
  }
};

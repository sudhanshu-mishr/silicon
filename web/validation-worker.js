importScripts(
  "synthesis-worker.js",
  "inspect.js",
  "equivalence.js",
  "benchmark.js",
  "diagnosis.js",
  "wave-rank.js",
  "repair-loop.js",
  "temporal.js",
);
// Icarus ships raw WASM. Only Yosys uses compressed .bin assets.
const yosysFetch = self.fetch;
self.fetch = (url, options) =>
  url instanceof URL && url.pathname.includes("/icarus/")
    ? request(url, options)
    : yosysFetch(url, options);
importScripts(
  "validation.js",
  "crossing.js",
  "repair-graph.js",
  "structural.js",
  "repair-suite.js",
);
onmessage = async ({ data: d }) => {
  let iv;
  try {
    if (d.mode === "cdc") {
      const { runYosys } = await import("./yosys/bundle.js");
      return postMessage({
        result: await Crossing.run(runYosys, d.files, d.top),
      });
    }
    const { Icarus } = await import("./icarus/dist/browser.js");
    iv = await Icarus.load();
    if (d.mode === "cpu") {
      const result = [];
      for (const files of d.jobs) {
        postMessage({
          message:
            "Simulating program " +
            (result.length + 1) +
            " of " +
            d.jobs.length,
        });
        const { compile, sim } = await iv.run(RTL.options(files, "tb", false));
        result.push({
          compile: { exitCode: compile.exitCode, stderr: compile.stderr },
          sim: sim && {
            stdout: sim.stdout,
            exitCode: sim.exitCode,
            timedOut: sim.timedOut,
          },
        });
      }
      return postMessage({ result });
    }
    const [db, model, wave, history] = await Promise.all(
      ["validation", "diagnosis-model", "wave-model", "history"].map(
        async (name) => (await fetch(name + ".json")).json(),
      ),
    );
    model.wave = wave;
    if (d.mode === "repair") {
      const graph = await (await fetch("repair-graph.json")).json(),
        jobs = RepairSuite.jobs(db, Validation);
      const selected = d.job
        ? [d.job]
        : d.key === "all"
          ? jobs
          : d.key === "demo"
            ? [RepairSuite.demo()]
            : jobs.filter((j) => j.key === d.key);
      const result = [];
      for (const job of selected) {
        const emit = (msg) => postMessage({ message: job.title + " · " + msg });
        emit("Running baseline");
        const r = await Structural.solve(
          iv,
          job,
          graph,
          { model, rows: history.rows },
          emit,
        );
        result.push({ job, ...r });
      }
      return postMessage({ result });
    }
    const rows = [];
    for (const test of db) {
      postMessage({
        message: rows.length + 1 + " / " + db.length + " · " + test.title,
      });
      try {
        rows.push(await Validation.evaluate(iv, test, model, history.rows));
      } catch (e) {
        rows.push({ key: test.key, error: e.message });
      }
    }
    postMessage({ result: { db, rows } });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  } finally {
    iv?.terminate();
  }
};

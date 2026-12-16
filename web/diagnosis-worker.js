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
onmessage = async ({ data: { job, model, memory } }) => {
  let iv;
  try {
    const { Icarus } = await import("./icarus/dist/browser.js");
    iv = await Icarus.load();
    const history = job.probe
      ? []
      : (await (await fetch("history.json")).json()).rows;
    const run =
      job.auto || job.key === "keep"
        ? (await import("./yosys/bundle.js")).runYosys
        : null;
    const result = await Temporal.solve(
      iv,
      model,
      job,
      (message) => postMessage({ message }),
      memory,
      history,
      run,
    );
    if (job.key === "keep" && result.fixed) {
      postMessage({ message: "Checking all four bypass enable combinations…" });
      try {
        result.bypass = await Temporal.audit(run, job, result.fixed);
      } catch (e) {
        result.bypass = { error: e.message };
      }
    }
    if (job.history)
      result.upstream = await RepairLoop.investigate(iv, job, (message) =>
        postMessage({ message }),
      );
    postMessage({ result });
  } catch (e) {
    postMessage({ error: e.message });
  } finally {
    iv?.terminate();
  }
};

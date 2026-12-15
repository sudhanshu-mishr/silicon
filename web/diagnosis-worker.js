importScripts(
  "rtl-core.js",
  "inspect.js",
  "benchmark.js",
  "diagnosis.js",
  "repair-loop.js",
);
onmessage = async ({ data: { job, model, memory } }) => {
  let iv;
  try {
    const { Icarus } = await import("./icarus/dist/browser.js");
    iv = await Icarus.load();
    const result = await RepairLoop.run(
      iv,
      model,
      job,
      (message) => postMessage({ message }),
      memory,
    );
    postMessage({ result });
  } catch (e) {
    postMessage({ error: e.message });
  } finally {
    iv?.terminate();
  }
};

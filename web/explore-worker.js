importScripts(
  "synthesis-worker.js",
  "model-reader.js",
  "ml-core.js",
  "ml-demo.js",
  "dense.js",
  "fpga-rtl.js",
  "fpga.js",
  "architect.js",
  "soc.js",
  "clocked.js",
  "evidence.js",
  "explore.js",
);
const compressed = self.fetch;
self.fetch = (url, options) =>
  url instanceof URL && url.pathname.includes("/icarus/")
    ? request(url, options)
    : compressed(url, options);
onmessage = async ({ data: { cfg, upload } }) => {
  let iv;
  try {
    const src = upload || {
      name: "Silicon demo.onnx",
      bytes: Uint8Array.from(atob(MLDemo.onnx), (c) => c.charCodeAt(0)),
    };
    if (upload && !/classifier/i.test(cfg.brief))
      throw Error("Use a classifier brief with an uploaded network.");
    const model = MLCore.analyze(ModelReader.parse(src.name, src.bytes));
    Explore.compile(cfg, model);
    const db = await fetch("sky-cells.json").then((r) => r.json());
    const { Icarus } = await import("./icarus/dist/browser.js"),
      { runYosys } = await import("./yosys/bundle.js");
    iv = await Icarus.load();
    await Explore.search(cfg, model, { iv, run: runYosys, db }, (message) =>
      postMessage(message),
    );
    postMessage({ done: true });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  } finally {
    iv?.terminate();
  }
};

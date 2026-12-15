importScripts(
  "synthesis-worker.js",
  "inspect.js",
  "equivalence.js",
  "scout.js",
);
const yosysFetch = self.fetch;
self.fetch = (url, options) =>
  url instanceof URL && url.pathname.includes("/icarus/")
    ? request(url, options)
    : yosysFetch(url, options);
onmessage = async ({ data }) => {
  let iv;
  try {
    const { runYosys } = await import("./yosys/bundle.js");
    const { Icarus } = await import("./icarus/dist/browser.js");
    iv = await Icarus.load();
    const result = await Scout.scanDesign(runYosys, iv, data, (message) =>
      postMessage({ message }),
    );
    postMessage({ result });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  } finally {
    iv?.terminate();
  }
};

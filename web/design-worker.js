importScripts(
  "synthesis-worker.js",
  "inspect.js",
  "forge.js",
  "challenge.js",
  "design.js",
  "fpga-rtl.js",
  "probe.js",
);
const yosysFetch = self.fetch;
self.fetch = (url, options) =>
  url instanceof URL && url.pathname.includes("/icarus/")
    ? request(url, options)
    : yosysFetch(url, options);
onmessage = async ({ data }) => {
  let iv;
  try {
    const { Icarus } = await import("./icarus/dist/browser.js");
    iv = await Icarus.load();
    const progress = (message) => postMessage({ message });
    if (data.probe) {
      postMessage({ board: await Probe.simulate(iv, data.probe) });
      return;
    }
    if (data.sim) {
      const { files, top } = data.sim;
      const { status, log, checks } = RTL.analyze(
        await iv.run(RTL.options(files, top, false)),
      );
      postMessage({
        sim: { status, log: log.slice(-4000), checks: checks.length },
      });
      return;
    }
    const { runYosys } = await import("./yosys/bundle.js");
    const model = await fetch("./challenge.json").then((r) => r.json());
    postMessage({
      result: await Design.build(
        runYosys,
        iv,
        Design.parse(data.text),
        model,
        progress,
      ),
    });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  } finally {
    iv?.terminate();
  }
};

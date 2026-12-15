importScripts("synthesis-worker.js", "inspect.js", "equivalence.js");
onmessage = async ({ data }) => {
  try {
    const { runYosys } = await import("./yosys/bundle.js");
    postMessage({
      result: await Equivalence.analyze(runYosys, data, (message) =>
        postMessage({ message }),
      ),
    });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  }
};

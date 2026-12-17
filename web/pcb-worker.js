importScripts("placement.js", "pcb-route.js", "engineer40.js");
onmessage = async ({ data: spec }) => {
  try {
    const d = Engineer40.design(spec);
    postMessage({ d });
    const { default: create } = await import("./ngspice.js");
    const sim = await Engineer40.simulate(create, d);
    postMessage({ sim });
  } catch (e) {
    postMessage({
      error: e.message || "Simulation failed. Review the inputs.",
    });
  }
};

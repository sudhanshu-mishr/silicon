importScripts("placement.js", "pcb-route.js", "engineer40.js", "carrier41.js");
onmessage = async ({ data: b }) => {
  try {
    const { default: create } = await import("./ngspice.js");
    const data = await Engineer40.runDeck(create, Carrier41.deck(b));
    postMessage({ ns: Carrier41.check(b, data("/rise.dat")) });
  } catch (e) {
    postMessage({ error: e.message || "Transient simulation failed" });
  }
};

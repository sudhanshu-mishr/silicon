importScripts("synthesis-worker.js", "sequence.js");
onmessage = async ({ data: { key, op, n, counts, repair } }) => {
  try {
    const { runYosys } = await import("./yosys/bundle.js");
    const result = repair
      ? await Sequence.repair(runYosys, key, op, n, counts, (move) =>
          postMessage({
            message: "Testing operator " + move + " against the reference…",
          }),
        )
      : await Sequence.check(runYosys, key, op, n);
    postMessage({ result });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  }
};

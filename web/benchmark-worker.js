importScripts("rtl-core.js", "benchmark.js");
onmessage = async ({ data }) => {
  let iv;
  try {
    const { Icarus } = await import("./icarus/dist/browser.js");
    iv = await Icarus.load();
    const emit = (msg) => postMessage(msg);
    if (data.files) await Benchmark.project(iv, data.files, emit);
    else
      for (const seed of data.seeds)
        await Benchmark.run(iv, data.db, data.keys, seed, emit, data.candidate);
    emit({ done: true });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  } finally {
    iv?.terminate();
  }
};

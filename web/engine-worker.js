importScripts(
  "forge.js",
  "circuits.js",
  "attention.js",
  "fflate.js",
  "synthesis-worker.js",
);
onmessage = async ({ data }) => {
  try {
    if (data.train) {
      const bytes = {};
      for (const family of Attention.families) {
        const r = await fetch("./traces-" + family + ".json").then((r) =>
          r.json(),
        );
        bytes[family] = fflate.gunzipSync(
          Uint8Array.from(atob(r.gzip), (s) => s.charCodeAt(0)),
        );
        const digest = await crypto.subtle.digest("SHA-256", bytes[family]);
        if (
          Array.from(new Uint8Array(digest), (b) =>
            b.toString(16).padStart(2, "0"),
          ).join("") !== r.sha256
        )
          throw Error("Trace integrity failure");
      }
      postMessage({
        trained: Attention.train(bytes, 6, (v) =>
          postMessage({
            message:
              "Epoch " + v.e + " / 6 · validation loss " + v.loss.toFixed(4),
          }),
        ),
      });
      return;
    }
    const { runYosys } = await import("./yosys/bundle.js");
    const rows = [];
    for (const shape of data.shape ? [data.shape] : Forge.shapes) {
      const d = Forge.make(data.spec, shape, data.change);
      postMessage({ message: "Checking " + shape + " with Yosys SAT…" });
      const proof = await Forge.prove(runYosys, d);
      const row = { shape, ...proof };
      if (proof.proved) {
        const r = await SynthCore.run(runYosys, {
          files: { "candidate.v": d.rtl },
          top: "candidate",
          units: ["candidate.v"],
        });
        Object.assign(row, {
          cells: r.after.cells,
          levels: r.after.levels,
          activity: Forge.trace(d).activity,
        });
      }
      rows.push(row);
    }
    postMessage({ rows });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  }
};

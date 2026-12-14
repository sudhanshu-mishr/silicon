importScripts("reduction.js", "research.js", "fflate.js");
onmessage = ({ data: { settings, archive } }) => {
  try {
    const rows = Research.dataset(settings.count, settings.seed);
    if (archive) {
      const data = fflate.strToU8(
        rows
          .map((r) =>
            JSON.stringify({
              ...r,
              fault: Research.faults[r.kind],
              golden: Research.rtl(r, true),
              faulty: Research.rtl(r),
            }),
          )
          .join("\n") + "\n",
      );
      const zip = fflate.zipSync(
        {
          "designs.jsonl": data,
          "settings.json": fflate.strToU8(JSON.stringify(settings)),
        },
        { level: 3 },
      );
      postMessage({ zip }, [zip.buffer]);
      return;
    }
    const report = Research.train(rows, settings, (progress) =>
      postMessage({ progress }),
    );
    postMessage({
      report,
      settings,
      tests: rows.filter((x) => x.split === "test"),
    });
  } catch (e) {
    postMessage({ error: e.message });
  }
};

const D = require("../web/reduction"),
  R = require("../web/rtl-core"),
  S = require("../web/synthesis-core"),
  fs = require("node:fs");
(async () => {
  const { runYosys } = await import("@yowasp/yosys"),
    { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  const rows = [];
  let version;
  try {
    for (const bits of [4, 8, 12, 16, 24, 32])
      for (const n of D.sizes)
        for (const c of D.configs(bits, n)) {
          const files = D.make(c);
          const tr = R.analyze(await iv.run(R.options(files, "tb", false)));
          if (tr.status !== "Passed" || tr.checks.length !== 64)
            throw Error(tr.log.slice(-500));
          const activity = Number(tr.log.match(/SWITCH (\d+)/)[1]) / 63;
          const report = await S.run(runYosys, {
            top: "reduction",
            units: ["reduction.sv"],
            files: { "reduction.sv": files["reduction.sv"] },
          });
          version = report.version;
          const { cells, levels } = report.after;
          if (!cells || !levels) throw Error(JSON.stringify(c));
          rows.push({ ...c, cells, levels, activity });
          if (rows.length % 10 === 0) console.log(rows.length, c);
        }
    fs.writeFileSync(
      "web/reductions.json",
      JSON.stringify({ version, rows }, null, 2) + "\n",
    );
  } finally {
    iv.terminate();
  }
})();

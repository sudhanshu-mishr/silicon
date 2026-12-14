const D = require("../web/reduction"),
  fs = require("node:fs");
(async () => {
  const { runYosys } = await import("@yowasp/yosys");
  let rows = [];
  for (const c of require("../web/reductions.json").rows) {
    const o = await runYosys(
      [
        "-Q",
        "-T",
        "-p",
        "read_verilog -sv reduction.sv; synth_ice40 -top reduction; tee -o stat.json stat -json",
      ],
      { "reduction.sv": D.make(c)["reduction.sv"] },
      { stdout: () => {}, stderr: () => {} },
    );
    const stats = JSON.parse(o["stat.json"]).design.num_cells_by_type;
    if (!rows.length) console.log(stats);
    if (!stats.SB_LUT4) throw Error("No LUTs");
    rows.push({
      ...c,
      luts: stats.SB_LUT4,
      carry: stats.SB_CARRY || 0,
      ffs: Object.entries(stats).reduce(
        (n, [k, v]) => n + (k.startsWith("SB_DFF") ? v : 0),
        0,
      ),
    });
    if (rows.length % 10 === 0) console.log(rows.length);
  }
  fs.writeFileSync("web/ice.json", JSON.stringify(rows) + "\n");
})();

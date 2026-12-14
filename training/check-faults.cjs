// Optional independent cross-check of every generated pair with native Icarus.
const R = require("../web/research"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process");
const rows = R.dataset(
  Number(process.argv[2] || 4096),
  Number(process.argv[3] || 42),
);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "silicon-"));
try {
  for (let i = 0; i < rows.length; i += 128) {
    const batch = rows.slice(i, i + 128);
    const source = batch
      .map((r, j) =>
        [true, false]
          .map((clean, k) => {
            const id = j + "_" + k,
              name = "dut" + id,
              values = clean ? r.expected : r.actual;
            return (
              R.rtl(r, clean).replace("module pipeline", "module " + name) +
              "module check" +
              id +
              "; reg [7:0] x; wire [7:0] y; " +
              name +
              " dut(x,y); initial begin\n" +
              r.inputs
                .map(
                  (x, t) =>
                    "x=" +
                    x +
                    "; #1; if(y!==8'd" +
                    values[t] +
                    ')$fatal(1,"Mismatch ' +
                    r.id +
                    " / " +
                    t +
                    '");',
                )
                .join("\n") +
              "\nend endmodule\n"
            );
          })
          .join(""),
      )
      .join("");
    fs.writeFileSync(path.join(dir, "batch.sv"), source);
    execFileSync("iverilog", ["-g2012", "-o", "sim", "batch.sv"], {
      cwd: dir,
      stdio: "inherit",
    });
    execFileSync("vvp", ["sim"], { cwd: dir, stdio: "inherit" });
  }
  console.log(
    rows.length +
      " faulty RTL cases verified, " +
      rows.length * 64 +
      " output words",
  );
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

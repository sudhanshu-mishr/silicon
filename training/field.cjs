// Rebuild the response matrix from the two upstream sources with native Icarus.
const fs = require("node:fs"),
  { execFileSync: run } = require("node:child_process"),
  os = require("node:os"),
  path = require("node:path");
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "silicon-field-"));
const jobs = [
  {
    name: "priority_encoder",
    title: "AXIS priority encoder",
    project: "alexforencich/verilog-axis",
    path: "rtl/priority_encoder.v",
    hash: "cf82512ba84c43cfddc7728782493241b563b8f3",
    edits: [
      ["|input_padded", "&input_padded", "Pair validity"],
      ["|stage_valid", "&stage_valid", "Group validity"],
      ["= input_padded[n*2+1]", "= input_padded[n*2+0]", "Low bit index"],
      [
        "stage_valid[l-1][n*2+1] ?",
        "!stage_valid[l-1][n*2+1] ?",
        "Upper choice",
      ],
      ["1 << output_encoded", "1 >> output_encoded", "One-hot shift"],
      ["= stage_valid[LEVELS-1]", "= ~stage_valid[LEVELS-1]", "Valid polarity"],
      ["= stage_enc[LEVELS-1]", "= stage_enc[LEVELS-1] ^ 2", "Index bit 1"],
      ["= 1 << output_encoded", "= 2 << output_encoded", "One-hot offset"],
    ],
    bench: `module tb;
reg [7:0] x; wire v;wire [2:0] code;wire [7:0] one;integer i;
priority_encoder #(.WIDTH(8)) dut(x,v,code,one);
initial for(i=0;i<256;i=i+1) begin x=i;#1;$display("%d %b",i,{v,x==0?11'b0:{code,one}});end
endmodule`,
    oracle: (x) =>
      x
        ? 2048 + 256 * Math.floor(Math.log2(x)) + 2 ** Math.floor(Math.log2(x))
        : 0,
  },
  {
    name: "simpleuart",
    title: "PicoSoC SimpleUART",
    project: "YosysHQ/picorv32",
    path: "picosoc/simpleuart.v",
    hash: "5ffef772ffe38d78ddda98a79a9f0db695274e88",
    edits: [
      ["reg_dat_di[7:0]", "{reg_dat_di[6:0],1'b0}", "Byte alignment"],
      ["send_pattern[0]", "send_pattern[1]", "Output tap"],
      ["send_pattern[9:1]", "send_pattern[8:0]", "Shift stalled"],
      ["send_bitcnt <= 10", "send_bitcnt <= 5", "Early stop"],
      [
        "send_divcnt > cfg_divider && send_bitcnt",
        "send_divcnt >= cfg_divider && send_bitcnt",
        "Baud divider",
      ],
      ["reg_dat_di[7:0], 1'b0", "reg_dat_di[7:0], 1'b1", "Start polarity"],
      ["1'b1, reg_dat_di", "1'b0, reg_dat_di", "Stop polarity"],
      ["reg_dat_di[7:0]", "reg_dat_di[7:0] & 8'h7f", "Stuck MSB"],
    ],
    bench: `module tb;
reg clk=0,rst,we; wire tx;integer i,j;reg [9:0] frame;
simpleuart dut(clk,rst,tx,1'b1,4'b0,32'b0,,we,1'b0,i,,);
task step;begin #1;clk=1;#1;clk=0;end endtask
initial for(i=0;i<256;i=i+1)begin
rst=0;we=0;step;rst=1;repeat(50)step;we=1;step;we=0;
for(j=0;j<10;j=j+1)begin frame[j]=tx;repeat(3)step;end
$display("%d %b",i,frame);end
endmodule`,
    oracle: (x) => 512 + 2 * x,
  },
];
try {
  const data = jobs.map(
    ({ name, title, project, path: upstream, hash, edits, bench, oracle }) => {
      const file = "training/" + name + ".v",
        src = fs.readFileSync(file, "utf8");
      if (run("git", ["hash-object", file]).toString().trim() !== hash)
        throw Error("Unexpected source " + file);
      function simulate(source) {
        fs.writeFileSync(path.join(cwd, "test.sv"), source + "\n" + bench);
        run("iverilog", ["-g2012", "-s", "tb", "-o", "test", "test.sv"], {
          cwd,
        });
        const out = run("vvp", ["test"], { cwd }).toString().trim().split("\n");
        if (out.length !== 256) throw Error("Short trace");
        return out.map((line, i) => {
          const [index, s] = line.trim().split(/\s+/);
          if (+index !== i || !/^[01]+$/.test(s)) throw Error(line);
          return parseInt(s, 2);
        });
      }
      const good = simulate(src);
      if (good.some((y, i) => y !== oracle(i)))
        throw Error("Reference mismatch " + name);
      const masks = good.map(() => 0);
      edits.forEach(([a, b], j) => {
        if (src.split(a).length !== 2) throw Error("Ambiguous edit " + a);
        const y = simulate(src.replace(a, b));
        if (!y.some((v, i) => v !== good[i])) throw Error("Silent mutant " + a);
        y.forEach((v, i) => {
          if (v !== good[i]) masks[i] |= 1 << j;
        });
      });
      return {
        title,
        project,
        upstream,
        hash,
        labels: edits.map((a) => a[2]),
        masks,
      };
    },
  );
  fs.writeFileSync("web/field.json", JSON.stringify(data) + "\n");
} finally {
  fs.rmSync(cwd, { recursive: true, force: true });
}

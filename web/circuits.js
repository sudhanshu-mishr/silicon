// Four observed sites per block. Parents include dependencies through registers.
const Circuits = (() => {
  const designs = {
    ALU: [
      ["sum", "logic", "select", "result"],
      [[], [], [0, 1], [2]],
      `
wire [7:0] n0=(a+b)^m0;
wire [7:0] n1=(a^b)^m1;
wire [7:0] n2=(op[0]?n0:n1)^m2;
wire [7:0] n3=(op[1]?(n2>>1):n2)^m3;`,
    ],
    Multiplier: [
      ["low", "high", "shift", "product"],
      [[], [], [1], [0, 2]],
      `
wire [7:0] n0=(a*b[1:0])^m0;
wire [7:0] n1=(a*b[3:2])^m1;
wire [7:0] n2=(n1<<2)^m2;
wire [7:0] n3=(n0+n2)^m3;`,
    ],
    FIFO: [
      ["write", "read", "level", "flags"],
      [[2], [2], [0, 1, 2], [2]],
      `
reg [2:0] used=0;
wire [7:0] n0=(op[0] && used<4)^m0;
wire [7:0] n1=(op[1] && used!=0)^m1;
wire [7:0] n2=(used+n0[0]-n1[0])^m2;
always @(posedge clk) used<=restart?0:n2[2:0];
wire [7:0] n3={n2==4,n2==0}^m3;`,
    ],
    FSM: [
      ["state", "advance", "next", "ready"],
      [[2], [0], [0, 1], [0]],
      `
reg [1:0] state=0;
wire [7:0] n0=state^m0;
wire [7:0] n1=(n0==0?op[0]:n0==1?op[1]:a[0])^m1;
wire [7:0] n2=(n1[0]?(n0+1):n0)^m2;
always @(posedge clk) state<=restart?0:n2[1:0];
wire [7:0] n3=(n0==3)^m3;`,
    ],
    RV32I: [
      ["rs1", "immediate", "add", "writeback"],
      [[], [], [0, 1], [2]],
      `
wire [31:0] insn={4'b0,b,5'd1,3'b000,5'd2,7'h13};
wire [31:0] n0={24'd0,a}^m0;
wire [31:0] n1={{20{insn[31]}},insn[31:20]}^m1;
wire [31:0] n2=(n0+n1)^m2;
wire [31:0] n3=(insn[6:0]==7'h13 && insn[11:7]!=0?n2:0)^m3;`,
    ],
    Encoder: [
      ["padded", "pair valid", "pair index", "encoded"],
      [[], [0], [0], [1, 2]],
      `
wire [2:0] code;
priority_encoder #(.WIDTH(8)) enc(a,,code,,m0,m1,m2,m3);
wire [7:0] n0=enc.input_padded;
wire [7:0] n1=enc.stage_valid[0];
wire [7:0] n2=enc.stage_enc[0];
wire [7:0] n3=code;`,
    ],
  };
  function instrument(src) {
    return src
      .replace(
        "output_unencoded\n);",
        "output_unencoded, input wire [7:0] m0,m1,m2,m3\n);",
      )
      .replace("input_unencoded};", "input_unencoded} ^ m0;")
      .replace(
        "= |input_padded[n*2+1:n*2];",
        "= (|input_padded[n*2+1:n*2]) ^ m1[n];",
      )
      .replace("= input_padded[n*2+1];", "= input_padded[n*2+1] ^ m2[n];")
      .replace(
        "output_encoded = stage_enc[LEVELS-1];",
        "output_encoded = stage_enc[LEVELS-1] ^ m3;",
      );
  }
  function files(family, encoder, first = 0, count = 32, randomize = false) {
    const body = designs[family][2];
    const rtl =
      (family === "Encoder" ? instrument(encoder) : "") +
      `
module block(input clk,restart,input [7:0] a,b,input [1:0] op, input [3:0] fault,input [7:0] mask, output [127:0] trace);
wire [7:0] m0=fault[0]?mask:0,m1=fault[1]?mask:0,m2=fault[2]?mask:0,m3=fault[3]?mask:0;
${body}
assign trace[31:0]=n0;
assign trace[63:32]=n1;
assign trace[95:64]=n2;
assign trace[127:96]=n3;
endmodule
`;
    const tb = `module tb;
reg clk=0,restart=0;
reg [7:0] a,b,mask;
reg [1:0] op;
reg [3:0] fault;
wire [127:0] refdata,sample;
block golden(clk,restart,a,b,op,4'd0,mask,refdata);
block mutant(clk,restart,a,b,op,fault,mask,sample);
integer i,j,k; reg [31:0] rng;
initial begin
for(j=${first};j<${first + count};j=j+1)
for(k=0;k<4;k=k+1)begin
rng=(j+1)*32'h9e3779b9; restart=1; #1 clk=1; #1 clk=0; restart=0; fault=1<<k;
for(i=0;i<32;i=i+1)begin
${
  randomize
    ? `rng=rng^(rng<<13);rng=rng^(rng>>17);rng=rng^(rng<<5);
a=rng[7:0]; b=rng[15:8]; op=rng[17:16];
mask=(rng[20:18]<2 || i==12)?${["FIFO", "FSM"].includes(family) ? "1" : "(1<<(rng[23:21]%3))"}:0;`
    : `a=(i*73+j*31)^(i*j);
b=(i*17+j*91)^(j+i);
op=(a>>2)^b;
mask=(i%5==j%5 || (i+j)%7==0)?${["FIFO", "FSM"].includes(family) ? "1" : "(1<<((j+i)%3))"}:0;`
}
#1;
$display("OBS %0d %0d %032h %032h",j,k,refdata,sample);
#1 clk=1; #1 clk=0;
end
end
$display("PASS"); $finish; end
endmodule`;
    return { "block.sv": rtl, "tb.sv": tb };
  }
  function parse(log, family) {
    let rows = [];
    for (const line of log.split("\n")) {
      if (!line.startsWith("OBS ")) continue;
      const [, j, k, a, b] = line.split(" ");
      if (![a, b].every((s) => /^[0-9a-f]{32}$/i.test(s)))
        throw Error("Unknown signal");
      let row = rows.at(-1);
      if (!row || row.seed !== +j || row.label !== +k) {
        row = {
          family,
          seed: +j,
          label: +k,
          x: Array.from({ length: 4 }, () => [0, 0, 0, 0]),
          steps: 0,
        };
        rows.push(row);
      }
      const changed = [];
      for (let n = 0; n < 4; n++) {
        const word = (s) => parseInt(s.slice(24 - 8 * n, 32 - 8 * n), 16);
        let d = word(a) ^ word(b);
        changed.push(!!d);
        if (d) {
          row.x[n][0] += 1 / 32;
          if (row.steps < 8) row.x[n][1] += 1 / 8;
          while (d) {
            row.x[n][2] += 1 / 256;
            d &= d - 1;
          }
        }
      }
      // Registered edges read the prior cycle. Count unexplained local divergences.
      designs[family][1].forEach((parents, n) => {
        const delayed =
          (family === "FIFO" && n < 2) || (family === "FSM" && n === 0);
        if (
          changed[n] &&
          !parents.some((k) => (delayed || k === n ? row.prev : changed)?.[k])
        )
          row.x[n][3] += 1 / 32;
      });
      row.prev = changed;
      if (++row.steps === 32) delete row.prev;
    }
    if (!rows.length || rows.some((r) => r.steps !== 32 || !r.x[r.label][0]))
      throw Error("Incomplete or invisible injection");
    return rows;
  }
  return { designs, files, parse };
})();
if (typeof module !== "undefined") module.exports = Circuits;

const Sequence = (() => {
  const rtl = typeof module === "undefined" ? RTL : require("./rtl-core");
  const specs = {
    FIFO: [
      "Two-entry FIFO",
      "Push with start, pop with tick. Simultaneous requests hold. y[9:8] is occupancy, y[7:0] is the front byte.",
      ["+", "-", "^", "|"],
      `reg [1:0] count;
reg [7:0] front, back;
assign y = {count,front};
always @(posedge clk)
  if(reset) begin count<=0; front<=0; back<=0; end
  else if(start && !tick && count<2) begin
    if(count==0) front<=data[7:0]; else back<=data[7:0];
    count<=count @ 2'd1;
  end else if(tick && !start && count!=0) begin
    front<=count==2 ? back : 0;
    count<=count-1;
  end`,
    ],
    FSM: [
      "Handshake FSM",
      "Start a request, wait for tick, pulse done for one cycle. y[1:0] encodes idle, waiting and done as 0, 1 and 2.",
      ["==", "!=", ">", "<"],
      `reg [1:0] state;
assign y=state;
always @(posedge clk)
  if(reset) state<=0;
  else if(state @ 0) state<=start ? 1 : 0;
  else if(state==1) state<=tick ? 2 : 1;
  else state<=0;`,
    ],
    UART: [
      "UART transmitter",
      "8N1, LSB first. Assert start with a byte on a baud boundary. Tick advances one bit. y[1] is busy and y[0] is TX. y[11:8] shows remaining count.",
      ["-", "+", "|", "^"],
      `reg [9:0] frame;
reg [3:0] left;
assign y={left,6'b0,left!=0,frame[0]};
always @(posedge clk)
  if(reset) begin frame<=10'h3ff; left<=0; end
  else if(!left && start) begin frame<={1'b1,data[7:0],1'b0}; left<=10; end
  else if(left!=0 && tick) begin
    frame<={1'b1,frame[9:1]};
    left<=left @ 4'd1;
  end`,
    ],
    SPI: [
      "SPI master • TX",
      "Mode 0, MSB first. Start loads one byte. Tick clocks a half period. y[2:0] gives CS_n, SCLK and MOSI. y[11:8] shows remaining count.",
      ["-", "+", "^", "|"],
      `reg [7:0] shift;
reg [3:0] left;
reg sclk;
assign y={left,5'b0,left==0,sclk,shift[7]};
always @(posedge clk)
  if(reset) begin shift<=0; left<=0; sclk<=0; end
  else if(!left && start) begin shift<=data[7:0]; left<=8; end
  else if(left!=0 && tick) begin
    sclk<=~sclk;
    if(sclk) begin shift<={shift[6:0],1'b0}; left<=left @ 4'd1; end
  end`,
    ],
    I2C: [
      "I²C byte writer",
      "Byte phase only. Start loads data, tick steps a half period. y[3:0] gives busy, SCL low enable, SDA low enable and ACK. Supply sampled SDA on data[8]. External framing required. y[11:8] shows remaining count.",
      ["-", "+", "^", "|"],
      `reg [7:0] shift;
reg [3:0] left;
reg high,ack;
assign y={left,4'b0,left!=0,!high,left>1 && !shift[7],ack};
always @(posedge clk)
  if(reset) begin shift<=0; left<=0; high<=0; ack<=0; end
  else if(!left && start) begin shift<=data[7:0]; left<=9; ack<=0; end
  else if(left!=0 && tick) begin
    high<=~high;
    if(high) begin
      if(left==1) ack<=!data[8];
      shift<={shift[6:0],1'b0};
      left<=left @ 4'd1;
    end
  end`,
    ],
    RV32I: [
      "RISC-V • ADDI slice",
      "One RV32I execution slice. Start commits ADDI x1, x1, imm from data. Other instructions hold. y is x1. No fetch or memory.",
      ["+", "-", "^", "|"],
      `reg [31:0] x1;
assign y=x1;
always @(posedge clk)
  if(reset) x1<=0;
  else if(start && data[19:0]==20'h08093)
    x1<=x1 @ {{20{data[31]}},data[31:20]};`,
    ],
  };
  function source(key, op, mod = "candidate") {
    const [, , ops, body] = specs[key];
    if (!ops.includes(op)) throw Error("Invalid operator");
    return `module ${mod}(input clk,reset,start,tick,input [31:0] data,output [31:0] y);
${body.replace(" @ ", " " + op + " ")}
endmodule
`;
  }
  const ports = [
    "reset",
    "start",
    "tick",
    "data",
    "expected",
    "got",
    "mismatch",
  ];
  function unpack(bytes, n) {
    const v = rtl.parseVCD(
      typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes,
    );
    return Array.from({ length: n }, (_, i) =>
      Object.fromEntries(
        ports.map((name) => {
          const sig = v?.signals.find(
            (s) => s.name.split(/[.\\]/).at(-1) === name,
          );
          const bits = sig?.events.filter(([t]) => t <= i + 1).at(-1)?.[1];
          if (!/^[01]+$/.test(bits))
            throw Error("Incomplete solver trace at " + name);
          return [name, parseInt(bits, 2)];
        }),
      ),
    );
  }
  async function check(run, key, op, n, trace = true) {
    if (![8, 12, 24].includes(n) || !Object.hasOwn(specs, key))
      throw Error("Invalid scope");
    const design =
      source(key, op) +
      source(key, specs[key][2][0], "gold") +
      `module check(input clk,reset,start,tick,input [31:0] data,output [31:0] got,expected,output mismatch);
candidate dut(clk,reset,start,tick,data,got);
gold ref1(clk,reset,start,tick,data,expected);
assign mismatch=got!=expected;
endmodule`;
    const base = `read_verilog -sv check.sv; prep -top check -flatten; opt -full; sat -timeout 10 -seq ${n} -set-init-zero -set reset 0 -set-at 1 reset 1 -show-ports -dump_vcd result.vcd `;
    async function solve(cmd) {
      let log = "";
      const dec = new TextDecoder();
      const out = await run(
        ["-Q", "-T", "-p", base + cmd],
        { "check.sv": design },
        {
          stdout: (b) => {
            if (b) log = (log + dec.decode(b)).slice(-65536);
          },
          stderr: () => {},
          fetchProgress: () => {},
        },
      );
      return { log, bytes: out["result.vcd"] };
    }
    const result = await solve("-prove mismatch 0 -prove-skip 1");
    const proved = result.log.includes(
      "SAT proof finished - no model found: SUCCESS!",
    );
    if (
      !proved &&
      !result.log.includes("SAT proof finished - model found: FAIL!")
    )
      throw Error("Inconclusive SAT result. Try a shorter bound.");
    if (!trace) return { proved };
    const sample = key === "RV32I" ? 0x00508093 : 165;
    const path = proved
      ? await solve(
          `-set data ${sample} -set tick 1 -set-at 2 tick 0 -set start 0 -set-at 2 start 1 -set-at 3 start ${key === "FIFO" ? 1 : 0} -set-at 3 tick ${key === "FIFO" ? 0 : 1}`,
        )
      : result;
    const rows = unpack(path.bytes, n),
      fail = rows.findIndex((r) => r.expected !== r.got);
    if (
      proved !== fail < 0 ||
      rows.some((r) => r.mismatch !== Number(r.expected !== r.got))
    )
      throw Error("Trace does not match SAT verdict.");
    return { proved, rows, fail, op, n, key };
  }
  async function repair(run, key, op, n, counts = {}, progress = () => {}) {
    n = 24;
    const choices = specs[key][2]
      .filter((x) => x !== op)
      .reverse()
      .sort((a, b) => (counts[b] || 0) - (counts[a] || 0));
    const tried = [];
    for (const move of choices) {
      progress(move);
      const r = await check(run, key, move, n);
      tried.push({ move, proved: r.proved });
      if (r.proved) return { ...r, tried };
    }
    throw Error("No equivalent edit in this search space.");
  }
  function files({ key, op, rows }) {
    return {
      "candidate.v": source(key, op),
      "tb.sv": `module tb;
reg clk=0,reset,start,tick;
reg [31:0] data;
wire [31:0] y;
candidate dut(clk,reset,start,tick,data,y);
initial begin
${rows
  .map(
    (
      r,
      i,
    ) => `{reset,start,tick}=3'b${r.reset}${r.start}${r.tick}; data=32'd${r.data}; #1;
${i ? `$display("CHECK %0d %0d y %0d %0d",${i + 1},$time,32'd${r.expected},y);` : ""}
#1; clk=1; #1; clk=0;`,
  )
  .join("\n")}
$finish;
end
endmodule`,
    };
  }
  return { specs, ports, source, check, repair, files };
})();
if (typeof module !== "undefined") module.exports = Sequence;

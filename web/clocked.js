// Single-clock building blocks. The JavaScript oracle below is independent of the RTL.
const Clocked = (() => {
  const kinds = ["FIFO", "FSM", "UART TX", "UART RX", "Pipeline"];
  const files = ["guard.v", "storage.v", "decode.v", "system.v"];
  const signals = ["enable", "state", "decoded", "y"];
  const why = [
    "The input gate controls which requests reach storage.",
    "The clocked block determines the next stored value.",
    "The decoder converts stored state to the output word.",
    "The wrapper connects decoded data to the output port.",
  ];
  function describe({ kind, width, size }) {
    if (
      !kinds.includes(kind) ||
      ![4, 8, 16].includes(width) ||
      !Number.isInteger(size) ||
      size < 2 ||
      size > 16 ||
      (kind.startsWith("UART") && width !== 8)
    )
      throw Error("Unsupported clocked parameters.");
    return {
      FIFO: `${size} entries × ${width} bits. Start pushes and tick pops. Both together hold. The upper byte of y reports count, the low bits show the front. More entries absorb bursts at the cost of storage.`,
      FSM: `Start enters wait (1). Tick completes (2). After ${size} wait clocks without tick, timeout (3) pulses instead. Both outcomes return to idle (0). A longer timeout tolerates slower responses but delays recovery.`,
      "UART TX":
        "8N1 transmitter. Start loads an idle byte. Tick advances each bit, least significant first. y[1] is busy and y[0] is TX. External baud timing keeps the clock divider outside this block.",
      "UART RX":
        "8N1 receiver. Tick samples synchronized data[0] at each bit center. y[7:0] holds the byte. y[8] pulses for valid and y[9] for a bad stop bit. External sampling and synchronization are required.",
      Pipeline: `${size} stages × ${width} bits. Tick advances the pipeline. Start qualifies data. y[16] marks a valid result after ${size} enabled edges including capture. Stalls preserve all stages. Deeper pipelines cost registers and increase latency.`,
    }[kind];
  }
  function generate(spec, fault = -1) {
    describe(spec);
    const { kind, width: w, size: n } = spec;
    const gate =
      kind === "Pipeline" || kind === "UART RX"
        ? "tick"
        : kind === "FIFO"
          ? "start ^ tick"
          : kind === "FSM"
            ? "1'b1"
            : "start | tick";
    const block = {
      FIFO: `reg [${w - 1}:0] mem [0:${n - 1}];
  reg [4:0] rd, wr, count;
  assign state = (count << 16) | (count == 0 ? 0 : mem[rd]);
  always @(posedge clk) begin
    if (reset) begin rd<=0; wr<=0; count<=0; end
    else if (enable && start && count < ${n}) begin
      mem[wr] <= data[${w - 1}:0];
      wr <= wr == ${n - 1} ? 0 : wr+1;
      count <= count + 1;
    end else if (enable && tick && count != 0) begin
      rd <= rd == ${n - 1} ? 0 : rd+1;
      count <= count - 1;
    end
  end`,
      FSM: `reg [1:0] phase;
  reg [4:0] age;
  assign state = phase;
  always @(posedge clk) begin
    if(reset) begin phase<=0; age<=0; end
    else if(enable) case(phase)
      0: begin phase<=start ? 1 : 0; age<=0; end
      1: if(tick) phase<=2;
         else if(age == ${n - 1}) phase<=3;
         else age<=age+1;
      default: phase<=0;
    endcase
  end`,
      "UART TX": `reg [9:0] frame;
  reg [3:0] left;
  assign state = {left!=0,frame[0]};
  always @(posedge clk) begin
    if(reset) begin frame<=10'h3ff; left<=0; end
    else if(enable && !left && start) begin
      frame<={1'b1,data[7:0],1'b0}; left<=10;
    end else if(enable && left!=0 && tick) begin
      frame<={1'b1,frame[9:1]}; left<=left-1;
    end
  end`,
      "UART RX": `reg [7:0] shift, value;
  reg [3:0] pos;
  reg valid, bad;
  assign state={bad,valid,value};
  always @(posedge clk) begin
    valid<=0; bad<=0;
    if(reset) begin pos<=0; value<=0; shift<=0; end
    else if(enable) begin
      if(pos==0) pos<=data[0] ? 0 : 1;
      else if(pos==9) begin
        pos<=0; value<=shift; valid<=data[0]; bad<=!data[0];
      end else begin shift<={data[0],shift[7:1]}; pos<=pos+1; end
    end
  end`,
      Pipeline: `reg [${w - 1}:0] stage [0:${n - 1}];
  reg [${n - 1}:0] valid;
  integer i;
  assign state=(valid[${n - 1}] << 16) | stage[${n - 1}];
  always @(posedge clk) begin
    if(reset) begin
      valid<=0;
      for(i=0;i<${n};i=i+1) stage[i]<=0;
    end else if(enable) begin
      valid<={valid[${n - 2}:0],start};
      stage[0]<=data[${w - 1}:0];
      for(i=1;i<${n};i=i+1) stage[i]<=stage[i-1];
    end
  end`,
    }[kind];
    const result = {
      "guard.v": `module guard(input start,tick, output enable);
  assign enable = ${fault === 0 ? "!(" + gate + ")" : gate};
endmodule
`,
      "storage.v": `module storage(input clk,reset,start,tick,enable, input [15:0] data, output [23:0] state);
  ${fault === 1 ? block.replace(/if *\(reset\)/, "if(!reset)") : block}
endmodule
`,
      "decode.v": `module decode(input [23:0] state, output [23:0] decoded);
  assign decoded = ${fault === 2 ? "state ^ 24'd1" : "state"};
endmodule
`,
      "system.v": `module system_top(input clk,reset,start,tick, input [15:0] data, output [23:0] y);
  wire enable;
  wire [23:0] state, decoded;
  guard accept(start,tick,enable);
  storage bank(clk,reset,start,tick,enable,data,state);
  decode unpacker(state,decoded);
  assign y = ${fault === 3 ? "decoded >> 1" : "decoded"};
endmodule
`,
    };
    return result;
  }
  function vectors({ kind, width, size: n }, seed, cycles) {
    let q = [],
      age = 0,
      phase = 0,
      value = 0,
      rx = [],
      frame = [],
      word = 0;
    const mask = 2 ** width - 1;
    return Array.from({ length: cycles }, (_, i) => {
      const rand = () =>
        (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8;
      let data = rand() & 65535,
        start = rand() % 2,
        tick = rand() % 2,
        reset = +(i === 0 || i === 73),
        enable = 0,
        state = 0;
      if (reset) {
        q = [];
        age = phase = value = 0;
        rx = [];
        frame = [];
      }
      if (kind === "FIFO") {
        if (i < 2 * n + 6) {
          start = +(i <= n + 1);
          tick = 1 - start;
        }
        enable = start ^ tick;
        if (!reset && enable) {
          if (start && q.length < n) q.push(data & mask);
          else if (tick) q.shift();
        }
        state = q.length * 65536 + (q[0] || 0);
      } else if (kind === "FSM") {
        if (i <= n + 2) {
          start = +(i === 1);
          tick = 0;
        }
        enable = 1;
        if (!reset) {
          if (phase === 0) {
            phase = start;
            age = 0;
          } else if (phase === 1) phase = tick ? 2 : ++age === n ? 3 : 1;
          else phase = 0;
        }
        state = phase;
      } else if (kind === "Pipeline") {
        if (i <= n + 1) {
          start = 1;
          tick = 1;
        }
        enable = tick;
        if (!reset && tick) {
          q.unshift((data & mask) + 65536 * start);
          q.length = Math.min(q.length, n);
        }
        state = q[n - 1] || 0;
      } else if (kind === "UART TX") {
        if (i < 13) {
          start = +(i === 1);
          tick = 1;
        }
        enable = start | tick;
        if (!reset) {
          if (!frame.length && start)
            frame = [
              0,
              ...Array.from({ length: 8 }, (_, j) => (data >> j) & 1),
              1,
            ];
          else if (tick) frame.shift();
        }
        state = frame.length ? 2 + frame[0] : 1;
      } else {
        if (i > 0 && i < 21) {
          const pos = (i - 1) % 10;
          if (pos === 0) word = data;
          tick = 1;
          data =
            pos === 0 ? 0 : pos === 9 ? +(i === 10) : (word >> (pos - 1)) & 1;
        }
        enable = tick;
        let flags = 0;
        if (!reset && enable) {
          if (rx.length === 9) {
            value = rx.slice(1).reduce((a, b, j) => a + (b << j), 0);
            flags = data & 1 ? 256 : 512;
            rx = [];
          } else if (rx.length || !(data & 1)) rx.push(data & 1);
        }
        state = value + flags;
      }
      return {
        reset,
        start,
        tick,
        data,
        expected: [enable, state, state, state],
      };
    });
  }
  function bench(rows, strict = false) {
    return `module tb;
  reg clk,reset,start,tick;
  reg [15:0] data;
  wire [23:0] y;
  system_top dut(clk,reset,start,tick,data,y);
  integer i, errors;
  task step(input rst,s,t,input [15:0] d,input en,input [23:0] exp);
    begin
      reset=rst; start=s; tick=t; data=d; #5; clk=1; #1;
${signals.map((v, j) => `      $display("CHECK %0d %0d ${v} %0d %0d",i,$time,${j ? "exp" : "en"},dut.${v});`).join("\n")}
${strict ? "      if (dut.enable !== en || dut.state !== exp || dut.decoded !== exp || y !== exp) errors=errors+1;" : ""}
      #4; clk=0; i=i+1;
    end
  endtask
  initial begin clk=0; i=0; errors=0;
${rows.map((r) => `    step(${r.reset},${r.start},${r.tick},${r.data},${r.expected[0]},${r.expected[1]});`).join("\n")}
${strict ? '    if (errors) $fatal(1,"Regression failed on %0d cycles", errors);' : ""}
    $finish;
  end
endmodule
`;
  }
  return { kinds, files, signals, why, describe, generate, vectors, bench };
})();
if (typeof module !== "undefined") module.exports = Clocked;

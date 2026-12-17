const Soc = (() => {
  const F = typeof module !== "undefined" ? require("./fpga") : FPGA;
  const hex = (n) => (n >>> 0).toString(16).padStart(8, "0");
  const registers = [
    ["0x000–0x3ff", "RW", "1 KiB data RAM · inputs at 0, results at 0x200"],
    ["0x400", "R", "Elapsed clock cycles"],
    ["0x404", "RW", "GPIO word"],
    ["0x408", "RW", "Start with 1 · read 1 on completion"],
    ["0x40c", "R", "Predicted class"],
    ["0x500 + 4i", "W", "Signed input i"],
    ["0x700 + 4j", "R", "Sign-extended score j"],
  ];
  function assemble(text, inputs = 0) {
    if (!text.trim() || text.length > 8192)
      throw Error("Enter up to 8192 characters of assembly.");
    const labels = new Map(),
      listing = [];
    text.split(/\r?\n/).forEach((line, i) => {
      let s = line.split("#")[0].trim().toLowerCase();
      const m = s.match(/^([a-z_]\w*):/);
      if (m) {
        if (labels.has(m[1])) throw Error("Duplicate label on line " + (i + 1));
        labels.set(m[1], listing.length * 4);
        s = s.slice(m[0].length).trim();
      }
      if (s) listing.push({ pc: 4 * listing.length, line: i + 1, s });
    });
    if (!listing.length || listing.length > 128)
      throw Error("Firmware must contain 1–128 instructions.");
    for (const row of listing) {
      const fail = () => {
        throw Error(
          "Line " + row.line + " · check opcode, register, immediate or label.",
        );
      };
      const reg = (s) =>
        /^x([0-9]|[12]\d|3[01])$/.test(s) ? +s.slice(1) : fail();
      function imm(s) {
        if (!/^(?:-?\d+|0x[0-9a-f]+)$/.test(s) || +s < -2048 || +s > 2047)
          fail();
        return +s & 4095;
      }
      const [op, ...args] = row.s.replaceAll(",", " ").split(/\s+/);
      const [a, b, c] = args;
      let word;
      if (op === "ebreak" && !args.length) word = 0x00100073;
      else if (
        inputs &&
        op === "xpush" &&
        args.length === 2 &&
        /^\d+$/.test(b) &&
        +b < inputs
      )
        word = (imm(b) << 20) | (reg(a) << 15) | 11;
      else if (inputs && op === "xstart" && !args.length) word = 0x100b;
      else if (inputs && op === "xwait" && args.length === 1)
        word = (reg(a) << 7) | 0x200b;
      else if (["lw", "sw"].includes(op) && args.length === 2) {
        const m = b.match(/^([^()]+)\((x\d+)\)$/);
        if (!m) fail();
        const v = imm(m[1]),
          common = (reg(m[2]) << 15) | (2 << 12);
        word =
          op === "lw"
            ? common | (v << 20) | (reg(a) << 7) | 3
            : common | ((v >> 5) << 25) | (reg(a) << 20) | ((v & 31) << 7) | 35;
      } else if (args.length === 3) {
        const r = {
          add: 0,
          sub: 0x40000000,
          xor: 4 << 12,
          or: 6 << 12,
          and: 7 << 12,
        };
        if (Object.hasOwn(r, op))
          word = r[op] | (reg(c) << 20) | (reg(b) << 15) | (reg(a) << 7) | 51;
        else if (op === "addi")
          word = (imm(c) << 20) | (reg(b) << 15) | (reg(a) << 7) | 19;
        else if (op === "beq" || op === "bne") {
          if (!labels.has(c)) fail();
          const d = labels.get(c) - row.pc;
          word =
            (((d >> 12) & 1) << 31) |
            (((d >> 5) & 63) << 25) |
            (reg(b) << 20) |
            (reg(a) << 15) |
            ((op === "bne" ? 1 : 0) << 12) |
            (((d >> 1) & 15) << 8) |
            (((d >> 11) & 1) << 7) |
            99;
        } else fail();
      } else fail();
      row.hex = hex(word);
    }
    return {
      listing,
      rom:
        listing
          .map((x) => x.hex)
          .concat(Array(128 - listing.length).fill("00000000"))
          .join("\n") + "\n",
    };
  }
  function firmware(r, scalar) {
    return [
      "# Copy RAM inputs to the accelerator",
      "addi x1, x0, 0",
      "addi x2, x0, 0x500",
      "addi x3, x0, " + r.input,
      "feed:",
      "  lw x4, 0(x1)",
      "  sw x4, 0(x2)",
      "  addi x1, x1, 4",
      "  addi x2, x2, 4",
      "  addi x3, x3, -1",
      "  bne x3, x0, feed",
      "# Start and poll",
      "addi x5, x0, 1",
      "sw x5, 0x408(x0)",
      "wait:",
      "  lw x6, 0x408(x0)",
      "  beq x6, x0, wait",
      "# Store every result in RAM",
      "addi x1, x0, 0x700",
      "addi x2, x0, 0x200",
      "addi x3, x0, " + r.output,
      "save:",
      "  lw x7, 0(x1)",
      "  sw x7, 0(x2)",
      "  addi x1, x1, 4",
      "  addi x2, x2, 4",
      "  addi x3, x3, -1",
      "  bne x3, x0, save",
      "# Expose the result on GPIO and read the timer",
      scalar ? "lw x8, 0x200(x0)" : "lw x8, 0x40c(x0)",
      "sw x8, 0x404(x0)",
      "lw x9, 0x400(x0)",
      "ebreak",
    ].join("\n");
  }
  function unpack(s, bits, n) {
    const v = BigInt("0x" + s);
    return Array.from({ length: n }, (_, i) =>
      Number(BigInt.asIntN(bits, v >> BigInt(i * bits))),
    );
  }
  function make(result, plan, index, source, custom = false) {
    const { core } = result.build(plan),
      r = core.report;
    if (!Number.isInteger(index) || index < 0 || index >= r.count)
      throw Error("Select an existing vector.");
    const line = (k) => core.files[k + ".hex"].trim().split("\n")[index];
    const inputs = unpack(line("vectors"), r.bits, r.input),
      scores = unpack(line("expected"), r.bits, r.output);
    const scalar =
      result.spec.kind.includes("average") ||
      result.spec.kind === "dot product";
    const prediction = parseInt(line("classes"), 16),
      gpio = scalar ? scores[0] : prediction;
    let program = source ?? firmware(r, scalar);
    if (custom && source == null) {
      const feed = Array.from(
        { length: r.input },
        (_, i) => `lw x4, ${4 * i}(x0)\nxpush x4, ${i}`,
      );
      program = [
        ...feed,
        "xstart",
        "xwait x6",
        program.slice(program.indexOf("# Store every result")),
      ].join("\n");
    }
    const { listing, rom } = assemble(program, custom ? r.input : 0);
    const memory =
      inputs
        .concat(Array(256 - inputs.length).fill(0))
        .map(hex)
        .join("\n") + "\n";
    const files = {
      "network.sv": core.files["network.sv"],
      "weights.hex": core.files["weights.hex"],
      "bias.hex": core.files["bias.hex"],
      "cpu.sv": cpuRTL(custom ? r.input : 0),
      "soc.sv": system(r),
      "program.hex": rom,
      "ram.hex": memory,
    };
    const bench = testbench(r, inputs, scores, gpio);
    const target = result.spec.target,
      board = F.boards[target];
    const command =
      "read_verilog -sv network.sv cpu.sv soc.sv; synth_ice40 -top silicon_soc -noabc9 -device " +
      board.device +
      (board.dsp ? " -dsp" : "") +
      " -json mapped.json; check -assert; tee -o stats.json stat -json";
    return {
      files,
      bench,
      listing,
      program,
      command,
      target,
      inputs,
      scores,
      gpio,
      prediction,
      r,
      index,
    };
  }
  function verify(project, out) {
    const events = Array.from(
      out.log.matchAll(/^BUS (\d+) (\d+) ([RW]) (\d+) (-?\d+)/gm),
      (m) => ({
        cycle: +m[1],
        pc: +m[2],
        op: m[3],
        address: +m[4],
        value: +m[5],
      }),
    );
    const end = out.log.match(/^END (\d+) (\d+) (\d+)/m);
    const expected = project.r.input + project.r.output + 7;
    const ok =
      out.status === "Passed" &&
      out.checks.length === expected &&
      !!end &&
      end[2] === "0" &&
      /^PASS\s*$/m.test(out.log);
    return {
      ok,
      events,
      checks: out.checks.length,
      cycles: end ? +end[1] : null,
      pc: end ? +end[3] : null,
      trap: end?.[2] === "1",
      bad: out.bad,
      log: out.log,
    };
  }
  function archive(zip, p, trace, mapped) {
    const files = {
      ...p.files,
      "tb.sv": p.bench,
      "firmware.S": p.program,
      "soc.ys": p.command.split("; ").join("\n") + "\n",
      "report.json": JSON.stringify(
        {
          target: p.target,
          index: p.index,
          report: p.r,
          inputs: p.inputs,
          scores: p.scores,
          gpio: p.gpio,
          listing: p.listing,
          registers,
          trace,
          mapped: mapped
            ? { use: mapped.use, gaps: mapped.gaps, version: mapped.version }
            : null,
        },
        null,
        2,
      ),
      "README.txt":
        "Silicon AI SoC · single vector project\nRun in this folder with iverilog -g2012 -s tb -o sim cpu.sv soc.sv network.sv tb.sv && vvp sim\nMap with yosys -s soc.ys. No physical pin constraints or bitstream included.\nSeparate 512-byte instruction ROM and 1 KiB RAM. Reset restarts the CPU without clearing RAM. EBREAK halts. Unsupported instructions and invalid accesses trap. firmware.S is assembled in SoC Studio. Reassemble after editing.\nInputs, scores and scalar GPIO are raw signed fixed-point words. Class GPIO is an index. Keep weights and data private.\n" +
        registers.map((x) => x.join(" ")).join("\n"),
    };
    const content = Object.fromEntries(
      Object.entries(files).map(([k, v]) => [k, zip.strToU8(v)]),
    );
    if (mapped) content["mapped.json"] = mapped.netlist;
    return zip.zipSync(content, { level: 1 });
  }

  function cpuRTL(inputs) {
    return `// Educational RV32I subset with explicit faults.
module silicon_cpu(input wire clk,reset, input wire [31:0] insn,rdata,
 input wire invalid,stall,output reg [31:0] pc,output wire [31:0] addr,wdata,
 output wire rd,wr,output reg halt,trap);
 reg [31:0] regs[0:31];
 wire [4:0] ra=insn[19:15], rb=insn[24:20], dest=insn[11:7];
 wire [31:0] a=ra==0?0:regs[ra], b=rb==0?0:regs[rb];
 wire [31:0] imm={{20{insn[31]}},insn[31:20]};
 wire [31:0] off={{20{insn[31]}},insn[31:25],insn[11:7]};
 wire [31:0] jump={{19{insn[31]}},insn[31],insn[7],insn[30:25],insn[11:8],1'b0};
 wire [6:0] op=insn[6:0];
 wire [2:0] fn=insn[14:12];
 wire active=!reset && !halt && pc<512 && pc[1:0]==0;
 ${
   inputs
     ? `wire push=op==11 && fn==0 && dest==0 && insn[31:20]<${inputs};
 wire launch=insn==32'h0000100b;
 wire poll=op==11 && fn==2 && insn[31:15]==0;
 assign rd=active && ((op==3 && fn==2)||poll);
 assign wr=active && ((op==35 && fn==2)||push||launch);
 assign addr=push ? 32'h500+{insn[31:20],2'b00} : (launch||poll) ? 32'h408 : a+(op==35?off:imm);
 assign wdata=push ? a : launch ? 1 : b;`
     : `assign rd=active && op==3 && fn==2;
 assign wr=active && op==35 && fn==2;
 assign addr=a+(op==35?off:imm);
 assign wdata=b;`
 }
 reg [31:0] value,nextpc;
 reg writeback,illegal;
 always @* begin
   value=0; nextpc=pc+4; writeback=0; illegal=0;
   case(op)
     ${
       inputs
         ? `7'h0b:begin
       illegal=!(push||launch||poll);
       if(poll) begin value=rdata; writeback=1; if(!rdata[0]) nextpc=pc; end
     end`
         : ""
     }
     7'h13: begin writeback=1;value=a+imm;illegal=fn!=0;end
     7'h33: begin
       writeback=1;
       case({insn[31:25],fn})
         10'h000:value=a+b;
         10'h100:value=a-b;
         10'h004:value=a^b;
         10'h006:value=a|b;
         10'h007:value=a&b;
         default:illegal=1;
       endcase
     end
     7'h03:begin writeback=1;value=rdata;illegal=fn!=2;end
     7'h23:illegal=fn!=2;
     7'h63:begin
       if(fn>1)illegal=1;
       else if((fn==0 && a==b)||(fn==1 && a!=b))nextpc=pc+jump;
     end
     7'h73:illegal=insn!=32'h00100073;
     default:illegal=1;
   endcase
 end
 integer i;
 always @(posedge clk) begin
   if(reset)begin
     pc<=0; halt<=0;trap<=0;
     for(i=0;i<32;i=i+1)regs[i]<=0;
   end else if(!halt && !stall)begin
     if(!active||illegal||invalid)begin halt<=1;trap<=1;end
     else if(insn==32'h00100073)halt<=1;
     else begin
       pc<=nextpc;
       if(writeback && dest!=0)regs[dest]<=value;
     end
   end
 end
endmodule
`;
  }
  function system(r) {
    return `module silicon_soc(input wire clk,reset,output reg [31:0] gpio,
 output wire halt,trap);
 localparam B=${r.bits},N=${r.input},M=${r.output};
 reg [31:0] rom[0:127],ram[0:255];
 initial begin
   $readmemh("program.hex",rom);
   $readmemh("ram.hex",ram);
 end
 wire [31:0] pc,addr,wdata;
 wire rd,wr,busy,done;
 // Hold the CPU for one cycle on RAM loads to infer synchronous block RAM.
 reg [31:0] ram_q;
 reg pending;
 wire stall=rd && addr<1024 && addr[1:0]==0 && !pending;
 always @(posedge clk)begin
   ram_q<=ram[addr[9:2]];
   pending<=!reset && stall;
   if(!reset && wr && !invalid && addr<1024)ram[addr[9:2]]<=wdata;
 end
 reg [31:0] rdata,ticks;
 reg [B*N-1:0] features;
 wire [M*B-1:0] scores;
 wire [7:0] prediction;
 reg start,complete,invalid;
 wire signed [B-1:0] score=scores[((addr-1792)>>2)*B +: B];
 silicon_cpu cpu(clk,reset,rom[pc[8:2]],rdata,invalid,stall,pc,addr,wdata,rd,wr,halt,trap);
 silicon_dense core(clk,reset,start,features,busy,done,prediction,scores);
 always @* begin
   rdata=0;invalid=0;
   if(rd||wr)begin
     if(addr[1:0]!=0)invalid=1;
     else if(addr<1024)rdata=ram_q;
     else if(addr==1024)begin rdata=ticks;invalid=wr;end
     else if(addr==1028)rdata=gpio;
     else if(addr==1032)begin rdata={31'b0,complete};invalid=wr&&(busy||start||wdata!=1);end
     else if(addr==1036)begin rdata={24'b0,prediction};invalid=wr||!complete;end
     else if(addr>=1280 && addr<1280+4*N)invalid=rd||busy||start;
     else if(addr>=1792 && addr<1792+4*M)begin rdata={{(32-B){score[B-1]}},score};invalid=wr||!complete;end
     else invalid=1;
   end
 end
 always @(posedge clk)begin
   if(reset)begin
     ticks<=0;start<=0;complete<=0;gpio<=0;features<=0;
   end else begin
     start<=0;
     if(!halt)ticks<=ticks+1;
     if(done)complete<=1;
     if(wr && !invalid)begin
       if(addr==1028)gpio<=wdata;
       else if(addr==1032)begin start<=1;complete<=0;end
       else if(addr>=1280 && addr<1280+4*N)features[((addr-1280)>>2)*B +: B]<=wdata[B-1:0];
     end
   end
 end
endmodule
`;
  }
  function testbench(r, inputs, scores, gpio) {
    const tests = [
      ["halt", "dut.halt", 1],
      ["trap", "dut.trap", 0],
      ["done", "dut.complete", 1],
      ["gpio", "gpio", gpio],
      ["gpio_write", "sent", 1],
      ["input_writes", "&fed", 1],
      ["result_writes", "&stored", 1],
      ...inputs.map((v, i) => [
        "input_" + i,
        "dut.features[" + i * r.bits + " +: " + r.bits + "]",
        v & ((1 << r.bits) - 1),
      ]),
      ...scores.map((v, i) => ["ram_" + i, "dut.ram[" + (128 + i) + "]", v]),
    ];
    return `module tb;
 reg clk=0,reset=1;
 wire halt,trap;
 wire [31:0] gpio;
 integer t=0,errors=0,sent=0;
 reg [${r.input - 1}:0] fed=0;
 reg [${r.output - 1}:0] stored=0;
 silicon_soc dut(clk,reset,gpio,halt,trap);
 task check_word;
   input [127:0] name;
   input [31:0] expected,actual;
   begin
     $display("CHECK %0d %0d %0s %0d %0d",t,$time,name,$signed(expected),$signed(actual));
     if(actual!==expected)errors=errors+1;
   end
 endtask
 initial begin
   #1 clk=1;#1 clk=0;reset=0;
   while(!halt && t<${r.cycles + 12 * (r.input + r.output) + 256})begin
     #1;
     if((dut.rd || dut.wr) && !dut.stall)begin
       if(dut.wr && !dut.invalid && dut.addr>=1280 && dut.addr<1280+4*${r.input})fed[(dut.addr-1280)>>2]=1;
       if(dut.wr && !dut.invalid && dut.complete && dut.addr>=512 && dut.addr<512+4*${r.output})stored[(dut.addr-512)>>2]=1;
       if(dut.wr && dut.addr==1028 && !dut.invalid)sent=1;
       if(dut.addr!=1032 || dut.wr || dut.rdata!=0)
         $display("BUS %0d %0d %s %0d %0d",t,dut.pc,dut.wr?"W":"R",dut.addr,$signed(dut.wr?dut.wdata:dut.rdata));
     end
     clk=1;#1 clk=0;t=t+1;
   end
   $display("END %0d %0d %0d",t,trap,dut.pc);
${tests.map(([name, expr, v]) => '   check_word("' + name + "\",32'h" + hex(v) + "," + expr + ");").join("\n")}
   if(errors)$fatal(1,"SoC mismatch");
   $display("PASS");$finish;
 end
endmodule
`;
  }
  return { cpuRTL, make, assemble, verify, archive, registers };
})();
if (typeof module !== "undefined") module.exports = Soc;

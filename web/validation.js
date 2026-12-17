// Independent benches for parent/fix pairs. The repair engine sees only faulty code and the short bench.
const Validation = (() => {
  const node = typeof module !== "undefined",
    L = node ? require("./repair-loop") : RepairLoop,
    T = node ? require("./temporal") : Temporal,
    D = node ? require("./diagnosis") : Diagnosis;
  function bench(key, full) {
    const count = { imm: 8, rf: 128, tx: 256, rx: 256 }[key];
    if (!count) throw Error("Unknown regression");
    const n = full ? count : 4;
    const body = {
      imm: `reg csr,load,signbit; wire value;
 serv_immdec dut(.i_clk(clk),.i_cnt_en(1'b0),.i_cnt_done(1'b1),.i_ctrl(4'b0),.i_immdec_en(4'b0),.i_wb_en(load),.i_wb_rdt({signbit,24'b0}),.i_csr_imm_en(csr),.o_imm(value));
 initial begin for(i=0;i<${n};i=i+1) begin
 csr=i[0];signbit=~i[2];load=1;tick;load=0;csr=i[1];#1;
 $display("CHECK %0d %0t o_imm %h %h",i,$time,signbit & ~csr,value);
 end`,
      rf: `reg en,write_en;reg [4:0] addr; wire wen;
 serv_rf_if #(.WITH_CSR(0)) dut(.i_cnt_en(en),.i_rd_wen(write_en),.i_rd_waddr(addr),.o_wen0(wen));
 initial begin for(i=0;i<${n};i=i+1) begin
 en=i[0];write_en=i[1];addr=(i>>2)+1;#1;
 $display("CHECK %0d %0t o_wen0 %h %h",i,$time,en & write_en & (|addr),wen);
 end`,
      tx: `reg rst,valid; reg [7:0] data;wire txd; reg [7:0] seen;
 uart_tx dut(.clk(clk),.rst(rst),.input_axi_tdata(data),.input_axi_tvalid(valid),.txd(txd),.prescale(16'd1));
 initial begin for(i=0;i<${n};i=i+1)begin
 rst=1;valid=0;tick;rst=0;data=i;valid=1;tick;valid=0;
 for(j=0;j<8;j=j+1)begin repeat(8)tick;seen[j]=txd;end
 $display("CHECK %0d %0t txd %02h %02h",i,$time,data,seen);
 end`,
      rx: `reg rst,rxd;reg [7:0] data;wire [7:0] seen;wire valid;
 uart_rx dut(.clk(clk),.rst(rst),.rxd(rxd),.output_axi_tready(1'b0),.output_axi_tvalid(valid),.output_axi_tdata(seen),.prescale(16'd1));
 initial begin for(i=0;i<${n};i=i+1)begin
 rst=1;rxd=1;tick;rst=0;data=i;rxd=0;repeat(8)tick;
 for(j=0;j<8;j=j+1)begin rxd=data[j];repeat(8)tick;end
 rxd=1;repeat(8)tick;
 $display("CHECK %0d %0t output_axi_tdata %03h %03h",i,$time,{1'b1,data},{valid,seen});
 end`,
    }[key];
    return `\`timescale 1ns/1ps
\`default_nettype wire
module tb;
 reg clk=0;integer i,j;
 task tick;begin #1;clk=1;#1;clk=0;end endtask
 ${body}
 $display("COMPLETE ${n}");$finish;end
endmodule`;
  }
  function files(d, after, full) {
    return {
      ...d.shared,
      [d.file]: after ? d.after : d.before,
      "tb.sv": bench(d.key, full),
    };
  }
  async function evaluate(iv, d, model, rows, emit = () => {}) {
    const start = performance.now();
    async function run(f) {
      const x = await L.benches(iv, f, ["tb"]);
      const bad = x.checks.filter((c) => !c.ok);
      return {
        count: x.checks.length,
        first: bad[0],
        bad: bad.length,
        passed: x.passed,
        signature: x.signature,
      };
    }
    const small = files(d, false, false),
      expanded = files(d, false, true);
    const initial = await run(small),
      original = await run(expanded),
      fixed = await run(files(d, true, true));
    if (
      !initial.bad ||
      !original.bad ||
      !fixed.passed ||
      fixed.signature !== original.signature
    )
      throw Error("Regression did not reproduce on both revisions");
    const nodes = D.graph(L.design(small).src, d.top, [initial.first.signal]);
    function rank(list) {
      const lines = [
        ...new Set(list.filter((n) => n.file === d.file).map((n) => n.line)),
      ];
      const i = lines.findIndex((line) => d.sites.includes(line));
      return i < 0 ? null : i + 1;
    }
    const source = rank(nodes.slice().sort((a, b) => a.line - b.line)),
      cone = rank(
        nodes
          .slice()
          .sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity)),
      );
    const t = performance.now();
    let result, error;
    try {
      result = await T.solve(
        iv,
        model,
        { files: small, top: d.top },
        emit,
        [],
        rows,
      );
    } catch (e) {
      error = e.message;
    }
    const searchMs = Math.round(performance.now() - t);
    let verified = false;
    if (result?.fixed) {
      const retest = await run({ ...result.fixed, "tb.sv": expanded["tb.sv"] });
      verified = retest.passed && retest.signature === original.signature;
    }
    return {
      key: d.key,
      first: initial.first,
      small: initial.bad,
      bad: original.bad,
      count: original.count,
      source,
      cone,
      engine: result ? rank(result.lines) : null,
      attempts: result?.trials.length || 0,
      edit: result?.edit?.changes,
      verified,
      error,
      searchMs,
      ms: Math.round(performance.now() - start),
    };
  }
  return { bench, files, evaluate };
})();
if (typeof module !== "undefined") module.exports = Validation;

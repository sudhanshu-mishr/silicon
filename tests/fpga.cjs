const { test } = require("node:test"),
  assert = require("node:assert/strict");
const F = require("../web/fpga"),
  M = require("../web/ml-core"),
  D = require("../web/dense"),
  RTL = require("../web/rtl-core"),
  demo = require("../web/ml-demo"),
  R = require("../web/model-reader"),
  zip = require("fflate");
const m = M.analyze(R.parse("m.onnx", Buffer.from(demo.onnx, "base64")));
const layers = D.network(m),
  samples = M.csv(m, demo.rows.join("\n"));
const p = D.build(layers, 12, 6, D.plans(layers, 12)[4], samples);
const d = F.design(p, "up5k", 12, 115200);
test("target constraints, PCF and reproducible project archive", () => {
  assert.equal(d.div, 104);
  assert.match(d.command, /-dsp/);
  assert.match(d.pcf, /rx 6/);
  const hx = F.design(p, "hx8k", 12, 115200);
  assert.doesNotMatch(hx.command, /-dsp/);
  assert.match(hx.pcf, /clk J3/);
  assert.throws(() => F.design(p, "unknown", 12, 9600));
  assert.throws(() => F.design(p, "hx8k", 1, 115200));
  const files = zip.unzipSync(F.archive(zip, d, null, null, {}));
  assert.equal(zip.strFromU8(files["board.pcf"]), d.pcf);
  assert.equal(files["design.bin"], undefined);
  assert.match(zip.strFromU8(files["build.sh"]), /--freq 12/);
});
test("UART protocol and host benchmark detect mismatched results", async () => {
  assert.deepEqual(
    [...F.frame(true, 0x12c, -2)],
    [87, 44, 1, 254, 255, 255, 255],
  );
  const expected = d.test["result.hex"].trim();
  const send = async (a) => {
    const addr = a[1] + 256 * a[2];
    if (a[0] === 87) return 0;
    if (addr >= 1024) {
      const j = (addr - 1024) / 4;
      return (
        (parseInt(expected.slice(-3 * (j + 1), j ? -3 * j : undefined), 16) <<
          20) >>
        20
      );
    }
    return {
      0: 2,
      4: parseInt(d.test["class.hex"], 16),
      8: 63,
      12: 0x53494c14,
    }[addr];
  };
  assert.equal((await F.benchmark(d, send)).length, 5);
  await assert.rejects(
    F.benchmark(d, async (a) => (a[1] === 8 ? 999 : send(a))),
    /mismatch/,
  );
  await assert.rejects(
    F.benchmark(d, async () => 0),
    /identifier/,
  );
});
test("lane selection removes over-capacity candidates before comparing objectives", () => {
  const c = (cycles, lut, gaps = []) => ({
    mapped: { use: { lut }, gaps },
    job: { report: { cycles } },
  });
  const rows = [c(63, 2000), c(41, 5400, ["lut"]), c(195, 1100)];
  assert.equal(F.compare(rows, "cycles"), rows[0]);
  assert.equal(F.compare(rows, "lut"), rows[2]);
  assert.equal(F.compare([rows[1]], "lut"), undefined);
});
test("timing failure blocks packing", async () => {
  const tools = {
    runNextpnrIce40: async () => ({
      "timing.json": JSON.stringify({ fmax: { clk: { achieved: 10 } } }),
    }),
    runIcepack: async () => assert.fail(),
  };
  await assert.rejects(F.route(tools, d, ""), /clock/);
});
test("serial frames cross AXI to classifier and return every score at the real divider", async (t) => {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  const test = {
    ...d.test,
    "tb.sv": d.test["tb.sv"].replace("D=8,", "D=104,"),
  };
  const out = RTL.analyze(
    await iv.run(RTL.options({ ...d.files, ...test }, "tb", false)),
  );
  assert.equal(out.status, "Passed", out.log);
  assert.equal(out.checks.length, 17);
});
test("AXI independent channels, backpressure, byte masks and invalid addresses", async (t) => {
  const { Icarus } = await import("iverilog-wasm"),
    iv = await Icarus.load();
  t.after(() => iv.terminate());
  const tb = `module tb;
 reg clk=0,aresetn=0;
 reg [11:0] s_axi_awaddr,s_axi_araddr;
 reg [31:0] s_axi_wdata;
 reg [3:0] s_axi_wstrb;
 reg [2:0] s_axi_awprot=0,s_axi_arprot=0;
 reg s_axi_awvalid=0,s_axi_wvalid=0,s_axi_bready=0,s_axi_arvalid=0,s_axi_rready=0;
 wire s_axi_awready,s_axi_wready,s_axi_bvalid,s_axi_arready,s_axi_rvalid;
 wire [1:0] s_axi_bresp,s_axi_rresp;
 wire [31:0] s_axi_rdata;
 silicon_axi a(.*);
 task step;begin #1 clk=1;#1 clk=0;end endtask
 initial begin
 step;aresetn=1;
 s_axi_wdata=32'habc;s_axi_wstrb=1;s_axi_wvalid=1;step;s_axi_wvalid=0;
 repeat(3) step;
 if(s_axi_wready!==0 || s_axi_bvalid!==0)$fatal(1);
 s_axi_awaddr=256;s_axi_awvalid=1;step;s_axi_awvalid=0;step;
 repeat(3)step;
 if(a.features[11:0]!==12'h0bc || s_axi_bvalid!==1 || s_axi_bresp!==0 || s_axi_awready!==0)$fatal(1);
 s_axi_bready=1;step;s_axi_bready=0;
 s_axi_awvalid=1;step;s_axi_awvalid=0;step;
 s_axi_wstrb=2;s_axi_wvalid=1;step;s_axi_wvalid=0;step;
 if(a.features[11:0]!==12'habc)$fatal(1);
 s_axi_araddr=12;s_axi_arvalid=1;step;s_axi_araddr=1;repeat(3)step;
 if(s_axi_rdata!==32'h53494c14||s_axi_rvalid!==1||s_axi_arready!==0)$fatal(1);
 s_axi_rready=1;step;step;
 if(s_axi_rresp!==2)$fatal(1);
 $display("PASS");$finish;
 end endmodule`;
  const out = RTL.analyze(
    await iv.run(RTL.options({ ...d.files, "tb.sv": tb }, "tb", false)),
  );
  assert.equal(out.status, "Bench reported PASS", out.log);
});

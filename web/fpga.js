const FPGA = (() => {
  const H = typeof module !== "undefined" ? require("./fpga-rtl") : FPGARTL;
  const boards = {
    up5k: {
      name: "iCEBreaker · UP5K",
      device: "u",
      pkg: "sg48",
      db: "5k",
      pins: ["35", "6", "9"],
      lut: 5280,
      ff: 5280,
      bram: 30,
      dsp: 8,
    },
    hx8k: {
      name: "HX8K Breakout",
      device: "hx",
      pkg: "ct256",
      db: "8k",
      pins: ["J3", "B10", "B12"],
      lut: 7680,
      ff: 7680,
      bram: 32,
      dsp: 0,
    },
  };
  function design(p, target, mhz, baud) {
    if (
      !Object.hasOwn(boards, target) ||
      !Number.isFinite(mhz) ||
      mhz < 1 ||
      mhz > 100 ||
      ![9600, 57600, 115200].includes(baud)
    )
      throw Error("Invalid target, frequency or baud rate.");
    const board = boards[target],
      div = Math.round((mhz * 1e6) / baud);
    if (div < 8 || Math.abs((mhz * 1e6) / div / baud - 1) > 0.02)
      throw Error("Choose a lower baud rate for this clock.");
    const f = p.files,
      r = p.report;
    const files = {
      "network.sv": f["network.sv"],
      "weights.hex": f["weights.hex"],
      "bias.hex": f["bias.hex"],
      "axi.sv": H.axi(r),
      "board.sv": H.uart(div),
    };
    const test = { "tb.sv": H.bench(r) };
    for (const [k, v] of Object.entries({
      probe: "vectors",
      result: "expected",
      class: "classes",
    }))
      test[k + ".hex"] = f[v + ".hex"].split("\n")[0] + "\n";
    const pcf =
      ["clk", "rx", "tx"]
        .map((net, i) => "set_io " + net + " " + board.pins[i])
        .join("\n") + "\n";
    const command =
      "read_verilog -sv network.sv axi.sv board.sv; synth_ice40 -top board_top -noabc9 -device " +
      board.device +
      (board.dsp ? " -dsp" : "") +
      " -json mapped.json; check -assert; tee -o stats.json stat -json";
    const route = [
      "--" + target,
      "--package",
      board.pkg,
      "--pcf",
      "board.pcf",
      "--json",
      "mapped.json",
      "--asc",
      "design.asc",
      "--freq",
      String(mhz),
      "--report",
      "timing.json",
      "--seed",
      "1",
    ];
    return {
      files,
      test,
      target,
      mhz,
      baud,
      div,
      pcf,
      command,
      route,
      report: r,
    };
  }
  const decode = (v) =>
    typeof v === "string" ? v : new TextDecoder().decode(v);
  async function execute(fn, args, input) {
    let log = "";
    const out = (b) => {
      if (b) log = (log + decode(b)).slice(-2600);
    };
    try {
      return await fn(args, input, {
        stdout: out,
        stderr: out,
        fetchProgress: () => {},
        decodeASCII: false,
      });
    } catch (e) {
      throw Error((log || e.message).slice(-820));
    }
  }
  async function map(y, d) {
    const out = await execute(y, ["-Q", "-T", "-p", d.command], d.files);
    const stats = JSON.parse(decode(out["stats.json"])),
      types = stats.design.num_cells_by_type;
    const count = (re) =>
      Object.entries(types).reduce((s, [k, v]) => s + (re.test(k) ? v : 0), 0);
    const use = {
      lut: count(/^SB_LUT4/),
      ff: count(/^SB_DFF/),
      bram: count(/^SB_RAM40/),
      dsp: count(/^SB_MAC16/),
    };
    const board = boards[d.target];
    const gaps = Object.keys(use).filter((k) => use[k] > board[k]);
    return {
      use,
      gaps,
      types,
      version: stats.creator,
      netlist: out["mapped.json"],
    };
  }
  async function route(tools, d, netlist) {
    const out = await execute(tools.runNextpnrIce40, d.route, {
      "board.pcf": d.pcf,
      "mapped.json": netlist,
    });
    const timing = JSON.parse(decode(out["timing.json"]));
    if (d.analysisOnly) return { timing };
    const clocks = Object.values(timing.fmax || {});
    if (
      !clocks.length ||
      !clocks.every((c) => Number.isFinite(c.achieved) && c.achieved >= d.mhz)
    )
      throw Error("No passing clock report. Bitstream withheld.");
    const pack = await execute(tools.runIcepack, ["design.asc", "design.bin"], {
      "design.asc": out["design.asc"],
    });
    if (!pack["design.bin"]?.length) throw Error("No bitstream produced.");
    return { timing, bin: pack["design.bin"], asc: out["design.asc"] };
  }
  function inputs(d) {
    const { bits, input } = d.report;
    const hex = d.test["probe.hex"].trim();
    return Array.from({ length: input }, (_, i) =>
      parseInt(
        hex.slice((-(i + 1) * bits) / 4, i ? (-i * bits) / 4 : undefined),
        16,
      ),
    );
  }
  function compare(candidates, goal) {
    return candidates
      .filter((x) => x.mapped && !x.mapped.gaps.length)
      .sort((a, b) => {
        const lut = a.mapped.use.lut - b.mapped.use.lut,
          cycles = a.job.report.cycles - b.job.report.cycles;
        return goal === "lut" ? lut || cycles : cycles || lut;
      })[0];
  }
  function frame(write, addr, value = 0) {
    return Uint8Array.of(
      write ? 87 : 82,
      addr,
      addr >> 8,
      value,
      value >> 8,
      value >> 16,
      value >> 24,
    );
  }
  async function benchmark(d, exchange, runs = 5) {
    const read = (addr) => exchange(frame(false, addr));
    if ((await read(12)) !== 0x53494c14)
      throw Error("Unexpected peripheral identifier.");
    for (const [i, x] of inputs(d).entries())
      await exchange(frame(true, 256 + i * 4, x));
    const samples = [];
    for (let i = 0; i < runs; i++) {
      const start = performance.now();
      await exchange(frame(true, 0, 1));
      let status = 0;
      for (let j = 0; j < 100 && !(status & 2); j++) status = await read(0);
      if (!(status & 2)) throw Error("Device did not finish.");
      const hostMs = performance.now() - start;
      const cycles = await read(8),
        prediction = await read(4);
      const scores = [];
      for (let j = 0; j < d.report.output; j++)
        scores.push((await read(1024 + 4 * j)) | 0);
      const b = d.report.bits;
      const packed = scores
        .slice()
        .reverse()
        .map((x) => (x & ((1 << b) - 1)).toString(16).padStart(b / 4, "0"))
        .join("");
      if (
        cycles !== d.report.cycles ||
        prediction !== parseInt(d.test["class.hex"], 16) ||
        packed !== d.test["result.hex"].trim()
      )
        throw Error("Probe mismatch. Check the loaded bitstream and clock.");
      samples.push({ cycles, prediction, hostMs, scores });
    }
    return samples;
  }
  function archive(zip, d, mapped, routed, results) {
    const encode = (s) => zip.strToU8(JSON.stringify(s, null, 2));
    const files = {
      ...d.files,
      ...d.test,
      "board.pcf": d.pcf,
      "synth.ys": d.command.split("; ").join("\n") + "\n",
      "build.sh": `#!/bin/sh
set -eu
yosys -s synth.ys
nextpnr-ice40 ${d.route.join(" ")}
icepack design.asc design.bin
`,
      "README.txt": `Silicon AI FPGA project · ${boards[d.target].name}
Target clock ${d.mhz} MHz. Both reference boards normally supply 12 MHz.
Changing constraints does not change the oscillator. Confirm your board revision and UART pins.
Top board_top. Rebuild using sh build.sh with Yosys, nextpnr-ice40 and IceStorm.
Simulate using iverilog -g2012 -s tb -o sim network.sv axi.sv board.sv tb.sv
Then run vvp sim. The UART bench accelerates the bit interval to eight clocks.
The project includes model weights and one quantized probe. Treat as private.
See report.json for build status. A source-only project contains no bitstream.
No automatic flashing. Program a matching board with its supported tooling.

AXI4-Lite peripheral silicon_axi. 32-bit words, byte offsets, active-low synchronous reset.
0 write bit 0 to start, read bit 0 busy and bit 1 sticky completion.
4 predicted class, 8 core cycles, 12 peripheral ID 0x53494c14.
0x100 + 4*i feature write, 0x400 + 4*j sign-extended score read.
Write every feature before start. Read scores only after completion.
Input and score are signed ${d.report.bits}-bit values divided by ${d.report.scale}.
UART ${d.baud} 8N1. Send W or R followed by a 16-bit address and 32-bit value.
Use little-endian encoding and zero data on reads. Wait for one status byte
(0 success, 2 slave error, 3 bad packet) and four little-endian data bytes.
Host benchmark requires the matching bitstream. The ID identifies the protocol only.
`,
    };
    const content = Object.fromEntries(
      Object.entries(files).map(([k, v]) => [k, zip.strToU8(v)]),
    );
    content["report.json"] = encode({
      target: d.target,
      mhz: d.mhz,
      baud: d.baud,
      report: d.report,
      mapped: mapped ? { ...mapped, netlist: undefined } : null,
      bitstream: !!routed,
      ...results,
    });
    if (mapped) content["mapped.json"] = mapped.netlist;
    if (routed) {
      content["design.bin"] = routed.bin;
      content["design.asc"] = routed.asc;
      content["timing.json"] = encode(routed.timing);
    }
    return zip.zipSync(content, { level: 1 });
  }

  return {
    boards,
    design,
    map,
    route,
    archive,
    compare,
    benchmark,
    frame,
    inputs,
  };
})();
if (typeof module !== "undefined") module.exports = FPGA;

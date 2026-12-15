const Benchmark = (() => {
  const R = typeof module === "undefined" ? RTL : require("./rtl-core");
  const catalog = {
    frame: [
      "Frame length",
      "Back-to-back single-beat frames must start a fresh byte count. Only accepted beats count.",
      [
        ["frame_len_next + bit_cnt", "frame_len_next + 1"],
        ["monitor_axis_tready && monitor_axis_tvalid", "monitor_axis_tvalid"],
        ["if (frame_len_valid_reg)", "if (!frame_len_valid_reg)"],
        ["frame_len_valid_next = 1'b1", "frame_len_valid_next = 1'b0"],
      ],
    ],
    keep: [
      "Stream adapter",
      "With input TKEEP disabled, every byte is valid even if the unused pin is low.",
      [
        [
          "assign m_axis_tdata  = s_axis_tdata;",
          "assign m_axis_tdata  = ~s_axis_tdata;",
        ],
        [
          "assign m_axis_tlast  = s_axis_tlast;",
          "assign m_axis_tlast  = ~s_axis_tlast;",
        ],
        ["= s_axis_tvalid;", "= ~s_axis_tvalid;"],
        [
          "assign s_axis_tready = m_axis_tready;",
          "assign s_axis_tready = !m_axis_tready;",
        ],
      ],
    ],
    mask: [
      "Bad frame filter",
      "Only bit 0 marks a bad frame. Metadata in bit 1 must not change the decision.",
      [
        [
          "assign status_bad_frame = bad_frame_reg",
          "assign status_bad_frame = good_frame_reg",
        ],
        [
          "assign status_good_frame = good_frame_reg",
          "assign status_good_frame = bad_frame_reg",
        ],
        ["USER_BAD_FRAME_MASK & ~(", "USER_BAD_FRAME_MASK & ("],
        ["bad_frame_next = 1'b1", "bad_frame_next = 1'b0"],
      ],
    ],
    pause: [
      "FIFO backpressure",
      "Once valid is asserted, a new pause request must not withdraw the stalled output.",
      [
        ["assign pause_ack = pause_reg", "assign pause_ack = !pause_reg"],
        ["m_axis_tvalid_out && !pause_reg", "m_axis_tvalid_out && pause_reg"],
        [
          "pause_reg <= pause_req;\n                end",
          "pause_reg <= 0;\n                end",
        ],
        ["m_axis_tready && !pause_reg", "m_axis_tready && pause_reg"],
      ],
    ],
    ram: [
      "AXI-Lite RAM",
      "Exercise individual byte strobes, readback, address isolation and write responses.",
      [
        ["mem_wr_en && s_axil_wstrb[i]", "mem_wr_en"],
        ["mem[s_axil_araddr_valid]", "mem[0]"],
        ["mem_wr_en && s_axil_wstrb[i]", "mem_wr_en && !s_axil_wstrb[i]"],
        ["s_axil_bvalid_next = 1'b1", "s_axil_bvalid_next = 1'b0"],
      ],
    ],
    arb: [
      "Round-robin arbiter",
      "Four requesters share grants with low-index priority, rotation and idle gaps.",
      [
        ["assign grant = grant_reg", "assign grant = ~grant_reg"],
        ["mask_next = mask_reg", "mask_next = 0"],
        ["grant_next = masked_request_mask", "grant_next = request_mask"],
        [
          "assign grant_valid = grant_valid_reg",
          "assign grant_valid = !grant_valid_reg",
        ],
      ],
    ],
    crc: [
      "CRC-32",
      "Check every prefix of 123456789 and seeded byte streams, including stalls and reset.",
      [
        ["output_reg <= ~lfsr_state", "output_reg <= lfsr_state"],
        ["state_reg <= lfsr_state", "state_reg <= LFSR_INIT"],
        ["if (data_in_valid)", "if (!data_in_valid)"],
        [".REVERSE(REVERSE)", ".REVERSE(0)"],
      ],
    ],
    priority: [
      "Priority encoder",
      "Check validity, highest index and one-hot decoding for all 256 request patterns.",
      [
        ["|input_padded", "&input_padded"],
        ["|stage_valid", "&stage_valid"],
        ["= input_padded[n*2+1]", "= input_padded[n*2+0]"],
        ["1 << output_encoded", "1 >> output_encoded"],
      ],
    ],
    uart: [
      "PicoSoC UART",
      "Sample 8N1 transmission at divider 1. Check the start bit, all eight data bits and stop.",
      [
        ["send_pattern[0]", "send_pattern[1]"],
        ["send_pattern[9:1]", "send_pattern[8:0]"],
        ["send_bitcnt <= 10", "send_bitcnt <= 5"],
        ["reg_dat_di[7:0]", "reg_dat_di[7:0] & 8'h7f"],
      ],
    ],
  };
  const hex = (x) => (x >>> 0).toString(16);
  function bench(key, seed) {
    if (
      !Object.hasOwn(catalog, key) ||
      !Number.isInteger(seed) ||
      seed < 1 ||
      seed > 0xffffffff
    )
      throw Error("Select a block and a seed between 1 and 4294967295.");
    let state = seed;
    function rand(n) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) % n;
    }
    const steps = [],
      checks = [];
    let decl = "";
    function sample(code, signal, expected, input) {
      const i = checks.length;
      checks.push({ signal, expected: hex(expected), input });
      steps.push(
        code + " verify(" + i + ", " + signal + ", 32'h" + hex(expected) + ");",
      );
    }
    const reset = "rst=1;tick;rst=0;";
    if (key === "frame") {
      decl = `reg [3:0] keep; reg valid,ready,last;wire [15:0] len; wire done;
axis_frame_len #(.DATA_WIDTH(32)) dut(clk,rst,keep,valid,ready,last,len,done);
wire [16:0] length_valid={done,done?len:16'd0};`;
      let sum = 0,
        hold;
      for (let i = 0; i < 96; i++) {
        const [count, valid, last] = hold || [
          i < 2 ? i + 1 : 1 + rand(4),
          i < 3 || rand(5) ? 1 : 0,
          i < 3 || !rand(3) ? 1 : 0,
        ];
        const ready = i < 2 ? 1 : i === 2 ? 0 : +!!rand(4);
        hold = valid && !ready ? [count, valid, last] : null;
        if (valid && ready) sum += count;
        const end = valid && ready && last;
        sample(
          `keep=${(1 << count) - 1};valid=${valid};ready=${ready};last=${last};tick;`,
          "length_valid",
          end ? 65536 + sum : 0,
          `bytes=${count} valid=${valid} ready=${ready} last=${last}`,
        );
        if (end) sum = 0;
      }
    }
    if (key === "keep") {
      decl = `reg [7:0] data;reg keep,ready,last,valid;wire [7:0] d;wire k,v,l,r;
axis_adapter #(.S_KEEP_ENABLE(0),.M_KEEP_ENABLE(1)) dut(clk,rst,data,keep,valid,r,last,8'd0,8'd0,1'b0,d,k,v,ready,l,,,);
wire [11:0] transfer={r,v,v?{l,k,d}:10'b0};`;
      for (let i = 0; i < 64; i++) {
        const d = rand(256),
          v = i === 0 ? 1 : rand(2),
          r = rand(2),
          k = i === 0 ? 0 : rand(2),
          l = rand(2);
        sample(
          `data=${d};valid=${v};ready=${r};keep=${k};last=${l};#1;`,
          "transfer",
          r * 2048 + v * (1024 + l * 512 + 256 + d),
          `data=${d} valid=${v} ready=${r} keep=${k} last=${l}`,
        );
      }
    }
    if (key === "mask") {
      decl = `reg [1:0] userbits; wire good,bad,ready;
axis_fifo #(.ADDR_WIDTH(3),.USER_WIDTH(2),.FRAME_FIFO(1),.DROP_BAD_FRAME(1),.USER_BAD_FRAME_MASK(2'b01),.USER_BAD_FRAME_VALUE(2'b01)) dut(.clk(clk),.rst(rst),.s_axis_tvalid(!rst),.s_axis_tlast(1'b1),.s_axis_tdata(8'h55),.s_axis_tuser(userbits),.s_axis_tready(ready),.m_axis_tready(1'b1),.status_bad_frame(bad),.status_good_frame(good));
wire [2:0] disposition={ready,bad,good};`;
      for (let i = 0; i < 48; i++) {
        const u = i < 4 ? i : rand(4);
        sample(
          "userbits=" + u + ";tick;",
          "disposition",
          u & 1 ? 6 : 5,
          "user=" + u,
        );
      }
    }
    if (key === "pause") {
      decl = `reg [7:0] data;reg valid,ready,req;wire ack,v;wire [7:0] d;
axis_fifo #(.DEPTH(16),.PAUSE_ENABLE(1),.FRAME_PAUSE(1)) dut(.clk(clk),.rst(rst),.s_axis_tdata(data),.s_axis_tvalid(valid),.s_axis_tlast(1'b1),.m_axis_tready(ready),.m_axis_tvalid(v),.m_axis_tdata(d),.pause_req(req),.pause_ack(ack));
wire [9:0] held={ack,v,v?d:8'd0};`;
      for (let i = 0; i < 12; i++) {
        const d = rand(256);
        sample(
          reset +
            `data=${d};ready=0;req=0;valid=1;tick;valid=0;repeat(8) tick;`,
          "held",
          256 + d,
          "offer " + d,
        );
        sample(
          `req=1;repeat(${1 + rand(6)}) tick;`,
          "held",
          256 + d,
          "pause under stall",
        );
        sample("ready=1;tick;", "held", 512, "accept final beat");
        sample("ready=0;req=0;tick;", "held", 0, "resume");
      }
    }
    if (key === "ram") {
      decl = `reg [7:0] addr;reg [31:0] data;reg [3:0] strb;reg w=0,r=0;wire aw,wr,b,ar,rv;wire [31:0] readback;
axil_ram #(.ADDR_WIDTH(8)) dut(clk,rst,addr,3'd0,w,aw,data,strb,w,wr,,b,1'b1,addr,3'd0,r,ar,readback,,rv,1'b1);
wire [2:0] write_ack={aw,wr,b}; wire [1:0] read_ack={ar,rv};`;
      const mem = Array(16).fill(0);
      for (let i = 0; i < 48; i++) {
        const a = rand(16),
          d = rand(0x100000000),
          s = i < 16 ? i : rand(16),
          desc = `addr=${4 * a} data=0x${hex(d)} strobe=${s}`;
        for (let j = 0; j < 4; j++)
          if (s & (1 << j)) {
            let m = 255 << (8 * j);
            mem[a] = (mem[a] & ~m) | (d & m);
          }
        sample(
          `addr=${4 * a};data=32'h${hex(d)};strb=${s};w=1;tick;`,
          "write_ack",
          7,
          desc,
        );
        sample("tick;w=0;r=1;tick;", "read_ack", 3, desc);
        sample("#1;", "readback", mem[a], desc);
        steps.push("tick;r=0;");
      }
    }
    if (key === "arb") {
      decl = `reg [3:0] req;wire [3:0] g;wire v;wire [1:0] idx;
arbiter #(.ARB_TYPE_ROUND_ROBIN(1),.ARB_LSB_HIGH_PRIORITY(1)) dut(clk,rst,req,4'd0,g,v,idx);
wire [6:0] grant={v,g,idx};`;
      let first = 0;
      for (let i = 0; i < 100; i++) {
        const q = i < 6 ? 15 : i === 6 ? 0 : i === 7 ? 15 : rand(16);
        let val = 0;
        for (let j = 0; j < 4; j++) {
          const k = (j + first) % 4;
          if (q & (1 << k)) {
            val = 64 + (4 << k) + k;
            first = (k + 1) % 4;
            break;
          }
        }
        sample(
          "req=" + q + ";tick;",
          "grant",
          val,
          "request=0b" + q.toString(2).padStart(4, "0"),
        );
      }
    }
    if (key === "crc") {
      decl =
        "reg [7:0] data;reg en;wire [31:0] crc;lfsr_crc dut(clk,rst,data,en,crc);";
      let c = -1;
      for (let i = 0; i < 96; i++) {
        const d = i < 9 ? 49 + i : rand(256),
          en = i < 9 || rand(4) ? 1 : 0;
        if (i === 48) c = -1;
        if (en) {
          c ^= d;
          for (let j = 0; j < 8; j++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
        }
        sample(
          (i === 48 ? reset : "") + `data=${d};en=${en};tick;`,
          "crc",
          ~c,
          "byte=" + d + " enable=" + en,
        );
      }
    }
    if (key === "priority") {
      decl =
        "reg [7:0] x;wire v;wire [2:0] idx;wire [7:0] one;priority_encoder #(.WIDTH(8)) dut(x,v,idx,one);wire [11:0] priority_code={v,x==0?11'd0:{idx,one}};";
      for (let x = 0; x < 256; x++) {
        const i = Math.floor(Math.log2(x));
        sample(
          "x=" + x + ";#1;",
          "priority_code",
          x ? 2048 + i * 256 + (1 << i) : 0,
          "request=" + x,
        );
      }
    }
    if (key === "uart") {
      decl = `reg we; reg [31:0] data;wire tx;integer j;reg [9:0] frame;
simpleuart dut(clk,!rst,tx,1'b1,4'b0,32'b0,,we,1'b0,data,,);`;
      for (let i = 0; i < 64; i++) {
        const d = i < 4 ? [0, 1, 85, 255][i] : rand(256);
        sample(
          reset +
            `we=0;repeat(50)tick;data=${d};we=1;tick;we=0;for(j=0;j<10;j=j+1)begin frame[j]=tx;repeat(3)tick;end`,
          "frame",
          512 + 2 * d,
          "byte=" + d,
        );
      }
    }
    const tb = `\`timescale 1ns/1ps
module tb;
reg clk=0,rst=1;integer errors=0;
${decl}
task tick; begin #2;clk=1;#2;clk=0;#1;end endtask
task verify(input integer n,input [31:0] got,want);
begin
 $display("CHECK %0d %0t output %0h %0h",n,$time,want,got);
 if(got!==want) begin errors=errors+1;$display("FAIL check=%0d expected=%0h actual=%0h",n,want,got);end
end endtask
initial begin
 tick;rst=0;
 ${steps.join("\n ")}
 $display("COMPLETE ${checks.length}");
 if(errors) $fatal(1,"Mismatches");
 $finish;
end
endmodule
`;
    return { checks, tb };
  }
  function variants(db, key) {
    const d = db[key],
      src = d.files[d.main];
    return [
      {
        id: "reference",
        label: d.before ? "Fixed revision" : "Reference",
        src,
      },
      ...(d.before
        ? [
            {
              id: "history",
              label: "Before upstream fix",
              src: d.before,
              diff: d.diff,
            },
          ]
        : []),
      ...catalog[key][2].map(([from, to], i) => {
        const parts = src.split(from);
        if (parts.length !== 2) throw Error("Ambiguous mutation in " + key);
        const line = parts[0].split("\n").length;
        return {
          id: "M" + (i + 1),
          label: "Mutation " + (i + 1) + " · L" + line,
          src: parts[0] + to + parts[1],
          diff:
            "@@ " + d.main + " line " + line + " @@\n- " + from + "\n+ " + to,
        };
      }),
    ];
  }
  function bundle(d, src, tb) {
    return { ...d.files, [d.main]: src, "tb.sv": tb };
  }
  function assess(raw, checks) {
    const out = R.analyze(raw),
      { compile, sim } = raw;
    const error = (message) => ({ error: message, log: out.log.slice(-1600) });
    if (compile.timedOut || sim?.timedOut) return error("Timeout");
    if (compile.exitCode !== 0 || !sim) return error("Compile error");
    const end = [...sim.stdout.matchAll(/^COMPLETE (\d+)\s*$/gm)];
    if (
      end.length !== 1 ||
      +end[0][1] !== checks.length ||
      out.checks.length !== checks.length
    )
      return error("Incomplete trace");
    let bad = [];
    for (const [i, row] of out.checks.entries()) {
      if (
        +row.cycle !== i ||
        row.signal !== "output" ||
        row.expected !== checks[i].expected ||
        !/^[0-9a-fxz]+$/i.test(row.actual)
      )
        return error("Invalid trace");
      if (!row.ok) bad.push(i);
    }
    if (
      (bad.length
        ? sim.exitCode !== 1
        : sim.exitCode !== 0 || out.status !== "Passed") ||
      /^ERROR:/im.test(sim.stdout)
    )
      return error("Simulator error");
    return {
      bad,
      actual: out.checks.map((x) => x.actual),
      total: checks.length,
      first: bad[0] ?? null,
      log: out.log,
    };
  }
  async function simulate(iv, d, src, b) {
    try {
      return assess(
        await iv.run(R.options(bundle(d, src, b.tb), "tb", false)),
        b.checks,
      );
    } catch (e) {
      return { error: e.message || String(e), log: "" };
    }
  }
  async function run(iv, db, keys, seed, emit = () => {}, candidate = null) {
    const rows = [];
    if (candidate !== null && keys.length !== 1)
      throw Error("Choose one workload for a candidate.");
    for (const key of keys) {
      const d = db[key],
        b = bench(key, seed),
        choices = variants(db, key);
      const cases =
        candidate === null
          ? choices
          : [
              choices[0],
              { id: "candidate", src: candidate, label: "Your candidate" },
            ];
      let valid = false;
      for (const { id, src, label } of cases) {
        emit({ key, label });
        const data =
          id !== "reference" && !valid
            ? { error: "Invalid reference", log: "" }
            : await simulate(iv, d, src, b);
        const mismatch = data.bad?.length > 0;
        if (id === "reference") valid = !data.error && !mismatch;
        const status = data.error
          ? "Error"
          : id === "reference" || id === "candidate"
            ? mismatch
              ? "Failed"
              : "Passed"
            : mismatch
              ? "Detected"
              : "Survived";
        const row = { key, id, label, seed, status, ...data };
        rows.push(row);
        emit({ row });
      }
    }
    return rows;
  }
  function metrics(rows) {
    const tally = (filter, goal) => {
      const a = rows.filter(filter);
      return {
        total: a.length,
        hits: a.filter((x) => x.status === goal).length,
      };
    };
    return {
      reference: tally((x) => x.id === "reference", "Passed"),
      history: tally((x) => x.id === "history", "Detected"),
      mutants: tally((x) => /^M\d+$/.test(x.id), "Detected"),
      errors: rows.filter((x) => x.error).length,
      checks: rows.reduce((n, r) => n + (r.total || 0), 0),
    };
  }
  function archive(zip, db, rows) {
    if (!rows.length) throw Error("Run a benchmark first.");
    const files = {},
      add = (path, v) => (files[path] = zip.strToU8(v));
    const report = {
      version: "3.3",
      engine: "iverilog-wasm 12.0.0-rc.1",
      metrics: metrics(rows),
      results: rows.map(({ log, actual, ...r }) => r),
    };
    add("results.json", JSON.stringify(report, null, 2));
    add(
      "results.csv",
      "workload,variant,seed,status,checks,mismatches,first_zero_based\n" +
        rows
          .map((r) =>
            [
              r.key,
              r.id,
              r.seed,
              r.status,
              r.total,
              r.bad?.length,
              r.first,
            ].join(","),
          )
          .join("\n"),
    );
    add(
      "README.txt",
      "Enter any variant directory and run iverilog -g2012 -s tb -o sim *.v tb.sv && vvp sim\nExpected mismatches exit nonzero. An error or incomplete trace does not count as detection. Source licenses are retained in each file.\n",
    );
    for (const row of rows) {
      const { key, id, seed } = row,
        d = db[key],
        dir = key + "/" + id + "/",
        v = variants(db, key).find((x) => x.id === id),
        b = bench(key, seed);
      for (const [file, content] of Object.entries(bundle(d, v.src, b.tb)))
        add(dir + file, content);
      add(dir + "run.log", row.log);
      if (v.diff) add(dir + "change.diff", v.diff);
      const { project, commit, parent, blob, main } = d;
      add(
        key + "/provenance.json",
        JSON.stringify(
          { project, commit, parent, blob, main, seed, checks: b.checks },
          null,
          2,
        ),
      );
    }
    return zip.zipSync(files, { level: 1 });
  }
  function projectTops(files) {
    R.validate(files);
    const tops = R.modules(files)
      .map((m) => m.name)
      .filter((n) => /^tb(?:_\w+)?$/.test(n));
    if (!tops.length || new Set(tops).size !== tops.length || tops.length > 16)
      throw Error("Provide 1–16 unique test modules named tb or tb_name.");
    return tops.sort();
  }
  function projectResult(raw) {
    const out = R.analyze(raw),
      { sim, compile } = raw;
    const end = Array.from(
      (sim?.stdout || "").matchAll(/^COMPLETE (\d+)\s*$/gm),
    );
    const error =
      compile.timedOut || sim?.timedOut
        ? "Timeout"
        : compile.exitCode || !sim
          ? "Compile error"
          : !out.checks.length ||
              end.length !== 1 ||
              +end[0][1] !== out.checks.length ||
              sim.stdout.lastIndexOf("COMPLETE ") <
                sim.stdout.lastIndexOf("CHECK ")
            ? "Missing checks or incomplete trace"
            : null;
    return {
      status: error
        ? "Error"
        : out.status === "Passed" && sim.exitCode === 0
          ? "Passed"
          : "Failed",
      error,
      log: out.log.slice(-24000),
      total: out.checks.length,
      mismatches: out.bad.length,
      first: out.bad[0] || null,
    };
  }
  async function project(iv, files, emit) {
    for (const top of projectTops(files)) {
      emit({ label: top });
      let result;
      try {
        result = projectResult(await iv.run(R.options(files, top, false)));
      } catch (e) {
        result = { status: "Error", error: e.message, log: "" };
      }
      emit({ custom: { top, ...result } });
    }
  }
  const sample = {
    "increment.v":
      "module increment(input [7:0] a,output [7:0] y); assign y=a+1; endmodule\n",
    "test.sv": `module tb_wrap;
 reg [7:0] a;
 wire [7:0] y;
 increment dut(a,y);
 initial begin
  a=255; #1;
  $display("CHECK 0 %0t y 0 %0d",$time,y);
  $display("COMPLETE 1");
  $finish;
 end
endmodule
module tb_sweep;
 reg [7:0] a;
 wire [7:0] y;
 integer i;
 increment dut(a,y);
 initial begin
  for(i=0;i<256;i=i+1)begin
   a=i; #1;
   $display("CHECK %0d %0t y %0d %0d",i,$time,(i+1)&255,y);
  end
  $display("COMPLETE 256");
  $finish;
 end
endmodule
`,
  };
  return {
    bench,
    catalog,
    variants,
    run,
    bundle,
    assess,
    metrics,
    archive,
    projectTops,
    projectResult,
    project,
    sample,
  };
})();
if (typeof module !== "undefined") module.exports = Benchmark;

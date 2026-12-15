// The same compact vectors cross three boundaries: RTL, UART simulation and Web Serial.
const Probe = (() => {
  const H = typeof module === "undefined" ? FPGARTL : require("./fpga-rtl"),
    R = typeof module === "undefined" ? RTL : require("./rtl-core");
  function identity(result) {
    const text = result.files["candidate.v"] + result.files["combine.v"];
    let n = 2166136261;
    for (const ch of text) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
    return n >>> 0;
  }
  function vectors(r) {
    const { n, bits, op } = r.brief;
    const tests = [...r.suite.tests];
    for (const bit of ["0", "1"]) {
      const x = bit.repeat(n * bits),
        mask = 2 ** bits - 1;
      if (!tests.some((v) => v.x === x))
        tests.push({
          x,
          y:
            bit === "0"
              ? 0
              : op === "sum"
                ? (n * mask) & mask
                : op === "xor" && n % 2 === 0
                  ? 0
                  : mask,
        });
    }
    return tests;
  }
  function packets(r, tests = vectors(r)) {
    const commands = [{ cmd: "R", addr: 0, value: 0, expected: identity(r) }];
    for (const [index, t] of tests.entries()) {
      const bits = t.x.padStart(64, "0");
      for (const [addr, start] of [
        [4, 0],
        [8, 32],
      ])
        commands.push({
          cmd: "W",
          addr,
          value: parseInt(bits.slice(start, start + 32), 2),
          expected: 0,
        });
      commands.push({ cmd: "R", addr: 12, value: 0, expected: t.y, index });
    }
    return commands;
  }
  function generate(r) {
    const w = r.brief.bits * r.brief.n;
    const header = H.axi({ bits: 8, input: 1, output: 1 }).split(
      " localparam B=",
    )[0];
    if (!header.endsWith(");\n")) throw Error("Incompatible bridge header.");
    const axi =
      header +
      `
 // Single outstanding transfers from the paired UART bridge only.
 reg [63:0] stimulus;
 wire [${r.brief.bits - 1}:0] result;
 candidate dut(stimulus[${w - 1}:0],result);
 assign s_axi_awready=aresetn && !s_axi_bvalid && s_axi_wvalid;
 assign s_axi_wready=aresetn && !s_axi_bvalid && s_axi_awvalid;
 assign s_axi_arready=aresetn && !s_axi_rvalid;
 always @(posedge clk) begin
   if (!aresetn) begin
     stimulus<=0; s_axi_rdata<=0; s_axi_bvalid<=0; s_axi_rvalid<=0;
     s_axi_bresp<=0; s_axi_rresp<=0;
   end else begin
     if(s_axi_bready) s_axi_bvalid<=0;
     if(s_axi_rready) s_axi_rvalid<=0;
     if(s_axi_awvalid && s_axi_awready) begin
       s_axi_bvalid<=1; s_axi_bresp<=0;
       case(s_axi_awaddr)
         4: stimulus[63:32]<=s_axi_wdata;
         8: stimulus[31:0]<=s_axi_wdata;
         default:s_axi_bresp<=2;
       endcase
     end
     if(s_axi_arvalid && s_axi_arready) begin
       s_axi_rvalid<=1; s_axi_rresp<=0;
       case(s_axi_araddr)
         0: s_axi_rdata<=32'h${identity(r).toString(16)};
         12: s_axi_rdata<=result;
         default: begin s_axi_rdata<=0; s_axi_rresp<=2; end
       endcase
     end
   end
 end
endmodule
`;
    const bench =
      H.bench({ bits: 8, input: 1, output: 1, cycles: 1 }).split(
        "   $readmemh",
      )[0] +
      `   repeat(20) @(negedge clk);
${packets(r)
  .map(
    (p) =>
      `   request("${p.cmd}",${p.addr},32'd${p.value}); verify(0,32'd${p.expected});`,
  )
  .join("\n")}
   if(errors) $fatal(1,"UART mismatch");
   $display("PASS"); $finish;
 end
endmodule
`;
    return {
      ...r.files,
      "board.v": H.uart(104),
      "bridge.v": axi,
      "tb.sv": bench,
    };
  }
  async function simulate(iv, r) {
    const files = generate(r);
    const res = R.analyze(await iv.run(R.options(files, "tb", false)));
    if (res.status !== "Passed" || res.checks.length !== packets(r).length)
      throw Error("UART simulation failed. " + res.log.slice(-350));
    return {
      mode: "UART simulation",
      checks: res.checks.length,
      matched: vectors(r).length,
      total: vectors(r).length,
    };
  }
  // Pick the input separating the most remaining pairs of fault hypotheses.
  function split(signatures, possible) {
    let best,
      gain = 0;
    for (const row of signatures) {
      let separated = 0;
      for (let i = 0; i < possible.length; i++)
        for (let j = 0; j < i; j++)
          if (row.outputs[possible[i]] !== row.outputs[possible[j]])
            separated++;
      if (separated > gain) {
        best = row;
        gain = separated;
      }
    }
    return best;
  }
  async function replay(r, request) {
    const reads = [],
      extra = [],
      { ids, signatures } = r.diagnosis;
    let possible = ids.map((_, i) => i),
      checks = 0;
    async function send(commands) {
      for (const p of commands) {
        const bytes = Uint8Array.of(p.cmd.charCodeAt(0), p.addr, 0, 0, 0, 0, 0);
        new DataView(bytes.buffer).setUint32(3, p.value, true);
        const actual = await request(bytes);
        checks++;
        if (p.index === undefined && actual !== p.expected)
          throw Error(
            p.addr === 0
              ? "Build ID mismatch. No test vectors sent."
              : "Board rejected an input.",
          );
        if (p.index !== undefined) reads.push(actual);
      }
    }
    const tests = vectors(r);
    await send(packets(r, tests));
    function narrow(row, actual) {
      possible = possible.filter((i) => row.outputs[i] === actual);
    }
    tests.forEach((t, i) =>
      narrow(
        signatures.find((s) => s.x === t.x),
        reads[i],
      ),
    );
    const initial = possible.length;
    if (tests.some((t, i) => reads[i] !== t.y)) {
      while (possible.length > 1 && extra.length < 4) {
        const row = split(signatures, possible);
        if (!row) break;
        await send(packets(r, [row]).slice(1));
        tests.push(row);
        narrow(row, reads.at(-1));
        extra.push({ x: row.x, remaining: possible.length });
      }
    }
    const diff = tests
      .map((t, i) => ({ index: i, x: t.x, expected: t.y, actual: reads[i] }))
      .filter((v) => v.actual !== v.expected);
    return {
      mode: "Physical board",
      checks,
      initial,
      extra,
      matched: reads.length - diff.length,
      total: reads.length,
      diff,
      suspects: diff.length ? possible.map((i) => ids[i]) : [],
    };
  }
  // Exercise the identical diagnostic protocol using simulated mutant outputs.
  async function inject(r, id) {
    const { ids, signatures } = r.diagnosis,
      idx = ids.indexOf(id);
    if (idx < 0) throw Error("Unknown fault");
    let x = "";
    const report = await replay(r, async (bytes) => {
      const addr = bytes[1];
      if (addr === 0) return identity(r);
      if (addr === 12)
        return signatures.find((row) => x.endsWith(row.x)).outputs[idx];
      const bits = new DataView(bytes.buffer)
        .getUint32(3, true)
        .toString(2)
        .padStart(32, "0");
      x = addr === 4 ? bits : x + bits;
      return 0;
    });
    return { ...report, mode: "Simulated fault " + id };
  }
  async function serial(r, api, signal) {
    if (!api)
      throw Error(
        "Web Serial unavailable. Use the UART simulation or a supported browser over HTTPS.",
      );
    const port = await api.requestPort();
    signal.throwIfAborted();
    await port.open({ baudRate: 115200 });
    let reader, writer;
    const abort = () => {
      reader?.cancel().catch(() => {});
      writer?.abort().catch(() => {});
    };
    try {
      reader = port.readable.getReader();
      writer = port.writable.getWriter();
      signal.addEventListener("abort", abort);
      return await replay(r, async (bytes) => {
        signal.throwIfAborted();
        const timeout = setTimeout(abort, 3000);
        try {
          await writer.write(bytes);
          const received = [];
          while (received.length < 5) {
            const { done, value } = await reader.read();
            if (done || !value) throw Error("Board disconnected or timed out.");
            received.push(...value);
          }
          if (received.length !== 5 || received[0])
            throw Error("Unexpected UART response. Check board setup.");
          return new DataView(Uint8Array.from(received).buffer).getUint32(
            1,
            true,
          );
        } finally {
          clearTimeout(timeout);
        }
      });
    } finally {
      signal.removeEventListener("abort", abort);
      reader?.releaseLock();
      writer?.releaseLock();
      await port.close();
    }
  }
  return {
    generate,
    identity,
    vectors,
    packets,
    simulate,
    replay,
    inject,
    serial,
  };
})();
if (typeof module !== "undefined") module.exports = Probe;

// A small in-order timing model. Compare retirement against a sequential RV32I subset.
const Pipeline = (() => {
  const S = typeof module !== "undefined" ? require("./soc") : Soc;
  const demo = `addi x1,x0,12
addi x2,x1,5
sw x2,0(x0)
lw x3,0(x0)
add x4,x3,x1
sub x5,x4,x2
beq x5,x1,done
addi x6,x0,99
done: ebreak`;
  const bins = [
    "ALU bypass",
    "Load use",
    "Store data",
    "Store to load",
    "Branch operand",
    "Branch taken",
    "Branch fallthrough",
    "Zero register",
    "Double dependency",
    "Write after write",
  ];
  const targets = [
    "addi x1,x0,9\nadd x2,x1,x1\naddi x2,x2,-1",
    "addi x1,x0,9\nsw x1,0(x0)\nlw x2,0(x0)\nxor x3,x2,x1",
    "addi x1,x0,1\nbeq x1,x0,skip\nbne x1,x0,skip\naddi x4,x0,5\nskip: addi x0,x1,1",
    "addi x2,x0,-1\nand x1,x2,x2\nor x3,x2,x1",
  ];
  const hex = (n) => (n >>> 0).toString(16).padStart(8, "0");
  function decode(row) {
    const n = parseInt(row.hex, 16),
      op = n & 127,
      f = (n >> 12) & 7;
    const name =
      op === 51
        ? f === 4
          ? "xor"
          : f === 6
            ? "or"
            : f === 7
              ? "and"
              : n >>> 30
                ? "sub"
                : "add"
        : op === 19
          ? "addi"
          : op === 3
            ? "lw"
            : op === 35
              ? "sw"
              : op === 99
                ? f
                  ? "bne"
                  : "beq"
                : "ebreak";
    const imm =
      op === 99
        ? ((n >> 31) << 12) |
          (((n >> 7) & 1) << 11) |
          (((n >> 25) & 63) << 5) |
          ((n >> 7) & 30)
        : op === 35
          ? ((n >> 25) << 5) | ((n >> 7) & 31)
          : n >> 20;
    return {
      ...row,
      name,
      imm,
      a: op === 115 ? 0 : (n >> 15) & 31,
      b: [51, 35, 99].includes(op) ? (n >> 20) & 31 : 0,
      rd: [51, 19, 3].includes(op) ? (n >> 7) & 31 : 0,
    };
  }
  function execute(i, a, b, mem) {
    let next = i.pc + 4,
      value = 0,
      address,
      store,
      taken = false;
    switch (i.name) {
      case "addi":
        value = a + i.imm;
        break;
      case "add":
        value = a + b;
        break;
      case "sub":
        value = a - b;
        break;
      case "and":
        value = a & b;
        break;
      case "or":
        value = a | b;
        break;
      case "xor":
        value = a ^ b;
        break;
      case "beq":
      case "bne":
        taken = (a === b) === (i.name === "beq");
        if (taken) next = i.pc + i.imm;
        break;
      case "sw":
      case "lw":
        address = (a + i.imm) >>> 0;
        if (address >= 1024 || address % 4)
          throw Error(
            "Line " + i.line + " requires an aligned address in 0–1020.",
          );
        if (i.name === "lw") value = mem[address / 4];
        else store = b >>> 0;
        break;
    }
    return {
      pc: i.pc,
      rd: i.rd,
      value: i.rd ? value >>> 0 : 0,
      address,
      store,
      next,
      taken,
    };
  }
  function machine() {
    return { reg: new Uint32Array(32), mem: new Uint32Array(256) };
  }
  function commit(m, r) {
    if (r.rd) m.reg[r.rd] = r.value;
    if (r.store !== undefined) m.mem[r.address / 4] = r.store;
  }
  function reference(code) {
    const m = machine(),
      rows = [];
    let pc = 0;
    while (code[pc / 4]) {
      if (rows.length >= 512)
        throw Error("Reached the 512-instruction limit. Check the loop exit.");
      const i = code[pc / 4],
        r = execute(i, m.reg[i.a], m.reg[i.b], m.mem);
      rows.push(r);
      commit(m, r);
      pc = r.next;
      if (i.name === "ebreak") break;
    }
    if (!code[rows.at(-1).pc / 4] || code[rows.at(-1).pc / 4].name !== "ebreak")
      throw Error("Program must reach ebreak.");
    return rows;
  }
  function compare(expected, actual) {
    for (let i = 0; i < Math.max(actual.length, expected.length); i++) {
      const x = expected[i],
        y = actual[i];
      if (!x || !y)
        return {
          i,
          field: "retirement count",
          expected: expected.length,
          actual: actual.length,
        };
      for (const k of ["pc", "rd", "value", "next", "address", "store"])
        if (x[k] !== y[k]) return { i, field: k, expected: x[k], actual: y[k] };
    }
    return null;
  }
  function run(source, fault = "none") {
    const code = S.assemble(source).listing.map(decode),
      expected = reference(code);
    const m = machine(),
      cycles = [],
      actual = [],
      hit = new Set();
    let fetch = 0,
      decodeStage = null,
      ex = null,
      wb = null,
      stop = false;
    // Decode reads the register file before the older instruction writes back.
    while (!stop || decodeStage || ex || wb) {
      if (cycles.length >= 2048) throw Error("Pipeline did not drain.");
      const events = [],
        observe = (k) => {
          hit.add(k);
          events.push(k);
        };
      const row = {
        cycle: cycles.length + 1,
        fetch: stop ? null : (code[fetch / 4]?.pc ?? null),
        decode: decodeStage?.pc ?? null,
        execute: ex?.pc ?? null,
        write: wb?.pc ?? null,
        events,
      };
      const d = decodeStage,
        prior = wb;
      if (prior) {
        commit(m, prior);
        actual.push(prior);
        row.retired = actual.length - 1;
      }
      wb = null;
      let flush = false;
      if (ex) {
        const resolve = (k) => {
          const id = ex[k];
          if (!id) return 0;
          if (
            prior?.rd === id &&
            fault !== "bypass" &&
            !(fault === "load" && prior.load)
          )
            return prior.value;
          return ex[k + "Value"];
        };
        wb = {
          ...execute(ex, resolve("a"), resolve("b"), m.mem),
          load: ex.name === "lw",
        };
        if (["beq", "bne"].includes(ex.name)) {
          observe(wb.taken ? "Branch taken" : "Branch fallthrough");
          if (wb.taken && fault !== "flush") {
            flush = true;
            fetch = wb.next;
            stop = false;
            row.action = "Flush";
          }
        }
        if (ex.name === "ebreak") {
          flush = true;
          stop = true;
          row.action = "Drain";
        }
      }
      const depends = d && ex?.rd && (d.a === ex.rd || d.b === ex.rd);
      let stall = false;
      if (d && !flush) {
        if (depends) {
          observe(ex.name === "lw" ? "Load use" : "ALU bypass");
          if (d.name === "sw" && d.b === ex.rd) observe("Store data");
          if (["beq", "bne"].includes(d.name)) observe("Branch operand");
          if (d.a === d.b) observe("Double dependency");
          stall = ex.name === "lw" && fault !== "load";
        }
        if (
          ex?.name === "sw" &&
          d.name === "lw" &&
          wb.address === (m.reg[d.a] + d.imm) >>> 0
        )
          observe("Store to load");
        if (ex?.rd && d.rd === ex.rd) observe("Write after write");
        if (!d.rd && !["sw", "beq", "bne", "ebreak"].includes(d.name))
          observe("Zero register");
      }
      if (flush) {
        decodeStage = null;
        ex = null;
      } else if (stall) {
        row.action = "Stall";
        ex = null;
      } else {
        ex = d ? { ...d, aValue: m.reg[d.a], bValue: m.reg[d.b] } : null;
        decodeStage = stop ? null : code[fetch / 4] || null;
        if (!decodeStage) stop = true;
        else fetch += 4;
      }
      cycles.push(row);
      if (
        prior &&
        compare(expected.slice(actual.length - 1, actual.length), [prior])
      )
        break;
      if (
        prior &&
        prior.pc === expected.at(-1).pc &&
        code[prior.pc / 4]?.name === "ebreak"
      )
        break;
    }
    return {
      expected,
      actual,
      cycles,
      code,
      hit: [...hit],
      mismatch: compare(expected, actual),
    };
  }
  function expand(source) {
    const covered = new Set(run(source).hit),
      tests = [];
    const pool = targets
      .map((s) => s + "\nebreak")
      .map((s) => ({ source: s, hit: run(s).hit }));
    while (true) {
      const best = pool
        .map((t) => ({ ...t, gain: t.hit.filter((k) => !covered.has(k)) }))
        .sort((a, b) => b.gain.length - a.gain.length)[0];
      if (!best.gain.length) break;
      best.gain.forEach((k) => covered.add(k));
      tests.push(best);
    }
    return { tests, covered: [...covered] };
  }
  function trace(text) {
    const rows = JSON.parse(text);
    if (!Array.isArray(rows) || !rows.length || rows.length > 512)
      throw Error("Supply 1–512 JSON retirement records.");
    for (const r of rows) {
      for (const k of ["pc", "rd", "value", "next", "address", "store"]) {
        if (["address", "store"].includes(k) && r?.[k] === undefined) continue;
        if (
          !Number.isInteger(r?.[k]) ||
          r[k] < 0 ||
          r[k] > (k === "rd" ? 31 : 4294967295)
        )
          throw Error("Invalid unsigned retirement field " + k);
      }
    }
    return rows;
  }
  function rtl(source) {
    const { listing, rom } = S.assemble(source);
    const expected = reference(listing.map(decode));
    const tb = `module tb;
 reg clk=0,reset=1;
 reg [31:0] imem[0:127],mem[0:255];
 wire [31:0] pc,addr,data;
 wire rd,wr,halt,trap;
 wire [31:0] inst=imem[pc[8:2]];
 silicon_cpu dut(clk,reset,inst,mem[addr[9:2]],1'b0,1'b0,pc,addr,data,rd,wr,halt,trap);
 integer i;
 initial begin
 $readmemh("rom.hex",imem);
 for(i=0;i<256;i=i+1)mem[i]=0;
 #1;clk=1;#1;clk=0;reset=0;
 for(i=0;i<512&&!halt;i=i+1)begin
 #1;
 $display("RET %08h %0d %08h %08h %08h %08h %b %b",pc,dut.writeback ? dut.dest : 0,(dut.writeback && dut.dest!=0) ? dut.value : 0,dut.nextpc,(rd||wr) ? addr : 0,wr ? data : 0,rd,wr);
 if(wr)mem[addr[9:2]]<=data;
 clk=1;#1;clk=0;
 end
 if(trap||!halt)$fatal(1,"Trap or timeout");
 $display("COMPLETE %0d",i);$finish;
 end
endmodule`;
    return {
      files: { "cpu.v": S.cpuRTL(0), "tb.sv": tb, "rom.hex": rom },
      expected,
    };
  }
  function readRTL(raw, expected) {
    if (
      raw.compile.exitCode ||
      !raw.sim ||
      raw.sim.exitCode ||
      raw.sim.timedOut
    )
      throw Error(
        (raw.compile.stderr + String(raw.sim?.stdout || "")).slice(-300),
      );
    const rows = [];
    for (const l of raw.sim.stdout
      .split("\n")
      .filter((l) => l.startsWith("RET "))) {
      if (
        !/^RET [0-9a-f]{8} \d+ [0-9a-f]{8} [0-9a-f]{8} [0-9a-f]{8} [0-9a-f]{8} [01] [01]$/i.test(
          l,
        )
      )
        throw Error("Malformed or unknown retirement " + l);
      const [, pc, rd, value, next, address, store, load, write] = l.split(" ");
      rows.push({
        pc: parseInt(pc, 16),
        rd: +rd,
        value: parseInt(value, 16),
        next: parseInt(next, 16),
        address: +load || +write ? parseInt(address, 16) : undefined,
        store: +write ? parseInt(store, 16) : undefined,
      });
    }
    if (
      !rows.length ||
      !raw.sim.stdout.split("\n").includes("COMPLETE " + rows.length)
    )
      throw Error("Incomplete CPU trace");
    return { rows, mismatch: compare(expected, rows) };
  }
  return { rtl, readRTL, run, compare, trace, expand, bins, demo, hex };
})();
if (typeof module !== "undefined") module.exports = Pipeline;

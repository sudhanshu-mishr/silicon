const Temporal = (() => {
  const node = typeof module !== "undefined",
    R = node ? require("./rtl-core") : RTL,
    I = node ? require("./inspect") : Inspect,
    L = node ? require("./repair-loop") : RepairLoop,
    E = node ? require("./equivalence") : Equivalence,
    B = node ? require("./benchmark") : Benchmark;
  function strip(s) {
    return s.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"/g, (x) =>
      x.replace(/[^\n]/g, " "),
    );
  }
  function transitions(src) {
    const edges = [];
    for (const [file, raw] of Object.entries(src)) {
      const code = strip(raw);
      for (const match of code.matchAll(
        /\bcase\s*\(\s*(\w+)\s*\)([\s\S]*?)\bendcase/g,
      )) {
        const [, state, body] = match,
          labels = [...body.matchAll(/(?:^|\n)\s*(\w+|\d+'[bdh]\w+)\s*:/g)];
        for (const [i, label] of labels.entries()) {
          const block = body.slice(label.index, labels[i + 1]?.index);
          for (const m of block.matchAll(
            /\b(\w+)\s*(?:<=|=(?!=))\s*(\w+|\d+'[bdh]\w+)\s*;/g,
          )) {
            if (
              m[1] !== state &&
              m[1].replace(/_next$/, "") !== state.replace(/_reg$/, "")
            )
              continue;
            const guards = [
              ...block.slice(0, m.index).matchAll(/\bif\s*\(([^()\n]*)\)/g),
            ];
            const offset =
              match.index + match[0].indexOf(body) + label.index + m.index;
            edges.push({
              file,
              state,
              from: label[1],
              to: m[2],
              guard: guards.at(-1)?.[1] || "",
              line: code.slice(0, offset).split("\n").length,
            });
            if (edges.length >= 64) return edges;
          }
        }
      }
    }
    return edges;
  }
  // Structural hypotheses use only the failing design and historical token contexts.
  function propose(src, top, rows) {
    const structural = [],
      learned = [];
    for (const [file, raw] of Object.entries(src)) {
      if (!/\.s?v$/.test(file)) continue;
      const s = strip(raw);
      function add(index, rhs, to, rule, origin) {
        if (!rhs || rhs === to || raw.slice(index, index + rhs.length) !== rhs)
          return;
        const items = origin ? learned : structural;
        if (items.length >= 64) return;
        const line = s.slice(0, index).split("\n").length;
        const module =
          [...s.slice(0, index).matchAll(/\bmodule\s+(\w+)/g)].at(-1)?.[1] ||
          top;
        items.push({
          n: { file, module, line, rhsStart: index, rhs, lhs: "" },
          o: { to, rule, origin },
        });
      }
      // A bit-mask comparison must compare selected bits, not mask a one-bit equality result.
      for (const m of s.matchAll(/\b(\w+)\s*&\s*(\w+)\s*==\s*(\w+)\b/g)) {
        const [, mask, a, b] = m;
        add(
          m.index,
          m[0],
          "!((" + a + " ^ " + b + ") & " + mask + ")",
          "compare masked operands",
        );
      }
      // Couple outgoing sideband enables to the corresponding incoming capability.
      for (const m of s.matchAll(
        /\b([A-Z]\w*_ENABLE)\s*\?\s*([a-z])_\w+\s*:/g,
      )) {
        const peer = m[2].toUpperCase() + m[1].slice(1);
        if (peer !== m[1] && new RegExp("\\b" + peer + "\\b").test(s))
          add(
            m.index,
            m[1],
            "(" + peer + " && " + m[1] + ")",
            "qualify sideband propagation",
          );
      }
      // Retain state during valid/ready stalls. Restrict the guard to a nested idle branch.
      for (const m of s.matchAll(
        /\bif\s*\(\s*(\w*valid)\s*&&\s*(\w*ready)\s*\)\s*begin([\s\S]{0,550}?)end\s+else\s+begin\s+if\s*\((!\w+)\)/g,
      )) {
        add(
          m.index + m[0].lastIndexOf(m[4]),
          m[4],
          "!" + m[1] + " && " + m[4],
          "hold state while stalled",
        );
      }
      // A self-fed accumulator may need a fresh value at the next transaction.
      for (const m of s.matchAll(/\b(\w+)_next\s*=\s*(\w+)_reg\s*;/g)) {
        if (m[1] !== m[2]) continue;
        const base = m[1],
          reg = base + "_reg",
          valid = base + "_valid_reg";
        if (
          new RegExp("\\b" + valid + "\\b").test(s) &&
          new RegExp(
            "\\b" + base + "_next\\s*=\\s*" + base + "_next\\s*\\+",
          ).test(s)
        )
          add(
            m.index + m[0].indexOf(reg),
            reg,
            valid + " ? 0 : " + reg,
            "clear accumulator after completion",
          );
      }
      // Apply token substitutions only in expressions and guards, with provenance.
      for (const m of s.matchAll(
        /\bif\s*\(([^;\n]{1,220})\)|\b\w+\s*(?:<=|=(?!=))\s*([^;\n]{1,220});/g,
      )) {
        if (learned.length >= 32) break;
        const expr = m[1] || m[2];
        const start = m[0].indexOf(expr),
          end = start + expr.length;
        for (const q of I.proposals(m[0], rows)
          .filter((q) => q.index >= start && q.index + q.from.length <= end)
          .slice(0, 2)) {
          q.index -= start;
          if (q.context < 3) continue;
          const to =
            expr.slice(0, q.index) + q.to + expr.slice(q.index + q.from.length);
          add(
            m.index + m[0].indexOf(expr),
            expr,
            to,
            "historical token change",
            {
              repo: q.repo,
              sha: q.sha,
              context: q.context,
              support: q.support,
            },
          );
        }
      }
    }
    return [
      ...structural,
      ...learned.sort((a, b) => b.o.origin.context - a.o.origin.context),
    ].slice(0, 14);
  }
  async function localize(iv, files, first, ranked, checks) {
    const related = checks.filter((c) => c.top === first.top);
    const pos = related.findIndex((c) => !c.ok);
    const window = related.slice(Math.max(0, pos - 3), pos + 2);
    const report = {
      window,
      drivers: [],
      branches: [],
      edges: transitions(L.design(files).src),
    };
    try {
      const raw = await iv.run(R.options(files, first.top, true));
      const bytes = Object.entries(raw.files || {}).find(([k]) =>
        /\.vcd$/i.test(k),
      )?.[1];
      const trace = bytes && R.parseVCD(bytes);
      if (!trace) return report;
      const time = Number(first.time);
      if (!time || time > trace.time) return report;
      const at = new Map();
      for (const sig of trace.signals) {
        const event = sig.events.findLast((e) => e[0] <= time);
        if (!event) continue;
        const id = sig.name.split(".").at(-1);
        if (!at.has(id) || at.get(id).tick < event[0])
          at.set(id, { name: sig.name, tick: event[0], value: event[1] });
      }
      const regs = ranked.filter((n) => n.clocked && at.has(n.lhs));
      const seen = new Set();
      for (const n of regs.sort(
        (a, b) =>
          Number(!!b.output) - Number(!!a.output) ||
          at.get(b.lhs).tick - at.get(a.lhs).tick,
      )) {
        if (seen.has(n.lhs)) continue;
        seen.add(n.lhs);
        report.drivers.push({
          ...at.get(n.lhs),
          line: n.line,
          file: n.file,
          path: n.path,
        });
        if (report.drivers.length >= 8) break;
      }
      report.unit = trace.unit;
    } catch {
      report.unavailable = true;
    }
    return report;
  }
  function witness(verdict, top, index) {
    const name = "tb_witness_" + index;
    const source = E.replay(verdict, top).replace(
      "module tb;",
      "module " + name + ";",
    );
    const count = (source.match(/\$display\("CHECK /g) || []).length;
    if (!count) throw Error("Empty counterexample");
    return {
      name,
      source: source.replace(
        "$finish;",
        '$display("COMPLETE ' + count + '");\n$finish;',
      ),
    };
  }
  function challenge() {
    return {
      top: "logic_pair",
      auto: true,
      gold: {
        "gold.v":
          "module logic_pair(input a,b,output y); assign y=a & b; endmodule",
      },
      files: {
        "pair.v":
          "module logic_pair(input a,b,output y);\n assign y=a ^ b;\nendmodule",
        "tb.sv": `module tb;
 reg a,b; wire y;
 logic_pair dut(a,b,y);
 initial begin
 a=1; b=1; #1;
 $display("CHECK 1 %0t y 1 %0d",$time,y);
 $display("COMPLETE 1");
 $finish;
 end
endmodule`,
      },
    };
  }
  function fsm() {
    return {
      top: "controller",
      auto: true,
      settings: { steps: 8, reset: "rst", low: false },
      gold: {
        "gold.v": `module controller(input clk,rst,start,output reg done);
always @(posedge clk) if(rst) done<=0; else done<=start && !done;
endmodule`,
      },
      files: {
        "controller.v": `module controller(input clk,rst,start,output done);
localparam IDLE=0, BUSY=1;
reg state;
always @(posedge clk) begin
 if(rst) state<=IDLE;
 else case(state)
 IDLE: if(start) state<=BUSY;
 BUSY: state<=IDLE;
 endcase
end
assign done = ~state;
endmodule`,
        "tb.sv": `\`timescale 1ns/1ps
module tb;
reg clk=0,rst=1,start=0; wire done;
controller dut(clk,rst,start,done);
initial begin
 #1;clk=1;#1;clk=0;rst=0;start=1;
 #1;clk=1;#1;clk=0;
 $display("CHECK 1 %0t done 1 %0d",$time,done);
 #1;clk=1;#1;clk=0;
 $display("CHECK 2 %0t done 0 %0d",$time,done);
 $display("COMPLETE 2");$finish;
end
endmodule`,
      },
    };
  }

  // This independent probe covers all four enable combinations at the bypass width.
  function bypass(files) {
    let ports = [],
      body = [];
    for (let i = 0; i < 4; i++) {
      ports.push(
        "output [7:0] d" +
          i +
          ", output k" +
          i +
          ",v" +
          i +
          ",r" +
          i +
          ",l" +
          i,
      );
      body.push(
        "axis_adapter #(.S_KEEP_ENABLE(" +
          (i >> 1) +
          "),.M_KEEP_ENABLE(" +
          (i & 1) +
          ")) dut" +
          i +
          "(clk,rst,data,keep,valid,r" +
          i +
          ",last,8'd0,8'd0,1'b0,d" +
          i +
          ",k" +
          i +
          ",v" +
          i +
          ",ready,l" +
          i +
          ",,,);",
      );
    }
    return {
      top: "adapter_check",
      files: {
        ...files,
        "adapter_check.v":
          "module adapter_check(input clk,rst, input [7:0] data,input keep,valid,ready,last," +
          ports.join(",") +
          ");\n" +
          body.join("\n") +
          "\nendmodule",
      },
    };
  }
  async function audit(run, job, fixed) {
    const ref = await E.elaborate(run, bypass(job.gold)),
      dut = await E.elaborate(run, bypass(L.design(fixed).src));
    return E.compare(run, ref, dut, { steps: 8, reset: "rst", low: false });
  }
  // Additional deterministic vectors change a parameter or stall duration as well as stimulus.
  function stress(key, seed) {
    let tb = B.bench(key, seed).tb;
    if (key === "mask") {
      tb = tb
        .replaceAll("2'b01", "2'b10")
        .replace(
          /userbits=(\d);tick; verify\((\d+), disposition, 32'h[56]\);/g,
          (_, u, i) =>
            "userbits=" +
            u +
            ";tick; verify(" +
            i +
            ", disposition, 32'h" +
            (+u & 2 ? 6 : 5) +
            ");",
        );
    } else if (key === "keep") {
      tb = tb
        .replace("S_KEEP_ENABLE(0)", "S_KEEP_ENABLE(1)")
        .replace(
          /keep=(\d);last=(\d);#1; verify\((\d+), transfer, 32'h(\w+)\);/g,
          (_, k, l, i, x) => {
            const y = parseInt(x, 16);
            return (
              "keep=" +
              k +
              ";last=" +
              l +
              ";#1; verify(" +
              i +
              ", transfer, 32'h" +
              (y & 1024 && k === "0" ? y & ~256 : y).toString(16) +
              ");"
            );
          },
        );
    } else if (key === "pause")
      tb = tb.replace(/req=1;repeat\(\d+\)/g, "req=1;repeat(19)");
    return tb;
  }
  async function solve(
    iv,
    model,
    job,
    emit = () => {},
    memory = [],
    history = [],
    yosys,
  ) {
    if (job.probe) return L.run(iv, model, job, emit, memory);
    const { files, top } = job,
      { src } = L.design(files);
    const rows = history.filter((r) => r[0] !== job.history?.project);
    const plans = propose(src, top, rows);
    const extra = {},
      proofs = [],
      additional = {};
    if (job.history) {
      for (const seed of [7103, 9137]) {
        const name = "tb_extra_" + seed;
        extra[name + ".sv"] = (
          seed === 9137 ? stress(job.key, seed) : B.bench(job.key, seed).tb
        ).replace("module tb;", "module " + name + ";");
      }
    }
    let extraSignature;
    const hooks = {
      plans,
      async analyze(first, ranked, checks) {
        emit("Tracing the first divergent check…");
        const t = await localize(iv, files, first, ranked, checks);
        t.branches = plans.map((p) => ({
          line: p.n.line,
          file: p.n.file,
          rule: p.o.rule,
          origin: p.o.origin,
        }));
        t.learned = rows.length;
        return t;
      },
      async accept(fixed) {
        if (Object.keys(extra).length) {
          const augmented = { ...fixed, ...extra },
            tops = Object.keys(extra).map((f) => f.slice(0, -3));
          extraSignature ??= (await L.benches(iv, { ...files, ...extra }, tops))
            .signature;
          const check = await L.benches(iv, augmented, tops);
          if (!check.passed || check.signature !== extraSignature)
            return "Extra bench failed";
        }
        if (!job.auto) return;
        if (!yosys || !job.gold) throw Error("Missing proof reference");
        if (proofs.length >= 6) return "Proof budget reached";
        emit("Checking the candidate with Yosys SAT…");
        const settings = job.settings || { steps: 8, reset: "rst", low: false };
        const v = await E.analyze(yosys, {
          reference: { files: job.gold, top },
          candidate: { files: L.design(fixed).src, top },
          settings,
        });
        proofs.push(v);
        if (v.proved) return;
        const { name, source } = witness(v, top, proofs.length);
        if (
          Object.hasOwn(files, name + ".sv") ||
          R.modules(files).some((m) => m.name === name)
        )
          throw Error("Witness name conflict");
        const test = { [name + ".sv"]: source },
          ref = await L.benches(iv, { ...job.gold, ...test }, [name]),
          trial = await L.benches(iv, { ...fixed, ...test }, [name]);
        if (!ref.passed || ref.signature !== trial.signature || trial.passed)
          throw Error("Counterexample did not reproduce");
        Object.assign(extra, test);
        Object.assign(additional, test);
        // The reference trace was confirmed above. Future repairs must replay the witness.
        extraSignature = undefined;
        return "SAT counterexample · added " + name;
      },
    };
    let blind = await L.run(iv, model, { files, top }, emit, memory, hooks);
    if (blind.passed && job.auto) {
      const rejection = await hooks.accept(files);
      if (rejection) {
        if (!Object.keys(extra).length) throw Error(rejection);
        blind = await L.run(
          iv,
          model,
          { files: { ...files, ...extra }, top },
          emit,
          memory,
          hooks,
        );
        if (blind.passed)
          throw Error("Original counterexample was not reproduced.");
      }
    }
    return { ...blind, extra, proofs, added: Object.keys(additional).length };
  }
  function transfer() {
    return {
      top: "bus",
      auto: true,
      gold: {
        "gold.v":
          "module bus(input [3:0] a,b,output [3:0] y);assign y=a & b;endmodule",
      },
      files: {
        "bus.v":
          "module bus(input [3:0] a,b,output [3:0] y);\nassign y=a && b;\nendmodule",
        "tb.sv": `module tb;
reg [3:0] a,b;wire [3:0] y;
bus dut(a,b,y);
initial begin
a=12;b=10;#1;
$display("CHECK 0 %0t y 8 %h",$time,y);
$display("COMPLETE 1");$finish;
end
endmodule`,
      },
    };
  }
  return {
    transfer,
    audit,
    stress,
    solve,
    challenge,
    fsm,
    localize,
    transitions,
    propose,
    witness,
  };
})();
if (typeof module !== "undefined") module.exports = Temporal;

const RepairLoop = (() => {
  const node = typeof module !== "undefined",
    D = node ? require("./diagnosis") : Diagnosis,
    R = node ? require("./rtl-core") : RTL,
    B = node ? require("./benchmark") : Benchmark;
  function demo() {
    const files = {
      "add.v": `module arithmetic(input [7:0] a,b, output [7:0] sum);
 assign sum = a - b;
endmodule
`,
      "mix.v": `module mixer(input [7:0] w,output [7:0] z);
 assign z = w ^ 8'h5a;
endmodule
`,
      "design.v": `module datapath(input [7:0] a,b,output [7:0] y);
 wire [7:0] mid;
 arithmetic u1(.a(a),.b(b),.sum(mid));
 mixer u2(.w(mid),.z(y));
endmodule
`,
    };
    for (const [name, k] of [
      ["tb_smoke", 0],
      ["tb_wrap", 193],
    ])
      files[name + ".sv"] = `module ${name};
 reg [7:0] a,b,expected;
 wire [7:0] y;
 integer i;
 datapath dut(a,b,y);
 initial begin
 for(i=0;i<32;i=i+1) begin
 a=i*13+${k}; b=i*3; #1;
 expected=(a+b)^8'h5a;
 $display("CHECK %0d %0d y %02h %02h",i,$time,expected,y);
 end
 $display("COMPLETE 32");
 $finish;
 end
endmodule
`;
    return { files, top: "datapath" };
  }
  function design(files) {
    const tops = B.projectTops(files),
      mods = R.modules(files);
    const skip = new Set(
      mods.filter((m) => tops.includes(m.name)).map((m) => m.file),
    );
    if (mods.some((m) => skip.has(m.file) && !tops.includes(m.name)))
      throw Error("Keep testbenches and design modules in separate files.");
    return {
      tops,
      src: Object.fromEntries(
        Object.entries(files).filter(([k]) => !skip.has(k)),
      ),
    };
  }
  async function benches(iv, files, tops) {
    const checks = [];
    let passed = true;
    for (const top of tops) {
      const raw = await iv.run(R.options(files, top, false)),
        out = B.projectResult(raw);
      if (out.error)
        throw Error(top + " · " + out.error + " " + out.log.slice(-200));
      if (out.status !== "Passed") passed = false;
      checks.push(...R.analyze(raw).checks.map((c) => ({ ...c, top })));
    }
    return {
      passed,
      checks,
      signature: JSON.stringify(
        checks.map(({ top, cycle, time, signal, expected }) => [
          top,
          cycle,
          time,
          signal,
          expected,
        ]),
      ),
    };
  }
  async function run(iv, model, job, emit = () => {}, memory = []) {
    const { files, top, probe, reference, clean } = job;
    let src = files,
      baseline,
      tops,
      fresh,
      outputs,
      first,
      total,
      failed;
    emit("Reproducing the failure…");
    if (probe) {
      const got = await D.observe(iv, files, probe, top);
      outputs = D.different(reference, got);
      total = 384;
      failed = 0;
      for (let i = 0; i < got.length; i += 6) {
        const expected = reference.slice(i, i + 6),
          actual = got.slice(i, i + 6);
        if (expected !== actual) {
          failed++;
          first ??= {
            cycle: i / 6,
            signal: "packed outputs",
            expected,
            actual,
          };
        }
      }
    } else {
      ({ src, tops } = design(files));
      baseline = await benches(iv, files, tops);
      const bad = baseline.checks.filter((c) => !c.ok);
      if (!bad.length && !baseline.passed)
        throw Error(
          "Bench failed without a CHECK mismatch. Inspect the simulation log.",
        );
      first = bad[0];
      total = baseline.checks.length;
      failed = bad.length;
      outputs = [
        ...new Set(bad.map((c) => c.signal.split(".").at(-1).split("[")[0])),
      ];
    }
    if (!failed) return { passed: true, total };
    const nodes = D.graph(src, top, outputs),
      ranked = D.rank(model, nodes, memory);
    const lines = [],
      modules = [],
      seen = new Set();
    for (const n of ranked) {
      if (!modules.includes(n.module)) modules.push(n.module);
      const key = n.file + ":" + n.line;
      if (seen.has(key)) continue;
      seen.add(key);
      const { file, line, lhs, module, path, boost, rhs, output } = n;
      lines.push({ file, line, lhs, module, path, boost, rhs, output });
    }
    const result = {
      first,
      total,
      failed,
      outputs,
      tops,
      modules,
      lines: lines.slice(0, 20),
      trials: [],
      count: nodes.length,
    };
    const candidates = ranked.filter((n) => n.options.length).slice(0, 8);
    for (let i = 0; i < 10; i++)
      for (const n of candidates) {
        const option = n.options[i];
        if (!option) continue;
        if (result.trials.length >= 24) return result;
        const { file, line, lhs, rhs, module, v } = n,
          { to, rule } = option;
        const trial = { file, line, lhs, rhs, module, to, rule };
        result.trials.push(trial);
        emit(
          "Simulating edit " +
            result.trials.length +
            " · " +
            file +
            " L" +
            line,
        );
        const fixed = D.change(files, n, to);
        try {
          if (probe) {
            if ((await D.observe(iv, fixed, probe, top)) !== reference) {
              trial.status = "Trace mismatch";
              continue;
            }
            const seed = "95ed37b1";
            fresh ??= await D.observe(iv, clean, probe, top, seed);
            if ((await D.observe(iv, fixed, probe, top, seed)) !== fresh) {
              trial.status = "Second trace mismatch";
              continue;
            }
          } else {
            const check = await benches(iv, fixed, tops);
            if (check.signature !== baseline.signature) {
              trial.status = "Check sequence changed";
              continue;
            }
            if (!check.passed) {
              trial.status = "Bench failed";
              continue;
            }
          }
          trial.status = "Passed";
          return { ...result, fixed, edit: trial, memory: { v, rule } };
        } catch (e) {
          trial.status = "Rejected · " + e.message.slice(0, 160);
        }
      }
    return result;
  }
  return { run, demo, design };
})();
if (typeof module !== "undefined") module.exports = RepairLoop;

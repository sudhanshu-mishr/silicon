const RepairLoop = (() => {
  const W = typeof module !== "undefined" ? require("./wave-rank") : WaveRank;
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
  async function run(iv, model, job, emit = () => {}, memory = [], hooks = {}) {
    const { files, top, probe, reference, clean } = job;
    let src = files,
      wave,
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
      wave = W.features(W.packed(reference, got));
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
      const pairs = baseline.checks.map((c) =>
        [c.expected, c.actual].map((v) =>
          /^[0-9a-f]{1,8}$/i.test(v) ? parseInt(v, 16) : NaN,
        ),
      );
      if (pairs.every((a) => a.every(Number.isFinite)))
        wave = W.features(pairs);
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
    if (model.wave && wave) W.apply(model.wave, ranked, wave);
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
    if (hooks.analyze)
      result.temporal = await hooks.analyze(first, ranked, baseline.checks);
    const negatives = [],
      pool = [];
    result.wave = wave;
    result.negatives = negatives;
    async function attempt(parts) {
      const changes = parts.map(({ n, o }) => ({
        file: n.file,
        line: n.line,
        module: n.module,
        lhs: n.lhs,
        rhs: n.rhs,
        to: o.to,
        rule: o.rule,
        origin: o.origin,
      }));
      const trial = { ...changes[0], changes };
      result.trials.push(trial);
      emit(
        "Simulating edit " +
          result.trials.length +
          " · " +
          changes.map((c) => c.file + " L" + c.line).join(" + "),
      );
      let fixed = files;
      for (const { n, o } of parts
        .slice()
        .sort((a, b) => b.n.rhsStart - a.n.rhsStart))
        fixed = D.change(fixed, n, o.to);
      try {
        let remaining = 0;
        if (probe) {
          const got = await D.observe(iv, fixed, probe, top);
          remaining = W.packed(reference, got).filter(
            ([a, b]) => a !== b,
          ).length;
          if (!remaining) {
            const seed = "95ed37b1";
            fresh ??= await D.observe(iv, clean, probe, top, seed);
            if ((await D.observe(iv, fixed, probe, top, seed)) !== fresh) {
              trial.status = "Second trace mismatch";
              return;
            }
          }
        } else {
          const check = await benches(iv, fixed, tops);
          if (check.signature !== baseline.signature) {
            trial.status = "Check sequence changed";
            return;
          }
          remaining = check.checks.filter((c) => !c.ok).length;
          if (!remaining && !check.passed) {
            trial.status = "Bench failed";
            return;
          }
        }
        trial.remaining = remaining;
        if (remaining) {
          trial.status = remaining + " mismatches";
          if (parts.length === 1 && parts[0].n.v) {
            const { n, o } = parts[0];
            pool.push({ n, o, remaining });
            if (remaining > failed)
              negatives.push({
                v: n.v,
                rule: o.rule,
                negative: true,
              });
          }
          return;
        }
        if (hooks.accept) {
          const reject = await hooks.accept(fixed);
          if (reject) {
            trial.status = reject;
            return;
          }
        }
        trial.status = "Passed";
        // Compare only after accepting the simulation result. Never guide the search with the answer.
        if (probe)
          result.identical = Object.keys(clean).every(
            (k) => clean[k] === fixed[k],
          );
        const examples = parts
          .filter((p) => p.n.v)
          .map(({ n, o }) => ({ v: n.v, rule: o.rule }));
        return { ...result, fixed, edit: trial, examples, memory: examples[0] };
      } catch (e) {
        trial.status = "Rejected · " + e.message.slice(0, 160);
      }
    }
    for (const plan of hooks.plans || []) {
      const solved = await attempt([plan]);
      if (solved) return solved;
    }
    const candidates = ranked.filter((n) => n.options.length).slice(0, 8);
    for (let i = 0; i < 10 && result.trials.length < 24; i++)
      for (const n of candidates) {
        const o = n.options[i];
        if (!o || result.trials.length >= 24) continue;
        const solved = await attempt([{ n, o }]);
        if (solved) return solved;
      }
    // Keep the best partial edits and try distinct locations together.
    pool.sort((a, b) => a.remaining - b.remaining);
    const pairs = [];
    for (const [i, a] of pool.entries())
      for (const b of pool.slice(i + 1)) {
        if (a.n.file === b.n.file && a.n.line === b.n.line) continue;
        pairs.push([a, b]);
      }
    pairs.sort(
      ([a, b], [c, d]) => a.remaining + b.remaining - c.remaining - d.remaining,
    );
    for (const pair of pairs.slice(0, 12)) {
      const solved = await attempt(pair);
      if (solved) return solved;
    }
    return result;
  }
  function dual() {
    const job = demo();
    job.files["mix.v"] = job.files["mix.v"].replace("^", "|");
    return job;
  }
  function historical(db, key) {
    const d = db[key],
      top = d.main.replace(/\.v$/, ""),
      files = { ...d.files, [d.main]: d.before };
    for (const seed of [36, 417]) {
      const name = "tb_" + seed;
      files[name + ".sv"] = B.bench(key, seed).tb.replace(
        "module tb;",
        "module " + name + ";",
      );
    }
    return {
      files,
      top,
      key,
      history: {
        diff: d.diff,
        project: d.project,
        commit: d.commit,
        parent: d.parent,
        main: d.main,
      },
      gold: d.files,
    };
  }
  // Remove independent upstream hunks after blind search, never during ranking.
  async function investigate(iv, job, emit = () => {}) {
    const {
      key,
      history: { main, diff },
      gold,
      files,
    } = job;
    const tops = B.projectTops(files),
      baseline = await benches(iv, files, tops);
    const before = files[main].split("\n"),
      after = gold[main].split("\n");
    const ranges = Array.from(
      diff.matchAll(/^@@ -(\d+),(\d+) \+(\d+),(\d+) @@/gm),
      (m) => ({ line: +m[1], take: +m[2], start: +m[3], size: +m[4] }),
    );
    function patch(active) {
      const out = before.slice();
      for (const r of active.slice().reverse())
        out.splice(
          r.line - 1,
          r.take,
          ...after.slice(r.start - 1, r.start - 1 + r.size),
        );
      return out.join("\n");
    }
    if (!ranges.length || patch(ranges) !== gold[main])
      throw Error("Historical ranges do not reconstruct the pinned source.");
    async function replay(active) {
      try {
        const check = await benches(
          iv,
          { ...files, [main]: patch(active) },
          tops,
        );
        if (check.signature !== baseline.signature) return "Checks changed";
        if (check.passed) return "Passed";
        return check.checks.filter((c) => !c.ok).length + " mismatches";
      } catch {
        return "Incomplete or compile error";
      }
    }
    const status = await replay(ranges),
      trials = [];
    let kept = ranges;
    if (status === "Passed")
      for (const r of ranges) {
        emit("Replaying upstream fix without hunk at L" + r.line);
        const candidate = kept.filter((t) => t !== r),
          outcome = await replay(candidate);
        trials.push({ line: r.line, outcome });
        if (outcome === "Passed") kept = candidate;
      }
    return { status, trials, kept: kept.map((r) => r.line) };
  }
  return { benches, run, demo, design, dual, historical, investigate };
})();
if (typeof module !== "undefined") module.exports = RepairLoop;

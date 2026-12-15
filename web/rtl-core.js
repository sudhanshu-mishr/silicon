const RTL = (() => {
  const demo = {
    "adder.v": `// 4-bit adder · fix the carry bit and rerun
module adder(
  input [3:0] a, b,
  output [4:0] sum
);
  assign sum = (a + b) & 5'h0f;
endmodule
`,
    "tb.sv": `\`timescale 1ns/1ns
module tb;
  logic [3:0] a, b;
  wire [4:0] sum;
  integer expected;
  adder dut(.*);

  initial begin
    for (int i = 0; i < 16; i++) begin
      a = i;
      b = 3;
      expected = i + 3;
      #5;
      $display("CHECK %0d %0d sum %0d %0d",
               i, $time, expected, sum);
      #5;
    end
    $display("COMPLETE 16");
    $finish;
  end
endmodule
`,
  };
  function validate(files) {
    const names = Object.keys(files);
    if (
      names.length > 32 ||
      Object.values(files).reduce(
        (n, s) => n + new TextEncoder().encode(s).length,
        0,
      ) > 1048576
    )
      throw Error("Use up to 32 files totalling 1 MiB.");
    for (const n of names) {
      if (
        !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119}\.(?:v|sv|vh|svh|hex|mem|dat)$/.test(
          n,
        )
      )
        throw Error(
          "Unsupported filename: " +
            n +
            ". Use simple names with lowercase extensions.",
        );
      if (files[n].includes("\0")) throw Error("Use UTF-8 text files.");
    }
  }
  function modules(files) {
    const list = [];
    for (const [file, src] of Object.entries(files)) {
      if (!/\.s?v$/.test(file)) continue;
      const clean = src.replace(
        /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"/g,
        (s) => " ".repeat(s.length),
      );
      for (const m of clean.matchAll(
        /\bmodule\s+(?:(?:automatic|static)\s+)?([a-zA-Z_]\w*[$\w]*)/g,
      )) {
        const end = clean.indexOf("endmodule", m.index);
        const body = clean.slice(m.index, end < 0 ? undefined : end);
        list.push({
          name: m[1],
          file,
          end,
          dump: /\$dump(?:file|vars)\b/.test(body),
          score: /(^tb|_tb$|testbench|bench$)/i.test(m[1])
            ? 2
            : /\binitial\b/.test(body)
              ? 1
              : 0,
        });
      }
    }
    return list.sort((a, b) => b.score - a.score);
  }
  function options(input, top, trace) {
    validate(input);
    const files = { ...input },
      mods = modules(files);
    const sources = Object.keys(files).filter((n) => /\.s?v$/.test(n));
    if (!sources.length) throw Error("Add a .v or .sv source file first.");
    if (top && !/^[a-zA-Z_][$\w]*$/.test(top))
      throw Error("Enter a module name without a filename or extension.");
    const mod = mods.find((m) => m.name === top);
    if (trace && mod && mod.end >= 0 && !mods.some((m) => m.dump)) {
      const s = files[mod.file];
      files[mod.file] =
        s.slice(0, mod.end) +
        'initial begin $dumpfile("silicon.vcd"); $dumpvars(0, ' +
        top +
        "); end " +
        s.slice(mod.end);
    }
    return {
      files,
      sources,
      top: top || undefined,
      flags: ["-g2012", "-Wall"],
      timeoutMs: 8000,
    };
  }
  function analyze({ compile, sim }) {
    const log = [compile.stdout, compile.stderr, sim?.stdout, sim?.stderr]
      .filter(Boolean)
      .join("\n")
      .trim();
    const out = [sim?.stdout, sim?.stderr].filter(Boolean).join("\n");
    const checks = [];
    for (const m of out.matchAll(
      /^\s*CHECK\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s*$/gm,
    )) {
      const [, cycle, time, signal, expected, actual] = m;
      checks.push({
        cycle,
        time,
        signal,
        expected,
        actual,
        ok: expected === actual && !/[xz?]/i.test(actual),
      });
    }
    const bad = checks.filter((c) => !c.ok);
    const failed =
      sim?.exitCode ||
      /^\s*(?:ERROR|FATAL|FAIL(?:ED)?|ASSERTION FAILED)\b/im.test(out) ||
      bad.length;
    const status = compile.exitCode
      ? "Compile error"
      : !sim
        ? "Compiled"
        : sim.timedOut
          ? "Timed out"
          : failed
            ? "Failed"
            : checks.length
              ? "Passed"
              : /^\s*PASS\s*$/m.test(out)
                ? "Bench reported PASS"
                : "Ran · unchecked";
    return { log, checks, bad, status };
  }
  function parseVCD(bytes) {
    if (bytes.length > 6000000) return null;
    const s = new TextDecoder().decode(bytes),
      split = s.indexOf("$enddefinitions");
    if (split < 0) return null;
    const head = s.slice(0, split),
      scope = [],
      signals = [],
      ids = new Map();
    for (const m of head.matchAll(/\$(scope|upscope|var)\s+([\s\S]*?)\$end/g)) {
      const parts = m[2].trim().split(/\s+/);
      if (m[1] === "scope") scope.push(parts[1]);
      else if (m[1] === "upscope") scope.pop();
      else if (signals.length < 256 && !ids.has(parts[2])) {
        const sig = {
          name: [...scope, parts[3]].join("."),
          width: +parts[1],
          events: [],
        };
        ids.set(parts[2], sig);
        signals.push(sig);
      }
    }
    let time = 0,
      n = 0;
    for (const m of s
      .slice(split)
      .matchAll(/^(?:#(\d+)|([01xz])(\S+)|[br](\S+)\s+(\S+))/gim)) {
      if (m[1] != null) time = Number(m[1]);
      else if (ids.has(m[3] || m[5])) {
        if (++n > 200000) return null;
        ids.get(m[3] || m[5]).events.push([time, m[2] || m[4]]);
      }
    }
    return {
      signals,
      time,
      unit: head.match(/\$timescale\s*(\d+\s*\w+)/)?.[1] || "ticks",
    };
  }
  return { demo, validate, modules, options, analyze, parseVCD };
})();
if (typeof module !== "undefined") module.exports = RTL;

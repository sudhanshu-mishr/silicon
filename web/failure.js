const Failure = (() => {
  const R = typeof module === "undefined" ? RTL : require("./rtl-core");
  const kinds = ["Invert", "Toggle bit 0", "Shift left", "Force zero"];
  const N = 384;
  function trace(s) {
    if (!/^[0-9a-f]{2304}$/.test(s)) throw Error("Invalid 384-cycle trace");
    return s.match(/.{6}/g).map((x) => parseInt(x, 16));
  }
  function signals() {
    let x = 0x51c034ab;
    return Array.from({ length: N }, (_, i) => {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return { ui: x & 255, uio: (x >>> 8) & 255, reset: +(i % 96 === 95) };
    });
  }
  function bundle(p, probe, m = null) {
    const files = { ...p.files };
    if (m) {
      const lines = files[m.file].split("\n"),
        a = Array.from(lines[m.line - 1]);
      if (
        a.slice(m.column, m.column + Array.from(m.rhs).length).join("") !==
        m.rhs
      )
        throw Error("Source location drift");
      a.splice(m.column, Array.from(m.rhs).length, m.replacement);
      lines[m.line - 1] = a.join("");
      files[m.file] =
        "// Silicon AI synthetic fault. See accompanying change record.\n" +
        lines.join("\n");
    }
    files["probe.sv"] = "`define REPLAY\n" + probe.replace("TOP", p.macro);
    files["expected.hex"] =
      (m ? m.trace : p.reference).match(/.{6}/g).join("\n") + "\n";
    return files;
  }
  async function replay(iv, p, probe, m = null) {
    const files = bundle(p, probe, m),
      opt = R.options(files, "silicon_probe", false);
    const { compile, sim } = await iv.run(opt);
    const expected = trace(m ? m.trace : p.reference);
    if (
      compile.exitCode ||
      !sim ||
      sim.timedOut ||
      sim.exitCode ||
      !/^COMPLETE 384$/m.test(sim.stdout) ||
      /^(?:ERROR|FATAL):/m.test(sim.stdout)
    )
      throw Error((compile.stderr + " " + (sim?.stdout || "")).slice(-350));
    const vals = [...sim.stdout.matchAll(/^OBS (\d+) ([a-f0-9]{6})$/gm)];
    if (
      vals.length !== N ||
      vals.some((v, i) => +v[1] !== i || parseInt(v[2], 16) !== expected[i])
    )
      throw Error("Trace mismatch");
    return vals.length;
  }
  const u = signals();
  function fingerprint(p, m) {
    const a = trace(p.reference),
      b = trace(m.trace),
      xor = a.map((v, i) => v ^ b[i]);
    const bad = xor.flatMap((v, i) => (v ? [i] : []));
    if (bad.length !== m.count || !bad.length) throw Error("Bad label count");
    const hist = Array(24).fill(0);
    let mask = 0,
      runs = 0;
    for (const i of bad) {
      mask |= xor[i];
      if (!xor[i - 1]) runs++;
      for (let j = 0; j < 24; j++) hist[j] += (xor[i] >>> j) & 1;
    }
    return { a, b, xor, bad, mask, hist, runs };
  }
  function csv(projects) {
    const lines = [
      "project,split,mutation,operator,file,line,module,instances,cycle,ui_in,uio_in,reset,reference_hex,observed_hex,xor_hex",
    ];
    for (const p of projects)
      p.mutants.forEach((m, j) => {
        const f = fingerprint(p, m);
        const prefix = [
          p.macro,
          p.split,
          j,
          kinds[m.kind],
          m.file,
          m.line,
          m.module,
          m.instances,
        ].join(",");
        for (const i of f.bad)
          lines.push(
            [
              prefix,
              i,
              u[i].ui,
              u[i].uio,
              u[i].reset,
              ...[f.a[i], f.b[i], f.xor[i]].map((v) =>
                v.toString(16).padStart(6, "0"),
              ),
            ].join(","),
          );
      });
    return lines.join("\n") + "\n";
  }
  return { trace, bundle, replay, fingerprint, csv, u, kinds, N };
})();
if (typeof module !== "undefined") module.exports = Failure;

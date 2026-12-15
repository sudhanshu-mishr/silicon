const C = require("../web/clocked"),
  E = require("../web/experience"),
  fs = require("node:fs");
async function main() {
  const { Icarus } = await import("iverilog-wasm");
  const iv = await Icarus.load();
  try {
    const train = [],
      validation = [],
      test = [];
    for (const kind of C.kinds)
      for (const [i, size] of [2, 4, 8, 12, 16].entries()) {
        const spec = {
          kind,
          size,
          width: kind.startsWith("UART") ? 8 : [4, 8, 16, 8, 4][i],
        };
        const rows = C.vectors(spec, 319 + i * 17, 48),
          clean = C.generate(spec);
        const check = await E.simulate(iv, clean, rows);
        if (check.bad.length) throw Error(JSON.stringify([spec, check.bad[0]]));
        for (let label = 0; label < 4; label++) {
          const src = C.generate(spec, label);
          const bad = await E.simulate(iv, src, rows);
          if (!bad.bad.length) throw Error("Missing fault " + kind + label);
          src[C.files[label]] = clean[C.files[label]];
          const rerun = await E.simulate(
            iv,
            src,
            C.vectors(spec, 1729 + i * 31, 96),
          );
          if (rerun.bad.length) throw Error("Failed repair " + kind + label);
          (i < 3 ? train : i === 3 ? validation : test).push({
            z: E.encode(bad.checks),
            label,
          });
        }
      }
    const model = E.train(train);
    const hits = (rows) =>
      rows.filter((r) => E.rank(model, r.z)[0].id === r.label).length;
    const output = {
      model,
      validation,
      trained: train.length,
      tested: test.length,
      correct: hits(test),
    };
    console.log({
      train: train.length,
      validation: hits(validation),
      test: hits(test),
    });
    fs.writeFileSync("web/experience.json", JSON.stringify(output) + "\n");
  } finally {
    iv.terminate();
  }
}
main();

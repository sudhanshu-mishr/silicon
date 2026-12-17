const I = require("../web/pcb-intent"),
  fs = require("node:fs");
const tasks = {
  flow: "water filter|purifier|flow meter|water dispenser|water purifier|paani filter|jal filter|litres consumed|RO cartridge|filter replacement|pani usage|water usage",
  heat: "heat|temperature|thermal|overheating|thermostat|fridge temp|garam|cold storage temperature|high temp|overheat|temperature sensor|garmi",
  soil: "soil moisture|irrigation|plant watering|dry soil|garden moisture|soil dryness|mitti|plant moisture|moisture probe|dry planter|plant soil|potted plants",
  other:
    "robot car|phone|camera|motor|custom pcb|charger|power supply|inverter|audio amplifier|gps|sensor|server",
};
const goals = {
  Balanced: "normal|balanced|general|standard|regular|everyday",
  "Low cost": "cheap|budget|low cost|inexpensive|affordable|sasta",
  "Low power":
    "low power|battery|efficient|save energy|ultra low current|battery powered",
  "Small area": "tiny|compact|small|small area|mini|smallest",
  "Fast response": "fast|quick|low latency|rapid|instant|fastest",
};
const samples = [];
for (const [kind, desc] of Object.entries(tasks))
  for (const t of desc.split("|"))
    for (const [goal, opts] of Object.entries(goals))
      for (const g of opts.split("|"))
        for (const [i, frame] of [
          "make a $ alert pcb for ESP32",
          "Pico $ alarm chahiye",
          "build $ monitoring with LED",
          "Arduino Uno $ buzzer",
          "design a $ board",
        ].entries())
          samples.push([
            frame.replace("$", t) +
              " " +
              (goal === "Balanced" && i % 2 ? "" : g),
            kind,
            goal,
          ]);
let seed = 3901;
const rand = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296,
  init = (n) => Array.from({ length: n }, () => rand() * 0.2 - 0.1);
function train(labels, col) {
  const vocab = [...new Set(samples.flatMap((s) => I.terms(s[0])))].sort();
  const m = {
    labels,
    vocab,
    w: Array.from({ length: 16 }, () => init(vocab.length + 1)),
    v: labels.map(() => init(17)),
  };
  const rows = samples.map((s) => [s[0], labels.indexOf(s[col])]);
  for (let epoch = 0; epoch < 8; epoch++) {
    for (let i = rows.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [rows[i], rows[j]] = [rows[j], rows[i]];
    }
    for (const [s, y] of rows) {
      const { x, h, p } = I.infer(m, s),
        grad = p.map((v, j) => 0.04 * ((j === y ? 1 : 0) - v));
      h.forEach((v, j) => {
        const delta =
          grad.reduce((a, g, k) => a + g * m.v[k][j], 0) * (1 - v * v);
        for (const idx of [...x, vocab.length]) m.w[j][idx] += delta;
        grad.forEach((g, k) => (m.v[k][j] += g * v));
      });
      grad.forEach((g, k) => (m.v[k][16] += g));
    }
  }
  return m;
}
const model = {
  samples: samples.length,
  task: train(Object.keys(tasks), 1),
  goal: train(Object.keys(goals), 2),
};
fs.writeFileSync(
  __dirname + "/../web/pcb-weights.js",
  "const PCBWeights=" +
    JSON.stringify(model, (_, v) =>
      typeof v === "number" ? +v.toFixed(7) : v,
    ) +
    ';\nif(typeof module!=="undefined")module.exports=PCBWeights;\n',
);
console.log(model.samples);

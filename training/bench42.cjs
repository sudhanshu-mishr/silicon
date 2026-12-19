// Learn from real pin incidence and single-pin corruptions. Board families stay separate.
const fs = require("node:fs"),
  path = require("node:path"),
  R = require("../web/reference42");
const classes = ["GND", "power", "signal", "NC"];
function kind(net) {
  return net === "GND"
    ? "GND"
    : /^\+|^VBUS|^VDD/.test(net)
      ? "power"
      : /^unconnected-/.test(net)
        ? "NC"
        : "signal";
}
function features(id, net) {
  const ref = id.split(".")[0].replace(/\d+$/, "");
  return [ref, ref + "." + id.split(".")[1]].map(
    (group) => group + "|" + kind(net),
  );
}
function pairs(key) {
  const graph = R.source(key).graph,
    nets = Object.keys(graph),
    result = [];
  for (const [n, ids] of Object.entries(graph))
    for (const id of ids)
      for (const m of nets) if (n !== m) result.push({ id, good: n, bad: m });
  return result;
}
function train(rows) {
  const table = {};
  for (const { id, good, bad } of rows)
    for (const [i, net] of [good, bad].entries())
      for (const f of features(id, net)) {
        const counts = (table[f] ??= [1, 1]);
        counts[i]++;
      }
  return Object.fromEntries(
    Object.entries(table).map(([f, [a, b]]) => [
      f,
      Number(Math.log(a / b).toFixed(5)),
    ]),
  );
}
const trainRows = pairs("rp"),
  weights = train(trainRows),
  test = pairs("esp");
const score = (id, n) =>
  features(id, n).reduce((a, f) => a + (weights[f] ?? 0), 0);
let wins = 0,
  ties = 0;
const byClass = {};
for (const t of test) {
  const diff = score(t.id, t.good) - score(t.id, t.bad);
  const group = (byClass[kind(t.good)] ??= { examples: 0, wins: 0, ties: 0 });
  group.examples++;
  if (diff > 0) {
    wins++;
    group.wins++;
  }
  if (diff === 0) {
    ties++;
    group.ties++;
  }
}
const result = {
  training: "RP2040_minimal",
  heldOut: "C3_mini",
  trainPairs: trainRows.length,
  testPairs: test.length,
  wins,
  ties,
  losses: test.length - wins - ties,
  byClass,
};
console.log(result);
fs.writeFileSync(
  path.join(__dirname, "../web/benchmark42.js"),
  "const BoardRank42=" +
    JSON.stringify({ result, weights }) +
    ';\nif(typeof module!=="undefined")module.exports=BoardRank42;\n',
);

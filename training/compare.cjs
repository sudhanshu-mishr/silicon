// Compare the trained network with an explicit rule, then remove the rule's feature and retrain.
const G = require("../web/graph");
const { rows } = require("../web/graphs.json");
const reduced = rows.map((r) => ({
  ...r,
  x: r.x.map(([a, b, c]) => [a, b, c, 0]),
}));
const results = [];
for (const family of G.families) {
  const { test } = G.split(rows, family, 3);
  function run(data) {
    let cp;
    for (let i = 0; i < 3; i++) cp = G.train(data, family, cp);
    return cp.history.at(-1);
  }
  const full = run(rows);
  results.push({
    family,
    cases: test.length,
    mismatch: full.baseline,
    graph: full.accuracy,
    divergence:
      test.filter((r) => G.best(r.x.map((x) => x[3])) === r.label).length /
      test.length,
    withoutDivergence: run(reduced).accuracy,
  });
}
console.table(results);

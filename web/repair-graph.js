// One-hop mean aggregation on assignment dependencies. Shared by training and inference.
const RepairGraph = (() => {
  function graph(src) {
    const nodes = [],
      drivers = new Map();
    const clean = src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (s) =>
      s.replace(/[^\n]/g, " "),
    );
    clean.split("\n").forEach((s, i) => {
      const m =
        /^(\s*(?:(?:assign|wire|logic|reg)\s+(?:\[[^\]]+\]\s*)?)?([a-zA-Z_]\w*)\s*(<=|=(?!=))\s*)([^;]+);/.exec(
          s,
        );
      if (!m) return;
      const [, prefix, lhs, op, rhs] = m,
        refs = [...new Set(rhs.match(/\b[A-Za-z_]\w*/g) || [])];
      const n = {
        line: i + 1,
        lhs,
        rhs,
        start: prefix.length,
        refs,
        edges: new Set(),
        x: [
          1,
          +prefix.includes("assign"),
          +(op === "<="),
          +rhs.includes("?"),
          +rhs.includes("["),
          +/[!~]/.test(rhs),
          +rhs.includes("&"),
          +rhs.includes("|"),
          +rhs.includes("{"),
          +/[-+]/.test(rhs),
          +refs.includes(lhs),
          Math.min(1, refs.length / 5),
          Math.min(1, rhs.length / 80),
          +/(en|valid|ready|req)/i.test(lhs),
        ],
      };
      nodes.push(n);
      if (!drivers.has(lhs)) drivers.set(lhs, []);
      drivers.get(lhs).push(n);
    });
    for (const n of nodes)
      for (const r of n.refs)
        for (const a of drivers.get(r) || [])
          if (a !== n) {
            n.edges.add(a);
            a.edges.add(n);
          }
    for (const n of nodes) {
      const nei = [...n.edges];
      n.features = [
        ...n.x,
        ...n.x.map(
          (_, i) => nei.reduce((s, k) => s + k.x[i], 0) / (nei.length || 1),
        ),
      ];
    }
    return nodes;
  }
  function forward(model, x) {
    const h = model.w.map((row) =>
      Math.tanh(row.reduce((s, v, i) => s + v * x[i], 0)),
    );
    return {
      h,
      score: 1 / (1 + Math.exp(-h.reduce((s, v, i) => s + v * model.v[i], 0))),
    };
  }
  return { graph, forward };
})();
if (typeof module !== "undefined") module.exports = RepairGraph;

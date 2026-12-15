// Rank local operator neighborhoods against full-graph, unit-cost depth labels.
const Structure = (() => {
  const A = typeof module === "undefined" ? Attention : require("./attention");
  function encode(g) {
    if (g.nodes.length > 6000 || g.edges.length > 30000)
      throw Error("Graph exceeds the interactive ranking limit.");
    const nodes = g.nodes.map(({ type }, id) => ({
      type,
      id,
      ins: [],
      outs: [],
      width: 0,
      level: 0,
      cut: /ff|latch|mem|^input$|^output$|^inout$/i.test(type),
    }));
    for (const { from, to, bits } of g.edges) {
      const a = nodes[from],
        b = nodes[to];
      a.outs.push(b);
      b.ins.push(a);
      a.width = Math.max(a.width, bits);
    }
    const ops = nodes.filter((n) => !n.cut);
    if (!ops.length) throw Error("No combinational operators to rank.");
    const queue = [];
    ops.forEach((n, i) => {
      n.index = i;
      n.pending = n.ins.filter((p) => !p.cut).length;
      if (!n.pending) queue.push(n);
    });
    let depth = 0;
    for (const n of queue) {
      n.level = 1 + Math.max(0, ...n.ins.map((k) => k.level));
      depth = Math.max(depth, n.level);
      for (const k of n.outs) if (!k.cut && --k.pending === 0) queue.push(k);
    }
    if (queue.length !== ops.length)
      throw Error(
        "Feedback detected. Check combinational loops before ranking.",
      );
    const count = ops.filter((n) => n.level === depth).length;
    const size = (x) => Math.log2(1 + x) / 5;
    // Fixed-radius path counts as positional features. No global depth label is fed to attention.
    for (const a of nodes) a.paths = a.cut ? 0 : 1;
    for (let i = 1; i <= 8; i++) {
      const next = ops.map((a) => a.ins.reduce((sum, b) => sum + b.paths, 0));
      ops.forEach((a, j) => {
        a.paths = next[j];
        if (i === 2 || i === 4 || i === 8) a["walk" + i] = size(a.paths);
      });
    }
    const tokens = ops.map((n) => ({
      ids: [
        ...new Set([
          n.index,
          ...n.ins
            .concat(n.outs)
            .filter((k) => !k.cut)
            .map((k) => k.index),
        ]),
      ],
      x: [
        1,
        size(n.ins.length),
        size(n.outs.length),
        size(n.width),
        Number(n.ins.some((k) => k.cut)),
        Number(n.outs.some((k) => k.cut)),
        Number(/mux/.test(n.type)),
        n.walk2,
        n.walk4,
        n.walk8,
      ],
    }));
    return {
      tokens,
      depth,
      target: ops.map((n) => (n.level === depth ? 1 / count : 0)),
      levels: ops.map((n) => n.level),
      ids: ops.map((n) => n.id),
    };
  }
  function rank(g, model) {
    const r = encode(g),
      { p } = A.predict(model, r);
    return {
      depth: r.depth,
      deepest: r.ids[r.levels.indexOf(r.depth)],
      picks: r.ids
        .map((id, i) => ({ id, score: p[i], level: r.levels[i] }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 3),
    };
  }
  return { encode, rank };
})();
if (typeof module !== "undefined") module.exports = Structure;

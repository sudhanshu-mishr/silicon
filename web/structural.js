const Structural = (() => {
  const node = typeof module !== "undefined",
    G = node ? require("./repair-graph") : RepairGraph,
    L = node ? require("./repair-loop") : RepairLoop,
    T = node ? require("./temporal") : Temporal;
  function propose(src, signal, model) {
    const nodes = G.graph(src),
      lines = src.split("\n"),
      out = [];
    const pins = [
      ...new Set(
        Array.from(
          src.matchAll(/\binput\s+(?:(?:wire|logic|reg)\s+)?(\w+)\b/g),
          (m) => m[1],
        ),
      ),
    ]
      .filter((s) => !/^(clk|clock|reset|rst|wire|logic)$/.test(s))
      .slice(0, 32);
    const near = new Map(
      nodes.filter((n) => n.lhs === signal).map((n) => [n, 0]),
    );
    for (const [n, d] of near)
      if (d < 6) for (const b of n.edges) if (!near.has(b)) near.set(b, d + 1);
    const ranked = nodes
      .map((n) => ({
        n,
        score: G.forward(model, n.features).score,
        depth: near.get(n) ?? 8,
      }))
      .sort((a, b) => a.depth - b.depth || b.score - a.score);
    for (const { n, score, depth } of ranked.slice(0, 48)) {
      function add(kind, rhs, weight = 0, more = []) {
        const edits = [
          {
            line: n.line,
            before: lines[n.line - 1],
            after:
              lines[n.line - 1].slice(0, n.start) +
              rhs +
              lines[n.line - 1].slice(n.start + n.rhs.length),
          },
          ...more,
        ];
        out.push({
          kind,
          edits,
          score,
          priority: score + weight - depth * 0.55,
        });
      }
      const x = n.rhs.trim(),
        shift = /^\{(\w+)\[([\w]+)-2:0\],\s*(\w+)\}$/.exec(x);
      if (shift)
        add("Reverse shift", `{${shift[3]}, ${shift[1]}[${shift[2]}-1:1]}`, 6);
      const mask = /^([\w]+(?:\[\d+\])?)\s*&\s*(!?[\w]+)$/.exec(x);
      if (mask && /<=/.test(lines[n.line - 1]) && /^\w+$/.test(n.lhs)) {
        const decl = lines.findIndex((s) =>
            new RegExp("^\\s*reg\\s+" + n.lhs + "\\s*;").test(s),
          ),
          raw = n.lhs + "_unmasked";
        const group = nodes.filter((k) => k.lhs === n.lhs);
        if (
          decl >= 0 &&
          group[0] === n &&
          group.every((k) => k.rhs.trim() === x) &&
          !src.includes(raw)
        ) {
          const edits = group.map((k) => ({
            line: k.line,
            before: lines[k.line - 1],
            after: lines[k.line - 1]
              .replace(k.lhs, raw)
              .replace(k.rhs, mask[1]),
          }));
          edits.push({
            line: decl + 1,
            before: lines[decl],
            after: `reg ${raw};\nwire ${n.lhs} = ${raw} & ${mask[2]};`,
          });
          out.push({
            kind: "Move mask after register",
            edits,
            score,
            priority: 5 + score,
          });
        }
      }
      if (depth > 2 || x.length > 100) continue;
      for (const pin of pins) {
        if (pin === n.lhs || n.refs.includes(pin)) continue;
        const shared = nodes.some(
          (k) => k.lhs === n.lhs && k.refs.includes(pin),
        );
        for (const [op, key] of [
          ["&", "addand"],
          ["|", "addor"],
        ]) {
          const w =
            (shared ? 2 : 0) + Math.log1p(model.patterns[key] || 0) * 0.18;
          add(
            "Restore " + (op === "&" ? "AND" : "OR") + " guard",
            `(${x}) ${op} ${pin}`,
            w,
          );
          add("Invert guard", `(${x}) ${op} !${pin}`, w - 0.2);
        }
      }
      if (mask) add("Remove guard", mask[1], 0.1);
    }
    return {
      ranked: ranked.map(({ n, score, depth }) => ({
        line: n.line,
        net: n.lhs,
        score,
        depth,
      })),
      candidates: out.sort((a, b) => b.priority - a.priority).slice(0, 32),
    };
  }
  function patch(src, edits) {
    const lines = src.split("\n");
    for (const e of edits) {
      if (lines[e.line - 1] !== e.before) throw Error("Source changed");
      lines[e.line - 1] = e.after;
    }
    return lines.join("\n");
  }
  async function solve(iv, job, model, baseline, emit = () => {}) {
    const { file, small, full, top } = job,
      src = small[file];
    const check = async (files) => L.benches(iv, files, ["tb"]);
    const initial = await check(small),
      expanded = await check(full),
      first = initial.checks.find((c) => !c.ok);
    if (
      !first ||
      !expanded.checks.some((c) => !c.ok) ||
      expanded.checks.length <= initial.checks.length
    )
      throw Error(
        "Both benches must expose the failure. Expand the second set of CHECK records.",
      );
    const valid = (a, b) =>
      a.passed && a.signature === b.signature && a.checks.every((c) => c.ok);
    let previous = null,
      baselineError;
    if (baseline)
      try {
        const old = await T.solve(
          iv,
          baseline.model,
          { files: small, top },
          () => {},
          [],
          baseline.rows,
        );
        previous =
          !!old.fixed &&
          valid(
            await check({ ...old.fixed, "tb.sv": full["tb.sv"] }),
            expanded,
          );
      } catch (e) {
        baselineError = e.message;
      }
    const { ranked, candidates } = propose(src, first.signal, model);
    const r = {
      first,
      previous,
      baselineError,
      ranked: ranked.slice(0, 8),
      count: expanded.checks.length,
      attempts: 0,
      invalid: 0,
      rejected: [],
      winner: null,
    };
    for (const c of candidates) {
      emit("Testing edit " + ++r.attempts + " / " + candidates.length);
      const fixed = patch(src, c.edits);
      try {
        if (!valid(await check({ ...small, [file]: fixed }), initial)) continue;
        const result = await check({ ...full, [file]: fixed });
        if (valid(result, expanded)) {
          r.winner = c;
          break;
        }
        r.rejected.push({
          candidate: c,
          first: result.checks.find((x) => !x.ok),
        });
      } catch {
        r.invalid++;
      }
    }
    return r;
  }
  return { solve, patch, propose };
})();
if (typeof module !== "undefined") module.exports = Structural;

const PCBIntent = (() => {
  const terms = (s) => [...new Set(s.toLowerCase().match(/[a-z]+/g) || [])];
  function infer(m, s) {
    const x = terms(s)
      .map((t) => m.vocab.indexOf(t))
      .filter((i) => i >= 0);
    const h = m.w.map((r) => Math.tanh(x.reduce((a, i) => a + r[i], r.at(-1))));
    const exp = m.v.map((r) =>
      Math.exp(h.reduce((a, k, i) => a + k * r[i], r.at(-1))),
    );
    const p = exp.map((a) => a / exp.reduce((b, c) => b + c, 0)),
      k = p.indexOf(Math.max(...p));
    return { x, h, p, label: m.labels[k], score: p[k] };
  }
  return { terms, infer };
})();
if (typeof module !== "undefined") module.exports = PCBIntent;

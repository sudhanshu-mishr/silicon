// Waveform features are computed before any candidate is simulated.
const WaveRank = (() => {
  function packed(a, b) {
    return a
      .match(/.{6}/g)
      .map((v, i) => [
        parseInt(v, 16),
        parseInt(b.slice(i * 6, i * 6 + 6), 16),
      ]);
  }
  function features(pairs) {
    let last = 0,
      bad = 0,
      toggles = 0,
      ones = 0,
      rises = 0,
      single = 0,
      runs = 0,
      first = 1;
    const windows = Array(8).fill(0);
    for (const [i, [expected, actual]] of pairs.entries()) {
      let mask = (expected ^ actual) >>> 0;
      if (mask) {
        if (!bad) first = i / pairs.length;
        bad++;
        if (!last) runs++;
        if (!(mask & (mask - 1))) single++;
        windows[Math.floor((i * 8) / pairs.length)]++;
        for (let x = mask; x; x &= x - 1) {
          ones++;
          if (actual & (x & -x)) rises++;
        }
      }
      if (mask !== last) toggles++;
      last = mask;
    }
    return [
      bad / pairs.length,
      toggles / pairs.length,
      runs / (bad || 1),
      single / (bad || 1),
      rises / (ones || 1),
      Math.min(1, ones / (bad * 8 || 1)),
      first,
      ...windows.map(
        (v, i) =>
          v /
          Math.max(
            1,
            Math.ceil(((i + 1) * pairs.length) / 8) -
              Math.ceil((i * pairs.length) / 8),
          ),
      ),
    ];
  }
  function input(n, w) {
    const s = n.rhs;
    return [
      1,
      ...[
        "+",
        "-",
        "&",
        "|",
        "^",
        "==",
        "!=",
        ">",
        "<",
        "<<",
        ">>",
        "&&",
        "||",
      ].map((o) => +s.includes(o)),
      ...n.attr,
      ...w,
    ];
  }
  function forward(m, x) {
    const h = m.W.map((row) =>
      Math.tanh(row.reduce((a, b, j) => a + b * x[j], 0)),
    );
    return { h, y: h.reduce((a, b, j) => a + b * m.v[j], 0) };
  }
  function apply(m, ranked, w) {
    for (const n of ranked) {
      const delta = forward(m, input(n, w)).y;
      n.score += delta;
    }
    return ranked.sort((a, b) => b.score - a.score || a.id - b.id);
  }
  return { packed, features, input, forward, apply };
})();
if (typeof module !== "undefined") module.exports = WaveRank;

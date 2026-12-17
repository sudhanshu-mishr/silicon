const PCBRoute = (() => {
  const weights =
    typeof module === "undefined" ? PlacementWeights : require("./placement");
  function prior(kind, x, y) {
    const a = Math.min(x, 1 - x) * 2,
      b = Math.min(y, 1 - y) * 2;
    const inputs = [
      ...Array.from("RCJ", (s) => +(s === kind)),
      a,
      b,
      Math.min(a, b),
      1,
    ];
    const z = weights.v.reduce(
      (s, v, i) =>
        s +
        v * Math.tanh(inputs.reduce((t, u, j) => t + u * weights.w[j][i], 0)),
      0,
    );
    return 1 / (1 + Math.exp(-z));
  }
  const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  function place(parts, W, H) {
    let seed = 400;
    const rand = () =>
      (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
    const winners = [];
    for (let sample = 0; sample < 110; sample++) {
      const fs = [];
      for (const p of parts) {
        const kind = p.ref[0],
          pitch = { R: 12, C: 5, J: 2.54 }[kind],
          radius = { J: 2, R: 2.3, C: 3 }[kind];
        let best;
        for (let j = 0; j < 40; j++) {
          const x =
              kind === "J"
                ? p.ref === "J1"
                  ? 4
                  : W - 4
                : 8 + Math.floor(rand() * (W - 15)),
            y = 5 + Math.floor(rand() * (H - 9 - pitch));
          if (
            fs.some(
              (f) =>
                Math.abs(f.x - x) < radius + f.radius + 1 &&
                y < f.y + f.pitch + 6 &&
                f.y < y + pitch + 6,
            )
          )
            continue;
          const value = prior(kind, x / W, y / H);
          const cost =
            rand() * 2 -
            3 * value +
            fs.reduce(
              (s, f) =>
                s +
                (f.nets.some((n) => p.nets.includes(n))
                  ? dist(f, { x, y }) * 0.035
                  : 0),
              0,
            );
          if (!best || cost < best.cost)
            best = { ...p, x, y, pitch, radius, cost, prior: value };
        }
        if (!best) break;
        fs.push(best);
      }
      if (fs.length === parts.length)
        winners.push({ fs, score: fs.reduce((s, p) => s + p.cost, 0) });
    }
    return winners.sort((a, b) => a.score - b.score);
  }
  function pads(fs) {
    return fs.flatMap((f) =>
      f.nets.map((net, i) => ({
        x: f.x,
        y: f.y + f.pitch * i,
        net,
        ref: f.ref,
        pad: i + 1,
        drill: f.ref[0] === "J" ? 1.02 : 0.9,
      })),
    );
  }
  function route(fs, W, H, layers, alt) {
    const pins = pads(fs),
      nets = [...new Set(pins.map((p) => p.net))],
      tracks = [];
    const w = 2 * W + 1,
      h = 2 * H + 1,
      N = w * h,
      idx = (p) => Math.round(p.x * 2) + Math.round(p.y * 2) * w;
    const grid = Array.from({ length: layers }, () => new Int16Array(N)),
      occupied = new Int16Array(N);
    function block(arr, n, r, v) {
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++)
          if (dx * dx + dy * dy <= r * r) {
            const i = n + dy * w + dx;
            arr[i] = arr[i] && arr[i] !== v ? -1 : v;
          }
    }
    for (const p of pins) block(occupied, idx(p), 3, nets.indexOf(p.net) + 1);
    for (const net of alt ? nets.slice().reverse() : nets) {
      const v = nets.indexOf(net) + 1,
        ends = pins.filter((p) => p.net === net),
        tree = [ends.shift()];
      while (ends.length) {
        let pair;
        for (const a of tree)
          for (const b of ends)
            if (!pair || dist(a, b) < pair.length)
              pair = { a, b, length: dist(a, b) };
        const { a, b } = pair,
          start = idx(a),
          goal = idx(b);
        let best;
        for (let layer = 0; layer < layers; layer++) {
          const seen = new Int32Array(N),
            queue = new Int32Array(N),
            mask = grid[layer];
          queue[0] = start;
          seen[start] = -1;
          let tail = 1;
          for (let i = 0; i < tail && !seen[goal]; i++) {
            const q = queue[i],
              ds = layer % 2 ? [1, -1, w, -w] : [w, -w, 1, -1];
            for (const d of ds) {
              const k = q + d;
              if (
                seen[k] ||
                k % w < 3 ||
                k % w >= w - 3 ||
                k < 3 * w ||
                k >= (h - 3) * w ||
                (occupied[k] && occupied[k] !== v) ||
                (mask[k] && mask[k] !== v)
              )
                continue;
              seen[k] = q;
              queue[tail++] = k;
            }
          }
          if (!seen[goal]) continue;
          const path = [];
          for (let k = goal; k !== -1; k = seen[k]) path.push(k);
          const cost =
            path.length + tracks.filter((t) => t.layer === layer).length * 0.15;
          if (!best || cost < best.cost) best = { path, layer, cost };
        }
        if (!best) return null;
        const { path, layer } = best;
        let j = 0;
        for (let k = 0; k < path.length; k++) {
          block(grid[layer], path[k], 1, v);
          if (
            k > 0 &&
            (k === path.length - 1 ||
              path[k + 1] - path[k] !== path[k] - path[k - 1])
          ) {
            tracks.push({
              x: (path[j] % w) / 2,
              y: Math.floor(path[j] / w) / 2,
              u: (path[k] % w) / 2,
              v: Math.floor(path[k] / w) / 2,
              layer,
              net,
            });
            j = k;
          }
        }
        tree.push(b);
        ends.splice(ends.indexOf(b), 1);
      }
    }
    return { tracks, pins, nets };
  }
  function solve(parts, width, height, layers) {
    if (
      ![2, 4].includes(layers) ||
      ![width, height].every(
        (d) => Number.isInteger(d) && d >= 26 && d <= 100,
      ) ||
      parts.length > 12
    )
      throw Error(
        "Use 2 or 4 layers and 26–100 mm sides with up to 12 components.",
      );
    const winners = place(parts, width, height);
    let tries = 0,
      best;
    for (const { fs, score } of winners.slice(0, 10))
      for (const alt of [false, true]) {
        tries++;
        const r = route(fs, width, height, layers, alt);
        if (!r) continue;
        const length = r.tracks.reduce(
          (s, t) => s + dist(t, { x: t.u, y: t.v }),
          0,
        );
        const cost = length + 0.6 * r.tracks.length + score * 2;
        if (!best || cost < best.cost)
          best = {
            ...r,
            fs,
            cost,
            width,
            height,
            layers,
            length,
            attempt: tries,
          };
      }
    if (!best)
      throw Error(
        "No route within the requested dimensions. Enlarge the board or try four layers.",
      );
    return { ...best, tries, placements: winners.length };
  }
  return { solve, prior, pads };
})();
if (typeof module !== "undefined") module.exports = PCBRoute;

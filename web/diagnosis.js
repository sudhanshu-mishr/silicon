// A node is an assignment. Resolve dataflow through module ports before message passing.
const Diagnosis = (() => {
  const node = typeof module !== "undefined",
    I = node ? require("./inspect") : Inspect,
    R = node ? require("./rtl-core") : RTL;
  const swaps = {
    "+": ["-"],
    "-": ["+"],
    "&": ["|", "^"],
    "|": ["&", "^"],
    "^": ["|", "&"],
    "==": ["!="],
    "!=": ["=="],
    ">=": [">"],
    "<=": ["<"],
    "<": ["<="],
    ">": [">="],
    "&&": ["||"],
    "||": ["&&"],
    "<<": [">>"],
    ">>": ["<<"],
  };
  function edits(rhs) {
    const items = [];
    function add(to, rule) {
      if (to !== rhs && !items.some((p) => p.to === to))
        items.push({ to, rule });
    }
    const mask = /^\(\((.+)\) (?:\^ 1'b1|<< 1|& 1'b0)\)$|^~\((.+)\)$/s.exec(
      rhs,
    );
    if (mask) add(mask[1] ?? mask[2], "remove wrapper");
    const truncation = /^\((.+)\)\s*&\s*\d+\x27[hH][0-9a-fA-F]+$/.exec(rhs);
    if (truncation) add(truncation[1], "remove output mask");
    for (const m of rhs.matchAll(
      /&&|\|\||>>|<<|>=|<=|!=|==|[+\-&|^<>]|[!~]|1'b[01]/g,
    )) {
      const op = m[0],
        a = rhs.slice(0, m.index),
        b = rhs.slice(m.index + op.length);
      if (/[!~]/.test(op) && op.length === 1) add(a + b, "remove negation");
      if (op.startsWith("1'b"))
        add(a + "1'b" + (1 - Number(op[3])) + b, "flip constant");
      for (const t of swaps[op] || []) add(a + t + b, op + " to " + t);
      if (items.length >= 10) break;
    }
    if (/^\w+(?:\[[^\]]+\])?$/.test(rhs)) add("~(" + rhs + ")", "invert wire");
    return items.slice(0, 10);
  }
  function change(files, n, to) {
    const s = files[n.file],
      pos = n.rhsStart;
    if (s.slice(pos, pos + n.rhs.length) !== n.rhs)
      throw Error("Source has changed. Run diagnosis again.");
    return {
      ...files,
      [n.file]: s.slice(0, pos) + to + s.slice(pos + n.rhs.length),
    };
  }
  function nodesOf(files) {
    const mods = I.parse(files),
      nodes = [];
    for (const m of mods.values())
      for (const d of m.defs) {
        const rhs = d.rhs.trimEnd();
        if (
          !rhs ||
          rhs.length > 512 ||
          /[\n\r]/.test(rhs) ||
          files[d.file].slice(d.rhsStart, d.rhsStart + rhs.length) !== rhs
        )
          continue;
        nodes.push({ ...d, rhs, module: m.name, id: nodes.length });
      }
    return { mods, nodes };
  }
  function atlasFiles(p, m) {
    const src = p.files[m.file],
      lines = src.split("\n"),
      s = Array.from(lines[m.line - 1]);
    if (
      s.slice(m.column, m.column + Array.from(m.rhs).length).join("") !== m.rhs
    )
      throw Error("Invalid source position");
    s.splice(m.column, Array.from(m.rhs).length, m.replacement);
    lines[m.line - 1] = s.join("");
    return { ...p.files, [m.file]: lines.join("\n") };
  }
  async function observe(iv, files, probe, top, seed = "51c034ab") {
    const tb = probe.replace("TOP", top).replace("51c034ab", seed);
    const { compile, sim } = await iv.run(
      R.options({ ...files, "probe.sv": tb }, "silicon_probe", false),
    );
    if (
      compile.exitCode ||
      !sim ||
      sim.timedOut ||
      sim.exitCode ||
      !/^COMPLETE 384$/m.test(sim.stdout) ||
      /^(?:ERROR|FATAL):/im.test(sim.stdout)
    )
      throw Error(
        "Probe failed " +
          (compile.stderr + " " + (sim?.stdout || "")).slice(-150),
      );
    const vals = [...sim.stdout.matchAll(/^OBS (\d+) ([a-f0-9]{6})$/gm)];
    if (vals.length !== 384 || vals.some((v, i) => +v[1] !== i))
      throw Error("Incomplete or unknown output trace");
    return vals.map((v) => v[2]).join("");
  }
  function graph(files, top, outputs = []) {
    const { mods, nodes } = nodesOf(files);
    if (!mods.has(top)) throw Error("Select a valid design top.");
    if (nodes.length > 4000)
      throw Error("Try a block with fewer than 4,000 simple assignments.");
    const drivers = new Map(),
      links = new Map(),
      depth = new Map([[top, 0]]);
    const add = (map, key, v) => {
      if (!map.has(key)) map.set(key, new Set());
      map.get(key).add(v);
    };
    for (const [name, d] of depth)
      for (const e of mods.get(name).instances)
        if (!depth.has(e.child.name)) depth.set(e.child.name, d + 1);
    const active = nodes.filter((n) => depth.has(n.module));
    if (!active.length) throw Error("No supported assignments under this top.");
    active.forEach((n, i) => {
      n.id = i;
      n.up = [];
      n.down = [];
      add(drivers, n.module + "." + n.lhs, i);
    });
    for (const m of mods.values())
      if (depth.has(m.name))
        for (const edge of m.instances) {
          for (const p of edge.child.ports) {
            const conn = edge.links.get(p.name) || "";
            for (const net of conn.match(/[A-Za-z_]\w*/g) || []) {
              const outer = m.name + "." + net,
                inner = edge.child.name + "." + p.name;
              if (p.dir === "input") add(links, inner, outer);
              if (p.dir === "output") add(links, outer, inner);
            }
          }
        }
    function sources(id) {
      const work = new Set([id]),
        found = new Set();
      for (const k of work) {
        if (work.size > 128) break;
        for (const i of drivers.get(k) || []) found.add(i);
        for (const v of links.get(k) || []) work.add(v);
      }
      return found;
    }
    for (const n of active) {
      const parents = new Set();
      for (const input of new Set(n.inputs))
        for (const i of sources(n.module + "." + input))
          if (i !== n.id && parents.size < 64) parents.add(i);
      n.up = [...parents];
      for (const i of parents) active[i].down.push(n.id);
    }
    const queue = [];
    for (const out of outputs)
      for (const i of sources(top + "." + out)) {
        const n = active[i];
        if (n.distance === undefined) {
          n.distance = 0;
          n.output = out;
          queue.push(n);
        }
      }
    for (const n of queue)
      for (const i of n.up) {
        const a = active[i];
        if (a.distance === undefined) {
          a.distance = n.distance + 1;
          a.next = n.id;
          a.output = n.output;
          queue.push(a);
        }
      }
    for (const n of active) {
      const s = n.rhs,
        flag = (re) => Number(re.test(s));
      n.attr = [
        flag(/[+\-*]/),
        flag(/[&|^]/),
        flag(/[~!]/),
        flag(/<<|>>/),
        flag(/[=<>?]/),
        flag(/\[/),
        flag(/'/),
        flag(/\(/),
        flag(/^\s*[~!]/),
        flag(/\(\(/),
        flag(/1'b[01]/),
        flag(/^\s*\w+$/),
        flag(/\{/),
        Math.min(1, s.length / 60),
        +n.clocked,
        Math.min(1, n.inputs.length / 6),
        Math.min(1, n.up.length / 5),
        Math.min(1, n.down.length / 5),
        Math.min(1, depth.get(n.module) / 4),
        Number(n.distance !== undefined),
        n.distance === undefined ? 0 : 1 / (1 + n.distance),
        1,
      ];
    }
    const mean = (ids) => {
      const a = new Array(active[0].attr.length).fill(0);
      for (const id of ids) {
        const v = active[id].attr;
        for (let j = 0; j < a.length; j++) a[j] += v[j] / ids.length;
      }
      return a;
    };
    for (const n of active) n.x = n.attr.concat(mean(n.up), mean(n.down));
    return active;
  }
  function path(nodes, n) {
    const a = [];
    for (let v = n; v && a.length < 16; v = nodes[v.next])
      a.push(v.module + "." + v.lhs);
    if (n.output && a.at(-1)?.split(".").at(-1) !== n.output) a.push(n.output);
    return a;
  }
  const dot = (a, b) => {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
  };
  function encode(model, x) {
    return model.encoder.map((w) => Math.tanh(dot(w, x)));
  }
  function forward(model, nodes) {
    const h = nodes.map((n) => encode(model, n.x)),
      w = model.readout;
    return nodes.map((n, i) => {
      const v = h[i].slice();
      for (const side of [n.up, n.down]) {
        const avg = new Array(h[i].length).fill(0);
        for (const j of side)
          for (let k = 0; k < avg.length; k++) avg[k] += h[j][k] / side.length;
        v.push(...avg);
      }
      return { v, score: dot(v, w) };
    });
  }
  function similarity(a, b) {
    return dot(a, b) / Math.sqrt((dot(a, a) || 1) * (dot(b, b) || 1));
  }
  function rank(model, nodes, memory = []) {
    const reps = forward(model, nodes);
    return nodes
      .map((n, i) => {
        const { score, v } = reps[i];
        const learned = memory
          .slice()
          .reverse()
          .map((m) => ({
            rule: m.rule,
            boost:
              Math.max(0, similarity(v, m.v) - 0.8) * (m.negative ? -6 : 6),
          }))
          .filter((m) => m.boost !== 0)
          .sort((a, b) => Math.abs(b.boost) - Math.abs(a.boost));
        const options = edits(n.rhs)
          .map((o) => ({
            ...o,
            boost: learned.find((m) => m.rule === o.rule)?.boost || 0,
          }))
          .sort((a, b) => b.boost - a.boost);
        const boost = options[0]?.boost || 0;
        return {
          ...n,
          v,
          options,
          boost,
          score: score + boost,
          path: path(nodes, n),
        };
      })
      .sort((a, b) => b.score - a.score || a.id - b.id);
  }
  function different(a, b) {
    const signals = ["uo_out", "uio_out", "uio_oe"],
      failed = new Set();
    for (let i = 0; i < a.length; i += 6) {
      const mask =
        parseInt(a.slice(i, i + 6), 16) ^ parseInt(b.slice(i, i + 6), 16);
      for (let j = 0; j < 3; j++)
        if (mask & (255 << (8 * j))) failed.add(signals[j]);
    }
    return [...failed];
  }
  return {
    nodesOf,
    atlasFiles,
    observe,
    change,
    edits,
    graph,
    rank,
    encode,
    forward,
    dot,
    different,
  };
})();
if (typeof module !== "undefined") module.exports = Diagnosis;

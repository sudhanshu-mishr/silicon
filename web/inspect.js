// Local structural analysis of common synthesizable Verilog. Preserve offsets for edits.
const Inspect = (() => {
  const words = (s) => s.match(/[a-zA-Z_]\w*/g) || [];
  function group(s, pos) {
    if (s[pos] !== "(") return;
    let n = 0;
    for (let i = pos; i < s.length; i++) {
      if (s[i] === "(") n++;
      if (s[i] === ")" && !--n)
        return { text: s.slice(pos + 1, i), end: i + 1 };
    }
  }
  function parse(files) {
    const mods = new Map();
    for (const [file, raw] of Object.entries(files)) {
      if (!/\.s?v$/.test(file)) continue;
      const clean = raw.replace(
        /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"/g,
        (x) => x.replace(/[^\n]/g, " "),
      );
      for (const m of clean.matchAll(
        /\bmodule\s+(?:automatic\s+)?(\w+)\b([\s\S]*?)\bendmodule\b/g,
      )) {
        const name = m[1],
          s = m[0],
          start = m.index;
        if (mods.has(name)) throw Error("Duplicate module " + name);
        const line = clean.slice(0, start).split("\n").length;
        const loc = (p) => ({
          file,
          line: line - 1 + s.slice(0, p).split("\n").length,
        });
        let k = s.indexOf(";");
        if (k < 0) continue;
        const body = s.slice(k + 1),
          ports = [],
          defs = [],
          instances = [];
        const header = s
          .slice(0, k)
          .replace(/^module\s+(?:automatic\s+)?\w+\s*/, "");
        const params = header.startsWith("#")
          ? group(header, header.indexOf("("))
          : null;
        const head = header.slice(params?.end || 0).trim();
        const portList = group(head, 0)?.text || "";
        const ansi = /\b(input|output|inout)\b/.test(portList);
        const declarations = ansi
          ? [portList]
          : Array.from(
              body.matchAll(/\b(?:input|output|inout)\b[^;]*;/g),
              (x) => x[0].slice(0, -1),
            );
        for (const decl of declarations) {
          let dir, width;
          for (let part of decl.split(",")) {
            const d = part.match(/^\s*(input|output|inout)\b/);
            if (d) {
              dir = d[1];
              width = part.match(/\[[^\]]+\]/)?.[0] || "";
            }
            const id = part.trim().match(/\b([A-Za-z_]\w*)$/)?.[1];
            if (dir && id)
              ports.push({ name: id, dir, width, part: part.trim() });
          }
        }
        if (!ansi)
          ports.sort(
            (a, b) =>
              words(portList).indexOf(a.name) - words(portList).indexOf(b.name),
          );
        for (const a of body.matchAll(
          /\b(\w+)\s*(?:\[[^\];]+\]\s*)?(?:<=|=(?!=))\s*([^;]+);/g,
        )) {
          const idx = k + 1 + a.index;
          const prefix = s.slice(
            Math.max(k + 1, s.lastIndexOf(";", idx) + 1),
            idx,
          );
          const controls = [...prefix.matchAll(/\bif\s*\(([^)]*)\)/g)].flatMap(
            (x) => words(x[1]),
          );
          defs.push({
            rhsStart: start + idx + a[0].length - a[2].length - 1,
            clocked: a[0].slice(0,a[0].length-a[2].length-1).includes("<="),
            lhs: a[1],
            rhs: a[2],
            inputs: [...controls, ...words(a[2])],
            ...loc(idx),
          });
        }
        mods.set(name, {
          name,
          file,
          line,
          s,
          body,
          start,
          offset: k + 1,
          ports,
          defs,
          instances,
          loc,
          portList,
        });
      }
    }
    for (const m of mods.values()) {
      const re = /\b(\w+)\s*(?:(#)\s*)?/g;
      for (const x of m.body.matchAll(re)) {
        const child = mods.get(x[1]);
        if (!child) continue;
        let pos = x.index + x[0].length;
        if (x[2]) pos = group(m.body, pos)?.end || pos;
        const instance = /^\s*(\w+)\s*\(/.exec(m.body.slice(pos));
        if (!instance) continue;
        const args = group(m.body, pos + instance[0].length - 1);
        if (!args) continue;
        const links = new Map();
        for (const [i, str] of args.text.split(",").entries()) {
          const part = str.trim();
          if (part === ".*") {
            for (const p of child.ports)
              if (!links.has(p.name)) links.set(p.name, p.name);
            continue;
          }
          const pair = part.match(/^\.(\w+)(?:\s*\((.*)\))?$/);
          if (pair) links.set(pair[1], pair[2] ?? pair[1]);
          else if (child.ports[i]) links.set(child.ports[i].name, part);
        }
        m.instances.push({
          child,
          instance: instance[1],
          links,
          ...m.loc(m.offset + x.index),
        });
      }
    }
    return mods;
  }
  function tree(root) {
    const rows = [];
    function visit(m, path, depth, via, ancestors) {
      if (depth > 16 || rows.length >= 128 || ancestors.includes(m)) return;
      rows.push({ m, path, depth, via });
      for (const edge of m.instances)
        visit(edge.child, path + "." + edge.instance, depth + 1, edge, [
          ...ancestors,
          m,
        ]);
    }
    visit(root, root.name, 0, null, []);
    return rows;
  }
  function cone(root, signal) {
    const path = [],
      seen = new Set();
    const parents = new Map();
    function walk(m, id, prefix) {
      if (seen.size >= 128 || seen.has(prefix + "." + id)) return;
      seen.add(prefix + "." + id);
      const parent = parents.get(prefix);
      if (
        parent &&
        parent.m !== root &&
        m.ports.some((p) => p.dir === "input" && p.name === id)
      ) {
        const wire = parent.edge.links.get(id);
        if (wire) {
          path.push({
            ...parent.edge,
            label: prefix + "." + id + " ← " + parent.prefix + "." + wire,
          });
          for (const n of words(wire)) walk(parent.m, n, parent.prefix);
        }
      }
      for (const e of m.instances) {
        for (const p of e.child.ports) {
          if (
            p.dir === "output" &&
            words(e.links.get(p.name) || "").includes(id)
          ) {
            path.push({
              ...e,
              label: prefix + "." + id + " ← " + e.instance + "." + p.name,
            });
            parents.set(prefix + "." + e.instance, { m, prefix, edge: e });
            walk(e.child, p.name, prefix + "." + e.instance);
          }
        }
      }
      for (const d of m.defs.filter((x) => x.lhs === id)) {
        path.push({
          ...d,
          label: prefix + "." + id + " ← " + d.rhs.trim().slice(0, 100),
        });
        for (const input of d.inputs) walk(m, input, prefix);
      }
    }
    if (signal) walk(root, signal.split(".").pop(), root.name);
    return path;
  }
  const ops = {
    Add: "+",
    Subtract: "-",
    Multiply: "*",
    AND: "&",
    OR: "|",
    XOR: "^",
  };
  function bench(m, mode) {
    const inputs = m.ports.filter((p) => p.dir === "input"),
      outputs = m.ports.filter((p) => p.dir === "output");
    if (
      !inputs.length ||
      !outputs.length ||
      m.ports.some(
        (p) =>
          p.dir === "inout" ||
          (p.width && !/^\[\s*\d+\s*:\s*\d+\s*\]$/.test(p.width)) ||
          p.part.includes("]["),
      ) ||
      m.portList.split(",").length !== m.ports.length
    )
      throw Error(
        "Use simple input/output ports with literal widths or supply your own bench.",
      );
    const clock = inputs.find((p) => /^(clk|clock|i_clk|clk_i)$/i.test(p.name));
    const reset = inputs.find((p) =>
      /^(?:i_)?(?:rst|reset)(?:_?n)?(?:_i)?$/i.test(p.name),
    );
    const enable = inputs.find((p) =>
      /^(?:en|enable|ce)(?:_i)?$/i.test(p.name),
    );
    const counter = mode === "Counter",
      check = mode !== "Stimulus";
    if (counter && (!clock || !reset || inputs.length !== 2 + Number(!!enable)))
      throw Error(
        "Counter needs clk, reset or rst_n and optionally en or enable.",
      );
    if (ops[mode] && (clock || inputs.length !== 2))
      throw Error("Choose a combinational module with exactly two inputs.");
    const out = outputs[0];
    const width = (p) => {
      const [a, b] = p.width.match(/\d+/g) || [0, 0];
      return Math.abs(a - b) + 1;
    };
    if (inputs.some((p) => width(p) > 64) || outputs.some((p) => width(p) > 64))
      throw Error("Automatic benches support ports up to 64 bits.");
    const total = inputs.reduce((n, p) => n + width(p), 0);
    const exhaustive = !clock && total <= 8;
    const count = exhaustive ? 2 ** total : 64;
    const code = [
      "// Silicon AI generated bench · " + mode,
      "module silicon_tb;",
    ];
    for (const p of m.ports)
      code.push(
        "  " +
          (p.dir === "input" ? "reg" : "wire") +
          " " +
          p.width +
          " " +
          p.name +
          ";",
      );
    code.push("  " + m.name + " dut(.*);", "  integer silicon_i;");
    if (check) code.push("  reg " + out.width + " silicon_expected;");
    code.push("  initial begin");
    if (clock) code.push("    " + clock.name + " = 0;");
    code.push(
      "    for (silicon_i=0; silicon_i<" +
        count +
        "; silicon_i=silicon_i+1) begin",
    );
    if (exhaustive)
      code.push(
        "      {" + inputs.map((p) => p.name).join(", ") + "} = silicon_i;",
      );
    else
      for (const [i, p] of inputs.entries()) {
        if (p === clock) continue;
        const value =
          p === reset
            ? /n(?:_i)?$/i.test(p.name)
              ? "silicon_i >= 2"
              : "silicon_i < 2"
            : counter && p === enable
              ? "silicon_i % 3 != 0"
              : "silicon_i == 0 ? '0 : silicon_i == 1 ? '1 : silicon_i == " +
                (i + 2) +
                " ? 1 : {$urandom, $urandom}";
        code.push("      " + p.name + " = " + value + ";");
      }
    if (counter)
      code.push(
        "      if (silicon_i < 2) silicon_expected = 0;",
        "      else if (" +
          (enable?.name || "1") +
          ") silicon_expected = silicon_expected + 1;",
      );
    else if (check)
      code.push(
        "      silicon_expected = " +
          inputs[0].name +
          " " +
          ops[mode] +
          " " +
          inputs[1].name +
          ";",
      );
    if (clock) code.push("      #5 " + clock.name + " = 1;");
    code.push("      #1;");
    if (check)
      code.push(
        '      $display("CHECK %0d %0d ' +
          out.name +
          ' %0d %0d", silicon_i, $time, silicon_expected, ' +
          out.name +
          ");",
      );
    else
      for (const p of outputs)
        code.push(
          '      $display("OBSERVE %0d ' +
            p.name +
            ' %h", silicon_i, ' +
            p.name +
            ");",
        );
    code.push(
      clock ? "      #4 " + clock.name + " = 0;" : "      #1;",
      "    end",
      "    $finish;",
      "  end",
      "endmodule",
    );
    return code.join("\n") + "\n";
  }

  // Same feature order as ranker.py and training/train.py. The classifier
  // affects exploration order only. Every candidate still needs a real rerun.
  function predict(bad, models) {
    if (!bad.length || !models) return {};
    const rows = bad.filter(
      (c) =>
        c.signal === bad[0].signal &&
        /^\d{1,20}$/.test(c.expected) &&
        /^\d{1,20}$/.test(c.actual),
    );
    if (!rows.length) return {};
    const x = [0, 0, 0, 0, 0, 1];
    for (const c of rows) {
      const a = BigInt(c.expected),
        b = BigInt(c.actual);
      [
        a > b,
        (a & b) === a,
        (a & b) === b,
        (a & b) === 0n,
        (a - b) % 2n === 0n,
      ].forEach((v, i) => (x[i] += Number(v) / rows.length));
    }
    return Object.fromEntries(
      Object.entries(models).map(([op, { weights, labels }]) => {
        const z = weights.reduce((sum, w, i) => sum + w * x[i], 0);
        return [op, labels[Number(z >= 0)]];
      }),
    );
  }

  // Nearest token contexts, with support counted once per upstream commit.
  function proposals(body, rows) {
    const tokens = Array.from(
      body.matchAll(
        /\d+'[sS]?[bBdDhHoO][\w?]+|\w+|==|!=|<=|>=|&&|\|\||>>|<<|[^\s]/g,
      ),
    );
    const norm = (t) =>
      /^\d+$/.test(t)
        ? "num"
        : /^[a-zA-Z_]\w*$/.test(t) &&
            !["if", "else", "assign", "case", "wire"].includes(t)
          ? "id"
          : t;
    const ids = tokens.map((t) => norm(t[0])),
      groups = new Map();
    for (const [repo, sha, file, a, b, left, right] of rows) {
      if (!groups.has(a)) groups.set(a, []);
      groups.get(a).push({ repo, sha, file, b, left, right });
    }
    const out = [];
    for (let i = 0; i < tokens.length && out.length < 256; i++) {
      const t = tokens[i];
      for (const a of ids[i] === "id" &&
      ["(", "=", "&&", "||", "?"].includes(ids[i - 1])
        ? [""]
        : [t[0]]) {
        if (!groups.has(a)) continue;
        const choices = new Map();
        for (const { repo, sha, file, b, left, right } of groups.get(a)) {
          let match = 0;
          for (let j = 1; j <= left.length && left.at(-j) === ids[i - j]; j++)
            match++;
          for (
            let j = 0;
            j < right.length && right[j] === ids[i + Number(!!a) + j];
            j++
          )
            match++;
          if (match < (a ? 2 : 4)) continue;
          const c = choices.get(b) || {
            index: t.index,
            from: a,
            to: b,
            context: 0,
            commits: new Set(),
          };
          if (c.context < match)
            Object.assign(c, { context: match, repo, sha, file });
          c.commits.add(sha);
          choices.set(b, c);
        }
        for (const { commits, ...c } of choices.values())
          out.push({ ...c, support: commits.size });
      }
    }
    return out.sort((a, b) => b.context - a.context || b.support - a.support);
  }
  function diagnose(root, bad) {
    const counts = new Map();
    for (const { signal } of bad)
      counts.set(signal, (counts.get(signal) || 0) + 1);
    return [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([signal, count]) => ({ signal, count, route: cone(root, signal) }));
  }
  function evidence(study, checks) {
    const viable = study.results.filter((x) => x.verdict === "Candidate");
    const complete = study.results.length === study.total;
    const cases = new Set(checks.map((x) => x.cycle + "@" + x.time)).size;
    const state = !complete
      ? "Search incomplete"
      : !viable.length
        ? "No passing repair"
        : viable.length > 1
          ? "Ambiguous repairs"
          : cases < 4
            ? "Limited test coverage"
            : "One passing repair in the tested set";
    return { state, cases, complete, passing: viable.length };
  }

  function edits(files, root, route, predictions = {}, history = [], includeTop = false) {
    const list = [];
    const modules = new Set(
      tree(root)
        .slice(includeTop ? 0 : 1)
        .map((row) => row.m),
    );
    for (const m of modules) {
      if (
        (!includeTop && m === root) ||
        /\$(?:display|error|fatal|finish|write|monitor|strobe|stop)\b|\bassert\b/.test(
          m.body,
        )
      )
        continue;
      const raw = files[m.file];
      function add(index, from, to, reason, learned) {
        const p = m.offset + index,
          at = m.start + p,
          loc = m.loc(p);
        if (raw.slice(at, at + from.length) !== from) return;
        list.push({
          ...loc,
          module: m.name,
          at,
          from,
          to,
          reason,
          learned,
          preferred: predictions[from] === to,
          score: route.some((d) => d.file === m.file && d.line === loc.line)
            ? 1
            : 0,
        });
      }
      if (history.length)
        for (const q of proposals(m.body, history))
          add(q.index, q.from, q.to, "Historical token match", q);
      for (const x of m.body.matchAll(/\bif\s*\(\s*(!?)(\w+)\s*\)/g)) {
        const old = x[1] + x[2];
        add(
          x.index + x[0].lastIndexOf(old),
          old,
          x[1] ? x[2] : "!" + x[2],
          "Invert branch condition",
        );
      }
      for (const x of m.body.matchAll(/&\s*\d+'[hHbBdD][0-9a-fA-F_]+/g)) {
        add(x.index, x[0], "", "Remove bit mask");
      }
      const swaps = {
        "+": ["-"],
        "-": ["+"],
        "^": ["|", "&"],
        "|": ["^", "&"],
        "&": ["|", "^"],
        "==": ["!="],
        "!=": ["=="],
        "&&": ["||"],
        "||": ["&&"],
        ">>": ["<<"],
        "<<": [">>"],
      };
      for (const x of m.body.matchAll(/==|!=|&&|\|\||>>|<<|[+\-^|&]/g)) {
        if (
          /[+\-=:]/.test(m.body[x.index + 1]) ||
          /[+\-]/.test(m.body[x.index - 1])
        )
          continue;
        for (const op of swaps[x[0]]) add(x.index, x[0], op, "Change operator");
      }
      for (const x of m.body.matchAll(/\b1'b[01]\b/g))
        add(
          x.index,
          x[0],
          "1'b" + (x[0].endsWith("0") ? "1" : "0"),
          "Flip bit",
        );
    }
    const unique = new Set();
    return list
      .sort(
        (a, b) =>
          b.score - a.score ||
          Number(b.preferred) - Number(a.preferred) ||
          (b.learned?.context || 0) - (a.learned?.context || 0),
      )
      .filter((v) => {
        const key = JSON.stringify([v.file, v.at, v.from, v.to]);
        if (unique.has(key)) return false;
        unique.add(key);
        return true;
      })
      .slice(0, 16);
  }
  function apply(files, e) {
    // Both offsets refer to the original file. Apply the later edit first.
    if (e.pair) return apply(apply(files, e.pair), { ...e, pair: null });
    const s = files[e.file];
    if (s.slice(e.at, e.at + e.from.length) !== e.from)
      throw Error("Code changed. Run again.");
    return {
      ...files,
      [e.file]: s.slice(0, e.at) + e.to + s.slice(e.at + e.from.length),
    };
  }
  async function experiment(
    files,
    root,
    baseline,
    simulate,
    progress,
    models,
    order,
    history = [],
  ) {
    const repair = baseline.status === "Failed";
    if (!baseline.checks.length || !(repair || baseline.status === "Passed"))
      throw Error("Run a bench with CHECK comparisons first.");
    const route = diagnose(root, baseline.bad).flatMap((s) => s.route);
    const pool = edits(
      files,
      root,
      route,
      predict(baseline.bad, models),
      repair ? history : [],
    );
    const changes = repair && order ? order(pool) : pool;
    if (!changes.length)
      throw Error(
        "No supported edits found in the instantiated design. The bench is always excluded.",
      );
    const results = [];
    const start = Date.now();
    const queue = [...changes];
    for (const change of queue) {
      if (Date.now() - start > 30000) break;
      progress(results.length + 1, queue.length);
      const trial = await simulate(apply(files, change));
      const same =
        trial.checks.length === baseline.checks.length &&
        trial.checks.every((c, i) => {
          const b = baseline.checks[i];
          return (
            c.cycle === b.cycle &&
            c.time === b.time &&
            c.signal === b.signal &&
            c.expected === b.expected
          );
        });
      const verdict =
        !same || !["Failed", "Passed"].includes(trial.status)
          ? "Inconclusive"
          : trial.status === "Passed"
            ? repair
              ? "Candidate"
              : "Survived"
            : repair
              ? "Still fails"
              : "Detected";
      results.push({
        ...change,
        fixed: same
          ? baseline.checks.flatMap((x, i) =>
              !x.ok && trial.checks[i].ok ? [i] : [],
            )
          : [],
        verdict,
        matched: trial.checks.length - trial.bad.length,
        regressions: same
          ? trial.checks.filter((c, i) => !c.ok && baseline.checks[i].ok).length
          : null,
      });
      if (
        repair &&
        results.length === changes.length &&
        !results.some((r) => r.verdict === "Candidate")
      ) {
        // Extend the most promising partial fixes without changing the bench.
        const ranked = results
          .filter((r) => r.verdict === "Still fails")
          .sort(
            (a, b) => a.regressions - b.regressions || b.matched - a.matched,
          );
        const seen = new Set(),
          pairs = [];
        for (const first of ranked)
          for (const second of ranked) {
            if (first === second) continue;
            const [a, b] = [first, second].sort(
              (x, y) => x.file.localeCompare(y.file) || x.at - y.at,
            );
            const id = JSON.stringify([
              a.file,
              a.at,
              a.from,
              a.to,
              b.file,
              b.at,
              b.from,
              b.to,
            ]);
            if (
              (a.file === b.file &&
                (a.at === b.at || a.at + a.from.length > b.at)) ||
              seen.has(id)
            )
              continue;
            seen.add(id);
            pairs.push({
              ...a,
              pair: b,
              coverage: new Set([...a.fixed, ...b.fixed]).size,
              penalty: a.regressions + b.regressions,
            });
          }
        queue.push(
          ...pairs
            .sort((a, b) => b.coverage - a.coverage || a.penalty - b.penalty)
            .slice(0, 12),
        );
      }
    }
    return { repair, results, total: queue.length };
  }
  return {
    proposals,
    diagnose,
    evidence,
    predict,
    parse,
    tree,
    cone,
    bench,
    ops,
    edits,
    apply,
    experiment,
  };
})();
if (typeof module !== "undefined") module.exports = Inspect;

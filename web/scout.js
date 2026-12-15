// Analyze the binary gate network emitted by Yosys. Replay at the RTL boundary.
const Scout = (() => {
  const browser = typeof module === "undefined",
    E = browser ? Equivalence : require("./equivalence"),
    I = browser ? Inspect : require("./inspect"),
    S = browser ? SynthCore : require("./synthesis-core");
  const gates = {
    AND: (a, b) => a & b,
    OR: (a, b) => a | b,
    XOR: (a, b) => a ^ b,
    XNOR: (a, b) => 1 ^ (a ^ b),
    NOT: (a) => 1 - a,
    MUX: (a, b, s) => (s ? b : a),
    BUF: (a) => a,
  };
  const number = (bits) => bits.reduceRight((v, b) => 2 * v + b, 0);
  const pop = (x) => {
    let n = 0;
    while (x) {
      x &= x - 1;
      n++;
    }
    return n;
  };
  async function compile(run, d) {
    const { clock, ports } = await E.elaborate(run, d);
    if (d.top === "tb") throw Error("Use a design top other than tb.");
    const units = Object.keys(d.files).filter((f) => /\.s?v$/.test(f));
    const out = await run(
      [
        "-Q",
        "-T",
        "-p",
        `read_verilog -sv ${units.join(" ")}; hierarchy -check -top ${d.top}; proc; flatten; opt_clean; techmap; simplemap; opt_clean; write_json gates.json`,
      ],
      d.files,
      { stdout: () => {}, stderr: () => {}, fetchProgress: () => {} },
    );
    const m = JSON.parse(
      typeof out["gates.json"] === "string"
        ? out["gates.json"]
        : new TextDecoder().decode(out["gates.json"]),
    ).modules[d.top];
    const P = m.ports,
      reset = d.reset;
    if (
      clock &&
      (!ports.some(
        (p) => p.dir === "input" && p.width === 1 && p.name === reset,
      ) ||
        clock === reset)
    )
      throw Error("Set the one-bit synchronous reset port.");
    const ins = ports.filter(
        (p) =>
          p.dir === "input" && p.name !== clock && (!clock || p.name !== reset),
      ),
      outs = ports.filter((p) => p.dir === "output");
    const ib = ins.flatMap((p) => P[p.name].bits),
      ob = outs.flatMap((p) => P[p.name].bits);
    const ops = new Map(),
      regs = [];
    for (const c of Object.values(m.cells)) {
      const { A, B, S: sel, Y, Q, D } = c.connections;
      if (c.type === "$_DFF_P_")
        regs.push({ q: Q[0], d: D[0], src: c.attributes?.src });
      else if (c.type !== "$scopeinfo") {
        const fn = gates[c.type.slice(2, -1)];
        if (!fn) throw Error("Unsupported mapped gate " + c.type);
        ops.set(Y[0], { fn, a: A[0], b: B?.[0], s: sel?.[0], y: Y[0] });
      }
    }
    if (regs.length > 32 || ib.length > 32 || ob.length > 64 || ops.size > 3500)
      throw Error(
        "Try a smaller block with up to 32 state bits, 32 data input bits and 64 output bits.",
      );
    const statePort = outs.find(
      (p) =>
        p.width === regs.length &&
        new Set(P[p.name].bits).size === regs.length &&
        regs.every((r) => P[p.name].bits.includes(r.q)),
    );
    const order = statePort ? P[statePort.name].bits : [];
    regs.sort((a, b) =>
      statePort ? order.indexOf(a.q) - order.indexOf(b.q) : a.q - b.q,
    );
    const inputs = ports
      .filter((p) => p.dir === "input")
      .flatMap((p) => P[p.name].bits);
    const ready = new Set([
        "0",
        "1",
        undefined,
        ...inputs,
        ...regs.map((r) => r.q),
      ]),
      sorted = [];
    while (ops.size) {
      const size = ops.size;
      for (const [id, g] of ops)
        if (ready.has(g.a) && ready.has(g.b) && ready.has(g.s)) {
          sorted.push(g);
          ready.add(id);
          ops.delete(id);
        }
      if (size === ops.size)
        throw Error(
          "Could not order gates. Check for combinational feedback or undefined values.",
        );
    }
    if ([...ob, ...regs.map((r) => r.d)].some((k) => !ready.has(k)))
      throw Error("Undefined output or register input.");
    const v = new Uint8Array(
      1 + Math.max(1, ...[...ready].filter(Number.isInteger)),
    );
    v[1] = 1;
    function step(state, x, rst = false) {
      if (clock) v[P[reset].bits[0]] = Number(rst !== !!d.low);
      for (let i = 0; i < ib.length; i++) v[ib[i]] = (x >>> i) & 1;
      for (let i = 0; i < regs.length; i++) v[regs[i].q] = (state >>> i) & 1;
      for (const g of sorted) v[g.y] = g.fn(v[g.a], v[g.b], v[g.s]);
      const next = number(regs.map((r) => v[r.d]));
      const y = outs.map((p) => number(P[p.name].bits.map((k) => v[k])));
      return { state, x, next, y };
    }
    const initial = clock ? step(0, 0, true).next : 0;
    return {
      initial,
      step,
      clock,
      ins,
      outs,
      ports,
      regs,
      width: ib.length,
      statePort: statePort?.name,
      units,
      gateCount: sorted.length,
    };
  }
  function explore(net) {
    const { width, step, regs, initial, clock } = net,
      n = regs.length;
    const exact =
      n + width <= 12 && net.gateCount * 2 ** (n + width) <= 2000000;
    const reached = new Map([[initial, []]]),
      traps = [],
      edges = [],
      unreachable = [];
    if (exact) {
      for (const [q, path] of reached) {
        let stuck = true;
        for (let x = 0; x < 2 ** width; x++) {
          const a = step(q, x);
          if (a.next !== q) stuck = false;
          if (!reached.has(a.next)) reached.set(a.next, [...path, x]);
          edges.push(a);
        }
        if (stuck && clock) traps.push({ state: q, path });
      }
      if (clock)
        for (let i = 0; i < 2 ** n; i++)
          if (!reached.has(i)) unreachable.push(i);
    }
    return { exact, edges, traps, reached, unreachable };
  }
  function generate(net, scan, limit) {
    const { step, width, initial, outs, clock } = net;
    const bins = new Set(),
      transitions = new Set(),
      rows = [],
      states = new Set([initial]);
    let state = initial,
      seed = 28;
    const mask = 2 ** width - 1;
    const rand = () =>
      ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) & mask) >>> 0;
    function features(a) {
      const keys = [];
      a.y.forEach((y, i) => {
        for (let b = 0; b < outs[i].width; b++)
          keys.push(i + "." + b + "." + ((y >>> b) & 1));
      });
      return keys;
    }
    function add(x, reset) {
      if (reset) state = initial;
      const a = step(state, x);
      for (const f of features(a)) bins.add(f);
      transitions.add(state + ":" + a.next);
      states.add(a.next);
      rows.push({ ...a, reset, covered: bins.size });
      state = a.next;
    }
    // Replay shortest paths to absorbing states before starting novelty search.
    for (const t of scan.traps) {
      if (rows.length + t.path.length + 1 > limit / 2) break;
      [...t.path, 0].forEach((x, i) => add(x, i === 0));
    }
    // Use the exact graph as a coverage oracle. Keep a witness for rare
    // output values even if random search would never choose that input.
    if (scan.exact) {
      const targets = new Map();
      for (const edge of scan.edges) {
        for (const key of features(edge)) {
          if (!bins.has(key) && !targets.has(key)) targets.set(key, edge);
        }
      }
      for (const [key, a] of targets) {
        if (bins.has(key)) continue;
        const path = scan.reached.get(a.state);
        if (rows.length + path.length + 1 > limit) continue;
        [...path, a.x].forEach((x, i) => add(x, !!clock && i === 0));
      }
    }
    while (rows.length < limit) {
      const reset = !!clock && (rows.length === 0 || rows.length % 12 === 0);
      const q = reset ? initial : state;
      let best = -1,
        choice = 0;
      const pool =
        width <= 4
          ? Array.from(
              { length: 2 ** width },
              (_, k) => (k + rows.length) % 2 ** width,
            )
          : [
              0,
              mask,
              2 ** (rows.length % width),
              ...Array.from({ length: 12 }, rand),
            ];
      for (const x of pool) {
        const a = step(q, x);
        const score =
          features(a).filter((k) => !bins.has(k)).length * 8 +
          (!states.has(a.next) ? 5 : 0) +
          (!transitions.has(q + ":" + a.next) ? 2 : 0) +
          (!rows.some((r) => r.x === x && r.state === q) ? 1 : 0);
        if (score > best) {
          best = score;
          choice = x;
        }
      }
      add(choice, reset);
    }
    return {
      rows,
      states: states.size,
      covered: bins.size,
      total: outs.reduce((n, p) => n + p.width * 2, 0),
      transitions: transitions.size,
    };
  }
  function infer(net, observations) {
    const props = [];
    net.outs.forEach((p, i) => {
      const values = observations.map((r) => r.y[i]),
        hi = Math.max(...values),
        lo = Math.min(...values);
      if (hi === lo) props.push({ i, kind: "constant", op: "==", value: hi });
      else {
        if (hi < 2 ** p.width - 1)
          props.push({ i, kind: "ceiling", op: "<=", value: hi });
        if (lo > 0) props.push({ i, kind: "floor", op: ">=", value: lo });
        if (p.width > 1 && values.every((x) => pop(x) <= 1))
          props.push({ i, kind: "one-hot or zero" });
      }
    });
    for (let i = 0; i < net.outs.length; i++)
      for (let j = i + 1; j < net.outs.length; j++) {
        if (
          net.outs[i].width === 1 &&
          net.outs[j].width === 1 &&
          observations.some((r) => r.y[i]) &&
          observations.some((r) => r.y[j]) &&
          observations.every((r) => !(r.y[i] && r.y[j]))
        )
          props.push({ i, j, kind: "mutual exclusion" });
      }
    return props.slice(0, 24);
  }
  function assertion(p, net, signal) {
    const a = signal(net.outs[p.i]);
    if (p.op)
      return a + " " + p.op + " " + net.outs[p.i].width + "'d" + p.value;
    if (p.j != null) return "!(" + a + " && " + signal(net.outs[p.j]) + ")";
    return "(" + a + " & (" + a + " - 1)) == 0";
  }
  function bench(d, net, rows, props) {
    const { ports, ins, outs, clock } = net;
    const id = (p) => "s" + ports.indexOf(p);
    const named = (name) => id(ports.find((p) => p.name === name));
    const lines = [
      "module tb;",
      ...ports.map(
        (p) =>
          (p.dir === "input" ? "reg" : "wire") +
          " [" +
          (p.width - 1) +
          ":0] " +
          id(p) +
          ";",
      ),
      d.top +
        " dut(" +
        ports.map((p) => "." + p.name + "(" + id(p) + ")").join(",") +
        ");",
    ];
    lines.push("task automatic check_properties; begin");
    for (const p of props)
      lines.push(
        `  assert (${assertion(p, net, id)}) else $fatal(1,"Hypothesis failed on ${outs[p.i].name}");`,
      );
    lines.push("end endtask", "initial begin");
    if (clock) lines.push(named(clock) + "=0;");
    const pulse = clock
      ? "#1; " + named(clock) + "=1; #1; " + named(clock) + "=0;"
      : "";
    rows.forEach(({ x, reset, y }, i) => {
      if (reset)
        lines.push(
          ...ins.map((p) => id(p) + "=0;"),
          named(d.reset) + "=" + Number(!d.low) + ";",
          pulse,
          named(d.reset) + "=" + Number(!!d.low) + ";",
        );
      let offset = 0;
      for (const p of ins) {
        lines.push(
          id(p) +
            "=" +
            p.width +
            "'d" +
            (Math.floor(x / 2 ** offset) % 2 ** p.width) +
            ";",
        );
        offset += p.width;
      }
      lines.push("#1;");
      outs.forEach((p, j) =>
        lines.push(
          `$display("CHECK %0d %0d ${p.name} %0d %0d",${i},$time,${p.width}'d${y[j]},${id(p)});`,
        ),
      );
      lines.push("check_properties;", pulse);
    });
    return [...lines, "$finish;", "end", "endmodule"].join("\n");
  }
  function replay(net, rows) {
    let q = net.initial,
      activity = 0,
      previous;
    return {
      rows: rows.map((r) => {
        const a = net.step(r.reset ? net.initial : q, r.x);
        q = a.next;
        if (previous)
          activity += a.y.reduce((s, v, i) => s + pop(v ^ previous[i]), 0);
        previous = a.y;
        return { ...a, reset: r.reset };
      }),
      activity,
    };
  }
  async function ppa(run, d, net, rows) {
    const { before, after } = await S.run(run, {
      files: d.files,
      top: d.top,
      units: net.units,
    });
    return {
      cells: after.cells,
      levels: after.levels,
      activity: replay(net, rows).activity,
      baselineCells: before.cells,
      baselineLevels: before.levels,
    };
  }
  function locate(d, net, scan, properties) {
    const mods = I.parse(d.files),
      root = mods.get(d.top),
      issues = [],
      edits = [];
    if (!root) return { issues, edits };
    for (const { m } of I.tree(root)) {
      for (const x of m.body.matchAll(
        /\b([A-Za-z_]\w*)\s*(&&|\|\|)\s*!\s*\1\b/g,
      )) {
        const pos = m.offset + x.index,
          where = m.loc(pos);
        const msg =
          x[2] === "&&" ? "Contradictory condition" : "Always true condition";
        issues.push({ ...where, text: msg + " · " + x[0] });
        for (const to of [x[1], "!" + x[1]])
          edits.push({
            ...where,
            at: m.start + pos,
            from: x[0],
            to,
            reason: msg,
          });
      }
    }
    for (const p of properties.filter((p) => p.kind === "constant")) {
      const name = net.outs[p.i].name;
      const def = root.defs.find((def) => def.lhs === name);
      if (def)
        issues.push({
          file: def.file,
          line: def.line,
          text:
            name +
            " stayed at " +
            p.value +
            " · check constant or masked output",
        });
    }
    if (scan.traps.length)
      for (const reg of net.regs) {
        const match = reg.src?.match(/^([^:]+):(\d+)/);
        if (
          match &&
          !issues.some((v) => v.file === match[1] && v.line === +match[2])
        )
          issues.push({
            file: match[1],
            line: +match[2],
            text: "Register in absorbing state · inspect enable and exit conditions",
          });
      }
    return {
      issues,
      edits: [...edits, ...I.edits(d.files, root, issues, {}, [], true)]
        .filter((e) =>
          issues.some((v) => v.file === e.file && v.line === e.line),
        )
        .slice(0, 8),
    };
  }
  async function verify(iv, d, tb, checks) {
    const R = browser ? RTL : require("./rtl-core");
    if (
      Object.hasOwn(d.files, "tb.sv") ||
      R.modules(d.files).some((m) => m.name === "tb")
    )
      throw Error("Remove tb.sv and any testbench module before scanning.");
    const result = R.analyze(
      await iv.run(R.options({ ...d.files, "tb.sv": tb }, "tb", false)),
    );
    if (result.status !== "Passed" || result.checks.length !== checks)
      throw Error(
        "Icarus did not confirm the generated vectors. Check reset and initialization. " +
          result.log.slice(-320),
      );
    return checks;
  }
  async function scanDesign(run, iv, d, progress = () => {}) {
    if (![24, 48, 96].includes(d.limit))
      throw Error("Choose a supported vector count.");
    progress("Mapping logic with Yosys…");
    const net = await compile(run, d),
      scan = explore(net),
      tests = generate(net, scan, d.limit);
    const observations = scan.exact ? scan.edges : tests.rows;
    const props = infer(net, observations);
    const tb = bench(d, net, tests.rows, props);
    progress("Replaying coverage-guided vectors in Icarus…");
    const checks = await verify(iv, d, tb, tests.rows.length * net.outs.length);
    const { issues, edits } = locate(d, net, scan, props);
    progress("Measuring generic logic and switching…");
    const before = await ppa(run, d, net, tests.rows);
    let repair = null,
      tried = 0;
    // Keep only edits improving a concrete warning. Score is evidence, not a probability.
    for (const e of edits) {
      progress("Testing edit " + ++tried + " / " + edits.length);
      try {
        const changed = { ...d, files: I.apply(d.files, e) };
        const alt = await compile(run, changed);
        if (
          JSON.stringify(net.ports) !== JSON.stringify(alt.ports) ||
          alt.clock !== net.clock ||
          alt.regs.length !== net.regs.length
        )
          continue;
        const graph = explore(alt);
        if (
          graph.exact !== scan.exact ||
          graph.traps.length > scan.traps.length ||
          graph.unreachable.length > scan.unreachable.length
        )
          continue;
        const trace = replay(alt, tests.rows);
        const newProps = infer(alt, graph.exact ? graph.edges : trace.rows);
        const cleared = scan.traps.length - graph.traps.length;
        const more = net.outs.filter(
          (_, i) =>
            observations.every((a) => a.y[i] === observations[0].y[i]) &&
            (graph.exact ? graph.edges : trace.rows).some(
              (a) => a.y[i] !== trace.rows[0].y[i],
            ),
        ).length;
        if (!cleared && !more) continue;
        const changedRows = trace.rows.filter((a, i) =>
          a.y.some((v, j) => v !== tests.rows[i].y[j]),
        ).length;
        if (!changedRows) continue;
        const candidateBench = bench(changed, alt, trace.rows, newProps);
        await verify(iv, changed, candidateBench, checks);
        const confidence =
          30 +
          (graph.exact ? 25 : 0) +
          (cleared ? 15 : 0) +
          Math.round(20 * (1 - changedRows / tests.rows.length));
        if (!repair || confidence > repair.confidence)
          repair = {
            edit: e,
            confidence,
            changedRows,
            cleared,
            more,
            after: await ppa(run, changed, alt, tests.rows),
            tb: candidateBench,
          };
      } catch {
        continue;
      }
    }
    return {
      tests,
      checks,
      tb,
      clock: net.clock,
      stateBits: net.regs.length,
      statePort: net.statePort,
      initial: net.initial,
      inputs: net.ins,
      outputs: net.outs,
      exact: scan.exact,
      examined: observations.length,
      reached: scan.exact ? scan.reached.size : tests.states,
      traps: scan.traps.map((t) => {
        let q = net.initial;
        const states = [q];
        for (const x of t.path) {
          q = net.step(q, x).next;
          states.push(q);
        }
        return { ...t, states };
      }),
      unreachable: scan.unreachable,
      properties: props.map((p) => ({
        ...p,
        expression: assertion(p, net, (p) => p.name),
      })),
      issues,
      before,
      repair,
      tried,
    };
  }
  return { compile, explore, generate, scanDesign, infer };
})();
if (typeof module !== "undefined") module.exports = Scout;

// Local, bounded case-based learning. No source strings or raw test values in memory.
const Intelligence = (() => {
  const key = "silicon.intelligence.21",
    limit = 256;
  const I = typeof module !== "undefined" ? require("./inspect") : Inspect;
  const R = typeof module !== "undefined" ? require("./rtl-core") : RTL;
  let warning = "";
  function state() {
    try {
      const s = JSON.parse(localStorage.getItem(key) || "null");
      if (
        s &&
        Array.isArray(s.rows) &&
        s.rows.length <= limit &&
        s.rows.every(
          (x) =>
            x &&
            ["rtl", "soc", "firmware"].includes(x.type) &&
            typeof x.ok === "boolean",
        ) &&
        typeof s.enabled === "boolean"
      )
        return s;
    } catch {
      warning = "Site storage is unavailable. Learning is off.";
    }
    return { enabled: false, rows: [] };
  }
  function persist(s) {
    try {
      localStorage.setItem(key, JSON.stringify(s));
      warning = "";
      return true;
    } catch {
      warning = "Could not save learning history. Check browser storage.";
      return false;
    }
  }
  function merge(rows, incoming) {
    const seen = new Map();
    for (const x of [...rows, ...incoming]) {
      const { at, ...fields } = x;
      const id = JSON.stringify(fields);
      seen.delete(id);
      seen.set(id, x);
    }
    return [...seen.values()].slice(-limit);
  }
  function record(rows) {
    const s = state();
    if (!s.enabled || !rows.length) return false;
    s.rows = merge(
      s.rows,
      rows.map((r) => ({ ...r, at: Date.now() })),
    );
    return persist(s);
  }
  function memory() {
    const s = state();
    return s.enabled ? s.rows : [];
  }
  // Quantized failure profile across mismatches. Bins avoid retaining the actual vectors.
  function profile(b) {
    const bad = b.bad,
      v = [0, 0, 0, 0, 0];
    let n = 0;
    for (const { expected: a, actual: c } of bad.slice(0, 512)) {
      if (!/^\d{1,20}$/.test(a) || !/^\d{1,20}$/.test(c)) continue;
      n++;
      const x = BigInt(a),
        y = BigInt(c);
      [
        x > y,
        (x & y) === x,
        (x & y) === y,
        (x & y) === 0n,
        (x - y) % 2n === 0n,
      ].forEach((yes, i) => {
        if (yes) v[i]++;
      });
    }
    return [
      Math.round((10 * bad.length) / b.checks.length),
      ...v.map((x) => (n ? Math.round((10 * x) / n) : -1)),
    ];
  }
  function operation(e) {
    if (
      e.reason === "Change operator" &&
      /^(?:[+^&|-]|==|!=|&&|\|\||<<|>>)$/.test(e.from) &&
      /^(?:[+^&|-]|==|!=|&&|\|\||<<|>>)$/.test(e.to)
    )
      return e.from + " → " + e.to;
    if (e.reason === "Invert branch condition")
      return e.from.startsWith("!") ? "Remove inversion" : "Invert condition";
    if (e.reason === "Flip bit")
      return e.from.endsWith("0") ? "Set bit" : "Clear bit";
    if (e.reason === "Remove bit mask") return "Remove mask";
  }
  function repairRows(b, study, source = "workspace") {
    if (!study.repair || !b.bad.length || !b.checks.length) return [];
    const vector = profile(b);
    return study.results.flatMap((e) => {
      const op = operation(e);
      if (!op || e.pair || !["Candidate", "Still fails"].includes(e.verdict))
        return [];
      return [
        {
          type: "rtl",
          source,
          vector,
          op,
          ok: e.verdict === "Candidate",
          regression: e.regressions > 0,
        },
      ];
    });
  }
  function teachOrder(rows, b, changes) {
    if (!b.bad.length || !rows.length) return changes;
    const vector = profile(b);
    const evidence = new Map();
    for (const x of rows) {
      if (
        x.type !== "rtl" ||
        !Array.isArray(x.vector) ||
        x.vector.length !== vector.length
      )
        continue;
      const distance = vector.reduce(
        (d, v, i) => d + Math.abs(v - x.vector[i]),
        0,
      );
      if (distance > 10) continue;
      const w = 1 / (1 + distance / 3);
      const t = evidence.get(x.op) || { wins: 0, losses: 0, sum: 0, weight: 0 };
      t[x.ok ? "wins" : "losses"]++;
      t.sum += w * (x.ok ? 1 : x.regression ? -1 : -0.6);
      t.weight += w;
      evidence.set(x.op, t);
    }
    const score = (x) => (x.history?.score || 0) + (x.preferred ? 0.12 : 0);
    return changes
      .map((e) => {
        const t = evidence.get(operation(e));
        return t
          ? {
              ...e,
              history: {
                wins: t.wins,
                losses: t.losses,
                score: t.sum / (1 + t.weight),
              },
            }
          : e;
      })
      .sort((a, b) => b.score - a.score || score(b) - score(a));
  }
  function shape(d, p) {
    return {
      type: "soc",
      kind: d.spec.kind,
      target: d.spec.target,
      bits: d.spec.bits,
      frac: d.f,
      lanes: p.lanes,
      pipe: p.pipe,
      sync: !!p.sync,
      dimensions: d.layers.flatMap((l) => [l.k, l.n]),
    };
  }
  function designRows(rows) {
    return rows.flatMap((x) => {
      if (
        !x.checks ||
        !x.count ||
        !x.use ||
        !(x.state === "Fits" || x.state.startsWith("Over "))
      )
        return [];
      return [
        {
          ...shape(x.design, x.plan),
          ok: x.state === "Fits",
          cycles: x.cycles,
          activity: Math.round(x.activity / x.count),
          peak: Math.round(1000 * x.peak) / 1000,
        },
      ];
    });
  }
  function prioritize(rows, d, plans, goal) {
    const options = plans.map((plan) => {
      const s = shape(d, plan);
      const matches = [];
      for (const x of rows) {
        if (
          x.type !== "soc" ||
          ["kind", "target", "bits", "frac", "lanes", "pipe", "sync"].some(
            (k) => s[k] !== x[k],
          ) ||
          !Array.isArray(x.dimensions) ||
          s.dimensions.length !== x.dimensions.length
        )
          continue;
        const dist = s.dimensions.reduce(
          (t, n, i) => t + Math.abs(Math.log2(n / x.dimensions[i])),
          0,
        );
        if (dist <= 1) matches.push({ x, w: 1 / (1 + dist * 3) });
      }
      if (!matches.length) return { plan };
      const weight = matches.reduce((v, m) => v + m.w, 0);
      const avg = (k) =>
        matches.reduce((v, m) => v + m.w * Number(m.x[k]), 0) / weight;
      return {
        plan,
        estimate: {
          fit: avg("ok"),
          cycles: avg("cycles"),
          peak: avg("peak"),
          activity: avg("activity"),
          cases: matches.length,
        },
      };
    });
    const metric = ["peak", "activity"].includes(goal) ? goal : "cycles";
    const tier = (x) => (!x.estimate ? 1 : x.estimate.fit >= 0.5 ? 0 : 2);
    return options.sort(
      (a, b) =>
        tier(a) - tier(b) ||
        (a.estimate && b.estimate
          ? a.estimate[metric] - b.estimate[metric]
          : 0),
    );
  }
  function firmware(trace, d) {
    if (!trace.cycles || !trace.checks) return "";
    const tag = trace.trap
      ? "CPU trap"
      : trace.ok
        ? "Passed"
        : trace.bad?.some((x) => x.signal === "result_writes")
          ? "Result writes"
          : trace.bad?.some((x) => x.signal === "input_writes")
            ? "Input writes"
            : "Check mismatch";
    const hint = {
      "CPU trap":
        "Check alignment, access permissions and the last bus address.",
      "Result writes":
        "Check completion polling and store each score starting at 0x200.",
      "Input writes":
        "Write each input to 0x500 + 4i before starting the core.",
      "Check mismatch": "Compare the first failed check to the bus trace.",
    };
    const s = state();
    if (!s.enabled) return "";
    const old = s.rows.filter(
      (x) => x.type === "firmware" && x.kind === d.spec.kind && x.tag === tag,
    );
    record([
      {
        type: "firmware",
        kind: d.spec.kind,
        tag,
        ok: trace.ok,
        cycles: trace.cycles,
        checks: trace.checks,
      },
    ]);
    return trace.ok
      ? ""
      : (old.length ? " · Seen before. " : " · ") + hint[tag];
  }
  async function lab(iv, progress, models) {
    const samples = [],
      holdout = [];
    let step = 0;
    for (const width of [3, 4]) {
      for (const mode of ["AND", "OR", "XOR"])
        for (const op of ["&", "|", "^"]) {
          if (I.ops[mode] === op) continue;
          progress(++step);
          const files = {
            "trial.sv":
              "module trial(input [" +
              (width - 1) +
              ":0] a, input [" +
              (width - 1) +
              ":0] b, output [" +
              (width - 1) +
              ":0] y); assign y=a " +
              op +
              " b; endmodule",
          };
          files["tb.sv"] = I.bench(I.parse(files).get("trial"), mode);
          const run = async (f) =>
            R.analyze(await iv.run(R.options(f, "silicon_tb", false)));
          const b = await run(files);
          if (b.status !== "Failed" || !b.bad.length)
            throw Error("Expected a failing baseline.");
          const study = await I.experiment(
            files,
            I.parse(files).get("silicon_tb"),
            b,
            run,
            () => {},
            models,
          );
          if (
            study.results.length !== 2 ||
            !study.results.some((x) => x.verdict === "Candidate") ||
            !study.results.some((x) => x.verdict === "Still fails")
          )
            throw Error("Incomplete calibration trials.");
          if (width === 3) samples.push(...repairRows(b, study, "lab"));
          else holdout.push({ b, results: study.results });
        }
    }
    const hits = (rows) =>
      holdout.filter(
        ({ b, results }) =>
          teachOrder(rows, b, results)[0].verdict === "Candidate",
      ).length;
    return {
      samples,
      base: hits([]),
      trained: hits(samples),
      tests: holdout.length,
    };
  }
  return {
    state,
    persist,
    memory,
    record,
    merge,
    repairRows,
    teachOrder,
    designRows,
    prioritize,
    firmware,
    lab,
    warning: () => warning,
  };
})();
if (typeof module !== "undefined") module.exports = Intelligence;

function learningPanel() {
  const api = Intelligence;
  const card = $("learning");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "learnOpen";
  card.append(button);
  function update() {
    const s = api.state();
    button.innerHTML =
      '<span class="learnDot ' +
      (s.enabled ? "on" : "") +
      '"></span><span><strong>Silicon Intelligence</strong><small>' +
      (s.enabled
        ? "Learning locally · " +
          s.rows.length +
          (s.rows.length === 1 ? " case" : " cases")
        : "Learning off · Manage") +
      "</small></span><span>→</span>";
  }
  update();
  button.onclick = () => {
    const dlg = document.createElement("dialog");
    dlg.id = "learnDialog";
    dlg.setAttribute("aria-labelledby", "learnTitle");
    dlg.innerHTML = `<div class="between"><h2 id="learnTitle">Silicon Intelligence Engine</h2><button id="learnClose">Close</button></div>
 <p>Learn from future repair trials, firmware checks and FPGA comparisons across projects on this browser. History guides which designs and repairs to try first. Every recommendation still needs a fresh run.</p>
 <label class="learnToggle"><input type="checkbox" id="learnOpt"> Learn on this device</label>
 <div id="learnStats" class="metrics10"></div>
 <section><h2>Repair calibration</h2><p>Simulate six faulty 3-bit circuits, then test the ranking on six 4-bit versions of the same AND, OR and XOR faults. Only training outcomes are saved. This small test measures the first repair tried.</p>
 <div class="row"><button class="dark" id="learnRun">Train and evaluate</button><button hidden id="learnStop">Stop</button></div><div role="status" id="learnMsg"></div></section>
 <details><summary>Evidence and privacy</summary><p>RTL repair uses similarity between rounded failure patterns. FPGA search uses matching schedule and board history from similar layer sizes. Firmware remembers recurring check failures. Repeated identical cases count once. Storage is capped at 256 cases.</p>
 <p>Learning stores operation categories, binned comparisons, dimensions, counts, outcomes and timestamps separately from saved projects. It excludes code, prompts, filenames, raw vectors, weights and logs. Pausing keeps the history without using it. Clear it here even if you delete a project.</p>
 <div id="learnHistory"></div></details>
 <div class="between"><button id="learnExport">Export evidence</button><button id="learnClear">Clear history</button></div>`;
    document.body.append(dlg);
    const opt = $("learnOpt"),
      run = $("learnRun"),
      halt = $("learnStop"),
      msg = $("learnMsg"),
      clear = $("learnClear"),
      download = $("learnExport");
    let working = false,
      engine,
      id = 0;
    function paint() {
      const s = api.state(),
        rows = s.rows;
      opt.checked = s.enabled;
      opt.disabled = working;
      run.disabled = working || !s.enabled;
      halt.hidden = !working;
      clear.disabled = download.disabled = working || !rows.length;
      $("learnStats").innerHTML = [
        ["Repair trials", rows.filter((x) => x.type === "rtl").length],
        ["SoC trials", rows.filter((x) => x.type === "soc").length],
        ["Firmware", rows.filter((x) => x.type === "firmware").length],
      ]
        .map(([l, n]) => "<div>" + l + "<br><strong>" + n + "</strong></div>")
        .join("");
      const history = $("learnHistory");
      history.replaceChildren();
      for (const x of rows.slice(-24).reverse()) {
        const line = document.createElement("p");
        const info =
          x.type === "rtl"
            ? x.op + " · " + x.source
            : x.type === "soc"
              ? x.kind +
                " · " +
                x.target +
                " · " +
                x.lanes +
                " lanes · " +
                (x.pipe ? "registered" : "direct") +
                " · " +
                x.cycles +
                " cycles"
              : x.kind + " · " + x.tag;
        line.textContent =
          info +
          " · " +
          (x.ok ? "Passed" : x.type === "soc" ? "Over capacity" : "Failed");
        history.append(line);
      }
      if (api.warning()) msg.textContent = api.warning();
      update();
    }
    function stop() {
      id++;
      engine?.terminate();
      engine = null;
      working = false;
    }
    dlg.onclose = () => {
      stop();
      dlg.remove();
      update();
    };
    $("learnClose").onclick = () => dlg.close();
    halt.onclick = () => {
      stop();
      msg.textContent = "Stopped. Calibration discarded.";
      paint();
    };
    opt.onchange = () => {
      api.persist({ ...api.state(), enabled: opt.checked });
      msg.textContent = opt.checked
        ? "Ready. Run calibration or use Find repairs in My RTL."
        : "Paused. History retained.";
      paint();
    };
    clear.onclick = () => {
      if (confirm("Delete all Silicon Intelligence cases from this browser?")) {
        api.persist({ enabled: opt.checked, rows: [] });
        msg.textContent = "History cleared.";
        paint();
      }
    };
    download.onclick = () =>
      saveLab(
        "silicon-evidence.json",
        JSON.stringify({ version: "2.1", cases: api.state().rows }, null, 2),
      );
    run.onclick = async () => {
      const token = ++id;
      working = true;
      paint();
      msg.textContent = "Loading local simulator…";
      try {
        const [{ Icarus }, { models }] = await Promise.all([
          import("./icarus/dist/browser.js"),
          fetch("./ranker.json").then((r) => r.json()),
        ]);
        if (id !== token) return;
        const iv = await Icarus.load();
        if (id !== token) {
          iv.terminate();
          return;
        }
        engine = iv;
        const r = await api.lab(
          iv,
          (i) => {
            if (id !== token) throw Error("Stopped");
            msg.textContent = "Simulating fault " + i + " of 12…";
          },
          models,
        );
        if (id !== token) return;
        if (!api.record(r.samples))
          throw Error(
            "No calibration saved. Check learning settings and available storage.",
          );
        msg.textContent =
          "First-try repairs · bundled ranker " +
          r.base +
          "/" +
          r.tests +
          " · bundled plus calibration " +
          r.trained +
          "/" +
          r.tests +
          ". Saved 3-bit evidence only.";
      } catch (e) {
        if (id === token) msg.textContent = e.message;
      } finally {
        if (id === token) {
          stop();
          paint();
        }
      }
    };
    paint();
    dlg.showModal();
  };
}

const BenchmarkUI = (() => {
  const B = Benchmark,
    el = (id) => document.getElementById("bm" + id),
    name = (k) => B.catalog[k][0];
  let db,
    worker,
    watch,
    rows = [],
    seed = 33,
    scope = "all",
    selected = "frame",
    variant = "history",
    userFiles,
    userRows = [],
    tab = "suite",
    session = 0;
  function stop() {
    session++;
    if (worker) {
      worker.terminate();
      worker = null;
    }
    clearTimeout(watch);
  }
  function save(bytes, file) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes]));
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  function status(s) {
    el("Status").textContent = s;
  }
  function run(data, receive, finish) {
    stop();
    const id = session;
    status("Starting Icarus Verilog…");
    const w = (worker = new Worker("benchmark-worker.js"));
    function locked(flag) {
      document
        .querySelectorAll("#bm [data-lock]")
        .forEach((n) => (n.disabled = flag));
      el("Stop").hidden = !flag;
      el("Progress").hidden = !flag;
    }
    locked(true);
    const end = (msg) => {
      if (id !== session) return;
      stop();
      locked(false);
      if (el("Zip")) el("Zip").disabled = !rows.length;
      status(msg);
      finish();
    };
    function arm() {
      clearTimeout(watch);
      watch = setTimeout(
        () => end("Run timed out. Partial results only."),
        30000,
      );
    }
    arm();
    el("Stop").onclick = () => end("Stopped. Partial results only.");
    w.onerror = (e) => end(e.message || "Simulator unavailable.");
    w.onmessage = ({ data: m }) => {
      if (id !== session) return;
      arm();
      if (m.error) return end(m.error);
      if (m.done) {
        return end("Run complete");
      }
      if (m.label) status((m.key ? name(m.key) + "  /  " : "") + m.label);
      receive(m);
    };
    w.postMessage(data);
  }
  async function open() {
    const token = ++session;
    $("workspace").innerHTML = `<div id="bm">
<div class="between"><div><div class="bmTag">VERIFICATION &nbsp; / &nbsp; v3.3</div><h1>RTL benchmarks</h1></div>
<div class="bmTabs"><button data-lock id="bmSuite">Open RTL</button><button data-lock id="bmMine">My regression</button></div></div>
<div id="bmSetup"></div>
<div class="between bmLine"><span id="bmStatus" role="status">Loading pinned sources…</span><button id="bmStop" hidden>Stop run</button></div>
<progress id="bmProgress" hidden></progress>
<div id="bmResults"></div></div>`;
    el("Suite").onclick = () => {
      tab = "suite";
      show();
    };
    el("Mine").onclick = () => {
      tab = "mine";
      show();
    };
    try {
      db ??= await fetch("benchmarks.json").then((r) => {
        if (!r.ok) throw Error("Could not load benchmark sources.");
        return r.json();
      });
      if (session === token) show();
    } catch (e) {
      if (session === token) status(e.message);
    }
  }
  function show() {
    if (!db) return;
    for (const id of ["Suite", "Mine"])
      el(id).setAttribute("aria-pressed", String(id.toLowerCase() === tab));
    if (tab === "mine") return own();
    const count = scope === "all" ? 49 : B.variants(db, scope).length;
    el("Setup").innerHTML =
      `<div class="bmHero"><div><strong>Replay real hardware failures</strong><p>Run pinned RTL against independent checks. Compare historical revisions and single-source mutations.</p></div>
<div class="bmControls"><label>Workload<select data-lock id="bmScope"><option value="all">All 9 workloads</option>${Object.keys(
        db,
      )
        .map((k) => `<option value="${k}">${name(k)}</option>`)
        .join("")}</select></label>
<label>Seed<input data-lock id="bmSeed" type="number" min="1" max="4294967295" step="1" required value="${seed}"></label>
<button data-lock class="bmPrimary" id="bmRun">Run ${count} simulations ↗</button></div></div>`;
    el("Scope").value = scope;
    el("Scope").onchange = (e) => {
      scope = e.target.value;
      rows = [];
      selected = scope === "all" ? "frame" : scope;
      variant = db[selected].before ? "history" : "M1";
      show();
    };
    el("Seed").onchange = (e) => {
      if (!e.target.reportValidity()) return;
      seed = +e.target.value;
      rows = [];
      layout();
      status("Ready for seed " + seed);
    };
    el("Run").onclick = () => {
      if (!el("Seed").reportValidity()) return;
      seed = +el("Seed").value;
      rows = [];
      const keys = scope === "all" ? Object.keys(db) : [scope];
      layout();
      const bar = el("Progress");
      bar.value = 0;
      bar.max = count;
      run(
        { keys, db, seeds: [seed] },
        (m) => {
          if (m.row) {
            rows.push(m.row);
            bar.value = rows.length;
            summary();
          }
        },
        () => {
          summary();
          detail();
          if (rows.length === count)
            status(
              "Completed " +
                count +
                " simulations   ·   Seed " +
                seed +
                "   ·   Icarus Verilog 12",
            );
        },
      );
    };
    status(
      rows.length
        ? rows.length + " simulations · Seed " + seed
        : "4 repositories   ·   4 historical failures   ·   36 injected faults   ·   Runs on this device",
    );
    layout();
  }
  function layout() {
    el("Results").innerHTML = `<div id="bmMetrics"></div><div class="bmGrid">
<div class="bmCard"><div class="between"><h2>Workloads</h2><button data-lock id="bmZip">Export ZIP ↓</button></div><div id="bmList"></div></div>
<div class="bmCard" id="bmDetail"></div></div>
<details class="bmCard"><summary>How to read these results</summary><p>Each reference must pass before a failure counts. Historical cases use a parent revision and the upstream fix. Mutations change a single source location in the reference. A detection requires a complete run with a mismatch. Unknown outputs count as mismatches. Compile errors, early exits and timeouts do not earn credit.</p><p>Counts measure the strength of these specific testbenches. No AI repair or localization accuracy is implied. The same design can appear in two configurations. Stimuli combine directed cases and seeded variation. The priority encoder always exhausts all 256 inputs. Additional seeds reuse directed cases.</p><p>Use My regression for your own multi-file test suites. Files and results stay in this tab. The ZIP contains each tested variant, bench, input annotations, source provenance and logs, with JSON and CSV summaries.</p></details>`;
    el("Zip").onclick = () =>
      save(B.archive(fflate, db, rows), "silicon-rtl-" + seed + ".zip");
    summary();
    detail();
  }
  const score = (o) => (o.total ? o.hits + " / " + o.total : "—");
  function summary() {
    const m = B.metrics(rows);
    el("Metrics").innerHTML = [
      ["References passed", score(m.reference)],
      ["Historical bugs caught", score(m.history)],
      ["Mutations caught", score(m.mutants)],
      ["Checks executed", m.checks.toLocaleString("en-US")],
    ]
      .map(([k, v]) => `<div><small>${k}</small><strong>${v}</strong></div>`)
      .join("");
    el("Zip").disabled = !rows.length || !!worker;
    el("List").innerHTML = Object.keys(db)
      .filter((k) => scope === "all" || scope === k)
      .map((k) => {
        const subset = rows.filter((x) => x.key === k),
          n = subset.filter((x) => x.status === "Detected").length,
          fail = subset.some((x) =>
            ["Error", "Failed", "Survived"].includes(x.status),
          ),
          total = B.variants(db, k).length;
        return `<button data-lock data-key="${k}" ${worker ? "disabled" : ""} aria-pressed="${selected === k}"><span><b>${name(k)}</b><small>${db[k].before ? "Historical + injected" : "Injected"} · ${total} runs</small></span><em class="${fail ? "warn" : subset.length === total ? "ok" : ""}">${fail ? "Review" : subset.length === total ? n + " / " + (total - 1) : subset.length ? "Running" : "→"}</em></button>`;
      })
      .join("");
    el("List")
      .querySelectorAll("button")
      .forEach(
        (b) =>
          (b.onclick = () => {
            selected = b.dataset.key;
            variant = db[selected].before ? "history" : "M1";
            summary();
            detail();
          }),
      );
  }
  function detail() {
    const k = selected,
      d = db[k],
      vs = B.variants(db, k),
      v = vs.find((a) => a.id === variant),
      b = B.bench(k, seed),
      subset = rows.filter((x) => x.key === k),
      row = subset.find((x) => x.id === variant);
    const link =
      "https://github.com/" +
      d.project +
      (d.commit ? "/commit/" + d.commit : "");
    el("Detail").innerHTML =
      `<div class="between"><h2>${name(k)}</h2><a target="_blank" rel="noopener" href="${link}">${d.project} ↗</a></div>
<p>${B.catalog[k][1]}</p>
<div class="bmVariants">${vs
        .map((t) => {
          const r = subset.find((x) => x.id === t.id);
          return `<button data-lock data-v="${t.id}" aria-pressed="${t.id === variant}">${t.id === "history" ? "Before fix" : t.id === "reference" ? "Reference" : t.id}<small>${r?.status || "Ready"}</small></button>`;
        })
        .join("")}</div>
<div class="between"><b>${v.label}</b><small>${d.main} · ${(variant === "history" ? d.parent : d.commit || d.blob).slice(0, 9)}</small></div>
<div id="bmEvidence"></div>
<details><summary>Inspect source ${v.diff ? "and change" : ""}</summary>${v.diff ? `<pre>${esc(v.diff)}</pre>` : ""}<pre>${esc(v.src)}</pre></details>
<div class="bmActions"><button data-lock id="bmRtl">Open in My RTL ↗</button><button data-lock id="bmEdit">Test a repair</button></div>
<div id="bmCandidate"></div>`;
    el("Detail")
      .querySelectorAll("[data-v]")
      .forEach(
        (btn) =>
          (btn.onclick = () => {
            variant = btn.dataset.v;
            detail();
          }),
      );
    el("Rtl").onclick = () => {
      if (openRTL.status() === "Running")
        return status("Stop the active RTL simulation first.");
      view = "rtl";
      draw();
      openRTL(B.bundle(d, v.src, b.tb));
    };
    el("Edit").onclick = () => editor(d, v, k);
    if (!row)
      el("Evidence").innerHTML =
        `<div class="bmIdle">${b.checks.length} checks per run. Run the suite to see the first divergence and full trace.</div>`;
    else evidence(row, b);
  }
  function evidence(row, b) {
    if (row.error) {
      el("Evidence").innerHTML =
        `<pre>${esc(row.error + "\n" + row.log)}</pre>`;
      return;
    }
    const bad = new Set(row.bad);
    el("Evidence").innerHTML =
      `<div class="bmTrace"><div class="between"><b>${bad.size ? bad.size + " mismatches" : "All checks matched"}</b><small>${row.total} checks</small></div>
<div class="bmStrip">${row.actual.map((_, i) => `<i class="${bad.has(i) ? "bad" : ""}"></i>`).join("")}</div>
<input type="range" aria-label="Inspect check" min="0" max="${row.total - 1}" value="${row.first ?? 0}" id="bmCursor"><div id="bmValues"></div></div>
<details><summary>Simulator output</summary><pre>${esc(row.log)}</pre></details>`;
    const inspect = () => {
      const i = +el("Cursor").value,
        c = b.checks[i];
      el("Values").innerHTML =
        `<div>Check #${i} · ${c.signal} ${i === row.first ? "· first mismatch" : ""}</div><div>${c.input}</div><div>Expected 0x${c.expected} &nbsp; <b class="${bad.has(i) ? "warn" : ""}">Observed 0x${row.actual[i]}</b></div>`;
    };
    el("Cursor").oninput = inspect;
    inspect();
  }
  function editor(d, v, key) {
    el("Candidate").innerHTML =
      `<p>Edit ${d.main} below or load a compatible replacement. Replay the same bench and two additional seeds. Reference sources are unchanged.</p><input data-lock type="file" accept=".v,.sv" id="bmFile"><textarea data-lock spellcheck="false" id="bmCode" aria-label="Candidate source"></textarea><div class="bmActions"><button data-lock id="bmTest">Verify candidate</button><button data-lock id="bmFixed">Load reference</button><button data-lock id="bmDownload">Save RTL</button></div><div id="bmTrials"></div>`;
    const code = el("Code"),
      result = el("Trials");
    code.value = v.src;
    code.oninput = () => result.replaceChildren();
    el("Fixed").onclick = () => {
      code.value = d.files[d.main];
      code.oninput();
    };
    el("Download").onclick = () => save(code.value, d.main);
    el("File").onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > 524288)
        return status("Use up to 512 KiB for a replacement.");
      code.value = await f.text();
      code.oninput();
    };
    el("Test").onclick = () => {
      const seeds = [
        seed,
        (seed % 4294967295) + 1,
        ((seed + 1) % 4294967295) + 1,
      ];
      result.replaceChildren();
      const bar = el("Progress");
      bar.value = 0;
      bar.max = 6;
      let passed = 0;
      run(
        { db, keys: [key], seeds, candidate: code.value },
        ({ row: r }) => {
          if (!r) return;
          bar.value++;
          if (r.id === "candidate") {
            if (r.status === "Passed") passed++;
            const first = B.bench(key, r.seed).checks[r.first];
            result.insertAdjacentHTML(
              "beforeend",
              `<details><summary>Seed ${r.seed} · ${r.status} ${r.error ? esc(r.error) : first ? "· #" + r.first + " expected 0x" + first.expected + " got 0x" + r.actual[r.first] : ""}</summary><pre>${esc(r.log)}</pre></details>`,
            );
          }
        },
        () => {
          if (bar.value === 6)
            status(
              passed + " / 3 candidate runs passed. Bounded simulation only.",
            );
        },
      );
    };
  }
  function own() {
    el("Setup").innerHTML =
      `<div class="bmHero"><div><strong>Run a local regression</strong><p>Load flat RTL files and self-checking benches. Each tb or tb_name module runs as an isolated top.</p></div>
<div class="bmControls"><button data-lock id="bmDemo">Load example</button><button data-lock id="bmImport">Use My RTL</button><button data-lock id="bmPick" class="bmPrimary">Choose files ↑</button><input data-lock hidden multiple type="file" id="bmFiles" accept=".v,.sv,.vh,.svh,.hex,.mem,.dat"></div></div>`;
    el("Results").innerHTML =
      `<div class="bmCard"><h2>Test contract</h2><p>Print one CHECK line per observation. Finish with COMPLETE and the exact number of checks. Values must match textually. Unknown bits fail. Missing checks or an incomplete run are errors.</p>
<pre>CHECK 0 10 sum 12 12
CHECK 1 20 sum 19 19
COMPLETE 2</pre>
<p>Fields are cycle, time, signal, expected and actual. Up to 32 files, 1 MiB total and 16 test modules. Only run trusted HDL.</p>
<div id="bmOwn"></div></div><div id="bmReport"></div>`;
    function load(files) {
      try {
        const tops = B.projectTops(files);
        userFiles = files;
        userRows = [];
        ownList(tops);
      } catch (e) {
        status(e.message);
      }
    }
    el("Demo").onclick = () => load(B.sample);
    el("Import").onclick = () => load({ ...openRTL.snapshot().files });
    el("Pick").onclick = () => el("Files").click();
    el("Files").onchange = async (e) => {
      const files = Array.from(e.target.files);
      if (!files.length) return;
      if (
        files.length > 32 ||
        new Set(files.map((f) => f.name)).size !== files.length ||
        files.reduce((s, f) => s + f.size, 0) > 1048576
      )
        return status("Use up to 32 distinct files totalling 1 MiB.");
      try {
        load(
          Object.fromEntries(
            await Promise.all(files.map(async (f) => [f.name, await f.text()])),
          ),
        );
      } catch (e) {
        status(e.message);
      }
    };
    if (userFiles) ownList(B.projectTops(userFiles));
    else status("Files run locally and stay in this tab.");
  }
  function ownList(tops) {
    status(tops.length + " test modules found");
    el("Own").innerHTML =
      `<p>${Object.keys(userFiles).map(esc).join(" · ")}</p><div class="bmActions"><button data-lock id="bmRegression">Run ${tops.length} benches</button><button data-lock id="bmSource">Download inputs</button><button data-lock id="bmJson">Results JSON</button></div>`;
    el("Source").onclick = () =>
      save(
        fflate.zipSync(
          Object.fromEntries(
            Object.entries(userFiles).map(([k, v]) => [k, fflate.strToU8(v)]),
          ),
        ),
        "rtl-inputs.zip",
      );
    el("Json").onclick = () =>
      save(
        JSON.stringify({ version: "3.3", tops, results: userRows }, null, 2),
        "rtl-results.json",
      );
    function report() {
      el("Json").disabled = !userRows.length || !!worker;
      el("Report").innerHTML = userRows
        .map(
          (r) =>
            `<details class="bmCard"><summary>${esc(r.top)} · ${r.status} · ${r.total || 0} checks ${r.first ? "· " + esc(r.first.signal) + " at cycle " + r.first.cycle : ""}</summary><pre>${esc((r.error || "") + "\n" + r.log)}</pre></details>`,
        )
        .join("");
    }
    report();
    el("Regression").onclick = () => {
      userRows = [];
      const bar = el("Progress");
      bar.max = tops.length;
      bar.value = 0;
      report();
      run(
        { files: userFiles },
        (m) => {
          if (m.custom) {
            userRows.push(m.custom);
            bar.value++;
            report();
          }
        },
        () => {
          report();
          if (userRows.length === tops.length)
            status(
              userRows.filter((r) => r.status === "Passed").length +
                " / " +
                tops.length +
                " benches passed",
            );
        },
      );
    };
  }
  return { open, stop };
})();

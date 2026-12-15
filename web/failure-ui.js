const FailureUI = (() => {
  const F = Failure,
    $f = (id) => document.getElementById("fa" + id),
    fmt = (v) => v.toLocaleString("en-US"),
    pct = (v) => (v * 100).toFixed(1) + "%",
    hex = (v) => v.toString(16).padStart(6, "0"),
    title = (p) => p.title || p.macro;
  let worker,
    timer,
    session = 0,
    db,
    proof,
    history,
    bench,
    manifest,
    tab = 0,
    chosen = 0,
    mut = 0,
    ranking,
    pairs,
    syntheticId = 0;
  function stop() {
    session++;
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }
  function notify(s) {
    if ($f("Msg")) $f("Msg").textContent = s;
  }
  function job(data, callback) {
    stop();
    notify("Running locally…");
    const w = (worker = new Worker("failure-worker.js"));
    const finish = (msg) => {
      if (w !== worker) return;
      stop();
      notify(msg);
    };
    timer = setTimeout(
      () => finish("Time limit reached. Retry with a smaller selection."),
      90000,
    );
    w.onerror = (e) => finish(e.message || "Worker failed.");
    w.onmessage = ({ data: r }) => {
      if (w !== worker) return;
      finish(r.error || r.message || "Completed locally.");
      if (!r.error) callback?.(r);
    };
    w.postMessage(data);
  }
  async function load(path, raw = false) {
    const r = await fetch(path);
    if (!r.ok) throw Error("Cannot load " + path);
    return raw ? r.text() : r.json();
  }
  async function sha(bytes) {
    return Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (n) => n.toString(16).padStart(2, "0"),
    ).join("");
  }
  async function corpus() {
    if (!db) {
      [manifest, proof, history, bench] = await Promise.all(
        [
          "failure-data.json",
          "synthetic-proof.json",
          "history.json",
          "benchmarks.json",
        ].map((k) => load(k)),
      );
      const parts = await Promise.all(
        Array.from({ length: manifest.chunks }, (_, i) =>
          load("failure-" + i + ".txt", true),
        ),
      );
      const bytes = Uint8Array.from(atob(parts.join("")), (c) =>
        c.charCodeAt(0),
      );
      if ((await sha(bytes)) !== manifest.sha256)
        throw Error("Dataset checksum mismatch. Reload the site.");
      db = JSON.parse(fflate.strFromU8(fflate.gunzipSync(bytes)));
    }
    return db;
  }
  async function open() {
    const id = ++session;
    $("workspace").innerHTML =
      `<div id="fa"><div class="between"><div><div class="faTag">SILICON INTELLIGENCE &nbsp; / &nbsp; v3.4</div><h1>Failure Atlas</h1></div><span class="faBadge">● &nbsp; Browser only</span></div>
<div id="faTabs"></div><div role="status" id="faMsg">Checking dataset integrity…</div><div id="faPage"></div></div>`;
    try {
      await corpus();
      if (id === session) draw();
    } catch (e) {
      if (id === session) notify(e.message);
    }
  }
  function draw() {
    stop();
    notify("");
    $f("Tabs").innerHTML = [
      "Project traces",
      "Model scores",
      "Historical fixes",
      "Synthetic cases",
    ]
      .map((t, i) => `<button aria-pressed="${tab === i}">${t}</button>`)
      .join("");
    $f("Tabs")
      .querySelectorAll("button")
      .forEach(
        (b, i) =>
          (b.onclick = () => {
            tab = i;
            draw();
          }),
      );
    [atlas, models, fixes, synthetic][tab]();
  }
  function save(v, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([v]));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  function zip(files, name) {
    save(
      fflate.zipSync(
        Object.fromEntries(
          Object.entries(files).map(([k, s]) => [k, fflate.strToU8(s)]),
        ),
        { level: 1 },
      ),
      name,
    );
  }
  const metrics = (items) =>
    `<div class="faMetrics">${items.map(([v, l]) => `<div><strong>${fmt(v)}</strong><small>${l}</small></div>`).join("")}</div>`;
  function atlas() {
    const ps = db.projects,
      ms = ps.flatMap((p) => p.mutants);
    $f("Page").innerHTML =
      metrics([
        [ps.length, "Open RTL projects"],
        [ms.length, "Distinct injected edits"],
        [ms.reduce((n, m) => n + m.count, 0), "Failing cycles"],
        [ms.filter((m) => m.path.length > 2).length, "Edits in child modules"],
      ]) +
      `<div class="faGrid"><div class="faCard"><div class="between"><h2>Projects</h2><small id="faFound"></small></div>
<input id="faSearch" type="search" placeholder="Search project or module" aria-label="Search project or module">
<select id="faSplit" aria-label="Partition"><option value="">All partitions</option><option>train</option><option>validation</option><option>test</option></select>
<div id="faList"></div></div><div class="faCard" id="faInspector"></div></div>
<div class="faCard"><div class="between"><h2>Dataset v3.4</h2><div class="faActions"><button id="faCsv">All failures CSV ↓</button><button id="faAll">Source dataset ↓</button></div></div><p>Each example is one cycle where the injected revision differs from the original. Repeated cycles from a single edit are correlated. A divergence establishes an observable effect under this stimulus. It does not establish that the original RTL meets its design specification.</p>
<details><summary>Provenance and test method</summary><p>Apache-2.0 sources pinned via the <a href="https://github.com/TinyTapeout/tinytapeout-index/tree/${manifest.index}">Tiny Tapeout index</a>. We compare 384 samples after reset using the same pseudo-random inputs. Capture includes output enable, driven bidirectional bits and output data. Each trace was checked with native and WebAssembly Icarus builds. Cases without a complete known output trace were excluded.</p><pre>SHA-256 ${manifest.sha256}</pre><pre>${esc(db.license)}</pre></details></div>`;
    $f("Csv").onclick = () =>
      job({ action: "csv", projects: ps }, (r) =>
        save(r.csv, "silicon-failures.csv"),
      );
    $f("All").onclick = () =>
      zip(
        {
          "dataset.json": JSON.stringify(db),
          "manifest.json": JSON.stringify(manifest),
          LICENSE: db.license,
        },
        "silicon-failure-data.zip",
      );
    function list() {
      const q = $f("Search").value.trim().toLowerCase(),
        split = $f("Split").value;
      const ids = ps
        .map((_, i) => i)
        .filter((i) => {
          const p = ps[i];
          return (
            (!split || p.split === split) &&
            [title(p), p.macro, p.repo, ...p.mutants.map((m) => m.module)]
              .join(" ")
              .toLowerCase()
              .includes(q)
          );
        });
      $f("Found").textContent = ids.length + " shown";
      if (!ids.includes(chosen) && ids.length) {
        chosen = ids[0];
        mut = 0;
      }
      $f("List").innerHTML = ids
        .map(
          (i) =>
            `<button data-p="${i}" aria-pressed="${i === chosen}"><b>${esc(title(ps[i]))}</b><small>${ps[i].split} · ${ps[i].mutants.length} edits</small></button>`,
        )
        .join("");
      $f("List")
        .querySelectorAll("button")
        .forEach(
          (b) =>
            (b.onclick = () => {
              chosen = +b.dataset.p;
              mut = 0;
              $f("List")
                .querySelector('[aria-pressed="true"]')
                ?.setAttribute("aria-pressed", "false");
              b.setAttribute("aria-pressed", "true");
              inspect();
            }),
        );
      if (ids.length) inspect();
      else {
        stop();
        notify("");
        $f("Inspector").textContent =
          "No matching designs. Clear the search or change partition.";
      }
    }
    $f("Search").oninput = list;
    $f("Split").onchange = list;
    list();
    $f("List")
      .querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }
  function inspect() {
    stop();
    notify("");
    const p = db.projects[chosen],
      m = p.mutants[mut],
      f = F.fingerprint(p, m),
      path = m.path
        .slice(1)
        .map((x) => x[0])
        .join(" → ");
    $f("Inspector").innerHTML =
      `<div class="between"><div class="faTag">${p.shuttle.toUpperCase()} &nbsp; / &nbsp; ${p.split.toUpperCase()}</div><a target="_blank" rel="noopener" href="${esc(p.repo.replace(/\.git$/, ""))}/tree/${p.commit}">Source ${p.commit.slice(0, 8)} ↗</a></div>
<h2>${esc(title(p))}</h2>
<label>Injected fault<select id="faMut">${p.mutants.map((e, i) => `<option value="${i}">#${i} · ${F.kinds[e.kind]} · ${esc(e.lhs)} · line ${e.line}</option>`).join("")}</select></label>
<div class="faPath">${esc(path)}<br><b>${esc(m.module)} · ${esc(m.file)}:${m.line}</b>${m.instances > 1 ? "<br>One of " + m.instances + " elaborated instances. All share this definition." : ""}</div>
<pre class="faDiff"><span>− ${esc(m.rhs)}</span>\n<span>+ ${esc(m.replacement)}</span></pre>
<div class="faScope"><div class="between"><b>Signal fingerprint</b><span>${f.bad.length} / 384 cycles differ</span></div>
<svg viewBox="0 0 610 122" role="img" aria-label="Output XOR by cycle, 24 signal bits">${["Enable", "I/O", "Output"].map((s, k) => `<text x="0" y="${23 + 41 * k}">${s}</text><rect width="540" height="39" x="68" y="${41 * k}" fill="#20394a"/>`).join("")}
<path fill="#bdf88e" d="${f.xor
        .map((n, i) => {
          let s = "";
          for (let k = 0; k < 24; k++)
            if (n & (1 << (23 - k)))
              s +=
                "M" +
                (68 + i * 1.40625) +
                " " +
                (5 * k + Math.floor(k / 8)) +
                "h1.45v4h-1.45Z";
          return s;
        })
        .join("")}"/>
<path id="faPointer" stroke="#ffa774" stroke-width="2" d="M68 0V122"/></svg>
<input type="range" id="faCycle" aria-label="Inspect cycle" min="0" max="383" value="${f.bad[0]}"><div id="faRead"></div></div>
<div class="faActions"><button id="faReplay" class="faMain">Replay both revisions</button><button id="faDiagnose">Diagnose this fault</button><button id="faJump">Next mismatch</button><button id="faZip">Case ZIP ↓</button></div>
<details><summary>How to read the fingerprint</summary><p>Green pixels mark different bits. Orange marks the inspected cycle. Each six-digit hex word packs uio_oe, enabled uio_out and uo_out from left to right. The module and line are the known injection site. A hierarchy path is shown for navigation.</p></details>`;
    $f("Mut").value = mut;
    $f("Mut").onchange = (e) => {
      mut = +e.target.value;
      inspect();
    };
    const read = () => {
      const i = +$f("Cycle").value;
      $f("Pointer").setAttribute(
        "transform",
        "translate(" + i * 1.40625 + ",0)",
      );
      $f("Read").textContent =
        "Cycle " +
        i +
        "  ·  Original " +
        hex(f.a[i]) +
        "  ·  Edited " +
        hex(f.b[i]) +
        "  ·  XOR " +
        hex(f.xor[i]);
    };
    $f("Cycle").oninput = read;
    read();
    $f("Jump").onclick = () => {
      $f("Cycle").value = f.bad.find((x) => x > +$f("Cycle").value) ?? f.bad[0];
      read();
    };
    $f("Replay").onclick = () => job({ p, probe: db.probe, m });
    $f("Diagnose").onclick = () => {
      DiagnosisUI.select(chosen, mut);
      view = "diagnose";
      draw();
    };
    $f("Zip").onclick = () => {
      const files = {
        LICENSE: db.license,
        "case.json": JSON.stringify(
          {
            repo: p.repo,
            commit: p.commit,
            split: p.split,
            macro: p.macro,
            edit: m,
          },
          null,
          2,
        ),
        "README.txt":
          "The edited directory contains a deliberate synthetic fault. In each directory run iverilog -g2012 -s silicon_probe -o sim " +
          Object.keys(p.files)
            .filter((k) => /\.s?v$/.test(k))
            .join(" ") +
          " probe.sv && vvp sim\nEach bench checks its own recorded trace. Compare expected.hex files for divergences. Source paths are relative to src/ in the upstream repository.",
      };
      for (const [dir, edit] of [
        ["reference", null],
        ["edited", m],
      ])
        for (const [k, v] of Object.entries(F.bundle(p, db.probe, edit)))
          files[dir + "/" + k] = v;
      zip(files, p.macro + "-" + mut + ".zip");
    };
  }
  function models() {
    const ps = db.projects;
    $f("Page").innerHTML =
      metrics(
        ["train", "validation", "test"]
          .map((k) => [ps.filter((p) => p.split === k).length, k + " projects"])
          .concat([[4, "Fault classes"]]),
      ) +
      `<div class="faCard"><div class="between"><h2>Predict the injected operation</h2><button class="faMain" id="faTrain">Train and score</button></div>
<p>Models see only original and edited output traces. Each distinct mutation counts once. Dataset partitions share no repository owners or identical reference traces. Synthetic cases and historical fixes are excluded.</p><div id="faBoard"></div></div>`;
    function train() {
      job({ action: "rank", projects: ps }, (r) => {
        ranking = r.ranking;
        render(0);
      });
    }
    function render(i) {
      const { board, train } = ranking,
        model = board[i];
      $f("Board").innerHTML =
        `<div class="faTable"><table><thead><tr><th>Model</th><th>Validation F1</th><th>Test F1</th><th>Test accuracy</th><th>Correct</th></tr></thead><tbody>${board.map((r, j) => `<tr><td><button data-i="${j}" aria-pressed="${i === j}">${esc(r.name)}</button></td><td>${pct(r.validation.f1)}</td><td>${pct(r.test.f1)}</td><td>${pct(r.test.accuracy)}</td><td>${r.test.hits} / ${r.test.n}</td></tr>`).join("")}</tbody></table></div>
<p>Ranked by validation macro F1. The first row is selected before test scoring. Trained on ${train} edits, validated on ${model.validation.n} and tested on ${model.test.n}. Accuracy describes edit classification, not fault localization or repair.</p>
<div class="between"><h2>${esc(model.name)} · test errors</h2><button id="faScores">Scores JSON ↓</button></div>
<p>Rows show the injected operation. Columns show the prediction.</p>
<div class="faTable"><table><thead><tr><th>Actual / predicted</th>${F.kinds.map((k) => `<th>${k}</th>`).join("")}</tr></thead><tbody>${model.test.matrix.map((r, j) => `<tr><th>${F.kinds[j]}</th>${r.map((x, k) => `<td class="${j === k ? "faHit" : ""}">${x}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      $f("Board")
        .querySelectorAll("[data-i]")
        .forEach((b) => (b.onclick = () => render(+b.dataset.i)));
      $f("Scores").onclick = () =>
        save(
          JSON.stringify(
            { sha256: manifest.sha256, classes: F.kinds, ...ranking },
            null,
            2,
          ),
          "silicon-scores.json",
        );
    }
    $f("Train").onclick = train;
    if (ranking) render(0);
    else train();
  }
  function fixes() {
    const keys = Object.keys(bench).filter((k) => bench[k].before);
    $f("Page").innerHTML =
      `<div class="faCard"><div class="between"><h2>Historical regressions</h2><button class="faMain" id="faRun">Replay four fixes</button></div>
<p>Replay the upstream parent and fixed source against the same independent checks, seed 33. These are documented changes from verilog-axis.</p><div id="faPairs"></div></div>
<div class="faCard"><div class="between"><h2>Historical edit candidates</h2><button id="faHistory">Export JSON ↓</button></div>
<p>${history.rows.length} token changes mined from fix-labelled commits. These are unverified leads and do not contribute to benchmark scores.</p>
<div class="faTable"><table><thead><tr><th>Commit</th><th>File</th><th>Removed</th><th>Added</th></tr></thead><tbody>${history.rows.map(([repo, sha, file, x, y]) => `<tr><td><a href="https://github.com/${esc(repo)}/commit/${sha}" target="_blank" rel="noopener">${sha.slice(0, 8)} ↗</a></td><td>${esc(file)}</td><td>${esc(x) || "—"}</td><td>${esc(y) || "—"}</td></tr>`).join("")}</tbody></table></div></div>`;
    const render = () => {
      $f("Pairs").innerHTML = keys
        .map((k) => {
          const r = pairs?.find((x) => x.key === k),
            d = bench[k];
          return `<details><summary>${Benchmark.catalog[k][0]} · ${r ? "Failure reproduced, fixed revision passed" : "View upstream patch"}</summary><p>${Benchmark.catalog[k][1]}</p>
<a href="https://github.com/${d.project}/commit/${d.commit}" target="_blank" rel="noopener">${d.parent.slice(0, 8)} → ${d.commit.slice(0, 8)} ↗</a>
${r ? `<p>First mismatch #${r.first} · Expected 0x${r.expected}, saw 0x${r.observed}. Fixed revision passed all ${r.total} checks.</p>` : ""}<pre>${esc(d.diff)}</pre></details>`;
        })
        .join("");
    };
    render();
    $f("Run").onclick = () => {
      pairs = null;
      render();
      job({ action: "history", db: bench }, (r) => {
        pairs = r.pairs;
        render();
      });
    };
    $f("History").onclick = () =>
      save(JSON.stringify(history, null, 2), "upstream-edits.json");
  }
  function synthetic() {
    $f("Page").innerHTML =
      metrics([
        [proof.total, "Generated faults"],
        [proof.groups, "Parameter sets"],
        [32, "Inputs per variant"],
        [proof.outputs, "Output words checked"],
      ]) +
      `<div class="faCard"><div class="between"><h2>Synthetic pipeline controls</h2><button id="faSynthCsv">All synthetic CSV ↓</button></div>
<p>One four-stage pipeline template, four fault locations per parameter set. A JavaScript oracle and native Icarus verified each variant. Separate from the real-project leaderboard.</p>
<div class="faActions"><label>Case ID (0–99999) <input type="number" id="faNum" min="0" max="99999" value="${syntheticId}" required></label><button id="faFind">Inspect case</button><button id="faProof">Batch hashes ↓</button></div><div id="faSynthetic"></div></div>`;
    function select() {
      if (!$f("Num").reportValidity()) return;
      stop();
      notify("");
      syntheticId = +$f("Num").value;
      let row;
      for (const r of Research.stream(proof.total, proof.seed))
        if (r.id === syntheticId) {
          row = r;
          break;
        }
      const first = row.actual.findIndex((v, i) => v !== row.expected[i]);
      $f("Synthetic").innerHTML =
        `<h2>Stage ${row.stage} · ${Research.faults[row.kind]}</h2><p>Group ${row.group} · ${row.split} · First mismatch at input ${row.inputs[first]}. Expected ${row.expected[first]}, observed ${row.actual[first]}.</p><pre>${esc(Research.rtl(row))}</pre><button class="faMain" id="faRecheck">Replay case</button>`;
      $f("Recheck").onclick = () => job({ action: "proof", row });
    }
    $f("Find").onclick = select;
    select();
    $f("Proof").onclick = () =>
      save(JSON.stringify(proof, null, 2), "simulation-hashes.json");
    $f("SynthCsv").onclick = () =>
      job({ action: "synthetic", seed: proof.seed, total: proof.total }, (r) =>
        save(r.csv, "synthetic-controls.csv"),
      );
  }
  return { open, stop, corpus, zip };
})();

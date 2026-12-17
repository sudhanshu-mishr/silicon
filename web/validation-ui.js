const ValidationUI = (() => {
  let worker,
    timer,
    assembly = Pipeline.demo,
    fault = "none",
    files = { "demo.v": Crossing.sample },
    top = "crossing",
    tab = location.hash === "#validate" ? 1 : 0,
    report;
  const tabs = [
    "Repair",
    "Regression replay",
    "RISC-V pipeline",
    "Clock crossings",
  ];
  const table = (labels, rows) =>
    `<div class="vScroll"><table><thead><tr>${labels.map((x) => `<th>${x}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((v) => `<td>${esc(v ?? "—")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const note = (s, bad = false) =>
    `<p class="vNote ${bad ? "vBad" : ""}">${esc(s)}</p>`;
  const json = (x) => JSON.stringify(x, null, 2);
  function stop() {
    worker?.terminate();
    worker = null;
    clearTimeout(timer);
  }
  function finish(msg = "") {
    stop();
    $("vControls").disabled = false;
    $("vCancel").hidden = true;
    $("vStatus").textContent = msg;
  }
  function run(data, done) {
    stop();
    $("vControls").disabled = true;
    $("vStatus").textContent = "Loading local tools…";
    $("vCancel").hidden = false;
    try {
      worker = new Worker("validation-worker.js");
      timer = setTimeout(
        () => finish("Stopped after two minutes. Try a smaller design."),
        120000,
      );
      worker.onerror = (e) => finish(e.message || "Worker failed");
      worker.onmessage = ({ data: d }) => {
        if (d.message) {
          $("vStatus").textContent = d.message;
          return;
        }
        finish(d.error);
        if (!d.error)
          try {
            done(d.result);
          } catch (e) {
            finish(e.message);
          }
      };
      worker.postMessage(data);
    } catch (e) {
      finish(e.message);
    }
  }
  function open() {
    stop();
    $("workspace").innerHTML =
      `<div id="dg" class="vLab"><header><div><div class="faTag">SILICON AI &nbsp; / &nbsp; 3.9</div><h1>Validation lab</h1></div><small>Runs locally in this browser</small></header>
<div class="dgRow vTabs">${tabs.map((t, i) => `<button aria-pressed="${i === tab}">${t}</button>`).join("")}</div>
<section><fieldset id="vControls"></fieldset><div class="dgRow"><span role="status" id="vStatus"></span><button hidden id="vCancel">Cancel</button></div></section><div id="vResult"></div></div>`;
    document.querySelectorAll(".vTabs button").forEach(
      (b, i) =>
        (b.onclick = () => {
          tab = i;
          open();
        }),
    );
    $("vCancel").onclick = () => finish("Cancelled");
    [() => ReviewUI.open(run), replay, pipeline, cdc][tab]();
  }
  function replay() {
    $("vControls").innerHTML =
      `<h2>Can the engine find a historical bug?</h2><p>Give the frozen v3.7 engine four checks per case. Compare its line rankings with two simple baselines, then retest proposed fixes on expanded inputs.</p>
<div class="vCards"><div><b>SERV · RISC-V</b><p>Immediate decoding and register writes. Two fixes from a project absent from the recorded training sets.</p></div><div><b>UART · prior project exposure</b><p>Transmit and receive bit order from one revision. This repository appears in earlier training data.</p></div></div>
<button id="vPlay" class="dgPrimary">Replay four cases</button> <small> Icarus Verilog · 16 initial checks → 648 expanded</small>`;
    $("vPlay").onclick = () => {
      report = null;
      $("vResult").innerHTML = "";
      run({ mode: "bench" }, showReport);
    };
    if (report) showReport(report);
  }
  function showReport(data) {
    report = data;
    const { rows, db } = data;
    const ok = rows.filter((r) => r.count);
    $("vResult").innerHTML =
      `<section><div class="dgRow"><h2>${ok.length} reproduced · ${ok.filter((r) => r.verified).length} repairs passed expanded checks</h2><button id="vExport">Export evidence</button></div><p>Rank of the first changed line in the affected file. Lower is better. A dash means unavailable or outside the candidate list.</p>
${table(
  [
    "Module",
    "Initial failures",
    "Expanded failures",
    "Source order",
    "Signal distance",
    "v3.7",
    "Trials",
    "Search ms",
  ],
  rows.map((r, i) => [
    db[i].top,
    r.count ? r.small + "/4" : null,
    r.count ? r.bad + "/" + r.count : null,
    r.source,
    r.cone,
    r.engine,
    r.attempts,
    r.searchMs,
  ]),
)}
<p>Each reproduced case fails on the parent revision and passes on the upstream fix. Search time depends on your device. Timing excludes upstream replay.</p>
${rows
  .map((r, i) => {
    const d = db[i],
      f = r.first;
    return `<details><summary>${esc(d.title)} · ${r.error ? "Error" : r.verified ? "Passed retest" : "Unresolved"}</summary>${r.error ? note(r.error, true) : ""}${f ? note(`${f.signal} at cycle ${f.cycle} · expected ${f.expected}, observed ${f.actual}`, true) : ""}<p>${esc(d.file)} · changed parent lines ${d.sites.join(", ")} · <a href="https://github.com/${d.repo}/commit/${d.commit}" target="_blank" rel="noopener">Review upstream change ↗</a></p></details>`;
  })
  .join("")}</section>`;
    $("vExport").onclick = () => {
      const zip = { "results.json": json(rows) };
      for (const d of db) {
        zip[d.key + "/LICENSE"] = d.license;
        zip[d.key + "/revision.json"] = json({
          repo: d.repo,
          parent: d.parent,
          commit: d.commit,
          sites: d.sites,
        });
        for (const [name, after, full] of [
          ["initial", false, false],
          ["expanded", false, true],
          ["upstream", true, true],
        ])
          for (const [k, v] of Object.entries(Validation.files(d, after, full)))
            zip[d.key + "/" + name + "/" + k] = v;
      }
      FailureUI.zip(zip, "silicon-regressions.zip");
    };
  }
  function verdict(label, m, n) {
    return note(
      label +
        " · " +
        (m
          ? `instruction ${m.i + 1}, ${m.field} expected ${m.expected ?? "—"}, observed ${m.actual ?? "—"}`
          : n + " retirements match"),
      !!m,
    );
  }
  function pipeline() {
    $("vControls").innerHTML =
      `<h2>Find the first wrong instruction</h2><div class="vSplit"><label>RV32I subset<textarea id="vAsm" rows="10" spellcheck="false"></textarea></label>
<div><label>Four-stage timing model<select id="vFault"><option value="none">Normal execution</option><option value="load">Remove load-use stall</option><option value="bypass">Disable forwarding</option><option value="flush">Skip branch flush</option></select></label>
<p>Faults affect only the timing model. Compare the same program with our single-cycle Verilog CPU or import a retirement trace.</p>
<div class="dgRow"><button id="vTrace">Trace cycles</button><button id="vCPU" class="dgPrimary">Run CPU + extra tests</button><button id="vDemo">Reset demo</button></div>
<details><summary>Import retirement JSON</summary><p>Unsigned pc, rd, value and next per instruction. Include address for memory and store for writes. Include ebreak.</p><input type="file" aria-label="Import retirement JSON" id="vImport" accept=".json"></details></div></div><small>addi · add · sub · xor · or · and · lw · sw · beq · bne · ebreak &nbsp; / &nbsp; 1 KiB aligned RAM · 512 retirements</small>`;
    $("vAsm").value = assembly;
    $("vFault").value = fault;
    const render = () => {
      finish();
      $("vResult").innerHTML = "";
      try {
        const p = Pipeline.run(assembly, fault),
          e = Pipeline.expand(assembly),
          inst = (pc) => (pc == null ? "·" : pc + " " + p.code[pc / 4].s);
        $("vResult").innerHTML =
          `<section>${verdict("Timing model", p.mismatch, p.actual.length)}<div id="vCompare"></div>
<h2>Hazard coverage · ${p.hit.length} → ${e.covered.length} of ${Pipeline.bins.length}</h2>
<p>Functional scenarios in the normal model. The suite adds ${e.tests.length} directed programs to exercise missing scenarios.</p>
${e.tests.map((t) => `<details><summary>+ ${t.gain.join(" · ")}</summary><pre>${esc(t.source)}</pre></details>`).join("")}
<h2>Pipeline timeline</h2>
${table(
  ["Cycle", "Fetch", "Decode", "Execute", "Writeback", "Hazards / control"],
  p.cycles.map((c) => [
    c.cycle,
    ...[c.fetch, c.decode, c.execute, c.write].map(inst),
    [c.action, ...c.events].filter(Boolean).join(" · "),
  ]),
)}
</section>`;
        return e;
      } catch (err) {
        finish(err.message);
      }
    };
    $("vAsm").oninput = () => {
      assembly = $("vAsm").value;
      $("vResult").innerHTML = "";
      finish("Trace cycles to refresh.");
    };
    $("vFault").onchange = () => {
      fault = $("vFault").value;
      render();
    };
    $("vDemo").onclick = () => {
      assembly = Pipeline.demo;
      fault = "none";
      open();
    };
    $("vTrace").onclick = render;
    $("vImport").onchange = async (ev) => {
      const f = ev.target.files[0],
        e = render();
      if (!f || !e) return;
      const out = $("vCompare");
      try {
        if (f.size > 1048576) throw Error("Trace must fit in 1 MiB.");
        const expected = Pipeline.run(assembly).expected;
        out.innerHTML = verdict(
          "Imported trace",
          Pipeline.compare(expected, Pipeline.trace(await f.text())),
          expected.length,
        );
      } catch (err) {
        out.innerHTML = note(err.message, true);
      }
    };
    $("vCPU").onclick = () => {
      const e = render();
      if (!e) return;
      const sources = [assembly, ...e.tests.map((t) => t.source)],
        jobs = sources.map(Pipeline.rtl);
      run({ mode: "cpu", jobs: jobs.map((j) => j.files) }, (raw) => {
        const zip = {};
        $("vCompare").innerHTML =
          raw
            .map((x, i) => {
              const { files, expected } = jobs[i],
                { rows, mismatch } = Pipeline.readRTL(x, expected);
              for (const [k, v] of Object.entries({
                ...files,
                "program.s": sources[i],
                "expected.json": json(expected),
                "actual.json": json(rows),
              }))
                zip["program" + i + "/" + k] = v;
              return verdict(
                i ? "Extra test " + i : "Verilog CPU",
                mismatch,
                rows.length,
              );
            })
            .join("") + '<button id="vZip">Export CPU and traces</button>';
        $("vZip").onclick = () => FailureUI.zip(zip, "silicon-cpu.zip");
      });
    };
    render();
  }
  function cdc() {
    $("vControls").innerHTML =
      `<h2>Inspect register transfers across clocks</h2><p>Yosys elaborates the design and traces register data inputs through combinational logic. Supply synthesizable sources without a testbench.</p>
<div class="dgRow"><label>Design top<input id="vTop"></label><label>Design files<input type="file" multiple accept=".v,.sv,.vh,.svh" id="vFiles"></label><button id="vMine">Use My RTL</button><button id="vReset">Reset demo</button></div>
<details><summary id="vNames"></summary><pre id="vCode"></pre></details><button class="dgPrimary" id="vCheck">Check crossings</button>`;
    $("vTop").value = top;
    $("vTop").oninput = () => {
      top = $("vTop").value.trim();
      $("vResult").innerHTML = "";
    };
    function select(f) {
      RTL.validate(f);
      files = f;
      $("vNames").textContent = Object.keys(f).join(", ");
      $("vCode").textContent = Object.entries(f)
        .map(([k, v]) => "// " + k + "\n" + v)
        .join("\n");
      $("vResult").innerHTML = "";
      finish();
    }
    select(files);
    $("vFiles").onchange = async (ev) => {
      const list = [...ev.target.files],
        el = ev.target;
      if (!list.length) return;
      try {
        if (
          list.length > 32 ||
          list.reduce((n, f) => n + f.size, 0) > 1048576 ||
          new Set(list.map((f) => f.name)).size !== list.length
        )
          throw Error("Choose up to 32 unique files within 1 MiB.");
        const f = Object.fromEntries(
          await Promise.all(list.map(async (f) => [f.name, await f.text()])),
        );
        if (el.isConnected) select(f);
      } catch (e) {
        if (el.isConnected) finish(e.message);
      }
    };
    $("vMine").onclick = () => {
      try {
        select({ ...openRTL.snapshot().files });
      } catch (e) {
        finish(e.message);
      }
    };
    $("vReset").onclick = () => {
      files = { "demo.v": Crossing.sample };
      top = "crossing";
      open();
    };
    $("vCheck").onclick = () => {
      $("vResult").innerHTML = "";
      run({ mode: "cdc", files, top }, (r) => {
        $("vResult").innerHTML =
          `<section><h2>${r.results.length} crossing paths · ${r.regs} register cells</h2><p>${esc(r.domains.join(" · "))}</p>${r.warnings.map((w) => note(w, true)).join("")}
${table(
  [
    "Finding",
    "Register path",
    "Clock edges",
    "Bits",
    "Logic depth",
    "Destination",
  ],
  r.results.map((x) => [
    x.status,
    [x.source, x.target, x.second].filter(Boolean).join(" → "),
    x.from + " → " + x.to,
    x.width,
    x.depth,
    x.location,
  ]),
)}
<p>Review direct paths for pulse loss. Register combinational signals before transfer. Check handshakes or asynchronous FIFOs for buses. A second stage alone cannot establish safe synchronization.</p>
<small>Structural screening only. Clock relationships, external inputs, reset crossings, enables and metastability timing require separate review.</small></section>`;
      });
    };
  }
  return {
    open,
    stop,
    select(i) {
      tab = i;
    },
  };
})();

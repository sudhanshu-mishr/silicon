const ClockUI = (() => {
  const C = Clocked,
    K = Knowledge;
  let spec = { kind: "FIFO", width: 8, size: 4 },
    src = C.generate(spec),
    active = "storage.v",
    dirty = false,
    analysis,
    worker,
    timer,
    undo,
    tab = 0,
    epoch = 0;
  function stop() {
    epoch++;
    worker?.terminate();
    worker = null;
    clearTimeout(timer);
  }
  function restore(v) {
    stop();
    spec = { kind: "FIFO", width: 8, size: 4 };
    dirty = false;
    analysis = undo = null;
    tab = 0;
    if (v)
      try {
        C.describe(v.spec);
        RTL.validate(v.files);
        if (C.files.every((f) => typeof v.files[f] === "string")) {
          spec = v.spec;
          src = Object.fromEntries(C.files.map((f) => [f, v.files[f]]));
          dirty = true;
          return;
        }
      } catch {}
    src = C.generate(spec);
  }
  function status(t) {
    $("diStatus").textContent = t;
    $("diStatus").classList.toggle("running", !!worker);
  }
  function store(action, v) {
    try {
      K.change(localStorage, action, v);
      return true;
    } catch (e) {
      status("Memory unavailable · " + e.message);
      return false;
    }
  }
  function memory() {
    const m = K.current();
    return `<h2>Engineering memory</h2><p>${m.enabled ? "On · " + m.cases.length + " repairs · " + m.boards.length + " board results" : "Off · no repair or board history retained"}</p>
 <p>Local to this browser across projects. Saves only cases you approve, up to 64 of each type. Repairs include block settings, signal statistics, edit category, failing cycle and corrected module. Board entries contain profile, build ID, match counts and optional energy. No source code.</p>
 <button id="ckConsent">${m.enabled ? "Disable & erase history" : "Enable local memory"}</button>
 ${m.cases
   .slice()
   .reverse()
   .map(
     (r) =>
       `<details><summary>${esc(r.kind)} · ${C.files[r.label]} · cycle ${r.cycle}</summary><p>${esc(r.signal)} diverged. ${Experience.reasons[r.category] || C.why[r.label]} Replacement passed ${r.checks} checks.</p></details>`,
   )
   .join("")}
 ${m.boards.map((v) => `<p>${esc(v.profile)} · 0x${v.id.toString(16)} · ${v.matched}/${v.total} matched · ${v.energy ?? "—"} nJ/op</p>`).join("")}`;
  }
  function review() {
    const m = K.current(),
      a = analysis;
    const cases = m.cases.filter((c) => c.kind === spec.kind);
    const tip = cases.length
      ? `<p>Past repairs · ${cases.length} for ${spec.kind}. Inspect ${[...new Set(cases.map((c) => C.files[c.label]))].join(", ")} first.</p>`
      : "";
    const title = !a
      ? "Ready to verify"
      : a.verified
        ? "All checks passed"
        : a.repair
          ? "Verified replacement"
          : "Unresolved failure";
    const header = `<div class="kicker">DESIGN REVIEW &nbsp; / &nbsp; ${spec.kind}</div><h2>${title}</h2>`;
    const fix = a?.repair;
    return (
      header +
      (a?.fail
        ? `<p>Cycle ${a.fail.cycle} · ${esc(a.fail.signal)} expected ${esc(a.fail.expected)}, observed ${esc(a.fail.actual)}</p>
 <div class="ckPath">${C.signals.map((s, i) => `<button data-node="${i}" class="${a.boundaries[i] ? "ckBad" : ""}">${s} ${a.boundaries[i] ? "×" : "✓"}</button>`).join(" → ")}</div>
 ${
   fix
     ? `<p><b>${fix.file} · line ${fix.line}</b> &nbsp; ${fix.why}</p>
 <pre class="ckPatch">− ${esc(fix.before)}\n+ ${esc(fix.after)}</pre>
 <p>${fix.reused ? "Remembered edit passed both runs. Other lines are preserved." : "First changed line shown. Restoring the entire module passed 48 discovery and 96 regression cycles."}</p>
 <button id="ckApply" class="dark">${fix.reused ? "Apply edit" : "Apply module"}</button> <button id="ckRemember">${m.enabled ? "Save verified repair" : "Enable & save repair"}</button>`
     : "<p>No single generated module replacement passed both runs. Inspect the signal path.</p>"
 }`
        : "") +
      `<p>${C.describe(spec)}</p>${tip}
 <p>${a?.verified ? "576 comparisons passed over 144 cycles." : "The bench checks four boundaries per cycle."} Synchronous reset. Simulation covers selected traces only.</p>`
    );
  }
  function modelPanel() {
    const a = analysis,
      l = a?.learning;
    return `<h2>Repair ranking</h2><p>One graph layer combines each boundary’s mismatch history with its upstream and downstream neighbors. The model orders trials. Icarus verifies the replacement.</p>
 ${a?.ranked ? a.ranked.map((r) => `<div class="diBar">${C.files[r.id]}<progress value="${r.score}" max="1"></progress>${Math.round(r.score * 100)}%</div>`).join("") + "<p>Relative scores, not calibrated probabilities.</p>" : ""}
 ${l ? `<p>${l.used} saved repairs · ${l.adapted ? "local update accepted" : "base weights retained"} · ${l.correct}/${l.total} validation cases ranked correctly.</p>${l.used ? `<p>Saved-case loss · ${l.start.toPrecision(7)} → ${l.bestLoss.toPrecision(7)}</p>` : ""}` : ""}
 <p>Base training used 60 simulated repairs across five templates. Validation and test used 20 each. Templates and fault types recur across splits.</p>`;
  }
  function panel() {
    $("ckBadge").textContent = K.current().enabled
      ? "LOCAL / MEMORY ON"
      : "LOCAL / MEMORY OFF";
    $("ckAdvice").textContent = "";
    const el = $("diPanel");
    el.innerHTML = [review, modelPanel, memory][tab]();
    Array.from($("diTabs").children).forEach((b, i) =>
      b.setAttribute("aria-pressed", tab === i),
    );
    el.querySelectorAll("[data-node]").forEach(
      (b) =>
        (b.onclick = () => {
          active = C.files[+b.dataset.node];
          editor();
        }),
    );
    if ($("ckConsent"))
      $("ckConsent").onclick = () => {
        const on = K.current().enabled;
        if (
          on &&
          !confirm(
            "Erase all local repair and board history and disable learning?",
          )
        )
          return;
        if (store(on ? "forget" : "allow")) {
          if (on) analysis = null;
          panel();
          status(
            on
              ? "History erased · base model restored"
              : "Memory enabled · choose which repairs to save",
          );
        }
      };
    if ($("ckRemember"))
      $("ckRemember").onclick = () => {
        if (!K.current().enabled) {
          if (
            !confirm(
              "Enable local memory across projects? Save this repair’s block settings, boundary statistics, edit category, cycle and corrected module in this browser. No RTL is saved by this action. You can erase history under Memory.",
            )
          )
            return;
          if (!store("allow")) return;
        }
        if (store("repair", analysis.repair.record)) {
          status("Saved locally · run diagnosis to evaluate updated weights");
          panel();
        }
      };
    if ($("ckApply"))
      $("ckApply").onclick = () => {
        const f = analysis.repair.file;
        undo = { ...src };
        src[f] = analysis.repair.replacement;
        dirty = true;
        $("ckFault").selectedIndex = 0;
        active = f;
        analysis = null;
        editor();
        run();
      };
    $("ckUndo").hidden = !undo;
  }
  function gutter() {
    $("diLines").textContent = src[active]
      .split("\n")
      .map((_, i) => i + 1)
      .join("\n");
    $("diLines").scrollTop = $("diCode").scrollTop;
  }
  function editor() {
    $("diFiles").innerHTML = C.files
      .map((f) => `<button aria-pressed="${active === f}">${f}</button>`)
      .join("");
    Array.from($("diFiles").children).forEach(
      (b, i) =>
        (b.onclick = () => {
          active = C.files[i];
          editor();
        }),
    );
    $("diCode").value = src[active];
    gutter();
  }
  function lock() {
    $("diCancel").hidden = !worker;
    document
      .querySelectorAll("#di button:not(#diCancel),#di select,#di textarea")
      .forEach((b) => (b.disabled = !!worker));
  }
  function finish(t) {
    stop();
    panel();
    lock();
    status(t);
  }
  function run() {
    stop();
    analysis = null;
    tab = 0;
    const id = epoch;
    worker = new Worker("design-worker.js");
    panel();
    lock();
    status("Starting Icarus…");
    timer = setTimeout(() => finish("Time limit reached."), 45000);
    worker.onerror = (e) => {
      if (id === epoch) finish(e.message || "Worker error");
    };
    worker.onmessage = ({ data: d }) => {
      if (id !== epoch) return;
      if (d.message) return status(d.message);
      if (d.error) return finish(d.error);
      analysis = d.analysis;
      if (analysis.repair) {
        active = analysis.repair.file;
        editor();
      }
      finish(
        analysis.verified
          ? "Passed · 576 checks"
          : analysis.repair
            ? "Failure reproduced · replacement passed regression"
            : "Unresolved · inspect the first divergence",
      );
    };
    worker.postMessage({
      clocked: { spec, files: src, cases: K.current().cases },
    });
  }
  function open() {
    const options = (a, v) =>
      a
        .map((k) => `<option ${k === v ? "selected" : ""}>${k}</option>`)
        .join("");
    $("workspace").innerHTML =
      `<div id="di"><div class="between"><div><div class="kicker">SILICON AI &nbsp; / &nbsp; 3.0</div><h1>Design Intelligence</h1></div><div class="row"><button id="ckSwitch">Architecture IDE ↗</button><button id="ckZip">Export kit</button></div></div>
 <div class="diCard diBrief"><div class="between"><strong>Sequential RTL</strong><span id="ckBadge" class="kicker">LOCAL &nbsp; / &nbsp; ${K.current().enabled ? "MEMORY ON" : "MEMORY OFF"}</span></div>
 <div class="ckControls"><label>Block<select id="ckKind">${options(C.kinds, spec.kind)}</select></label>
 <label id="ckW">Bits<select id="ckWidth">${options([4, 8, 16], spec.width)}</select></label>
 <label id="ckS"><span>Depth</span><select id="ckSize">${options(
   Array.from({ length: 15 }, (_, i) => i + 2),
   spec.size,
 )}</select></label>
 <label>Starting RTL<select id="ckFault">${options(["Clean", "Gate fault", "Reset fault", "Decode fault", "Wiring fault"], "Clean")}</select></label>
 <button id="ckBuild" class="dark">Generate & verify →</button></div></div>
 <div class="diGrid"><div class="diEditor"><div id="diFiles"></div><div class="diSource"><div id="diLines" aria-hidden="true"></div><textarea id="diCode" wrap="off" spellcheck="false" aria-label="Clocked source"></textarea></div>
 <div class="diFoot"><label>${spec.kind} · system_top</label><button id="ckUndo" hidden>Undo</button><button id="ckWave">My RTL ↗</button><button id="diSim">Diagnose</button></div></div>
 <div class="diCard"><div id="diTabs"><button>Review</button><button>Model</button><button>Memory</button></div><div id="diPanel"></div></div></div>
 <div class="diState"><span id="diStatus" role="status"></span><button hidden id="diCancel">Cancel</button></div>
 <div class="diCard diHelp"><strong>Engineering assistant</strong><p id="ckAdvice"></p><div id="diHints"><button>Explain tradeoffs</button><button>Why did it fail?</button><button>What did we learn?</button></div></div></div>`;
    $("ckKind").onchange = () => {
      const k = $("ckKind").value;
      $("ckW").hidden = k.startsWith("UART") || k === "FSM";
      $("ckS").hidden = k.startsWith("UART");
      $("ckS").querySelector("span").textContent =
        k === "FSM" ? "Timeout" : k === "Pipeline" ? "Stages" : "Depth";
    };
    $("ckKind").onchange();
    $("ckBuild").onclick = () => {
      if (
        dirty &&
        !confirm(
          "Replace the edited sequential files? Export a kit first to keep changes.",
        )
      )
        return;
      const kind = $("ckKind").value;
      spec = {
        kind,
        width: $("ckW").hidden ? 8 : +$("ckWidth").value,
        size: $("ckS").hidden ? 4 : +$("ckSize").value,
      };
      const starter = $("ckFault").selectedIndex;
      src = C.generate(spec, starter - 1);
      dirty = false;
      analysis = undo = null;
      active = "storage.v";
      open();
      $("ckFault").selectedIndex = starter;
      run();
    };
    $("ckSwitch").onclick = () => {
      stop();
      DesignUI.architecture();
    };
    $("diCode").onscroll = (e) => ($("diLines").scrollTop = e.target.scrollTop);
    $("diCode").oninput = (e) => {
      dirty = true;
      analysis = undo = null;
      src[active] = e.target.value;
      gutter();
      panel();
      status("Source changed · run diagnosis");
    };
    $("ckUndo").onclick = () => {
      src = undo;
      undo = null;
      analysis = null;
      editor();
      run();
    };
    $("diSim").onclick = run;
    $("diCancel").onclick = () => finish("Cancelled");
    Array.from($("diTabs").children).forEach(
      (b, i) =>
        (b.onclick = () => {
          tab = i;
          panel();
        }),
    );
    const bundle = () => ({
      ...src,
      "tb.sv": C.bench([
        ...C.vectors(spec, 17, 48),
        ...C.vectors(spec, 991, 96),
      ]),
    });
    $("ckWave").onclick = () => {
      view = "rtl";
      draw();
      openRTL(bundle());
    };
    $("ckZip").onclick = () => {
      const pkg = {
        ...bundle(),
        "review.json": JSON.stringify(
          { spec, contract: C.describe(spec), analysis },
          null,
          2,
        ),
      };
      saveLab(
        "clocked-rtl.zip",
        fflate.zipSync(
          Object.fromEntries(
            Object.entries(pkg).map(([f, v]) => [f, fflate.strToU8(v)]),
          ),
        ),
      );
    };
    Array.from($("diHints").children).forEach(
      (b, i) =>
        (b.onclick = () => {
          const a = analysis;
          $("ckAdvice").textContent =
            i === 0
              ? C.describe(spec)
              : i === 1
                ? a?.repair
                  ? a.repair.why +
                    " Replacing " +
                    a.repair.file +
                    " cleared the mismatch at cycle " +
                    a.fail.cycle +
                    "."
                  : a?.verified
                    ? "No mismatch on these traces."
                    : "Diagnose the current files to identify a failing boundary."
                : K.current().cases.length +
                  " saved cases. The next run retrains on approved cases and checks the resulting model against 20 validation examples.";
        }),
    );
    editor();
    panel();
    lock();
    status(
      "Choose a starting fault to rehearse diagnosis, or edit any module.",
    );
  }
  return { open, restore, stop, snapshot: () => ({ spec, files: { ...src } }) };
})();

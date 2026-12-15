const ScoutUI = (() => {
  const demo = `
module dispatch(
  input clk, reset, request, ack,
  output reg [1:0] state
);
  always @(posedge clk) begin
    if (reset) state <= 0;
    else if (state == 0 && request) state <= 1;
    else if (state == 1 && ack) state <= 2;
    else if (state == 2 && (ack && !ack)) state <= 0;
  end
endmodule
`.trim();
  const sample = () => ({
    files: { "dispatch.sv": demo },
    active: "dispatch.sv",
    top: "dispatch",
    reset: "reset",
    low: false,
    limit: 48,
  });
  let d = sample(),
    worker,
    timer,
    result,
    undo,
    tab = 0,
    generation = 0;
  const tabs = ["Findings", "Tests", "Repair", "PPA"];
  function stop() {
    generation++;
    worker?.terminate();
    worker = null;
    clearTimeout(timer);
  }
  function restore(source) {
    stop();
    d = source || sample();
    result = undo = null;
    tab = 0;
  }
  function go() {
    view = "scout";
    draw();
    window.scrollTo(0, 0);
  }
  function load(files, top) {
    RTL.validate(files);
    const mods = RTL.modules(files).filter((m) => m.score !== 2);
    const first =
      mods.find((m) => m.name === top) ||
      mods.find((m) => m.score === 0) ||
      mods[0];
    if (!first) throw Error("Choose a synthesizable design with a top module.");
    restore({ ...sample(), files, active: first.file, top: first.name });
    const reset = files[first.file].match(/\b(?:rst|reset)_?n?\b/i)?.[0];
    if (reset) {
      d.reset = reset;
      d.low = /n$/i.test(reset);
    }
  }
  function fromRTL() {
    try {
      if (
        !confirm(
          "Replace the scan editor with a copy of My RTL? Files with recognized testbenches will be skipped.",
        )
      )
        return;
      const { files } = openRTL.snapshot();
      load(
        Object.fromEntries(
          Object.entries(files).filter(
            ([k, v]) => !RTL.modules({ [k]: v }).some((m) => m.score === 2),
          ),
        ),
        $("synTop")?.value,
      );
      go();
    } catch (e) {
      alert(e.message);
    }
  }
  function status(message, type = "") {
    $("scanStatus").className = type;
    $("scanStatus").textContent = message;
  }
  function invalidate() {
    stop();
    result = undo = null;
    tab = 0;
    $("scanUndo").hidden = true;
    status("Source or settings changed. Run again to update results.");
    render();
  }
  function showFile(file, line) {
    d.active = file;
    const el = $("scanCode");
    $("scanFile").value = file;
    el.value = d.files[file];
    gutter();
    if (line) {
      const start = el.value
        .split("\n")
        .slice(0, line - 1)
        .reduce((i, s) => i + s.length + 1, 0);
      el.focus();
      el.setSelectionRange(
        start,
        start + el.value.slice(start).split("\n")[0].length,
      );
      el.scrollTop = Math.max(0, (line - 4) * 22);
    }
  }
  function gutter() {
    const el = $("scanCode");
    $("scanNumbers").textContent = Array.from(
      { length: el.value.split("\n").length },
      (_, i) => i + 1,
    ).join("\n");
    $("scanNumbers").scrollTop = el.scrollTop;
  }
  function open() {
    $("workspace").innerHTML = `<div id="scan">
<div class="between"><div><div class="kicker">SINGLE DESIGN &nbsp; / &nbsp; V2.8</div><h1>RTL scan</h1></div><div class="row"><button id="scanSample">Load example</button><button id="scanImport">From My RTL</button><button class="dark" id="scanUpload">↑ Upload files</button><input hidden id="scanPick" type="file" multiple accept=".v,.sv,.vh,.svh"></div></div>
<div id="scanOptions" class="card between"><div class="row"><label>Top module <input id="scanTop" spellcheck="false"></label><label>Reset port <input id="scanReset" spellcheck="false"></label><label>Polarity<select id="scanLow"><option>Active high</option><option>Active low</option></select></label><label>Vectors<select id="scanLimit"><option>24</option><option>48</option><option>96</option></select></label></div><button class="action" id="scanRun">${icon("play")} Run scan</button></div>
<div class="scanLayout"><section class="card scanEditor"><div class="between"><select id="scanFile" aria-label="Design file"></select><div class="row"><button id="scanUndo" hidden>Undo</button><button id="scanSave">Download</button></div></div><div class="scanText"><pre id="scanNumbers"></pre><textarea aria-label="Source code" id="scanCode" spellcheck="false" wrap="off"></textarea></div><div class="between"><span>SystemVerilog · local</span><span id="scanCount"></span></div></section>
<section class="card scanReport"><div class="between"><h2>Analysis</h2><button id="scanStop" hidden>Stop</button><button id="scanExport" hidden>Export report</button></div><p role="status" id="scanStatus"></p><div id="scanSummary"></div><div id="scanTabs"></div><div id="scanBody"></div></section></div>
<details class="card pad"><summary>How to interpret a scan</summary><p>The scanner uses a two-state gate model. It supports combinational logic and one rising-edge clock with synchronous reset. Set the reset name and polarity for clocked designs. Each sequence begins with one reset edge and zero data. Registers are assumed to start at zero. Specify design files only, with up to 32 input bits excluding clock and reset, 32 register bits and 64 output bits.</p>
<p>Small graphs are explored to closure under all data inputs after reset. Larger graphs use sampled vectors only. An absorbing state has no exit with reset released. Confirm whether it is an intentional terminal state. Unreachable encodings can be reserved. Output coverage counts observed zero and one values per output bit. Assertions describe inferred behavior and may preserve existing bugs. Independent requirements remain necessary.</p>
<p>Save project stores sources and settings in this browser. Export includes source code, vectors and findings. The two-revision solver is available under Verify.</p></details></div>`;
    $("scanFile").replaceChildren(
      ...Object.keys(d.files).map((k) => new Option(k, k)),
    );
    $("scanFile").onchange = (e) => showFile(e.target.value);
    $("scanCode").oninput = (e) => {
      d.files[d.active] = e.target.value;
      gutter();
      const mods = RTL.modules(d.files);
      if (mods.length === 1 && mods[0].end >= 0)
        $("scanTop").value = d.top = mods[0].name;
      invalidate();
    };
    $("scanCode").onscroll = (e) =>
      ($("scanNumbers").scrollTop = e.target.scrollTop);
    $("scanCount").textContent =
      Object.keys(d.files).length +
      (Object.keys(d.files).length === 1 ? " file" : " files");
    showFile(d.active);
    for (const [name, key] of [
      ["scanTop", "top"],
      ["scanReset", "reset"],
      ["scanLimit", "limit"],
    ]) {
      $(name).value = d[key];
      $(name).oninput = (e) => {
        d[key] = key === "limit" ? +e.target.value : e.target.value.trim();
        invalidate();
      };
    }
    $("scanLow").selectedIndex = +d.low;
    $("scanLow").onchange = (e) => {
      d.low = !!e.target.selectedIndex;
      invalidate();
    };
    $("scanSample").onclick = () => {
      if (confirm("Replace the scan editor with the example?")) {
        restore();
        open();
      }
    };
    $("scanImport").onclick = fromRTL;
    $("scanUpload").onclick = () => $("scanPick").click();
    $("scanPick").onchange = async (e) => {
      const files = [...e.target.files],
        id = generation;
      if (!files.length) return;
      try {
        if (
          files.length > 32 ||
          files.reduce((n, f) => n + f.size, 0) > 1048576 ||
          new Set(files.map((f) => f.name)).size !== files.length
        )
          throw Error("Choose up to 32 unique files totalling 1 MiB.");
        const obj = Object.fromEntries(
          await Promise.all(files.map(async (f) => [f.name, await f.text()])),
        );
        if (id !== generation) return;
        load(obj);
        open();
        status("Loaded. Confirm the top module and reset settings.");
      } catch (e) {
        if (id === generation) status(e.message, "error");
      }
    };
    $("scanSave").onclick = () => saveLab(d.active, d.files[d.active]);
    $("scanExport").onclick = () =>
      saveLab("rtl-scan.json", JSON.stringify({ design: d, result }, null, 2));
    $("scanUndo").hidden = !undo;
    $("scanUndo").onclick = () => {
      restore(undo);
      open();
      run();
    };
    $("scanRun").onclick = run;
    $("scanStop").onclick = () => finish("Stopped. No conclusion.");
    if (result)
      status(result.checks + " output checks matched in Icarus.", "success");
    else status("Ready for one design. No reference needed.");
    render();
  }
  function finish(message, type = "error") {
    stop();
    $("scanStop").hidden = true;
    for (const id of [
      "scanOptions",
      "scanCode",
      "scanUndo",
      "scanUpload",
      "scanImport",
      "scanSample",
    ])
      $(id).inert = false;
    status(message, type);
    render();
  }
  function run() {
    stop();
    tab = 0;
    result = null;
    render();
    for (const id of [
      "scanOptions",
      "scanCode",
      "scanUndo",
      "scanUpload",
      "scanImport",
      "scanSample",
    ])
      $(id).inert = true;
    $("scanStop").hidden = false;
    status("Starting local tools…", "pending");
    try {
      const w = (worker = new Worker("./scout-worker.js"));
      timer = setTimeout(
        () =>
          finish("Time limit reached. Try fewer vectors or a smaller design."),
        90000,
      );
      w.onerror = () => {
        if (worker === w) finish("Worker unavailable. Reload and try again.");
      };
      w.onmessage = ({ data: m }) => {
        if (w !== worker) return;
        if (m.message) return status(m.message, "pending");
        if (m.error) return finish(m.error);
        result = m.result;
        finish(result.checks + " output checks matched in Icarus.", "success");
      };
      w.postMessage(d);
    } catch (e) {
      finish(e.message);
    }
  }
  function render() {
    const r = result,
      body = $("scanBody");
    $("scanExport").hidden = !r;
    $("scanSummary").replaceChildren();
    $("scanTabs").replaceChildren();
    if (!r) {
      body.innerHTML = `<div class="scanEmpty">${icon("wave")}<h2>Explore a single design</h2><p>Paste your module or run the example to inspect a stalled controller. The scanner generates a testbench and checks it in your browser.</p></div>`;
      return;
    }
    const t = r.tests,
      p = r.repair,
      percent = Math.round((100 * t.covered) / t.total);
    $("scanSummary").innerHTML =
      `<div><small>Output bit coverage</small><strong>${percent}%</strong><progress value="${t.covered}" max="${t.total}"></progress></div><div><small>States reached</small><strong>${r.clock ? r.reached : "—"}</strong><small>${r.exact ? "Exhaustive" : "Sampled"}</small></div><div><small>Absorbing states</small><strong>${r.clock && r.exact ? r.traps.length : "—"}</strong><small>${r.clock ? (r.exact ? "Check intent" : "Not exhaustive") : "No registers"}</small></div>`;
    tabs.forEach((name, i) => {
      const b = document.createElement("button");
      b.textContent = name;
      b.setAttribute("aria-pressed", tab === i);
      b.onclick = () => {
        tab = i;
        render();
      };
      $("scanTabs").append(b);
    });
    const hex = (n) => "0x" + n.toString(16).toUpperCase();
    if (tab === 0) {
      body.innerHTML = `<div class="between"><h2>Source review</h2><span>${r.issues.length} locations</span></div><div id="scanIssues"></div>
${
  r.clock
    ? `<h3>State reachability</h3><p>${r.statePort ? "Encoding follows " + esc(r.statePort) : "Packed register bits in net order"}. Reset → ${hex(r.initial)}. ${r.exact ? r.examined + " state/input pairs explored." : "Sampled only. Unvisited states and deadlocks remain unresolved."}</p>
${r.traps
  .slice(0, 5)
  .map(
    (a) =>
      `<p class="scanWarn">Possible deadlock · ${hex(a.state)} has no exit. </p><div class="scanPath" aria-label="Path from reset">${a.states
        .slice(0, 24)
        .map(
          (q, i) =>
            `<b>${hex(q)}</b>${i < a.path.length ? `<small>input ${hex(a.path[i])} →</small>` : ""}`,
        )
        .join("")}${a.states.length > 24 ? "…" : ""}</div>`,
  )
  .join("")}
${r.traps.length && r.inputs.length ? `<p>Input packing, low bits first · ${r.inputs.map((p) => esc(p.name) + " [" + p.width + "]").join(", ")}</p>` : ""}
${r.unreachable.length ? `<p>${r.unreachable.length} unreachable encoding${r.unreachable.length === 1 ? "" : "s"} · ${r.unreachable.slice(0, 8).map(hex).join(", ")}${r.unreachable.length > 8 ? "…" : ""}</p>` : ""}`
    : ""
}
<h3>Inferred properties</h3><p>${r.exact ? "These hold across the explored binary domain." : "Observed on these vectors only."} Review against your intended behavior.</p>
${r.properties.map((q) => `<code>assert (${esc(q.expression)});</code>`).join("") || "<p>No supported invariant found.</p>"}`;
      for (const issue of r.issues.slice(0, 12)) {
        const b = document.createElement("button");
        b.textContent = issue.file + ":" + issue.line + "  ·  " + issue.text;
        b.onclick = () => showFile(issue.file, issue.line);
        $("scanIssues").append(b);
      }
      if (!r.issues.length)
        $("scanIssues").textContent =
          "No source warnings from the supported rules.";
    } else if (tab === 1) {
      body.innerHTML = `<div class="between"><h2>Coverage-guided vectors</h2><span>${t.covered} / ${t.total} bit values</span></div>
<svg viewBox="0 0 400 70" role="img" aria-label="Cumulative output bit value coverage"><path d="M0 66H400M0 35H400M0 4H400" stroke="#dae3ed"/><polyline points="${t.rows.map((a, i) => (i * 400) / (t.rows.length - 1) + "," + (66 - (62 * a.covered) / t.total)).join(" ")}" stroke="#117366" stroke-width="3" fill="none"/></svg>
<p>Inputs from low to high bits · ${r.inputs.map((q) => esc(q.name) + " [" + q.width + "]").join(", ") || "none"}. Outputs · ${r.outputs.map((q) => esc(q.name)).join(", ")}. R marks a reset before this vector.</p>
<div class="row"><button id="scanTB">Testbench ↓</button><button id="scanReplay">Open in My RTL →</button></div>
<div class="scanTable"><table><thead><tr><th>#</th><th>Input</th><th>Output</th><th>Coverage</th></tr></thead><tbody>${t.rows.map((a, i) => `<tr><td>${a.reset ? "R " : ""}${i}</td><td>${hex(a.x)}</td><td>${a.y.map(hex).join(" ")}</td><td>${a.covered}/${t.total}</td></tr>`).join("")}</tbody></table></div>`;
      $("scanTB").onclick = () => saveLab("tb.sv", r.tb);
      $("scanReplay").onclick = () => {
        if (openRTL.status() === "Running")
          return alert("Stop the simulation in My RTL first.");
        if (
          !confirm(
            "Open a copy of this design and generated testbench in My RTL?",
          )
        )
          return;
        view = "rtl";
        draw();
        openRTL({ ...d.files, "tb.sv": r.tb });
        window.scrollTo(0, 0);
      };
    } else if (tab === 2) {
      if (!p) {
        body.innerHTML = `<h2>No supported repair found</h2><p>${r.tried} edits tried. The scanner looks for fewer absorbing states or a constant output that begins to respond. Review the design requirements manually.</p>`;
        return;
      }
      const e = p.edit,
        next = Inspect.apply(d.files, e),
        line = (files) => esc(files[e.file].split("\n")[e.line - 1]);
      body.innerHTML = `<div class="between"><h2>Suggested change</h2><strong>Confidence · ${p.confidence}/100</strong></div><p>${esc(e.file)}:${e.line} · ${r.tried} edits explored</p><code class="scanMinus">− ${line(d.files)}</code><code class="scanPlus">+ ${line(next)}</code>
<p>Absorbing states removed · ${p.cleared}. Newly varying outputs · ${p.more}. The candidate changed ${p.changedRows} of ${t.rows.length} vectors. Both designs were independently simulated against their own gate traces.</p>
<p class="scanWarn">Confirm this change matches your specification. An exit from a terminal state may be unintended.</p><div class="row"><button id="scanApply" class="dark">Apply &amp; rescan</button><button id="scanDownload">Edited file ↓</button></div>
<details><summary>How confidence works</summary><p>Heuristic evidence score, not a probability. Icarus replay earns 30 points, exhaustive exploration adds 25, fewer traps adds 15 and unchanged output vectors contribute up to 20.</p></details>`;
      $("scanDownload").onclick = () => saveLab(e.file, next[e.file]);
      $("scanApply").onclick = () => {
        undo = d;
        d = { ...d, files: next, active: e.file };
        result = null;
        open();
        run();
      };
    } else {
      const a = r.before,
        b = p?.after;
      body.innerHTML = `<h2>Power, performance &amp; area</h2><p>${b ? "Original and proposed RTL use the same Yosys flow and input sequence." : "Generic mapping before and after Yosys optimization. No repair selected."}</p><div class="scanTable"><table><thead><tr><th>Proxy</th><th>${b ? "Original" : "Baseline"}</th><th>${b ? "Proposed" : "Optimized"}</th><th>Δ</th></tr></thead><tbody>${[
        ["Output flips", a.activity, b?.activity ?? a.activity],
        [
          "Logic levels",
          b ? a.levels : a.baselineLevels,
          b ? b.levels : a.levels,
        ],
        ["Generic cells", b ? a.cells : a.baselineCells, b ? b.cells : a.cells],
      ]
        .map(
          ([k, x, y]) =>
            `<tr><td>${k}</td><td>${x ?? "—"}</td><td>${y ?? "—"}</td><td>${x == null || y == null ? "—" : (y > x ? "+" : "") + (y - x)}</td></tr>`,
        )
        .join("")}</tbody></table></div>
<p>Output flips count transitions between sampled output words, including sequence boundaries. ${b ? "" : "The same RTL activity is shown for both mappings."} Logic levels estimate depth. Cell counts indicate size. Physical watts, delay and area require a device and implementation measurements.</p>`;
    }
  }
  return { open, restore, snapshot: () => d, stop, fromRTL };
})();

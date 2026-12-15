const CompareRTL = (() => {
  const example = `module accumulator(
  input clk, reset, enable,
  input [7:0] data,
  output reg [7:0] total
);
  always @(posedge clk) begin
    if (reset) total <= 0;
    else if (enable)
      total <= total + data;
  end
endmodule`;
  const pack = (text) => ({
    files: { "accumulator.sv": text },
    active: "accumulator.sv",
    top: "accumulator",
  });
  let state = {
      reference: pack(example),
      candidate: pack(example.replace("+ data", "- data")),
      settings: { steps: 8, reset: "reset", low: false },
    },
    worker,
    timer,
    revision = 0,
    result,
    undo;
  function stop() {
    revision++;
    worker?.terminate();
    worker = null;
    clearTimeout(timer);
  }
  function restore(p) {
    if (p) {
      state = p;
      undo = result = null;
    }
  }
  function status(text, type = "") {
    $("eqStatus").textContent = text;
    $("eqBar").className = "between " + type;
  }
  function invalidate() {
    stop();
    result = undo = null;
    $("eqResults").replaceChildren();
    $("eqUndo").hidden = true;
    status("Design changed. Compare again to refresh the evidence.");
  }
  function setFiles(side, files, top) {
    RTL.validate(files);
    const mods = RTL.modules(files).filter((m) => m.score !== 2);
    if (!mods.length)
      throw Error("Select a design module without a testbench.");
    const first =
      mods.find((m) => m.name === top) || mods.find((m) => !m.score) || mods[0];
    state[side] = { files, top: first.name, active: first.file };
    result = undo = null;
  }
  function importRTL() {
    const { files } = openRTL.snapshot();
    const filtered = Object.fromEntries(
      Object.entries(files).filter(
        ([file, s]) => !RTL.modules({ [file]: s }).some((m) => m.score === 2),
      ),
    );
    try {
      if (
        !confirm(
          "Copy My RTL design files into the comparison candidate? This replaces the candidate here. Testbench files are excluded.",
        )
      )
        return;
      setFiles("candidate", filtered, $("synTop")?.value);
      view = "compare";
      draw();
      window.scrollTo(0, 0);
    } catch (e) {
      alert(e.message);
    }
  }
  function editor(side) {
    const d = state[side],
      title = side === "reference" ? "Reference" : "Candidate";
    const section = $(side + "Pane");
    section.innerHTML = `<div class="between"><h2>${title}</h2><div class="row">${side === "candidate" ? '<button id="eqImport">From My RTL</button>' : ""}<button class="upload">↑ Upload</button><input type="file" hidden multiple accept=".v,.sv,.vh,.svh"></div></div>
 <div class="eqFiles"><select aria-label="${title} file"></select><label>Top <input type="text" aria-label="${title} top" spellcheck="false"></label></div><textarea aria-label="${title} RTL" wrap="off" spellcheck="false"></textarea>`;
    const select = section.querySelector("select"),
      top = section.querySelector("input[type=text]"),
      code = section.querySelector("textarea"),
      upload = section.querySelector("input[type=file]");
    select.replaceChildren(
      ...Object.keys(d.files).map((k) => new Option(k, k)),
    );
    select.value = d.active;
    top.value = d.top;
    code.value = d.files[d.active];
    select.onchange = () => {
      d.active = select.value;
      code.value = d.files[d.active];
    };
    top.oninput = () => {
      invalidate();
      d.top = top.value.trim();
    };
    code.oninput = () => {
      invalidate();
      d.files[d.active] = code.value;
      const mods = RTL.modules(d.files);
      if (mods.length === 1 && mods[0].end >= 0)
        top.value = d.top = mods[0].name;
    };
    section.querySelector(".upload").onclick = () => upload.click();
    upload.onchange = async () => {
      const list = [...upload.files];
      if (!list.length) return;
      const id = revision;
      try {
        if (
          list.length > 32 ||
          list.reduce((n, f) => n + f.size, 0) > 1048576 ||
          new Set(list.map((f) => f.name)).size !== list.length
        )
          throw Error("Choose up to 32 unique files totalling 1 MiB.");
        const files = Object.fromEntries(
          await Promise.all(list.map(async (f) => [f.name, await f.text()])),
        );
        if (id !== revision) return;
        setFiles(side, files);
        invalidate();
        editor(side);
        status(title + " loaded. Check the top module before comparing.");
      } catch (e) {
        if (id === revision) status(e.message, "bad");
      }
      upload.value = "";
    };
    if (side === "candidate") $("eqImport").onclick = importRTL;
  }
  function open() {
    $("workspace").innerHTML = `<div id="eq">
 <div class="between"><div><div class="kicker">VERIFY &nbsp; / &nbsp; 2.7</div><h1>Compare RTL</h1></div><button id="eqTemplates">Component bench →</button></div>
 <p>Paste or upload both revisions. Match port names and widths, then check every output. Files stay in this browser.</p>
 <div id="eqInputs">
 <div class="eqColumns"><section class="card" id="referencePane"></section><section class="card" id="candidatePane"></section></div>
 <div class="between card eqSettings"><div class="row"><strong>Clocked designs</strong><label>Reset <input id="eqReset" aria-label="Reset port"></label><select id="eqPolarity" aria-label="Reset polarity"><option>Active high</option><option>Active low</option></select><select id="eqSteps" aria-label="Proof bound">${[4, 8, 12, 24].map((n) => '<option value="' + n + '">' + n + " steps</option>").join("")}</select></div>
 <div class="row"><button id="eqUndo" hidden>Undo edit</button><button class="dark" id="eqRun">${icon("play")} Compare outputs</button></div></div>
 </div>
 <div id="eqBar" class="between"><strong role="status" id="eqStatus">Ready · clock detection is automatic</strong><button hidden id="eqCancel">Stop</button></div>
 <div id="eqResults"></div>
 <details class="card pad"><summary>Supported RTL and proof assumptions</summary>
 <p>Combinational comparison covers all binary inputs. Clocked designs require one direct rising-edge clock and a one-bit synchronous reset. The solver starts registers at zero, asserts the specified reset at step 1, releases it for the remaining steps and compares outputs before each edge at steps 2 through N. Confirm that reset initializes all relevant state. A trace may differ in a four-state simulator if it does not.</p>
 <p>Use design sources only, with up to 48 simple input and output ports of 1–32 bits. Each upload replaces one side. Check the top after pasting. Memories, latches, asynchronous resets, initialization, unknowns and unsupported cells stop the check. Repair searches up to 16 single edits and keeps the selected proof scope.</p>
 <p>Save project keeps both revisions and settings on this device. Results and undo history are temporary. Evidence exports include both source sets.</p></details></div>`;
    $("eqTemplates").onclick = () => {
      view = "bench";
      draw();
      window.scrollTo(0, 0);
    };
    for (const side of ["reference", "candidate"]) editor(side);
    const s = state.settings;
    $("eqReset").value = s.reset;
    $("eqPolarity").selectedIndex = +s.low;
    $("eqSteps").value = s.steps;
    $("eqReset").oninput = (e) => {
      invalidate();
      s.reset = e.target.value.trim();
    };
    $("eqPolarity").onchange = (e) => {
      invalidate();
      s.low = !!e.target.selectedIndex;
    };
    $("eqSteps").onchange = (e) => {
      invalidate();
      s.steps = +e.target.value;
    };
    $("eqRun").onclick = () => run(false);
    $("eqCancel").onclick = () => finish("Stopped. No conclusion.");
    $("eqUndo").hidden = !undo;
    $("eqUndo").onclick = () => {
      state.candidate = undo.candidate;
      invalidate();
      editor("candidate");
      run(false);
    };
    if (result) report();
  }
  function finish(msg) {
    stop();
    $("eqInputs").inert = false;
    $("eqCancel").hidden = true;
    if (msg) status(msg, "bad");
  }
  function run(repair) {
    stop();
    result = null;
    $("eqResults").replaceChildren();
    $("eqInputs").inert = true;
    $("eqCancel").hidden = false;
    status("Starting local solver…");
    try {
      const w = (worker = new Worker("./equivalence-worker.js"));
      timer = setTimeout(
        () =>
          finish("Time limit reached. Try a shorter bound or smaller module."),
        90000,
      );
      w.onmessage = ({ data: d }) => {
        if (worker !== w) return;
        if (d.message) return status(d.message);
        if (d.error) return finish(d.error);
        finish();
        result = d.result;
        report();
        $("eqBar").scrollIntoView({ block: "nearest" });
      };
      w.onerror = () => {
        if (worker === w) finish("Solver worker unavailable. Reload to retry.");
      };
      w.postMessage({ ...state, repair });
    } catch (e) {
      finish(e.message);
    }
  }
  function report() {
    const r = result,
      box = $("eqResults");
    const scope = r.clock
      ? "steps 2–" +
        r.steps +
        " · " +
        r.clock +
        " ↑ · " +
        r.reset +
        " active " +
        (r.low ? "low" : "high")
      : "all binary inputs";
    status(
      r.proved
        ? "Outputs match · " + scope
        : (r.clock
            ? "Mismatch at step " + (r.fail + 1) + " of this trace"
            : "Counterexample found") +
            " · " +
            scope,
      r.proved ? "good" : "bad",
    );
    box.innerHTML = `<section class="card pad"><div class="between"><h2>${r.proved ? "Verification evidence" : "Counterexample"}</h2><div class="row"><button id="eqExport">Export evidence</button>${r.proved ? "" : '<button id="eqReplay">Replay in My RTL</button>' + (r.trials ? "" : '<button class="action" id="eqSearch">Find repair</button>')}</div></div><div id="eqTrace"></div><div id="eqPatch"></div></section>`;
    $("eqExport").onclick = () =>
      saveLab(
        "rtl-comparison.json",
        JSON.stringify({ ...state, result: r, beforeRepair: undo }, null, 2),
      );
    const replay = (trace) => {
      try {
        const files = { ...state.candidate.files };
        if (
          Object.hasOwn(files, "tb.sv") ||
          RTL.modules(files).some((m) => m.name === "tb")
        )
          throw Error("Remove any tb module and tb.sv before replay.");
        files["tb.sv"] = Equivalence.replay(trace, state.candidate.top);
        RTL.validate(files);
        if (openRTL.status() === "Running")
          throw Error("Stop the active simulation first.");
        if (
          !confirm(
            "Open a copy of the current candidate and generated testbench in My RTL? Use Run & verify to replay it.",
          )
        )
          return;
        view = "rtl";
        draw();
        openRTL(files);
        window.scrollTo(0, 0);
      } catch (e) {
        alert(e.message);
      }
    };
    if (r.proved) {
      $("eqTrace").textContent = r.ports
        .filter((p) => p.dir === "output")
        .map((p) => p.name + " · " + p.width + " bits")
        .join("   /   ");

      if (undo) {
        const b = document.createElement("button");
        b.textContent = "Replay original failure on repair";
        b.onclick = () => replay(undo.failure);
        box.querySelector(".row").append(b);
      }
      return;
    }
    if ($("eqSearch")) $("eqSearch").onclick = () => run(true);
    $("eqReplay").onclick = () => replay(r);
    const area = $("eqTrace");
    function step(i) {
      const row = r.rows[i],
        hex = (n) => "0x" + n.toString(16).toUpperCase();
      area.innerHTML = `<div class="eqStrip">${r.clock ? r.rows.map((v, j) => `<button aria-pressed="${i === j}" class="${j && Object.keys(v.expected).some((k) => v.actual[k] !== v.expected[k]) ? "miss" : ""}">${j + 1}</button>`).join("") : ""}</div>
<div class="eqVectors">${Object.entries(row.inputs)
        .filter(([k]) => k !== r.clock)
        .map(([k, v]) => `<code>${esc(k)} = ${hex(v)}</code>`)
        .join("")}</div>
<div class="eqTable"><table><thead><tr><th>Output</th><th>Reference</th><th>Candidate</th><th>XOR</th></tr></thead><tbody>${Object.keys(
        row.expected,
      )
        .map(
          (k) =>
            `<tr class="${row.expected[k] === row.actual[k] ? "" : "miss"}"><td>${esc(k)}</td><td>${hex(row.expected[k])}</td><td>${hex(row.actual[k])}</td><td>${hex((row.expected[k] ^ row.actual[k]) >>> 0)}</td></tr>`,
        )
        .join("")}</tbody></table></div>`;
      area
        .querySelectorAll("button")
        .forEach((b, j) => (b.onclick = () => step(j)));
    }
    step(r.fail);
    if (!r.trials) return;
    const p = r.patch,
      patch = $("eqPatch");
    patch.innerHTML = `<div class="between"><h2>${p ? "Matching edit · " + esc(p.file) + ":" + p.line : "No matching edit found"}</h2>${p ? '<button class="dark" id="eqApply">Apply &amp; recheck</button>' : ""}</div><details><summary>${r.trials.length} trials</summary>${r.trials.map(({ edit: e, verdict }) => `<p>${esc(e.file)}:${e.line} · ${esc(e.from)} → ${esc(e.to || "remove")} · ${verdict}</p>`).join("")}</details>`;
    if (!p) return;
    const changed = Inspect.apply(state.candidate.files, p);
    const line = (d) => esc(d[p.file].split("\n")[p.line - 1]);
    patch.firstChild.insertAdjacentHTML(
      "afterend",
      `<pre class="minus">− ${line(state.candidate.files)}</pre><pre class="plus">+ ${line(changed)}</pre>`,
    );
    patch.scrollIntoView({ block: "nearest" });
    $("eqApply").onclick = () => {
      undo = { candidate: state.candidate, failure: r };
      state.candidate = { ...undo.candidate, files: changed, active: p.file };
      editor("candidate");
      $("eqUndo").hidden = false;
      run(false);
    };
  }
  return { open, stop, restore, snapshot: () => state, importRTL };
})();

const DiagnosisUI = (() => {
  const key = "silicon.rtl.learn.35",
    el = (k) => document.getElementById("dg" + k);
  let session = 0,
    worker,
    timer,
    selection;
  function select(project, index) {
    selection = { project, index };
  }
  function stop() {
    session++;
    worker?.terminate();
    worker = null;
    clearTimeout(timer);
  }
  function memory() {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "[]");
      return saved
        .filter(
          (m) =>
            typeof m?.rule === "string" &&
            Array.isArray(m.v) &&
            m.v.length === 36 &&
            m.v.every(Number.isFinite),
        )
        .slice(-64);
    } catch {
      return [];
    }
  }
  async function json(url) {
    const r = await fetch(url);
    if (!r.ok) throw Error("Could not load " + url);
    return r.json();
  }
  function archive(job, result, info) {
    const { fixed, memory, examples, negatives, ...evidence } = result;
    const entries = {
      "review.json": JSON.stringify(
        { version: "3.7", top: job.top, history: job.history, ...evidence },
        null,
        2,
      ),
    };
    for (const [folder, files] of [
      ["before", job.files],
      ["candidate", fixed],
    ]) {
      if (!files) continue;
      for (const [name, src] of Object.entries({ ...files, ...result.extra }))
        entries[folder + "/" + name] = src;
      if (info) {
        entries[folder + "/probe.sv"] =
          "\`define REPLAY\n" + job.probe.replace("TOP", job.top);
        entries[folder + "/expected.hex"] =
          job.reference.match(/.{6}/g).join("\n") + "\n";
      }
    }
    if (info) {
      entries.LICENSE = info.license;
      entries["SOURCE.txt"] =
        info.p.repo +
        "\n" +
        info.p.commit +
        "\nSynthetic edit in " +
        info.m.file +
        " L" +
        info.m.line +
        ". Candidate modifications listed in review.json. Run silicon_probe in each folder against original expected.hex. Second seed 95ed37b1 checked in browser for passing candidates.";
      for (const k of [
        "before/" + info.m.file,
        "candidate/" + info.m.file,
        "candidate/" + result.edit?.file,
      ])
        if (entries[k] && !entries[k].startsWith("// Modified by Silicon AI"))
          entries[k] =
            "// Modified by Silicon AI. See review.json and SOURCE.txt.\n" +
            entries[k];
    }
    FailureUI.zip(entries, "silicon-review.zip");
  }
  function explain(r, job) {
    const t = r.temporal;
    if (!t) return "";
    const controls = t.edges
      .map(
        (a) =>
          `<li><code>${esc(a.state)} · ${esc(a.from)} → ${esc(a.to)}</code> ${a.guard ? "near if (" + esc(a.guard) + ")" : ""} · ${esc(a.file)} L${a.line}</li>`,
      )
      .join("");
    const proofs = r.proofs
      .map(
        (v, i) =>
          `<p><b>Check ${i + 1}</b> · ${v.proved ? (v.clock ? "Equivalent for eight steps under reset assumptions" : "Equivalent for all binary inputs") : "Counterexample · " + esc(JSON.stringify(v.rows[v.fail]))}</p>`,
      )
      .join("");
    const proofHeading =
      r.fixed && r.proofs.at(-1)?.proved
        ? "Repair proved within scope"
        : "Solver feedback";
    const changes = r.edit?.changes || [];
    return `<section class="dgEvidence"><div class="faTag">TRACE · ${esc(r.first.top)}</div>
 <div class="dgCycles">${t.window.map((c) => `<div class="${c.ok ? "dgOk" : "dgBad"}"><small>Check ${esc(c.cycle)} · ${esc(c.signal)}</small><code>${esc(c.actual)} → ${esc(c.expected)}</code></div>`).join("")}</div>
 ${proofs ? `<h2>${proofHeading}</h2>${proofs}<small>${r.added ? "Generated regression benches in the review ZIP · " + r.added : "No extra regression bench was needed."}</small>` : ""}
 ${job.history ? `<p>${r.fixed ? "Candidate passed two additional benches." : "Passing requires two additional benches."} ${{ frame: "New frame sequences", keep: "Input byte enables on and off", mask: "Each of two mask bits tested separately", pause: "Stalls extended to 19 cycles" }[job.key]}.</p>` : ""}
 ${r.bypass ? `<p><b>8-bit bypass proof</b> · ${r.bypass.proved ? "Equivalent for all four enable combinations on the checked outputs. Width conversion is outside this proof." : esc(r.bypass.error || "Counterexample in report")}</p>` : ""}
 ${controls ? `<h2>State transitions</h2><ul>${controls}</ul><small>Inferred from case branches. Nearby guards may be incomplete.</small>` : ""}
 ${t.drivers.length ? `<details open><summary>Register activity before the mismatch</summary><p>Last recorded changes through tick ${esc(r.first.time)} · ${esc(t.unit)}. Signal names and static paths are clues, not proof of cause.</p>${t.drivers.map((d) => `<p><code>${esc(d.name)} = ${esc(d.value)}</code> · tick ${d.tick}<br><small>${esc(d.file)} L${d.line} · ${esc(d.path.join(" → "))}</small></p>`).join("")}</details>` : ""}
 ${changes.map((c) => `<p><b>${esc(c.rule)}</b>${c.origin ? ` · <a href="https://github.com/${esc(c.origin.repo)}/commit/${esc(c.origin.sha)}" target="_blank" rel="noopener">${esc(c.origin.repo)} · ${esc(c.origin.sha.slice(0, 8))}</a> · ${c.origin.context} matching tokens` : ""}</p>`).join("")}
 <details><summary>Control and historical hypotheses · ${t.branches.length}</summary><p>${t.learned} edit records available. Matching uses nearby tokens. Each proposal must still pass the checks.</p>${t.branches.map((b) => `<p>${esc(b.file)} L${b.line} · ${esc(b.rule)} ${b.origin ? esc(b.origin.repo) : ""}</p>`).join("")}</details></section>`;
  }
  async function open() {
    const id = ++session,
      chosen = selection;
    selection = null;
    $("workspace").innerHTML = `<div id="dg">
<header><div><div class="faTag">SILICON AI &nbsp; / &nbsp; 3.7</div><h1>RTL Intelligence</h1></div><span class="faBadge">● &nbsp; On-device</span></header>
<p>Follow a failing output through the design. Compare single and paired edits against the same checks.</p>
<section><fieldset id="dgSetup"><div class="dgRow"><label>Source<select id="dgSource"><option value="challenge">Counterexample lab</option><option value="fsm">Sequential controller</option><option value="transfer">Learned bus repair</option><option value="dual">Two-fault datapath</option><option value="history">Historical AXI bugs</option><option value="demo">Datapath demo</option><option value="my">My RTL workspace</option><option value="upload">Upload files</option><option value="operator">Operator challenge</option><option value="atlas">Failure Atlas</option></select></label>
<div id="dgInput" class="dgRow"></div></div><div id="dgHelp"></div></fieldset>
<div class="dgRow"><button class="dgPrimary" id="dgRun" disabled>Diagnose &amp; repair</button><button id="dgCancel" hidden>Stop</button><span role="status" id="dgStatus">Loading graph model…</span></div></section>
<div id="dgResults"></div>
<section><header><strong>Local learning</strong><button id="dgClear">Forget all</button></header><p id="dgCount"></p><small>Only approved repairs and regressions affect future rankings. This browser keeps up to 64 numeric vectors and edit rules. Vectors can reveal structural patterns. No source or logs are saved by this engine.</small></section>
<details id="dgModel"></details></div>`;
    const say = (s) => (el("Status").textContent = s);
    function count() {
      const n = memory().length;
      el("Count").textContent = n + " approved examples on this device";
      el("Clear").disabled = !n;
    }
    count();
    el("Clear").onclick = () => {
      try {
        localStorage.removeItem(key);
        count();
        say("Learning history cleared. Run again to refresh rankings.");
      } catch {
        say("Storage unavailable.");
      }
    };
    let model;
    try {
      model = await json("diagnosis-model.json");
      model.wave = await json("wave-model.json");
    } catch (e) {
      if (id === session) say(e.message);
      return;
    }
    if (id !== session) return;
    el("Model").innerHTML =
      `<summary>Model card · Held-out localization</summary><p>Waveform reranking with 15 trace features. Masked operator prediction on ${model.pretrain.nodes} connected assignments. Supervised ranking on ${model.train.used} examples. No approved examples included in these scores.</p><div class="dgGrid">${Object.entries(
        model.wave.test,
      )
        .map(
          ([k, s]) =>
            `<section><b>${k === "atlas" ? "Atlas wrappers" : "Operator changes"}</b><h2>${s.first} / ${s.n} ranked first</h2>${s.five} in top five</section>`,
        )
        .join(
          "",
        )}</div><p>Injected faults in open designs. Atlas edits have distinctive syntax. Operator changes are harder. Results do not measure production bug accuracy.</p></details>`;
    let prepare,
      rev = 0;
    function reset() {
      el("Results").innerHTML = "";
      say("Ready");
      el("Run").disabled = !prepare;
    }
    async function source() {
      const current = ++rev,
        mode = el("Source").value,
        input = el("Input"),
        help = el("Help");
      prepare = null;
      reset();
      input.innerHTML = "";
      help.innerHTML = "";
      if (["challenge", "fsm", "transfer"].includes(mode)) {
        prepare = () => Temporal[mode]();
        const note = {
          challenge:
            "A one-vector bench accepts two different repairs. Let the solver find a distinguishing input and add it to the test suite.",
          fsm: "Trace a registered controller and check a repair for eight steps after synchronous reset at step one.",
          transfer:
            "Use a token change from an open RTL project to repair a four-bit bus. Check all binary inputs.",
        };
        help.innerHTML =
          "<p>" +
          note[mode] +
          "</p><details><summary>Design, bench and proof reference</summary>" +
          Object.entries({ ...prepare().files, ...prepare().gold })
            .map(([k, v]) => "<b>" + k + "</b><pre>" + esc(v) + "</pre>")
            .join("") +
          "</details>";
      } else if (mode === "history") {
        try {
          say("Opening pinned revisions…");
          const db = await json("benchmarks.json");
          if (current !== rev || session !== id) return;
          input.innerHTML =
            '<label>Regression<select id="dgHistory"></select></label>';
          for (const k of ["frame", "keep", "mask", "pause"])
            el("History").add(new Option(Benchmark.catalog[k][0], k));
          prepare = () => RepairLoop.historical(db, el("History").value);
          el("History").onchange = () => {
            reset();
            help.textContent =
              Benchmark.catalog[el("History").value][1] +
              " Development case. Search uses structural rules before the upstream patch is replayed.";
          };
          el("History").onchange();
        } catch (e) {
          if (current === rev && session === id) say(e.message);
        }
        return;
      } else if (mode === "demo" || mode === "dual") {
        prepare = () => {
          const j = mode === "dual" ? RepairLoop.dual() : RepairLoop.demo();
          j.gold = {
            "ref.v":
              "module datapath(input [7:0] a,b,output [7:0] y); assign y=(a+b)^8'h5a; endmodule",
          };
          return j;
        };
        help.innerHTML =
          "<p>Three modules · Two testbenches · 64 checks</p><details><summary>Inspect demo sources</summary>" +
          Object.entries(prepare().files)
            .map(([k, v]) => "<b>" + k + "</b><pre>" + esc(v) + "</pre>")
            .join("") +
          "</details>";
      } else if (mode === "my" || mode === "upload") {
        input.innerHTML =
          (mode === "upload"
            ? '<label>Design and benches<input type="file" multiple id="dgFiles" accept=".v,.sv,.vh,.svh,.mem,.hex,.dat"></label>'
            : "") + '<label>Design top<select id="dgTop"></select></label>';
        help.innerHTML = `<details><summary>Optional automatic proof and counterexample search</summary><p>Supply matching reference design files without benches. Candidates then need a conclusive proof. Sequential checks use eight steps, zero initial state and synchronous reset on step one. The first sample is skipped.</p><div class="dgRow"><label>Reference files<input id="dgReference" multiple type="file"></label><label>Reset signal<input id="dgSignal" value="rst"></label><label>Active level<select id="dgLevel"><option>High</option><option>Low</option></select></label></div></details><p>Use separate files for the design and benches named tb or tb_name. Choose the design module that drives the checked output.</p><details><summary>Testbench format</summary><pre>$display("CHECK %0d %0d y %h %h", i, $time, expected, y);
// After all 32 checks
$display("COMPLETE 32");</pre>Use hexadecimal values up to 32 bits for waveform analysis. For register timing, print the time in VCD ticks with %0t. Use deterministic, independent expected values and the output port name. Print every check even on failure. Up to 32 files and 1 MiB total.</details>`;
        for (const k of ["Reference", "Signal", "Level"])
          el(k).onchange = reset;
        let seq = 0;
        async function read() {
          const ticket = ++seq;
          prepare = null;
          reset();
          el("Top").innerHTML = "";
          try {
            const files = { ...openRTL.snapshot().files };
            let data = files;
            if (mode === "upload") {
              const list = Array.from(el("Files").files);
              if (
                list.length > 32 ||
                list.reduce((a, f) => a + f.size, 0) > 1048576 ||
                new Set(list.map((f) => f.name)).size !== list.length
              )
                throw Error("Select up to 32 unique files totalling 1 MiB.");
              data = Object.fromEntries(
                await Promise.all(
                  list.map(async (f) => [f.name, await f.text()]),
                ),
              );
            }
            if (current !== rev || ticket !== seq || session !== id) return;
            const { src } = RepairLoop.design(data),
              mods = Inspect.parse(src),
              children = new Set(
                [...mods.values()].flatMap((m) =>
                  m.instances.map((i) => i.child.name),
                ),
              );
            if (!mods.size) throw Error("Add a design module.");
            for (const name of [...mods.keys()].sort(
              (a, b) => +children.has(a) - +children.has(b),
            ))
              el("Top").add(new Option(name, name));
            prepare = () => ({ files: data, top: el("Top").value });
            reset();
          } catch (e) {
            if (current === rev && ticket === seq && id === session)
              say(e.message);
          }
        }
        el("Top").onchange = reset;
        if (mode === "upload") {
          el("Files").onchange = read;
          say("Select your files.");
          return;
        }
        return read();
      } else {
        say("Checking Atlas sources…");
        try {
          const [db, ops] = await Promise.all([
            FailureUI.corpus(),
            mode === "operator" ? json("operator-cases.json") : [],
          ]);
          if (current !== rev || session !== id) return;
          const choices = [];
          for (const [i, p] of db.projects.entries()) {
            if (mode === "operator" && p.split !== "test") continue;
            const edits =
              mode === "operator"
                ? ops.filter((o) => o.macro === p.macro)
                : p.mutants;
            edits.forEach((m, j) =>
              choices.push({ p, m, i, j, license: db.license }),
            );
          }
          input.innerHTML =
            '<label>Injected failure<select id="dgCase"></select></label>';
          for (const [k, { p, j }] of choices.entries())
            el("Case").add(
              new Option(
                p.split + " · " + (p.title || p.macro) + " #" + (j + 1),
                k,
              ),
            );
          const selected = choices.findIndex((o) =>
            mode === "atlas" && Number.isInteger(chosen?.project)
              ? o.i === chosen.project && o.j === chosen.index
              : o.p.split === "test",
          );
          el("Case").selectedIndex = Math.max(0, selected);
          el("Case").onchange = reset;
          help.innerHTML =
            "<p>Rank from faulty RTL and failing ports. Check repairs on 384 recorded cycles and 384 more with a second seed.</p>";
          prepare = () => {
            const info = choices[el("Case").selectedIndex],
              { p, m } = info;
            return {
              info,
              files: Diagnosis.atlasFiles(p, m),
              top: p.macro,
              probe: db.probe,
              reference: p.reference,
              clean: p.files,
            };
          };
        } catch (e) {
          if (current === rev && session === id) say(e.message);
          return;
        }
      }
      reset();
    }
    el("Source").onchange = source;
    if (chosen) el("Source").value = chosen.project === "my" ? "my" : "atlas";
    source();
    function finish(msg) {
      clearTimeout(timer);
      worker?.terminate();
      worker = null;
      el("Setup").disabled = false;
      el("Cancel").hidden = true;
      el("Run").disabled = false;
      say(msg);
    }
    el("Cancel").onclick = () => finish("Stopped. No changes saved.");
    el("Run").onclick = async () => {
      try {
        reset();
        el("Cancel").onclick = () => finish("Stopped. No changes saved.");
        const { info, ...job } = prepare();
        el("Setup").disabled = true;
        el("Run").disabled = true;
        el("Cancel").hidden = false;
        say("Starting Icarus…");
        if (el("Reference")?.files.length) {
          const list = Array.from(el("Reference").files);
          if (
            list.length > 32 ||
            list.reduce((a, f) => a + f.size, 0) > 1048576 ||
            new Set(list.map((f) => f.name)).size !== list.length
          )
            throw Error("Select up to 32 unique reference files within 1 MiB.");
          job.auto = true;
          job.settings = {
            steps: 8,
            reset: el("Signal").value,
            low: el("Level").value === "Low",
          };
          el("Cancel").hidden = true;
          job.gold = Object.fromEntries(
            await Promise.all(list.map(async (f) => [f.name, await f.text()])),
          );
          if (session !== id) return;
          RTL.validate(job.gold);
          el("Cancel").hidden = false;
        }
        const w = (worker = new Worker("diagnosis-worker.js"));
        timer = setTimeout(
          () => finish("Time limit reached. Try a smaller design."),
          120000,
        );
        w.onerror = (e) => {
          if (w === worker) finish(e.message || "Worker unavailable");
        };
        w.onmessage = ({ data }) => {
          if (w !== worker) return;
          if (data.message) return say(data.message);
          if (data.error) return finish(data.error);
          const r = data.result;
          finish(
            r.passed
              ? "All " + r.total + " checks passed. No repair needed."
              : r.failed + " / " + r.total + " mismatches before repair",
          );
          if (!r.passed) render(r, job, info);
          else if (job.auto && r.proofs.at(-1)?.proved)
            say(
              "Original passed simulation and the configured equivalence check.",
            );
        };
        w.postMessage({ job, model, memory: memory() });
      } catch (e) {
        finish(e.message);
      }
    };
    function formal(r, job) {
      const host = el("Formal"),
        gold = job.gold || job.clean;
      host.innerHTML = `<div class="faTag">FORMAL EQUIVALENCE · YOSYS SAT</div><h2>Manual reference check</h2>
      <p>${gold ? "Using the bundled reference for " + esc(job.top) + "." : "Choose reference design files with the same top and ports. Exclude benches."} Combinational checks cover all binary inputs. Registered designs use eight steps, zero initial state and synchronous reset at step one. The first output sample is skipped.</p>
      <div class="dgRow">${gold ? "" : '<label>Reference RTL<input type="file" id="dgGold" multiple></label>'}
      <label>Reset if clocked<input id="dgReset" value="${job.probe ? "rst_n" : "rst"}"></label>
      <label>Polarity<select id="dgPol"><option>High</option><option ${job.probe ? "selected" : ""}>Low</option></select></label>
      <button id="dgBefore">Check original</button>${r.fixed ? '<button id="dgAfter">Check repair</button>' : ""}</div><p id="dgProof" role="status">Use these controls for a separate comparison of the two designs.</p>`;
      if (job.settings) {
        el("Reset").value = job.settings.reset;
        el("Pol").value = job.settings.low ? "Low" : "High";
      }
      const output = el("Proof");
      async function verify(after) {
        const title = after ? "Repair" : "Original";
        try {
          let ref = gold;
          if (!ref) {
            const list = Array.from(el("Gold").files);
            if (
              !list.length ||
              list.length > 32 ||
              list.reduce((a, f) => a + f.size, 0) > 1048576 ||
              new Set(list.map((f) => f.name)).size !== list.length
            )
              throw Error("Select 1–32 unique reference files up to 1 MiB.");
            ref = Object.fromEntries(
              await Promise.all(
                list.map(async (f) => [f.name, await f.text()]),
              ),
            );
          }
          if (!host.isConnected || worker) return;
          const files = after ? r.fixed : job.files,
            top = job.top;
          const data = {
            candidate: {
              files: job.probe ? files : RepairLoop.design(files).src,
              top,
            },
            reference: { files: ref, top },
            settings: {
              steps: 8,
              reset: el("Reset").value,
              low: el("Pol").value === "Low",
            },
            repair: false,
          };
          const w = (worker = new Worker("equivalence-worker.js"));
          el("Run").disabled = el("Setup").disabled = true;
          el("Cancel").hidden = false;
          host
            .querySelectorAll("button,input,select")
            .forEach((b) => (b.disabled = true));
          const end = (text) => {
            if (w !== worker) return;
            host
              .querySelectorAll("button,input,select")
              .forEach((b) => (b.disabled = false));
            output.textContent = title + " · " + text;
            finish("Formal check finished.");
          };
          el("Cancel").onclick = () => end("Cancelled");
          timer = setTimeout(() => end("Inconclusive · time limit"), 60000);
          w.onerror = () => end("Inconclusive · worker failed");
          w.onmessage = ({ data: d }) => {
            if (w !== worker) return;
            if (d.message) {
              output.textContent = d.message;
              return;
            }
            if (d.error) return end("Inconclusive · " + d.error);
            const v = d.result;
            (r.formal ??= {})[title] = v;
            end(
              v.proved
                ? v.clock
                  ? "Equivalent within eight steps under the stated reset assumptions"
                  : "Equivalent for all binary inputs"
                : "Counterexample at step " +
                    (v.fail + 1) +
                    " · " +
                    JSON.stringify(v.rows[v.fail]),
            );
          };
          output.textContent = "Starting solver…";
          w.postMessage(data);
        } catch (e) {
          output.textContent = e.message;
        }
      }
      el("Before").onclick = () => verify(false);
      if (r.fixed) el("After").onclick = () => verify(true);
    }
    function render(r, job, info) {
      const e = r.edit,
        f = r.first;
      el("Results").innerHTML =
        `<section><div class="faTag">FIRST MISMATCH &nbsp; / &nbsp; CYCLE ${esc(f.cycle)}</div><h2>${esc(f.top || job.top)} · ${esc(f.signal)} &nbsp; <code>${esc(f.actual)} → ${esc(f.expected)}</code></h2><small>Observed → expected &nbsp; · &nbsp; ${r.count} assignments analyzed</small></section>${explain(r, job)}
<div class="dgGrid"><section><div class="faTag">GRAPH PREDICTION</div><h2>${esc(r.modules[0])}</h2><p>Modules by highest line score · ${esc(r.modules.slice(0, 5).join(" › "))}</p>
<div class="dgList">${r.lines.map((n, i) => `<details ${i === 0 || (e?.file === n.file && e?.line === n.line) ? "open" : ""}><summary>#${i + 1} &nbsp; ${esc(n.file)} · L${n.line} ${n.boost ? " · local feedback" : ""}</summary><code>${esc(n.lhs + " = " + n.rhs)}</code><p>${esc(n.path.join(" → "))}${n.output ? "" : " · unresolved path"}</p></details>`).join("")}</div><small>Up to 20 lines. Paths approximate dataflow through module ports.</small></section>
<section><div class="faTag">ICARUS &nbsp; / &nbsp; ${r.trials.length} ATTEMPTS</div>
${e ? `<h2>Candidate passed simulation</h2>${e.changes.map((e) => `<p>${esc(e.module)} · ${esc(e.file)} · L${e.line}</p><div class="dgDiff"><code>− ${esc((e.lhs ? e.lhs + " = " : "") + e.rhs)}</code><code>+ ${esc((e.lhs ? e.lhs + " = " : "") + e.to)}</code></div>`).join("")}<p>${job.probe ? "Both 384-cycle traces matched." : r.total + " checks passed across " + esc(r.tops.join(", ")) + " with unchanged expectations."} This covers the tested inputs only.</p>` : "<h2>No passing edit</h2><p>Inspect the ranked lines or extend the testbench. Search is limited to 24 single edits and 12 pairs.</p>"}
<div class="dgRow"><button class="dgPrimary" id="dgZip">Download review ZIP</button>${e ? '<button id="dgLearn">Remember this repair</button>' + (!info ? '<button id="dgRTL">Open candidate in My RTL</button>' : "") : ""}</div>
<details><summary>Simulation history</summary>${r.trials.map((t) => `<p>${esc(t.file)} L${t.line} · ${esc(t.status)}<br><code>${esc(t.changes.map((c) => c.file + " L" + c.line + " → " + c.to).join(" + "))}</code></p>`).join("")}</details>
${info ? `<details><summary>Reveal injection site</summary>${esc(info.m.file)} L${info.m.line} · ${esc(info.m.module)}<p>${esc(info.p.repo)} · ${esc(info.p.commit)}</p></details>` : ""}<div id="dgNegative"></div></section></div><div id="dgExtra"></div><section id="dgFormal"></section>`;
      el("Zip").onclick = () => archive(job, r, info);
      if (el("RTL"))
        el("RTL").onclick = () => {
          view = "rtl";
          draw();
          openRTL({ ...r.fixed });
        };
      const additions = el("Extra");
      if (r.wave) {
        additions.innerHTML = `<section><div class="faTag">WAVEFORM MODEL · ERROR RATE BY CHECK ORDER</div><div class="dgBars">${r.wave
          .slice(-8)
          .map(
            (v, i) =>
              `<div><b>${Math.round(Math.min(v, 1) * 100)}%</b><div style="height:${Math.min(v, 1) * 40 + 2}px"></div><small>${i + 1}</small></div>`,
          )
          .join(
            "",
          )}</div><small>Eight consecutive windows · ${Math.round(r.wave[1] * 100)}% of samples changed the error mask</small></section>`;
      }
      if (r.upstream) {
        const u = r.upstream,
          h = job.history;
        additions.innerHTML += `<section><div class="faTag">HISTORICAL REPLAY · SEPARATE FROM CANDIDATE SEARCH</div><h2>Upstream fix · ${esc(u.status)}</h2><p>${esc(h.main)} · <a href="https://github.com/${esc(h.project)}/commit/${esc(h.commit)}" target="_blank" rel="noopener">View upstream commit</a></p><p>Retained patch ranges starting at ${u.kept.map((l) => "L" + l).join(", ")}. Each passing removal stays removed for the next trial. This depends on test coverage and removal order.</p><details><summary>Inspect removals and original diff</summary>${u.trials.map((t) => `<p>Without L${t.line} · ${t.outcome}</p>`).join("")}<pre>${esc(h.diff)}</pre></details></section>`;
      }
      formal(r, job);
      function approve(items) {
        try {
          const records = new Map(memory().map((m) => [JSON.stringify(m), m]));
          for (const item of items) records.set(JSON.stringify(item), item);
          localStorage.setItem(
            key,
            JSON.stringify([...records.values()].slice(-64)),
          );
          count();
          say("Approved locally. Run again to use these examples.");
        } catch {
          say("Storage unavailable. Nothing saved.");
        }
      }
      if (e) {
        const learn = el("Learn");
        if (!r.examples.length) learn.remove();
        if (r.identical === false) {
          learn.disabled = true;
          learn.textContent = "Different source · simulation only";
        }
        learn.onclick = () => approve(r.examples);
      }
      if (r.negatives.length) {
        el("Negative").innerHTML =
          `<p>${r.negatives.length} single edits increased the mismatch count. With approval, similar edits receive a lower priority on later runs. They remain eligible for paired repairs.</p><button id="dgAvoid">Remember regressions</button>`;
        el("Avoid").onclick = () => approve(r.negatives);
      }
    }
  }
  return { open, select, stop };
})();

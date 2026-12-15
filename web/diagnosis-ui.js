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
    const { fixed, memory, ...evidence } = result;
    const entries = {
      "review.json": JSON.stringify(
        { version: "3.5", top: job.top, ...evidence },
        null,
        2,
      ),
    };
    for (const [folder, files] of [
      ["before", job.files],
      ["candidate", fixed],
    ]) {
      if (!files) continue;
      for (const [name, src] of Object.entries(files))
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
  async function open() {
    const id = ++session,
      chosen = selection;
    selection = null;
    $("workspace").innerHTML = `<div id="dg">
<header><div><div class="faTag">SILICON AI &nbsp; / &nbsp; 3.5</div><h1>RTL Intelligence</h1></div><span class="faBadge">● &nbsp; On-device</span></header>
<p>Follow a failing output through the design. Test one change at a time against the same checks.</p>
<section><fieldset id="dgSetup"><div class="dgRow"><label>Source<select id="dgSource"><option value="demo">Datapath demo</option><option value="my">My RTL workspace</option><option value="upload">Upload files</option><option value="operator">Operator challenge</option><option value="atlas">Failure Atlas</option></select></label>
<div id="dgInput" class="dgRow"></div></div><div id="dgHelp"></div></fieldset>
<div class="dgRow"><button class="dgPrimary" id="dgRun" disabled>Diagnose &amp; repair</button><button id="dgCancel" hidden>Stop</button><span role="status" id="dgStatus">Loading graph model…</span></div></section>
<div id="dgResults"></div>
<section><header><strong>Local learning</strong><button id="dgClear">Forget all</button></header><p id="dgCount"></p><small>Only approved repairs affect future rankings. This browser keeps up to 64 numeric vectors and edit rules. Vectors can reveal structural patterns. No source or logs are saved by this engine.</small></section>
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
    } catch (e) {
      if (id === session) say(e.message);
      return;
    }
    if (id !== session) return;
    el("Model").innerHTML =
      `<summary>Model card · Held-out localization</summary><p>Masked operator prediction on ${model.pretrain.nodes} connected assignments. Supervised ranking on ${model.train.used} examples. No approved examples included in these scores.</p><div class="dgGrid">${Object.entries(
        model.test,
      )
        .map(
          ([k, s]) =>
            `<section><b>${k === "atlas" ? "Atlas wrappers" : "Operator changes"}</b><h2>${s.top1} / ${s.n} ranked first</h2>${s.top5} in top five · ${s.multiHit} / ${s.multi} correct module on multi-module graphs</section>`,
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
      if (mode === "demo") {
        prepare = () => RepairLoop.demo();
        help.innerHTML =
          "<p>Three modules · Two testbenches · 64 checks</p><details><summary>Inspect demo sources</summary>" +
          Object.entries(RepairLoop.demo().files)
            .map(([k, v]) => "<b>" + k + "</b><pre>" + esc(v) + "</pre>")
            .join("") +
          "</details>";
      } else if (mode === "my" || mode === "upload") {
        input.innerHTML =
          (mode === "upload"
            ? '<label>Design and benches<input type="file" multiple id="dgFiles" accept=".v,.sv,.vh,.svh,.mem,.hex,.dat"></label>'
            : "") + '<label>Design top<select id="dgTop"></select></label>';
        help.innerHTML = `<p>Use separate files for the design and benches named tb or tb_name. Choose the design module that drives the checked output.</p><details><summary>Testbench format</summary><pre>$display("CHECK %0d %0d y %h %h", i, $time, expected, y);
// After all 32 checks
$display("COMPLETE 32");</pre>Use deterministic, independent expected values and the output port name. Print every check even on failure. Up to 32 files and 1 MiB total.</details>`;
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
    el("Run").onclick = () => {
      try {
        reset();
        const { info, ...job } = prepare();
        el("Setup").disabled = true;
        el("Run").disabled = true;
        el("Cancel").hidden = false;
        say("Starting Icarus…");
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
        };
        w.postMessage({ job, model, memory: memory() });
      } catch (e) {
        finish(e.message);
      }
    };
    function render(r, job, info) {
      const e = r.edit,
        f = r.first;
      el("Results").innerHTML =
        `<section><div class="faTag">FIRST MISMATCH &nbsp; / &nbsp; CYCLE ${esc(f.cycle)}</div><h2>${esc(f.top || job.top)} · ${esc(f.signal)} &nbsp; <code>${esc(f.actual)} → ${esc(f.expected)}</code></h2><small>Observed → expected &nbsp; · &nbsp; ${r.count} assignments analyzed</small></section>
<div class="dgGrid"><section><div class="faTag">MODEL PREDICTION</div><h2>${esc(r.modules[0])}</h2><p>Modules by highest line score · ${esc(r.modules.slice(0, 5).join(" › "))}</p>
<div class="dgList">${r.lines.map((n, i) => `<details ${i === 0 || (e?.file === n.file && e?.line === n.line) ? "open" : ""}><summary>#${i + 1} &nbsp; ${esc(n.file)} · L${n.line} ${n.boost ? " · learned match" : ""}</summary><code>${esc(n.lhs + " = " + n.rhs)}</code><p>${esc(n.path.join(" → "))}${n.output ? "" : " · unresolved path"}</p></details>`).join("")}</div><small>Up to 20 lines. Paths approximate dataflow through module ports.</small></section>
<section><div class="faTag">ICARUS &nbsp; / &nbsp; ${r.trials.length} ATTEMPTS</div>
${e ? `<h2>Candidate passed simulation</h2><p>${esc(e.module)} · ${esc(e.file)} · L${e.line}</p><div class="dgDiff"><code>− ${esc(e.lhs + " = " + e.rhs)}</code><code>+ ${esc(e.lhs + " = " + e.to)}</code></div><p>${job.probe ? "Both 384-cycle traces matched." : r.total + " checks passed across " + esc(r.tops.join(", ")) + " with unchanged expectations."} This covers the tested inputs only.</p>` : "<h2>No passing edit</h2><p>Inspect the ranked lines or extend the testbench. Search is limited to 24 single-expression edits.</p>"}
<div class="dgRow"><button class="dgPrimary" id="dgZip">Download review ZIP</button>${e ? '<button id="dgLearn">Remember this repair</button>' + (!info ? '<button id="dgRTL">Open candidate in My RTL</button>' : "") : ""}</div>
<details><summary>Simulation history</summary>${r.trials.map((t) => `<p>${esc(t.file)} L${t.line} · ${esc(t.status)}<br><code>${esc(t.to)}</code></p>`).join("")}</details>
${info ? `<details><summary>Reveal injection site</summary>${esc(info.m.file)} L${info.m.line} · ${esc(info.m.module)}<p>${esc(info.p.repo)} · ${esc(info.p.commit)}</p></details>` : ""}</section></div>`;
      el("Zip").onclick = () => archive(job, r, info);
      if (el("RTL"))
        el("RTL").onclick = () => {
          view = "rtl";
          draw();
          openRTL({ ...r.fixed });
        };
      if (e)
        el("Learn").onclick = () => {
          try {
            const entries = memory().filter(
              (m) => JSON.stringify(m) !== JSON.stringify(r.memory),
            );
            localStorage.setItem(
              key,
              JSON.stringify([...entries, r.memory].slice(-64)),
            );
            count();
            say("Approved locally. Future runs will use this example.");
          } catch {
            say("Browser storage unavailable. Nothing was saved.");
          }
        };
    }
  }
  return { open, select, stop };
})();

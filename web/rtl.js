const openRTL = (() => {
  const multi = {
    "add.v":
      "module add(input [3:0] a,b,output [3:0] y);\n assign y=a-b;\nendmodule\n",
    "mix.v":
      "module mix(input [3:0] a,b,output [3:0] y);\n assign y=a|b;\nendmodule\n",
    "tb.sv": `module tb;
reg [3:0] a,b;
wire [3:0] sum,bits;
add u0(a,b,sum);
mix u1(a,b,bits);
integer i;
initial begin
 for(i=0;i<256;i=i+1)begin
  a=i>>4; b=i; #1;
  $display("CHECK %0d %0d sum %0d %0d",i,$time,(a+b)&15,sum);
  $display("CHECK %0d %0d bits %0d %0d",i,$time,a^b,bits);
 end
 $display("COMPLETE 512");
 $finish;
end
endmodule`,
  };
  let files = { ...RTL.demo },
    active = "adder.v",
    sample = true,
    top = "tb",
    trace = true,
    result,
    engine,
    busy = false,
    job = 0,
    message = "";
  const names = () => Object.keys(files);

  let tool = "",
    undo,
    notice = "";
  function toolsPanel() {
    const box = $("analysis");
    if (!box) return;
    box.replaceChildren();
    const failed = result?.status === "Failed";
    $("tryEdits").textContent = failed ? "Find repairs" : "Test the bench";
    $("tryEdits").hidden = !(
      result?.checks.length &&
      (failed || result.status === "Passed")
    );
    $("undoEdit").hidden = !undo;
    $("analysisNote").textContent = notice;
    if (!tool && !result?.bad.length && !result?.study) return;
    try {
      const mods = Inspect.parse(files);
      const root = mods.get(top);
      function jump(parent, target, label) {
        const b = document.createElement("button");
        b.textContent = label;
        b.onclick = () => showFile(target.file, target.line);
        parent.append(b);
        return b;
      }
      if (tool === "bench") {
        box.innerHTML =
          '<div class="row"><label>Design <select id="dutSelect"></select></label><label>Expected behavior <select id="behavior"></select></label><button class="action" id="makeBench">Generate &amp; run</button></div><p id="contract"></p>';
        const choices = [...mods.values()].filter((m) => m.ports.length);
        if (!choices.length)
          throw Error("Add a module with input and output declarations first.");
        for (const m of choices) $("dutSelect").add(new Option(m.name, m.name));
        if (root?.ports.length) $("dutSelect").value = top;
        for (const name of ["Stimulus", ...Object.keys(Inspect.ops), "Counter"])
          $("behavior").add(
            new Option(name === "Stimulus" ? "Stimulus only" : name, name),
          );
        function contract() {
          const m = mods.get($("dutSelect").value),
            mode = $("behavior").value;
          const ins = m.ports
            .filter((p) => p.dir === "input")
            .map((p) => p.name);
          const out = m.ports.find((p) => p.dir === "output")?.name;
          $("contract").textContent =
            mode === "Stimulus"
              ? "Drive inputs and observe outputs. No correctness claim."
              : mode === "Counter"
                ? "Check " +
                  out +
                  " as a rising-edge up counter with reset to zero, active low for rst_n or reset_n, optional active-high enable."
                : "Check unsigned " +
                  out +
                  " = " +
                  ins.join(" " + Inspect.ops[mode] + " ") +
                  " at the output width. Other outputs are unchecked.";
        }
        $("dutSelect").onchange = $("behavior").onchange = contract;
        contract();
        $("makeBench").onclick = () => {
          try {
            if (mods.has("silicon_tb") || Object.hasOwn(files, "silicon_tb.sv"))
              throw Error(
                "Remove the previous silicon_tb.sv before regenerating.",
              );
            const code = Inspect.bench(
              mods.get($("dutSelect").value),
              $("behavior").value,
            );
            const next = { ...files, "silicon_tb.sv": code };
            RTL.validate(next);
            files = next;
            active = "silicon_tb.sv";
            top = "silicon_tb";
            sample = false;
            tool = "";
            refresh(false);
            run(false);
          } catch (e) {
            $("contract").textContent = e.message;
          }
        };
        return;
      }
      if (!root)
        throw Error("Select a recognized top module to inspect its hierarchy.");
      if (tool === "map") {
        box.innerHTML =
          '<p>Instance hierarchy · Select a block to open its source and port connections. Static view of common module syntax, up to 128 instances.</p><div id="moduleMap"></div><div id="ports"></div>';
        for (const { m, path, depth, via } of Inspect.tree(root)) {
          const b = jump(
            $("moduleMap"),
            m,
            (depth ? "↳ " : "") +
              path +
              "  ·  " +
              m.name +
              "  ·  " +
              m.file +
              ":" +
              m.line,
          );
          b.style.marginLeft = depth * 22 + "px";
          b.onclick = () => {
            showFile(m.file, m.line);
            $("ports").replaceChildren();
            for (const p of m.ports) {
              const el = document.createElement("code");
              el.textContent =
                p.dir +
                " " +
                p.width +
                " " +
                p.name +
                (via ? " ↔ " + (via.links.get(p.name) || "open") : "");
              $("ports").append(el);
            }
            for (const d of m.defs.slice(0, 32))
              jump($("ports"), d, d.lhs + " ← " + d.rhs.trim().slice(0, 90));
          };
        }
        return;
      }
      if (result?.bad.length) {
        const groups = Inspect.diagnose(root, result.bad);
        const summary = document.createElement("p");
        summary.textContent =
          result.bad.length +
          " failed comparisons · " +
          new Set(result.bad.map((c) => c.signal)).size +
          " affected signals. Shared logic can cause several failures. Showing up to 12 paths.";
        box.append(summary);
        for (const { signal, count, route } of groups) {
          const block = document.createElement("details"),
            heading = document.createElement("summary");
          heading.textContent =
            signal +
            " · " +
            count +
            " failures · " +
            (route.length
              ? route.length + " driver steps"
              : "no recognized source path");
          block.append(heading);
          for (const d of route.slice(0, 12))
            jump(block, d, d.label + " · " + d.file + ":" + d.line);
          box.append(block);
        }
      }
      if (result?.study) {
        const { results, repair, total } = result.study;
        const count = (v) => results.filter((r) => r.verdict === v).length;
        const title = document.createElement("h2");
        title.textContent =
          (repair
            ? count("Candidate") +
              (count("Candidate") === 1 ? " passing edit" : " passing edits")
            : count("Detected") +
              " detected · " +
              count("Survived") +
              " survived") +
          " · " +
          count("Inconclusive") +
          " inconclusive · " +
          results.length +
          "/" +
          total +
          " tried";
        const desc = document.createElement("p");
        desc.textContent = repair
          ? "Candidates match the existing tests. Review the change and add independent cases before trusting it."
          : "Survivors may indicate missing checks or equivalent logic. Add a case that distinguishes the edit and run again.";
        box.append(title, desc);
        if (repair) {
          const info = Inspect.evidence(result.study, result.checks),
            note = document.createElement("p");
          note.textContent =
            info.state +
            " · " +
            info.cases +
            " cycle/time points. Search covers up to 16 single edits and 12 pairs. A test match is not proof of equivalence.";
          box.append(note);
        }
        for (const e of [...results].sort(
          (a, b) =>
            Number(b.verdict === "Candidate") -
            Number(a.verdict === "Candidate"),
        )) {
          const row = document.createElement("div");
          row.className = "row trialRow";
          jump(row, e, e.file + ":" + e.line + " · " + e.module);
          const change = document.createElement("code");
          change.textContent = e.from + " → " + (e.to || "(remove)");
          if (e.pair)
            change.textContent +=
              "  +  " +
              e.pair.file +
              ":" +
              e.pair.line +
              " · " +
              e.pair.from +
              " → " +
              (e.pair.to || "(remove)");
          const status = document.createElement("strong");
          status.textContent =
            e.verdict +
            (repair && e.regressions != null
              ? " · " +
                e.matched +
                "/" +
                result.checks.length +
                " matched · " +
                e.regressions +
                " regressions"
              : "") +
            (e.history
              ? " · similar trials " +
                e.history.wins +
                " passed / " +
                e.history.losses +
                " failed"
              : e.preferred
                ? " · bundled model preference"
                : "");
          row.append(change, status);
          for (const edit of [e, e.pair]) {
            if (!edit?.learned) continue;
            const q = edit.learned,
              ref = document.createElement("a");
            ref.textContent =
              "Historical edit · " +
              q.context +
              " context tokens · " +
              q.support +
              " commit(s)";
            ref.href = "https://github.com/" + q.repo + "/commit/" + q.sha;
            ref.target = "_blank";
            ref.rel = "noopener noreferrer";
            row.append(ref);
          }
          if (e.verdict === "Candidate") {
            const apply = document.createElement("button");
            apply.textContent = "Apply & rerun";
            apply.className = "action";
            apply.onclick = () => {
              const next = Inspect.apply(files, e);
              undo = { file: e.file, before: { ...files } };
              files = next;
              sample = false;
              active = e.file;
              refresh(false);
              showFile(e.file, e.line);
              run(false);
            };
            row.append(apply);
          }
          box.append(row);
        }
      }
    } catch (e) {
      box.textContent = e.message;
    }
  }
  async function study() {
    if (busy || !result) return;
    const id = ++job;
    tool = "";
    busy = true;
    notice = "Preparing trials…";
    toolsPanel();
    lock();
    try {
      const baseline = result,
        root = Inspect.parse(files).get(top);
      if (!root) throw Error("Choose the testbench top module first.");
      const ranker = baseline.bad.length
        ? await fetch("./ranker.json")
            .then((r) => r.json())
            .catch(() => null)
        : null;
      if (id !== job) return;
      const history = Intelligence.memory();
      const upstream = baseline.bad.length
        ? await fetch("./history.json")
            .then((r) => r.json())
            .catch(() => null)
        : null;
      if (id !== job) return;
      baseline.study = await Inspect.experiment(
        files,
        root,
        baseline,
        async (next) => {
          if (id !== job) throw Error("Stopped.");
          const opts = RTL.options(next, top, false);
          opts.timeoutMs = 3000;
          return RTL.analyze(await engine.run(opts));
        },
        (i, n) => {
          notice = "Simulating temporary change " + i + " of " + n + "…";
          if ($("analysisNote")) $("analysisNote").textContent = notice;
        },
        ranker?.models,
        (changes) => Intelligence.teachOrder(history, baseline, changes),
        upstream?.rows || [],
      );
      if (id === job) {
        const cases = Intelligence.repairRows(baseline, baseline.study);
        notice = Intelligence.record(cases)
          ? "Local learning updated from " +
            cases.length +
            " conclusive single edits."
          : "";
      }
    } catch (e) {
      if (id === job) notice = e.message;
    } finally {
      if (id === job) {
        busy = false;
        if ($("rtlCode")) {
          toolsPanel();
          lock();
        }
      }
    }
  }

  function reset() {
    tool = "";
    notice = "";

    result = null;
    message = "";
    if ($("rtlOutput")) output();
  }
  function showFile(file, line) {
    active = file;
    const editor = $("rtlCode");
    $("rtlFile").value = file;
    editor.value = files[file] || "";
    editor.disabled = busy || !file;
    $("rtlSave").disabled = $("rtlRemove").disabled = !file || busy;
    $("rtlLines").textContent = editor.value
      .split("\n")
      .map((_, i) => i + 1)
      .join("\n");
    editor.scrollTop = 0;
    if (line) {
      const start =
        editor.value
          .split("\n")
          .slice(0, line - 1)
          .join("\n").length + (line > 1 ? 1 : 0);
      editor.focus();
      editor.setSelectionRange(
        start,
        start + editor.value.slice(start).split("\n")[0].length,
      );
      editor.scrollTop = Math.max(0, (line - 5) * 21);
    }
  }
  function suggest(auto) {
    const mods = RTL.modules(files);
    if (auto) top = mods[0]?.name || "";
    $("rtlMods").replaceChildren(
      ...mods.map((m) => new Option(m.name, m.name)),
    );
    $("rtlTop").value = top;
  }
  function refresh(auto = true) {
    reset();
    Synthesis.rtl(files);
    suggest(auto);
    $("rtlFile").replaceChildren(...names().map((n) => new Option(n, n)));
    showFile(active);
    $("rtlKind").textContent = sample ? "Example" : "My files";
  }
  async function upload(list) {
    if (!list.length || busy) return;
    try {
      if (list.length > 32 || list.reduce((n, f) => n + f.size, 0) > 1048576)
        throw Error("Select up to 32 files totalling 1 MiB.");
      if (new Set(list.map((f) => f.name)).size !== list.length)
        throw Error("Duplicate filenames in selection.");
      const next = sample ? {} : { ...files };
      RTL.validate(Object.fromEntries(list.map((f) => [f.name, ""])));
      const overlap = list.filter((f) => Object.hasOwn(next, f.name));
      if (
        overlap.length &&
        !confirm("Replace " + overlap.map((f) => f.name).join(", ") + "?")
      )
        return;
      busy = true;
      lock();
      for (const f of list) next[f.name] = await f.text();
      RTL.validate(next);
      undo = null;
      files = next;
      sample = false;
      active = list[0].name;
    } catch (e) {
      alert(e.message);
      return;
    } finally {
      busy = false;
      if ($("rtlCode")) lock();
    }
    if ($("rtlCode")) {
      refresh();
      if ($("synTop")?.value && $("autoGraph").checked) $("synRun").click();
    } else {
      top = RTL.modules(files)[0]?.name || "";
      reset();
    }
  }
  function lock() {
    document
      .querySelectorAll(
        "#rtlApp button,#rtlApp input,#rtlApp textarea,#rtlApp select",
      )
      .forEach((el) => (el.disabled = busy));
    $("rtlStop").hidden = !busy;
    $("rtlStop").disabled = false;
    if (!active)
      $("rtlSave").disabled =
        $("rtlRemove").disabled =
        $("rtlCode").disabled =
          true;
  }
  async function run(compileOnly) {
    if (busy) return;
    tool = "";
    notice = "";
    const id = ++job;
    busy = true;
    result = null;
    message = engine ? "Running…" : "Loading Icarus Verilog…";
    output();
    lock();
    try {
      const opts = RTL.options(files, top, trace && !compileOnly);
      if (!engine) {
        const { Icarus } = await import("./icarus/dist/browser.js");
        if (id !== job) return;
        const instance = await Icarus.load();
        if (id !== job) {
          instance.terminate();
          return;
        }
        engine = instance;
      }
      const start = performance.now();
      const r = await (compileOnly ? engine.compile(opts) : engine.run(opts));
      if (id !== job) return;
      const vcd = Object.entries(r.files || {}).find(([n]) =>
        /\.vcd$/i.test(n),
      );
      result = {
        ...RTL.analyze(r),
        ms: Math.round(performance.now() - start),
        vcd,
        wave: vcd && RTL.parseVCD(vcd[1]),
      };
      message = "";
    } catch (e) {
      if (id === job) {
        message = e.message;
        engine?.terminate();
        engine = null;
      }
    } finally {
      if (id === job) {
        busy = false;
        if ($("rtlCode")) {
          lock();
          output();
        }
      }
    }
  }
  function output() {
    toolsPanel();
    const area = $("rtlOutput");
    area.replaceChildren();
    $("rtlTrace").replaceChildren();
    $("rtlStatus").className = "badge";
    $("rtlStatus").textContent = busy ? "Working" : result?.status || "Ready";
    if (!result) {
      area.innerHTML = "<p></p>";
      area.firstChild.textContent =
        message ||
        (sample
          ? "Try the adder example. Run the testbench, inspect the first mismatch, then remove the mask & 5'h0f and rerun."
          : "Compile to check syntax and elaboration. For simulation, select a testbench that drives inputs and finishes.");
      return;
    }
    const { status, bad, checks, log, vcd, wave, ms } = result;
    if (["Failed", "Compile error", "Timed out"].includes(status))
      $("rtlStatus").classList.add("rtlBad");
    if (status.includes("PASS") || status === "Passed")
      $("rtlStatus").classList.add("good");
    const first = bad[0];
    if (first && $("inspector")) $("inspector").open = true;
    area.innerHTML =
      "<p>" +
      ms +
      " ms · " +
      (checks.length
        ? checks.length - bad.length + " / " + checks.length + " checks matched"
        : status === "Ran · unchecked"
          ? "No CHECK results or explicit PASS"
          : status === "Timed out"
            ? "8 s limit reached. Check clocks and $finish."
            : "Icarus Verilog 12") +
      "</p>" +
      (first
        ? '<div class="rtlMismatch"><strong>' +
          esc(first.signal) +
          " · cycle " +
          first.cycle +
          " · t = " +
          first.time +
          "</strong><br>Expected " +
          esc(first.expected) +
          " &nbsp; Got " +
          esc(first.actual) +
          "</div>"
        : "") +
      '<div id="rtlLinks"></div><pre id="rtlLog"></pre><div class="row"><button id="rtlReport">Save report</button>' +
      (vcd ? '<button id="rtlVcd">Save VCD</button>' : "") +
      "</div>";
    $("rtlLog").textContent =
      log.slice(0, 32000) +
        (log.length > 32000 ? "\n… complete log in report" : "") ||
      "No console output.";
    $("rtlReport").onclick = () =>
      saveLab(
        "simulation.json",
        JSON.stringify(
          {
            top,
            sources: names(),
            status,
            ms,
            checks,
            log,
            study: result.study,
          },
          null,
          2,
        ),
      );
    const seen = new Set();
    for (const [, file, line] of log.matchAll(/([\w.-]+\.s?vh?):(\d+)/g)) {
      if (!Object.hasOwn(files, file) || seen.has(file + ":" + line)) continue;
      const b = document.createElement("button");
      b.textContent = file + ":" + line;
      seen.add(b.textContent);
      b.onclick = () => showFile(file, +line);
      $("rtlLinks").append(b);
      if (seen.size === 6) break;
    }
    if (vcd) {
      $("rtlVcd").onclick = () => saveLab("trace.vcd", vcd[1]);
      if (wave?.signals.length) waveform(wave);
      else
        $("rtlTrace").textContent =
          "Trace unavailable or too large to preview. Download the VCD to inspect it.";
    }
  }
  function waveform({ signals, time, unit }) {
    const area = $("rtlTrace");
    area.innerHTML =
      '<div class="card waves"><div class="between pad"><h2>Waveforms</h2><input id="rtlFilter" placeholder="Filter signals" aria-label="Filter signals"><output id="rtlTime"></output></div><div class="rtlPlot"><canvas id="rtlCanvas" width="1200"></canvas></div><input aria-label="Time cursor" type="range" id="rtlSlider" min="0" max="' +
      time +
      '" value="0"></div>';
    const canvas = $("rtlCanvas"),
      ctx = canvas.getContext("2d"),
      slider = $("rtlSlider");
    const x = (t) => 300 + (895 * t) / (time || 1);
    function paint() {
      const rows = signals
        .filter((s) =>
          s.name.toLowerCase().includes($("rtlFilter").value.toLowerCase()),
        )
        .slice(0, 32);
      canvas.height = rows.length * 36 + 28;
      ctx.font = "15px monospace";
      $("rtlTime").textContent =
        slider.value + " × " + unit + " · " + rows.length + " shown";
      ctx.fillStyle = "#abb5ca";
      for (let i = 0; i <= 5; i++)
        ctx.fillText(
          Math.round((time * i) / 5),
          x((time * i) / 5) - 12,
          17,
          50,
        );
      rows.forEach(({ events, name, width }, i) => {
        const y = 46 + i * 36;
        let current = "x";
        ctx.fillStyle = "#edf0fa";
        ctx.fillText(name, 15, y + 5, 185);
        ctx.strokeStyle = "#303646";
        ctx.beginPath();
        ctx.moveTo(0, y + 17);
        ctx.lineTo(1200, y + 17);
        ctx.stroke();
        let edge = -1;
        for (let j = 0; j < events.length; j++) {
          const [t, v] = events[j],
            left = x(t),
            right = x(events[j + 1]?.[0] ?? time);
          if (t <= +slider.value) current = v;
          if (Math.floor(left) === edge && right - left < 1) continue;
          edge = Math.floor(left);
          ctx.strokeStyle = ctx.fillStyle = /[xz]/i.test(v)
            ? "#ff967f"
            : "#b9f882";
          if (width === 1 && /^[01]$/.test(v)) {
            ctx.beginPath();
            ctx.moveTo(left, y + (v === "1" ? 9 : -9));
            ctx.lineTo(left, y + (v === "1" ? -9 : 9));
            ctx.lineTo(right, y + (v === "1" ? -9 : 9));
            ctx.stroke();
          } else {
            ctx.strokeRect(left, y - 10, right - left, 20);
            if (right - left > 24)
              ctx.fillText(v.slice(-32), left + 5, y + 5, right - left - 10);
          }
        }
        ctx.fillStyle = "#c1aaff";
        ctx.fillText(current, 210, y + 5, 78);
      });
      ctx.fillStyle = "#c1aaff";
      ctx.fillRect(x(+slider.value), 22, 2, canvas.height);
    }
    canvas.onclick = (e) => {
      slider.value = Math.round(
        (((e.offsetX / canvas.clientWidth) * 1200 - 300) * time) / 895,
      );
      paint();
    };
    $("rtlFilter").oninput = slider.oninput = paint;
    paint();
  }
  let backup;
  show.snapshot = () => ({ files, active, sample, top, trace });
  show.restore = (data) => {
    ({ files, active, sample, top, trace } = data);
  };
  show.status = () => (busy ? "Running" : result?.status || "Ready");
  return show;
  function show(incoming) {
    if (incoming) {
      if (busy) return alert("Stop the running simulation before importing.");
      if (
        backup &&
        !confirm(
          "Replace the current generated workspace? Save any edits first.",
        )
      )
        return;
      if (!backup) backup = { files, active, sample, top, trace };
      files = incoming;
      active = incoming["board.sv"]
        ? "board.sv"
        : incoming["network.sv"]
          ? "network.sv"
          : incoming["silicon_tile.sv"]
            ? "silicon_tile.sv"
            : Object.keys(incoming)[0];
      sample = false;
      top = "tb";
      trace = !incoming["network.sv"];
      result = undo = null;
      notice = message = tool = "";
    }
    $("workspace").innerHTML = `<div id="rtlApp">
 <div class="between title"><div><h1>RTL workspace</h1><p>Run Verilog and SystemVerilog in your browser. Files stay on this device.</p></div>
 <button id="rtlUpload" class="dark">↑ &nbsp; Upload files</button><input hidden type="file" multiple id="rtlPick" accept=".v,.sv,.vh,.svh,.hex,.mem,.dat"></div>
 <div class="card bar" id="rtlActions"><label>Top module &nbsp;<input id="rtlTop" list="rtlMods" placeholder="Auto" autocomplete="off"></label><datalist id="rtlMods"></datalist>
 <label><input type="checkbox" id="rtlDump"> Auto VCD</label><div class="grow"></div>
 <button id="rtlStop" hidden>Stop</button><button id="rtlCompile">Compile</button><button id="rtlRun" class="action">▶ &nbsp; Run &amp; verify</button></div>
 <div class="card pad" id="rtlDesk"><div class="between"><h2>Engineering checks</h2><div class="row"><button id="twoFaults">Try two faults</button><button class="dark" id="scanFromRTL">Scan this design</button><button id="eqFromRTL">Compare with reference →</button></div></div><div class="row"><button id="goRepair">01 · Diagnose</button><button id="goGraph">02 · Synthesize &amp; inspect</button><button id="goTiming">03 · FPGA timing</button></div><label><input id="autoGraph" type="checkbox" checked> Analyze uploaded designs automatically</label><p>See Logic synthesis below for graph predictions. Run a CHECK testbench to compare repairs.</p></div>
 <details class="card pad" id="inspector"><summary>Design analysis and repair</summary><div class="row"><div class="grow"></div><button id="genPanel">Generate testbench</button><button id="mapPanel">Architecture</button><button id="tryEdits" class="dark"></button><button id="undoEdit">Undo repair</button></div><p id="analysisNote" role="status"></p><div id="analysis"></div></details>
 <div class="grid"><div class="card"><div class="bar"><span id="rtlKind"></span><select aria-label="Source file" id="rtlFile"></select><div class="grow"></div><button id="rtlAdd">+ New</button><button id="rtlSave">Save</button><button id="rtlRemove">Remove</button></div>
 <div id="rtlEdit"><pre id="rtlLines"></pre><textarea id="rtlCode" wrap="off" aria-label="RTL editor" spellcheck="false" autocorrect="off" autocapitalize="off" placeholder="Drop files here or create a source file"></textarea></div></div>
 <div class="card"><div class="bar between"><h2>Results</h2><span id="rtlStatus" class="badge" role="status"></span></div><div id="rtlOutput" class="pad"></div></div></div>
 <div id="rtlSynth"></div>
 <div id="rtlTrace"></div>
 <details class="card pad"><summary>How to run your own testbench</summary><p>Drop your design and testbench together or add them one at a time. The first upload replaces the example. Use flat filenames with .v, .sv, .vh, .svh, .mem, .hex or .dat extensions. Files compile in selection order. Limit 32 files and 1 MiB. Save edits before refreshing.</p>
 <p>Choose the testbench module as top. Use $finish within 8 seconds of real time. Auto VCD inserts a dump block into a temporary copy of the selected module when no dump commands are detected. The viewer shows up to 32 of the first 256 unique signals. VCD ticks may differ from $time units.</p>
 <p>For a self-checking bench, use $fatal on a mismatch and print PASS alone after all assertions pass. For individual comparisons, print decimal values like this.</p><code>$display("CHECK %0d %0d sum %0d %0d", i, $time, expected, sum);</code><p>For RTL Intelligence, print COMPLETE followed by the number of checks on a separate line after the last check. Passing covers only the checks executed. Icarus supports a subset of SystemVerilog. UVM and full SVA are outside this preview. Other studio pages use separate examples.</p>
 <p>Icarus Verilog 12 · <a href="icarus/COPYING">GPL</a> · <a href="icarus/NOTICE">Notices</a> · <a href="https://github.com/aimarket/iverilog-wasm">WASM build</a> · <a href="https://github.com/steveicarus/iverilog/tree/v12_0">Source</a></p></details></div>`;
    if (backup) {
      const restore = document.createElement("button");
      restore.textContent = "Restore previous workspace";
      restore.onclick = () => {
        if (
          busy ||
          !confirm(
            "Discard generated edits and restore the previous workspace?",
          )
        )
          return;
        ({ files, active, sample, top, trace } = backup);
        backup = result = undo = null;
        notice = message = tool = "";
        show();
      };
      $("rtlActions").prepend(restore);
    }
    Synthesis.rtl(files);
    if (files["board.sv"] && files["axi.sv"]) $("synTop").value = "board_top";
    suggest(false);
    $("rtlFile").replaceChildren(...names().map((n) => new Option(n, n)));
    $("rtlKind").textContent = sample ? "Example" : "My files";
    showFile(active);
    output();
    lock();
    for (const [id, name] of [
      ["genPanel", "bench"],
      ["mapPanel", "map"],
    ]) {
      $(id).onclick = () => {
        tool = tool === name ? "" : name;
        toolsPanel();
      };
    }
    $("graphFromRTL").onclick = () => { DiagnosisUI.select("my"); view = "diagnose"; draw(); };
    $("scanFromRTL").onclick = ScoutUI.fromRTL;
    $("eqFromRTL").onclick = CompareRTL.importRTL;
    $("twoFaults").onclick = () => {
      if (backup) return alert("Restore the previous workspace first.");
      show({ ...multi });
      run(false);
    };
    $("goRepair").onclick = () => {
      $("inspector").open = true;
      $("inspector").scrollIntoView({ block: "center" });
      if (!result?.bad?.length) {
        tool = "map";
        toolsPanel();
      }
    };
    $("goGraph").onclick = () =>
      $("rtlSynth").scrollIntoView({ block: "start" });
    $("goTiming").onclick = () => {
      $("devicePanel").open = true;
      $("devicePanel").scrollIntoView({ block: "center" });
    };
    $("tryEdits").onclick = study;
    $("undoEdit").onclick = () => {
      files = undo.before;
      active = undo.file;
      undo = null;
      refresh(false);
      run(false);
    };
    $("rtlUpload").onclick = () => $("rtlPick").click();
    $("rtlPick").onchange = (e) => {
      upload([...e.target.files]);
      e.target.value = "";
    };
    $("rtlApp").ondragover = (e) => e.preventDefault();
    $("rtlApp").ondrop = (e) => {
      e.preventDefault();
      upload([...e.dataTransfer.files]);
    };
    $("rtlTop").oninput = (e) => {
      top = e.target.value.trim();
      reset();
    };
    $("rtlDump").checked = trace;
    $("rtlDump").onchange = (e) => {
      trace = e.target.checked;
      reset();
    };
    $("rtlFile").onchange = (e) => showFile(e.target.value);
    $("rtlAdd").onclick = () => {
      const n = prompt("New filename", sample ? "design.sv" : "tb.sv");
      if (!n) return;
      try {
        const next = sample ? {} : { ...files };
        if (Object.hasOwn(next, n)) throw Error("Filename already exists.");
        next[n] = "";
        RTL.validate(next);
        undo = null;
        files = next;
        sample = false;
        active = n;
        refresh();
        $("rtlCode").focus();
      } catch (e) {
        alert(e.message);
      }
    };
    $("rtlRemove").onclick = () => {
      if (active && confirm("Remove " + active + " from this workspace?")) {
        undo = null;
        delete files[active];
        active = names()[0];
        refresh();
      }
    };
    $("rtlSave").onclick = () => saveLab(active, files[active]);
    $("rtlCode").oninput = (e) => {
      undo = null;
      files[active] = e.target.value;
      $("rtlLines").textContent = e.target.value
        .split("\n")
        .map((_, i) => i + 1)
        .join("\n");
      reset();
      Synthesis.invalidate();
      if (!$("synTop").value) Synthesis.rtl(files);
      else {
        if ($("synRun").disabled) $("synStop").click();
        $("synStatus").textContent =
          "Source changed. Synthesize again to update the results.";
      }
      suggest(!top);
    };
    $("rtlCode").onscroll = (e) =>
      ($("rtlLines").scrollTop = e.target.scrollTop);
    $("rtlCompile").onclick = () => run(true);
    $("rtlRun").onclick = () => run(false);
    $("rtlStop").onclick = () => {
      job++;
      engine?.terminate();
      engine = null;
      busy = false;
      notice = "Stopped.";
      message = "Stopped.";
      lock();
      output();
    };
  }
})();

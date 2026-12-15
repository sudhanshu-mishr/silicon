const ExploreUI = (() => {
  const presets = [
    "Dot product with weights [1, -2, 3, 1, 5, 2, -3, 1], 8-bit",
    "Accelerate my classifier, 8-bit F4",
    "Build an 8-sample moving average, 8-bit",
    "Water filter alarm at 50 L, 8-bit",
  ];
  const defaults = {
    brief: presets[0],
    goal: "balanced",
    limit: 100000,
    deadline: 250,
    trials: 3,
  };
  let cfg = { ...defaults },
    worker,
    timeout,
    rows = [],
    files = [],
    selected = 0,
    focus = "MAC",
    status = "",
    upload,
    description = "",
    complete = false;
  const el = (id) => document.getElementById("xe" + id),
    escape = (s) =>
      String(s)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;"),
    fmt = (x) => Math.round(x).toLocaleString("en-US"),
    label = (p) => p.lanes + "× " + (p.pipe ? "registered" : "direct");
  function stop() {
    clearTimeout(timeout);
    worker?.terminate();
    worker = null;
  }
  function clear() {
    stop();
    rows = [];
    files = [];
    selected = 0;
    status = "";
    description = "";
    complete = false;
  }
  function restore(data) {
    clear();
    cfg = { ...defaults, ...data };
    upload = null;
  }
  function open() {
    $("workspace").innerHTML = `<div id="xe">
<div class="between"><div><div class="xeTag">SILICON AI &nbsp; / &nbsp; DESIGN SPACE</div><h1>Design exploration</h1></div><span class="xeBadge">● &nbsp;Local execution</span></div>
<form id="xeForm"><fieldset id="xeInputs">
<div class="between"><label for="xebrief">Hardware specification</label><div class="xeChips">${["Dot product", "Neural network", "Average", "Alarm"].map((v, i) => `<button type="button" data-p="${i}">${v}</button>`).join("")}</div></div>
<input id="xebrief" required maxlength="600" autocomplete="off">
<div class="xeGrid"><label>Objective<select id="xegoal"><option value="balanced">Area × CPU cycles</option><option value="latency">Core cycles</option><option value="area">Cell area</option></select></label>
<label>Max core cycles<input id="xedeadline" type="number" min="1" max="1000000" required></label><label>Max area · µm²<input id="xelimit" type="number" min="1" max="10000000" required></label><label>Trials<input id="xetrials" type="number" min="1" max="8" required></label>
<button class="xeRun">Run search ↗</button></div>
<details id="xeModel"><summary>Local model · <span id="xeName"></span></summary><p>Optional dense ONNX or TFLite classifier, up to 256 weights and 32 channels per layer. Project saves keep the brief and limits. Reattach your model after reload.</p><input type="file" accept=".onnx,.tflite" id="xeUpload"><button type="button" id="xeRemove">Use demo</button></details>
</fieldset></form>
<div class="between xeStatus"><span id="xeStatus" role="status"></span><button id="xeStop" hidden>Stop search</button></div>
<div class="xeSplit"><div class="xeCard"><div class="between"><h2>System canvas</h2><small>RV32 subset · 32-bit MMIO</small></div><div id="xeMap"></div><div id="xeInspect"></div></div>
<div class="xeCard" id="xeDecision"></div></div>
<div class="xeCard xeTable"><div class="between"><h2>Search history</h2><small>LinUCB · SKY130 HD</small></div><div id="xeRows"></div></div>
<details class="xeCard"><summary>How the search works</summary><p>Each run starts with the smallest allowed lane count. A contextual bandit updates its reward estimate after each simulation and picks the highest estimate plus uncertainty bonus among remaining designs. The final ranking uses observed rewards only. A failing test, a class mismatch or a missed limit earns −1.</p><p>Successful reward = 1 / (1 + cost). Cost is core cycles / 50, cell area / 20,000 or the square root of (cell area × custom CPU cycles / 2,000,000). Registered MACs add a drain cycle per neuron. No clock speed is assumed.</p><p>The accelerator is mapped with Yosys and ABC using ten open <a href="https://github.com/google/skywater-pdk-libs-sky130_fd_sc_hd">SKY130 HD cells</a> · <a href="sky-LICENSE.txt">Apache 2.0</a>. Summed cell areas exclude CPU, routing and physical overhead. Replay uses zero-delay functional models. Timing and power are unmeasured.</p><p>Custom-0 opcode 0x0b uses funct3 0 for XPUSH rs1, index, 1 for XSTART and 2 for XWAIT rd. The generated firmware unrolls input transfers. Cycle differences include that software change. Both programs use vector 0.</p></details></div>`;
    for (const k in defaults) el(k).value = cfg[k];
    function changed() {
      clear();
      for (const k in defaults)
        cfg[k] = typeof defaults[k] === "number" ? +el(k).value : el(k).value;
      render();
    }
    el("Inputs").oninput = (e) => {
      if (e.target.type !== "file") changed();
    };
    el("Inputs")
      .querySelectorAll("[data-p]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            el("brief").value = presets[b.dataset.p];
            if (b.dataset.p !== "1") remove();
            changed();
          }),
      );
    function remove() {
      upload = null;
      el("Upload").value = "";
      changed();
    }
    el("Remove").onclick = remove;
    el("Upload").onchange = () => {
      const f = el("Upload").files[0];
      if (!f) return;
      if (f.size > 4194304) {
        remove();
        status = "Model exceeds 4 MiB.";
        render();
        return;
      }
      upload = f;
      el("brief").value = presets[1];
      changed();
    };
    el("Form").onsubmit = (e) => {
      e.preventDefault();
      run();
    };
    el("Stop").onclick = () =>
      finish("Search stopped. Completed trials remain available.");
    render();
  }
  function finish(s) {
    stop();
    status = s;
    render();
  }
  async function run() {
    clear();
    status = "Loading Icarus and Yosys locally…";
    try {
      const w = (worker = new Worker("explore-worker.js"));
      render();
      function watchdog() {
        clearTimeout(timeout);
        timeout = setTimeout(
          () =>
            finish(
              "Time limit reached. Try fewer lanes or a smaller workload.",
            ),
          180000,
        );
      }
      watchdog();
      w.onerror = (e) => {
        if (worker === w) finish(e.message || "Worker failed to start.");
      };
      w.onmessage = ({ data: d }) => {
        if (worker !== w) return;
        watchdog();
        if (d.error) return finish(d.error);
        if (d.done) {
          complete = true;
          return finish(rows.length + " trials complete · " + description);
        }
        if (d.description) description = d.description;
        if (d.message)
          status =
            "Trial " +
            d.step +
            " / " +
            d.total +
            "   ·   " +
            label(d.plan) +
            "   ·   " +
            d.message;
        if (d.row) {
          rows.push(d.row);
          files.push(d.files);
          selected = Math.max(0, rows.indexOf(Explore.winner(rows)));
        }
        render();
      };
      const src = upload && {
        name: upload.name,
        bytes: new Uint8Array(await upload.arrayBuffer()),
      };
      if (worker === w) w.postMessage({ cfg, upload: src });
    } catch (e) {
      finish(e.message);
    }
  }
  function canvas(x) {
    const trace = x?.traces?.[1],
      events = trace?.events || [],
      r = x?.r;
    const blocks = [
      [
        "CPU",
        "RV32 CPU",
        "CUSTOM-0",
        0,
        0,
        "Generated xpush, xstart and xwait instructions drive the same mapped registers as ordinary loads and stores.",
        () => true,
      ],
      [
        "RAM",
        "Data RAM",
        "1 KiB",
        1,
        0,
        "0x000–0x3ff · Inputs start at 0 and scores at 0x200.",
        (e) => e.address < 1024,
      ],
      [
        "ROM",
        "Program ROM",
        trace ? trace.words + " words" : "128 words",
        2,
        0,
        "Separate instruction port · 128 words of capacity. Select Export to read the assembly and encoded words.",
        null,
      ],
      [
        "MAC",
        "Accelerator",
        r ? r.lanes + " × " + r.bits + " bit" : "Dense MAC",
        0,
        1,
        "0x408 control · 0x40c class · 0x500 inputs · 0x700 scores.",
        (e) => e.address >= 1032,
      ],
      [
        "GPIO",
        "GPIO",
        "0x404",
        1,
        1,
        "Firmware writes the final result to the 32-bit GPIO port.",
        (e) => e.address === 1028,
      ],
      [
        "CLK",
        "Cycle timer",
        "0x400",
        2,
        1,
        "Firmware reads elapsed cycles before halting.",
        (e) => e.address === 1024,
      ],
      [
        "BUS",
        "Memory bus",
        "",
        0,
        2,
        "Word-aligned loads and stores. RAM reads insert a wait state.",
        () => true,
      ],
    ];
    const b = blocks.find((q) => q[0] === focus),
      hits = b[6] ? events.filter(b[6]) : [];
    el("Map").innerHTML =
      `<div class="xeCircuit">${blocks.map(([key, title, sub, i, j]) => `<button data-block="${key}" aria-pressed="${key === focus}" style="grid-column:${j === 2 ? "1/4" : i + 1};grid-row:${[1, 3, 2][j]}"><b>${title}</b>${sub ? `<span>${sub}</span>` : ""}</button>`).join("")}</div>`;
    el("Map")
      .querySelectorAll("button")
      .forEach(
        (bt) =>
          (bt.onclick = () => {
            focus = bt.dataset.block;
            canvas(x);
            el("Map")
              .querySelector('[aria-pressed="true"]')
              .focus({ preventScroll: true });
          }),
      );
    el("Inspect").innerHTML =
      `<b>${b[1]}</b> &nbsp; ${b[5]}${trace && b[6] ? `<details><summary>${hits.length} bus events · custom firmware</summary><pre>${hits.map((e) => "cycle " + e.cycle + "    " + e.op + " 0x" + e.address.toString(16) + "    " + e.value).join("\n")}</pre></details>` : ""}`;
  }
  async function download() {
    const i = selected,
      src = files[i],
      report = { cfg, description, selected: i, rows };
    try {
      const content = {
        ...src,
        "search.json": JSON.stringify(report, null, 2),
        "README.txt":
          "Run yosys -s map.ys from this folder. For RTL replay run iverilog -g2012 -s tb -o sim network.sv tb.sv && vvp sim. For gates substitute cells.v mapped.v for network.sv. In baseline/ and custom/ use iverilog -g2012 -s tb -o sim *.sv && vvp sim. Custom opcode 0x0b funct3 0 = XPUSH rs1, index (bits 31:20), 1 = XSTART, 2 = XWAIT rd. Simulations are bounded. Area covers accelerator cells alone. See sky-cells.json and sky-LICENSE.txt for library provenance.",
      };
      for (const k of ["sky-cells.json", "sky-LICENSE.txt"]) {
        const res = await fetch(k);
        if (!res.ok) throw Error("Missing " + k);
        content[k] = await res.text();
      }
      const blob = new Blob(
        [
          fflate.zipSync(
            Object.fromEntries(
              Object.entries(content).map(([k, v]) => [k, fflate.strToU8(v)]),
            ),
            { level: 1 },
          ),
        ],
        { type: "application/zip" },
      );
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "silicon-trial-" + (i + 1) + ".zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (e) {
      el("Status").textContent = e.message;
    }
  }
  function render() {
    const x = rows[selected],
      winner = Explore.winner(rows);
    el("Name").textContent = upload?.name || "built-in classifier";
    el("Inputs").disabled = !!worker;
    el("Stop").hidden = !worker;
    el("Status").textContent =
      (complete && !winner ? "No eligible design · " : "") +
      (status ||
        "Select a block to inspect its interface. Run a search to trace live transactions.");
    canvas(x);
    const panel = el("Decision");
    if (!x)
      panel.innerHTML = `<div class="xeTag">EXPERIMENT PLAN</div><h2>Compare up to ${cfg.trials} designs</h2><ol><li>Generate direct and registered MACs with 1, 2, 4 or 8 lanes.</li><li>Simulate two CPU programs and check bus traffic.</li><li>Map the accelerator to SKY130 HD and replay its gates.</li></ol><p>Confidence and rankings appear as each trial completes.</p>`;
    else if (!x.r)
      panel.innerHTML = `<h2>Trial ${selected + 1} stopped</h2><pre>${escape(x.reasons.join(" "))}</pre>`;
    else {
      const [base, custom] = x.traces;
      panel.innerHTML = `<div class="xeTag">${x === winner ? (complete ? "BEST OBSERVED" : "CURRENT LEADER") : x.reasons.length ? "OUTSIDE TARGET" : "ALTERNATIVE"} · TRIAL ${selected + 1}</div>
<h2>${label(x.plan)} MAC</h2>
<div class="xeMetrics"><div><strong>${x.r.cycles}</strong>Core cycles</div><div><strong>${fmt(x.area)}</strong>Area · µm²</div><div><strong>${x.confidence}/100</strong>Evidence</div></div>
<p>${x.reasons.length ? escape(x.reasons.join(" · ")) : x === winner ? { area: "Smallest mapped area", latency: "Fewest core cycles", balanced: "Lowest area × custom CPU cycles" }[cfg.goal] + " among eligible trials." : "Select the leading row to compare the objective."}</p>
<b>CPU cycles · vector 0</b>
${[base, custom].map((v, i) => `<div class="xeBar">${i ? "Custom" : "Baseline"}<div><i style="width:${(100 * v.cycles) / Math.max(base.cycles, custom.cycles)}%"></i></div>${v.cycles}</div>`).join("")}
<details><summary>Engineering confidence · ${x.confidence}/100</summary>${x.evidence.map(([k, v]) => `<div class="between">${k}<b>+${v}</b></div>`).join("")}
<p>${x.r.count} vectors · ${x.checks.rtl} RTL checks · ${x.checks.gates} gate checks · ${x.count} cells · ${x.r.saturations} saturations · ${x.r.parameterClips} clipped parameters. ${x.r.agreement === null ? "" : "Class agreement " + x.r.agreement.toFixed(1) + "%."} This score measures completed checks. It is neither a reliability probability nor proof of correctness.</p></details>
<button id="xeSave">Export trial ZIP ↓</button>`;
      el("Save").onclick = download;
    }
    el("Rows").innerHTML = rows.length
      ? `<table><thead><tr><th>Trial</th><th>Architecture</th><th>Core cycles</th><th>µm²</th><th>Estimate</th><th>Bonus</th><th>Reward</th><th>Result</th></tr></thead><tbody>${rows.map((q, i) => `<tr class="${i === selected ? "chosen" : ""}"><td>${i + 1}</td><td><button data-i="${i}">${label(q.plan)}</button></td><td>${q.r?.cycles ?? "—"}</td><td>${q.area ? fmt(q.area) : "—"}</td><td>${q.mean.toFixed(3)}</td><td>${q.bonus.toFixed(3)}</td><td>${q.reward.toFixed(3)}</td><td>${q === winner ? "★ Leader" : !q.r ? "Failed" : q.reasons.length ? "Excluded" : "Eligible"}</td></tr>`).join("")}</tbody></table>`
      : "<p>Completed trials will appear here. Select an architecture to inspect its evidence.</p>";
    el("Rows")
      .querySelectorAll("button")
      .forEach(
        (b) =>
          (b.onclick = () => {
            selected = +b.dataset.i;
            render();
          }),
      );
  }
  return { open, stop, restore, snapshot: () => ({ ...cfg }) };
})();

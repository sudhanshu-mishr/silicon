const DesignUI = (() => {
  let sequential = location.hash === "#learn",
    localization,
    profile = "bench",
    calibrate = "";
  const tabs = ["Decision", "Tests", "Graph", "Board"];
  const sample = () => {
    const text = Design.examples[0],
      d = Forge.make(Design.parse(text).spec, "Balanced");
    return {
      text,
      files: {
        ...Design.files(d),
        "tb.sv": Design.replay(
          d,
          Forge.trace(d)
            .rows.slice(1, 3)
            .map((v) => ({ x: v.x, y: v.expected })),
        ),
      },
      active: "candidate.v",
      top: "tb",
      dirty: false,
    };
  };
  let state = sample(),
    worker,
    controller,
    timeout,
    epoch = 0,
    tab = 0,
    result,
    board,
    sim;
  function stop() {
    ClockUI.stop();
    epoch++;
    clearTimeout(timeout);
    worker?.terminate();
    worker = null;
    controller?.abort();
    controller = null;
  }
  function clear() {
    result = board = sim = localization = null;
  }
  function restore(saved) {
    ClockUI.restore(saved?.clocked);
    sequential = !!saved?.sequential;
    stop();
    clear();
    tab = 0;
    state = sample();
    if (!saved) return;
    try {
      RTL.validate(saved.files);
      if (
        Object.hasOwn(saved.files, saved.active) &&
        typeof saved.text === "string"
      )
        state = { ...saved, dirty: true };
    } catch {}
  }
  function status(text) {
    $("diStatus").textContent = text;
    $("diStatus").classList.toggle(
      "warning",
      /failed|error|mismatch|limit|invalid|cancel|no qualifying|timed out/i.test(
        text,
      ),
    );
  }
  function preview() {
    try {
      const b = Design.parse(state.text);
      $("diSpec").textContent =
        b.op.toUpperCase() +
        "   ·   " +
        b.n +
        " × unsigned " +
        b.bits +
        " bits → " +
        b.bits +
        " bits" +
        (b.op === "sum" ? " (wrap)" : "") +
        "   /   " +
        Design.goals[b.goal] +
        (b.cap ? "   /   ≤ " + b.cap + " cells" : "");
    } catch (e) {
      $("diSpec").textContent = e.message;
    }
  }
  function editor(line) {
    const code = $("diCode");
    code.value = state.files[state.active];
    $("diFiles").innerHTML = Object.keys(state.files)
      .map(
        (f) =>
          `<button aria-pressed="${f === state.active}">${esc(f)}</button>`,
      )
      .join("");
    Array.from($("diFiles").children).forEach(
      (el, i) =>
        (el.onclick = () => {
          state.active = Object.keys(state.files)[i];
          editor();
          panel();
        }),
    );
    $("diFiles")
      .querySelector("[aria-pressed=true]")
      .scrollIntoView({ block: "nearest", inline: "nearest" });
    $("diTop").value = state.top;
    gutter();
    if (line) {
      const start =
        code.value
          .split("\n")
          .slice(0, line - 1)
          .join("\n").length + (line > 1 ? 1 : 0);
      code.focus();
      code.setSelectionRange(
        start,
        start + code.value.split("\n")[line - 1].length,
      );
      code.scrollTop = Math.max(0, (line - 4) * 22);
    }
  }
  function gutter() {
    const code = $("diCode");
    $("diLines").textContent = Array.from(
      { length: Math.min(50000, code.value.split("\n").length) },
      (_, i) => i + 1,
    ).join("\n");
    $("diLines").scrollTop = code.scrollTop;
  }
  function graph() {
    const mods = Design.graph(state.files);
    if (!mods.length) return "<p>No complete module definitions found.</p>";
    const children = new Set(
      mods.flatMap((m) => m.children.map((c) => c.name)),
    );
    const index = new Map(mods.map((m) => [m.name, m]));
    const seen = new Set(),
      list = [];
    function visit(m, depth) {
      if (seen.has(m.name) || list.length >= 150) return;
      seen.add(m.name);
      list.push({ m, depth });
      for (const c of m.children) visit(index.get(c.name), depth + 1);
    }
    mods.filter((m) => !children.has(m.name)).forEach((m) => visit(m, 0));
    mods.forEach((m) => visit(m, 0));
    return (
      `<p>${mods.length} defined modules · Select a module or instance to jump to its line. This source view shows resolved, direct instantiations only.</p>` +
      list
        .map(
          ({ m, depth }) =>
            `<div class="diBranch" style="margin-left:${Math.min(depth, 4) * 13}px"><button data-file="${m.file}" data-line="${m.line}" aria-pressed="${m.file === state.active}"><b>${esc(m.name)}</b> · ${m.file}:${m.line}</button>${m.children
              .slice(0, 60)
              .map(
                (c) =>
                  `<div><svg width="24" height="26" aria-hidden="true"><path d="M4 0v9q0 5 5 5h13m-4-4 4 4-4 4" fill="none" stroke="currentColor"/></svg><button data-file="${m.file}" data-line="${c.line}">${esc(c.instance)} · ${esc(c.name)} ↗</button></div>`,
              )
              .join(
                "",
              )}${m.children.length > 60 ? "More instances omitted" : ""}</div>`,
        )
        .join("") +
      (mods.length > 150 ? "Showing first 150 modules" : "")
    );
  }
  function diagram(k) {
    const nodes = Forge.make("max 4 8-bit", Forge.shapes[k]).nodes;
    const points = [
      [10, 10],
      [31, 10],
      [53, 10],
      [74, 10],
      ...[
        [
          [21, 30],
          [37, 49],
          [55, 69],
        ],
        [
          [21, 34],
          [63, 34],
          [42, 69],
        ],
        [
          [42, 29],
          [37, 49],
          [45, 69],
        ],
      ][k],
    ];
    return (
      nodes
        .map((v, i) =>
          v.ids.map((j) => `<path d="M${points[j]} L${points[i]}"/>`).join(""),
        )
        .join("") +
      points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5"/>`).join("")
    );
  }
  function decision() {
    if (localization) {
      const l = localization;
      return `<h2>Failure at cycle ${esc(l.fail.cycle)}</h2><p>${esc(l.fail.signal)} expected ${esc(l.fail.expected)}, got ${esc(l.fail.actual)}. ${l.tried} single edits and ${l.pairCount} cross-file pairs tested. ${l.matches.length + l.joint.length} candidates passed all ${l.checks} recorded checks.</p>${l.matches.map((m) => `<button data-file="${m.file}" data-line="${m.line}">${m.file}:${m.line} · ${esc(m.op)} → ${esc(m.to)}</button>`).join("")}${l.joint.map((pair, i) => `<p>Joint candidate ${i + 1}</p>` + pair.map((m) => `<button data-file="${m.file}" data-line="${m.line}">${m.file}:${m.line} · ${esc(m.op)} → ${esc(m.to)}</button>`).join(" + ")).join("")}<p>Inspect matching lines and edit manually. A passing trial only explains the observed tests. The original files are unchanged.</p>`;
    }
    if (!result)
      return `<div class="diIntro"><svg viewBox="0 0 300 108" aria-hidden="true">${[0, 1, 2].map((k) => `<g transform="translate(${5 + k * 102} 3)"><rect width="84" height="82" rx="12" fill="${["#e4edf5", "#dbf3e7", "#eeeaff"][k]}"/><g stroke="#345367" stroke-width="1.6" fill="white">${diagram(k)}</g><text x="42" y="99" text-anchor="middle" fill="#455873" font-size="12">${Forge.shapes[k]}</text></g>`).join("")}</svg><h2>Compare three architectures</h2><p>Build to check equivalence, measure generic logic and select tests against injected faults. Build replaces the editor files on success.</p></div>`;
    const { best, brief, rows, suite } = result;
    return `<div class="kicker">${esc(brief.spec)} · ${Design.goals[brief.goal]}${brief.cap ? " · ≤ " + brief.cap + " cells" : ""}</div><h2>${best ? best.shape + (result.review.basis.startsWith("Manual") ? " · calibration" : " selected") : "No qualifying design"}</h2><table><thead><tr><th>Layout</th><th>Cells</th><th>Levels</th><th>Flips</th></tr></thead><tbody>${rows.map((r) => `<tr class="${r.shape === best?.shape ? "diWin" : ""}"><td>${r.shape}</td>${r.proved ? `<td>${r.cells}</td><td>${r.levels}</td><td>${r.activity.toFixed(2)}</td>` : '<td colspan="3">Unproved</td>'}</tr>`).join("")}</tbody></table><p>${esc(result.review.basis)} · ${esc(result.review.profile || "default")}. ${result.review.excluded.length ? "Physical mismatches on " + esc(result.review.excluded.join(", ")) + ". Excluded from automatic selection." : ""} ${rows
      .filter((r) => r.measurement?.energy)
      .map((r) => r.shape + " " + r.measurement.energy + " nJ/op")
      .join(
        " · ",
      )}</p><p>${rows.filter((r) => r.proved).length}/3 passed SAT equivalence. Flips are average internal bit changes over a 64-vector trace. Levels and flips estimate depth and switching, not timing or watts.</p>${best ? `<button data-tab="1">Review ${suite.tests.length} tests · ${suite.detected}/${suite.total} faults detected →</button>` : "<p>Try relaxing the cell budget. Editor files are unchanged.</p>"}`;
  }
  function tests() {
    const { suite: s, model } = result;
    return `<h2>${s.detected} of ${s.total} faults detected</h2><p>${s.pool} inputs simulated against single operator substitutions. A surviving fault may need more tests.</p>${[
      ["Zero input", s.initial],
      ["Model pick", s.seed],
      ["Refined", s.detected],
    ]
      .map(
        ([a, n]) =>
          `<div class="diBar">${a}<progress max="${s.total}" value="${n}"></progress>${n}</div>`,
      )
      .join(
        "",
      )}<p>Selected vectors · expand for newly exposed faults</p>${s.tests.map((v, i) => `<details><summary>#${i} · 0x${BigInt("0b" + v.x).toString(16)} → ${v.y} &nbsp; +${v.added.length}</summary><p>${esc(v.added.join(", "))}</p></details>`).join("")}<p>Escaped · ${esc(s.remaining.join(", ") || "None in this set")}</p><button data-file="tb.sv" data-line="1">Inspect testbench ↗</button><details><summary>${esc(model.name)} · benchmark</summary><p>Local linear scorer trained on ${model.train} synthetic observations. First test detected ${model.validation.learned}/${model.validation.total} substitutions across 126 held-out six-input layouts. Random expectation ≈ ${Math.round(model.validation.random)}. No field data.</p></details>`;
  }
  function hardware() {
    const report = board
      ? `<div class="diReport"><strong>${esc(board.mode)} · ${board.matched}/${board.total} matched</strong>
    ${
      board.diff?.length
        ? `<p>${board.initial} matching faults → ${board.suspects.length} after ${board.extra.length} extra ${board.extra.length === 1 ? "probe" : "probes"}</p>
    ${board.extra.map((t) => `<p>Sent 0x${BigInt("0b" + t.x).toString(16)} · ${t.remaining} left</p>`).join("")}
    ${board.suspects.map((id) => `<button data-file="candidate.v" data-line="${result.files["candidate.v"].split("\n").findIndex((line) => line.includes("u_" + id.split("→")[0] + "(")) + 1}">${esc(id)} ↗</button>`).join("") || "No matching substitution"}
    <details><summary>See mismatched outputs</summary>${board.diff.map((d) => `<p>#${d.index} expected ${d.expected}, got ${d.actual}</p>`).join("")}</details>`
        : `<p>${board.checks} transactions</p>`
    }</div>`
      : "";
    return `<h2>Replay ${Probe.vectors(result).length} vectors</h2>
    <p>Build ID · 0x${Probe.identity(result).toString(16)} · Includes zero and all ones.</p>
    <button id="diUart">Simulate UART</button> <button id="diPort" ${navigator.serial ? "" : "disabled"}>Connect USB</button>
    <p>Use only a matching, programmed board. After an ID check, up to four additional inputs can separate possible faults.</p>
    <label><select id="diFault" aria-label="Simulated operator fault">${result.diagnosis.ids.map((id) => `<option ${board?.mode === "Simulated fault " + id ? "selected" : ""}>${esc(id)}</option>`).join("")}</select></label> <button id="diInject">Try simulated fault</button>
    ${report}
    ${board?.mode === "Physical board" ? `<p>Profile · ${esc(result.review.profile)}. Enter independently measured energy for this build under the same workload, or leave blank to save match counts only.</p><input type="number" min="0" step="any" placeholder="nJ per operation" id="diEnergy"><button id="diRecord">Save physical result</button>` : ""}
    <details><summary>Board setup &amp; diagnosis</summary><p>${navigator.serial ? "Select your paired USB serial device." : "Web Serial unavailable. Use a supported browser over HTTPS."} Export the kit and program board_top with your pin constraints, 12 MHz clock and UART at 115200 8N1. Simulated faults use saved Icarus outputs. Matches only suggest possible single substitutions.</p></details>`;
  }
  function panel() {
    Array.from($("diTabs").children).forEach((b, i) =>
      b.setAttribute("aria-pressed", i === tab),
    );
    const el = $("diPanel");
    try {
      el.innerHTML =
        tab === 2
          ? graph()
          : tab === 0
            ? decision()
            : result?.best
              ? tab === 1
                ? tests()
                : hardware()
              : "<p>Build a qualifying design to generate a testbench and a matching board kit.</p>";
    } catch (e) {
      el.textContent = e.message;
    }
    el.querySelectorAll("[data-file]").forEach(
      (b) =>
        (b.onclick = () => {
          state.active = b.dataset.file;
          editor(+b.dataset.line);
          panel();
        }),
    );
    el.querySelectorAll("[data-tab]").forEach(
      (b) =>
        (b.onclick = () => {
          tab = +b.dataset.tab;
          panel();
        }),
    );
    if ($("diRecord"))
      $("diRecord").onclick = () => {
        try {
          if (!Knowledge.current().enabled)
            throw Error("Enable memory in Sequential RTL → Memory first.");
          const entry = Knowledge.capture(
            result,
            board,
            result.review.profile,
            $("diEnergy").value,
          );
          Knowledge.change(localStorage, "board", entry);
          status(
            "Saved for " +
              entry.profile +
              " · rebuild in Automatic mode to use",
          );
        } catch (e) {
          status(e.message);
        }
      };
    if ($("diUart")) {
      $("diUart").onclick = () => run({ probe: result });
      $("diPort").onclick = connect;
      $("diInject").onclick = async () => {
        const id = epoch;
        const trial = await Probe.inject(result, $("diFault").value);
        if (id !== epoch) return;
        board = trial;
        $("diReply").textContent = "";
        status("Simulated fault replay · no device used");
        panel();
      };
    }
    busy();
  }
  function busy() {
    const running = !!(worker || controller);
    $("diCancel").hidden = !running;
    document
      .querySelectorAll(
        "#di button:not(#diCancel),#di input,#di textarea,#di select",
      )
      .forEach(
        (b) =>
          (b.disabled = running || (b.id === "diPort" && !navigator.serial)),
      );
    $("diStatus").classList.toggle("running", running);
  }
  function finish(msg) {
    stop();
    busy();
    status(msg);
  }
  async function connect() {
    controller = new AbortController();
    const id = epoch;
    board = null;
    $("diReply").textContent = "";
    panel();
    status("Waiting for board…");
    try {
      const b = await Probe.serial(result, navigator.serial, controller.signal);
      if (id !== epoch) return;
      board = b;
      finish("Physical replay finished");
      panel();
    } catch (e) {
      if (id === epoch) finish(e.message);
    }
  }
  function run(data) {
    if (data.text !== undefined) {
      try {
        profile = $("diProfile").value.trim();
        if (!/^[\w.-]{1,32}$/.test(profile))
          throw Error(
            "Use a board profile of 1–32 letters, numbers, dots, underscores or hyphens.",
          );
        calibrate = $("diCal").value;
        data.feedback = {
          profile,
          calibrate,
          boards: Knowledge.current().boards,
        };
        Design.parse(data.text);
      } catch (e) {
        return status(e.message);
      }
      if (
        state.dirty &&
        !confirm(
          "Replace working files with the winning design? Export a copy first if needed.",
        )
      )
        return;
    }
    stop();
    const id = epoch;
    if (data.probe) board = null;
    if (data.sim) {
      sim = null;
      log();
    }
    $("diReply").textContent = "";
    worker = new Worker("design-worker.js");
    panel();
    status("Starting local tools…");
    timeout = setTimeout(
      () => finish("Time limit reached. Try a smaller design."),
      120000,
    );
    worker.onerror = (e) => {
      if (epoch === id) finish(e.message || "Could not start local tools.");
    };
    worker.onmessage = ({ data: d }) => {
      if (epoch !== id) return;
      if (d.message) return status(d.message);
      if (d.error) return finish(d.error);
      if (d.localization) {
        localization = d.localization;
        tab = 0;
        finish("Trial edits complete · original files unchanged");
        panel();
        return;
      }
      if (d.result) {
        clear();
        result = d.result;
        tab = 0;
        if (result.best) {
          state = {
            text: state.text,
            files: { ...result.files },
            active: "candidate.v",
            top: "tb",
            dirty: false,
          };
          editor();
        }
        log();
        finish(
          result.best
            ? "Verified · " + result.best.shape + " · testbench passed"
            : "No qualifying design",
        );
      } else if (d.sim) {
        sim = d.sim;
        log();
        finish(sim.status + " · " + sim.checks + " checks");
      } else {
        board = d.board;
        finish("UART simulation finished");
      }
      panel();
    };
    worker.postMessage(data);
  }
  function log() {
    $("diLog").hidden = !sim;
    $("diLog").textContent = sim
      ? sim.status + " · " + sim.checks + " checks\n" + sim.log
      : "";
  }
  function ask(q) {
    if (!q.trim()) return;
    const r = result,
      b = r?.best;
    let answer;
    if (localization && /why|error|fail|fault/i.test(q)) {
      tab = 0;
      answer =
        localization.matches.length +
        localization.joint.length +
        " possible edits passed the original check sequence. Add independent tests before accepting a change.";
    } else if (/module|depend|file|graph/i.test(q)) {
      tab = 2;
      answer =
        "Select a module to open its definition. Select an instance to see where it is wired.";
    } else if (/simulat|compile|error/i.test(q) && sim)
      answer =
        sim.status + " · " + sim.checks + " checks. " + sim.log.slice(-320);
    else if (!b)
      answer =
        "Build a supported design to compare layouts or ask about faults. Use sum, min, max, XOR, AND or OR with 3–6 unsigned inputs, each 2–8 bits. For existing RTL, import files and open Graph.";
    else if (/board|usb|fpga/i.test(q)) {
      tab = 3;
      answer = board
        ? board.mode +
          " matched " +
          board.matched +
          "/" +
          board.total +
          ". " +
          (board.diff?.length
            ? board.suspects.length
              ? "Consistent substitutions include " +
                board.suspects.join(", ") +
                ". Select a match to inspect the instance."
              : "No single substitution explains these outputs."
            : "")
        : "Simulate UART first. Export the bridge, program the matching board and connect via USB serial.";
    } else if (/test|fault|escape|coverage/i.test(q)) {
      tab = 1;
      answer =
        r.suite.tests.length +
        " tests expose " +
        r.suite.detected +
        " single-operator faults. " +
        (r.suite.remaining.length
          ? "Uncaught substitutions include " + r.suite.remaining.join(", ")
          : "All injected substitutions were caught. Other failure modes remain possible.");
    } else if (
      /area|power|switch|speed|fast|delay|why|design|layout|cell|balance/i.test(
        q,
      )
    ) {
      const goal = /area|cell/i.test(q)
        ? "cells"
        : /power|switch/i.test(q)
          ? "activity"
          : /speed|fast|delay/i.test(q)
            ? "levels"
            : /balance/i.test(q)
              ? "balanced"
              : r.brief.goal;
      const p = Design.pick(r.rows, { ...r.brief, goal });
      if (!p) {
        $("diReply").textContent =
          "No automatically eligible layout. Review physical failures and cell limits.";
        return;
      }
      tab = 0;
      answer =
        Design.goals[goal] +
        " favors " +
        p.shape +
        " with " +
        p.cells +
        " cells, " +
        p.levels +
        " levels and " +
        p.activity.toFixed(2) +
        " flips per transition. " +
        (goal === "balanced"
          ? "Equal weight goes to each normalized metric. "
          : "") +
        (p.shape !== b.shape
          ? "Change the brief and rebuild to switch from " + b.shape + "."
          : "Ties favor fewer cells, then shallower logic and lower activity.");
    } else
      answer =
        "Ask about area, speed, switching, modules, tests, simulation or the board.";
    panel();
    $("diReply").textContent = answer;
  }
  function download() {
    const files = { ...state.files };
    if (result?.best) {
      for (const [name, src] of Object.entries(Probe.generate(result)))
        files["fpga/" + name] = src;
      files["evidence.json"] = JSON.stringify(
        { ...result, board, sim },
        null,
        2,
      );
      files["README.txt"] =
        "Run the root tb.sv with candidate.v and combine.v. For UART simulation compile only fpga/* with top tb. For synthesis use only fpga/*.v with top board_top. Assign clk (12 MHz), rx and tx per your board. Connect the matching USB serial interface at 115200 8N1. Program separately. Never mix the two testbenches.";
    }
    saveLab(
      "silicon-design.zip",
      fflate.zipSync(
        Object.fromEntries(
          Object.entries(files).map(([n, s]) => [n, fflate.strToU8(s)]),
        ),
      ),
    );
  }
  function open() {
    if (sequential) return ClockUI.open();
    $("workspace").innerHTML =
      `<div id="di"><div class="between"><div><div class="kicker">SILICON AI &nbsp; / &nbsp; 3.1</div><h1>Design Intelligence</h1></div><div class="row"><button id="diClock" class="dark">Sequential RTL →</button><input hidden type="file" multiple id="diUpload" accept=".v,.sv,.vh,.svh,.hex,.mem,.dat"><button id="diImport">Import RTL</button><button id="diZip">${icon("down")} Export kit</button></div></div>
 <div class="diCard diBrief"><div class="between"><label for="diText">Hardware brief</label><div id="diSamples">${["Sensor max", "Low power", "XOR budget"].map((v, i) => `<button data-i="${i}">${v}</button>`).join("")}</div></div>
 <form id="diForm"><textarea id="diText" required maxlength="350" rows="1"></textarea><button class="dark">Build & verify →</button></form><div id="diSpec"></div><details><summary>FPGA calibration &amp; feedback</summary><div class="ckControls"><label>Board profile<input id="diProfile" maxlength="32"></label><label>Build mode<select id="diCal"><option value="">Automatic</option>${Forge.shapes.map((s) => `<option>${s}</option>`).join("")}</select></label></div><p>Enable memory under Sequential RTL. Build each layout manually, program the exported kit, then run Board → Connect USB and save the result. Automatic builds exclude failed replays for this profile. Low switching uses measured nJ/op only if every eligible layout has a reading. Use a separate profile for each board and workload.</p></details></div>
 <div class="diGrid"><div class="diEditor"><div id="diFiles"></div><div class="diSource"><div id="diLines" aria-hidden="true"></div><textarea id="diCode" wrap="off" spellcheck="false" aria-label="RTL source"></textarea></div><div class="diFoot"><label>Top <input id="diTop" size="8"></label><button id="diSim">▷ Simulate</button><button id="diFind" title="Test up to 24 single edits and 36 cross-file pairs against the current testbench">Locate fault</button><button id="diWave">My RTL ↗</button></div><pre id="diLog"></pre></div>
 <div class="diCard"><div id="diTabs">${tabs.map((v) => "<button>" + v + "</button>").join("")}</div><div id="diPanel"></div></div></div>
 <div class="diState"><span id="diStatus" role="status"></span><button hidden id="diCancel">Cancel</button></div>
 <div class="diCard diHelp"><div class="between"><strong>${icon("engine")} Engineering assistant</strong><div id="diHints"><button>Why this layout?</button><button>Lower power?</button><button>Escaped faults?</button></div></div><div id="diReply" aria-live="polite"></div><form id="diAsk"><input aria-label="Engineering question" id="diQ" placeholder="Ask about area, tests, modules or board results…" maxlength="300"><button>Ask</button></form></div></div>`;
    $("diClock").onclick = () => {
      stop();
      sequential = true;
      open();
    };
    $("diProfile").value = profile;
    $("diCal").value = calibrate;
    $("diFind").onclick = () =>
      run({ localize: { files: state.files, top: state.top.trim() } });
    $("diText").value = state.text;
    $("diText").onkeydown = (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        $("diForm").requestSubmit();
      }
    };
    $("diText").oninput = (e) => {
      $("diReply").textContent = "";
      if (result) {
        clear();
        log();
        panel();
      }
      state.text = e.target.value;
      preview();
      status("Brief edited · rebuild to update files and results");
    };
    $("diSamples").onclick = (e) => {
      if (e.target.tagName === "BUTTON") {
        $("diText").value = Design.examples[e.target.dataset.i];
        $("diText").oninput({ target: $("diText") });
      }
    };
    $("diForm").onsubmit = (e) => {
      e.preventDefault();
      run({ text: state.text });
    };
    $("diTabs")
      .querySelectorAll("button")
      .forEach(
        (b, i) =>
          (b.onclick = () => {
            tab = i;
            panel();
          }),
      );
    $("diCode").onscroll = (e) => ($("diLines").scrollTop = e.target.scrollTop);
    $("diCode").oninput = (e) => {
      state.files[state.active] = e.target.value;
      state.dirty = true;
      clear();
      gutter();
      log();
      $("diReply").textContent = "";
      status("Edited source · verification cleared");
      panel();
    };
    $("diTop").oninput = (e) => {
      state.top = e.target.value;
      localization = null;
      panel();
      sim = null;
      log();
    };
    $("diSim").onclick = () =>
      run({ sim: { files: state.files, top: state.top.trim() } });
    $("diWave").onclick = () => {
      try {
        RTL.validate(state.files);
        view = "rtl";
        draw();
        openRTL({ ...state.files });
      } catch (e) {
        status(e.message);
      }
    };
    $("diCancel").onclick = () => finish("Cancelled");
    $("diAsk").onsubmit = (e) => {
      e.preventDefault();
      ask($("diQ").value);
    };
    $("diHints").onclick = (e) => {
      if (e.target.tagName === "BUTTON") ask(e.target.textContent);
    };
    $("diZip").onclick = download;
    $("diImport").onclick = () => $("diUpload").click();
    $("diUpload").onchange = async (e) => {
      const inputs = [...e.target.files];
      e.target.value = "";
      if (
        !inputs.length ||
        (state.dirty && !confirm("Replace the working files with this import?"))
      )
        return;
      const id = epoch;
      try {
        if (
          inputs.length > 32 ||
          inputs.reduce((n, f) => n + f.size, 0) > 1048576
        )
          throw Error("Limit of 32 files and 1 MiB.");
        const files = Object.fromEntries(
          await Promise.all(inputs.map(async (f) => [f.name, await f.text()])),
        );
        if (id !== epoch) return;
        if (Object.keys(files).length !== inputs.length)
          throw Error("Duplicate file name.");
        RTL.validate(files);
        const mod = RTL.modules(files)[0];
        state = {
          text: state.text,
          files,
          active: mod?.file || inputs[0].name,
          top: mod?.name || "",
          dirty: true,
        };
        clear();
        tab = 2;
        open();
      } catch (e) {
        if (id === epoch) status(e.message);
      }
    };
    preview();
    editor();
    log();
    panel();
    status(
      result?.best
        ? "Verified · " + result.best.shape
        : state.dirty
          ? "Working files · run simulation"
          : "Starter files · build to verify",
    );
  }
  return {
    open,
    stop,
    restore,
    learn: () => {
      sequential = true;
    },
    architecture: () => {
      sequential = false;
      open();
    },
    snapshot: () => ({
      ...state,
      files: { ...state.files },
      sequential,
      clocked: ClockUI.snapshot(),
    }),
  };
})();

const Bench = (() => {
  const S = Sequence;
  let key = "FIFO",
    op = "-",
    n = 12,
    learning = false,
    counts = {},
    worker,
    timer,
    result,
    at = 0,
    signal = "got",
    previous;
  const snapshot = () => ({
    key,
    op,
    n,
    learning,
    counts: learning ? counts : {},
  });
  function restore(p) {
    if (
      !p ||
      !Object.hasOwn(S.specs, p.key) ||
      !S.specs[p.key][2].includes(p.op)
    )
      return;
    key = p.key;
    op = p.op;
    n = [8, 12, 24].includes(p.n) ? p.n : 12;
    learning = p.learning === true;
    counts = learning ? p.counts || {} : {};
    result = previous = null;
  }
  function stop() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }
  function choose(k) {
    key = k;
    op = S.specs[k][2][0];
    result = previous = null;
  }
  function open() {
    $("workspace").innerHTML = `<div id="bench26">
 <div class="between"><div><div class="kicker">SEQUENTIAL LOGIC</div><h1>Verification bench</h1></div><div class="row"><button id="benchCompare">Compare RTL</button><button id="benchDownload">${icon("down")} Verilog</button><button id="benchRTL">Open in My RTL →</button></div></div>
 <section class="card benchControls"><div class="row">
 <label>Component<select id="seqKey">${Object.entries(S.specs)
   .map(([k, [label]]) => `<option value="${k}">${label}</option>`)
   .join("")}</select></label>
 <label>Operator<select id="seqOp"></select></label>
 <label>Bound<select id="seqN">${[8, 12, 24].map((v) => `<option value="${v}">${v} steps</option>`).join("")}</select></label>
 <div class="grow"></div><button id="seqFault">Inject fault</button><button class="dark" id="seqRun">${icon("play")} Check equivalence</button></div>
 <p id="seqHelp"></p></section>
 <div class="between" id="seqBanner"><div><strong role="status" id="seqStatus"></strong><p id="seqNote"></p></div><button id="seqFix" class="action" hidden>Find repair</button><button id="seqStop" hidden>Stop</button></div>
 <section class="card" id="seqView" hidden>
 <div class="between benchBar"><h2>Compare paths · hex</h2><div class="row"><button id="seqBack" aria-label="Previous step">←</button><b id="seqIndex"></b><button id="seqNext" aria-label="Next step">→</button><button id="seqFail">First mismatch</button></div></div>
 <div class="seqScroll"><div id="seqCircuit"></div></div>
 <div class="seqScope"><div class="between"><h2>Waveforms</h2><span id="seqLegend"></span></div><div class="seqScroll" id="seqPlot"></div><input id="seqCursor" aria-label="Trace step" type="range" min="1"></div>
 <div class="between benchBar"><p id="seqRead"></p><button id="seqEvidence">Export evidence</button></div></section>
 <div class="benchFoot"><details class="card pad"><summary>Generated Verilog</summary><pre id="seqSource"></pre></details>
 <details class="card pad"><summary>Proof scope &amp; project learning</summary><p>Yosys SAT compares binary outputs with the original template at steps 2 through N. Zero initial state, reset at step 1 only. Inputs are unrestricted after reset. The trace shows values before each rising edge. Matching the template does not establish protocol compliance or correctness beyond the bound.</p>
 <label><input type="checkbox" id="seqLearn"> Learn repair order for this project</label><p id="seqMemory"></p></details></div>
 </div>`;
    $("benchCompare").onclick=()=>{view="compare";draw()};
    $("seqKey").value = key;
    $("seqN").value = n;
    $("seqKey").onchange = (e) => {
      choose(e.target.value);
      open();
    };
    $("seqN").onchange = (e) => {
      n = +e.target.value;
      result = previous = null;
      run();
    };
    $("seqOp").onchange = (e) => {
      op = e.target.value;
      result = previous = null;
      run();
    };
    $("seqFault").onclick = () => {
      op = S.specs[key][2][1];
      result = previous = null;
      run();
    };
    $("seqFix").onclick = () => run(true);
    $("seqRun").onclick = () => run();
    $("seqStop").onclick = () =>
      finish("Stopped. Check again to generate a trace.");
    $("seqLearn").checked = learning;
    $("seqLearn").onchange = (e) => {
      learning = e.target.checked;
      if (!learning) counts = {};
      memory();
    };
    $("benchDownload").onclick = () =>
      saveLab("candidate.v", S.source(key, op));
    $("benchRTL").onclick = () => {
      const files = S.files(result);
      view = "rtl";
      draw();
      openRTL(files);
    };
    $("seqEvidence").onclick = () =>
      saveLab(
        "verification.json",
        JSON.stringify(
          {
            scope:
              "Yosys SAT, two-state, zero init, reset at 1 only, compare steps 2..N",
            reference: S.source(key, S.specs[key][2][0], "gold"),
            candidate: S.source(key, op),
            result,
            previous,
          },
          null,
          2,
        ),
      );
    $("seqCursor").oninput = (e) => jump(+e.target.value - 1);
    $("seqBack").onclick = () => jump(at - 1);
    $("seqNext").onclick = () => jump(at + 1);
    $("seqFail").onclick = () => jump(result.fail);
    $("seqPlot").onclick = (e) => {
      const svg = e.target.closest("svg");
      if (!svg) return;
      const b = svg.getBoundingClientRect(),
        x = ((e.clientX - b.left) / b.width) * svg.viewBox.baseVal.width,
        y = ((e.clientY - b.top) / b.height) * svg.viewBox.baseVal.height;
      signal = S.ports[Math.floor((y - 24) / 33)] || signal;
      jump(x < 112 ? at : Math.floor((x - 112) / 54));
    };
    if (result) {
      sync();
      show();
    } else run();
  }
  function memory() {
    $("seqMemory").textContent = learning
      ? `${Object.values(counts[key] || {}).reduce((a, b) => a + b, 0)} successful repairs for ${key}. Save project to retain these counts here. Turn off and save to delete them.`
      : "Off. Save project stores the design settings only. Learning uses successful edit counts on this browser.";
  }
  function sync() {
    const [, desc, ops] = S.specs[key];
    $("seqOp").replaceChildren(
      ...ops.map((v, i) => new Option(v + (i ? "  edit" : "  reference"), v)),
    );
    $("seqOp").value = op;
    $("seqN").value = n;
    $("seqHelp").textContent = desc;
    $("seqSource").textContent = S.source(key, op);
    $("seqFault").disabled = op !== ops[0];
    memory();
  }
  function finish(msg) {
    stop();
    $("seqStop").hidden = true;
    document.querySelector(".benchControls").inert = false;
    $("seqStatus").textContent = msg;
  }
  function run(repair = false) {
    stop();
    sync();
    $("seqView").hidden = true;
    $("seqFix").hidden = true;
    $("benchRTL").disabled = true;
    $("seqBanner").className = "between";
    $("seqNote").textContent = repair
      ? "Searching single operator edits at 24 steps."
      : "Solver runs locally. Your files stay in this browser.";
    $("seqStatus").textContent = "Checking " + key + "…";
    document.querySelector(".benchControls").inert = true;
    $("seqStop").hidden = false;
    try {
      const w = (worker = new Worker("./sequence-worker.js"));
      timer = setTimeout(
        () => finish("Time limit reached. Try a shorter bound."),
        90000,
      );
      w.onerror = () => {
        if (w === worker) finish("Solver unavailable. Reload and retry.");
      };
      w.onmessage = ({ data: d }) => {
        if (w !== worker) return;
        if (d.message) {
          $("seqStatus").textContent = d.message;
          return;
        }
        if (d.error) return finish(d.error);
        previous = repair ? result : null;
        result = d.result;
        op = result.op;
        n = result.n;
        if (learning && repair) {
          const c = (counts[key] ??= {});
          c[op] = (c[op] || 0) + 1;
        }
        at = result.fail >= 0 ? result.fail : Math.min(2, n - 1);
        sync();
        show();
      };
      w.postMessage({
        key,
        op,
        n,
        repair,
        counts: learning ? counts[key] : {},
      });
    } catch (e) {
      finish(e.message);
    }
  }
  function show() {
    const { proved, fail, tried } = result;
    finish(
      proved
        ? (tried ? "Repair verified" : "Outputs match") + " through step " + n
        : "First mismatch in this trace at step " + (fail + 1),
    );
    $("seqBanner").className = "between " + (proved ? "seqGood" : "seqBad");
    $("seqNote").textContent =
      (tried
        ? `${previous.op} → ${op}  ·  ${tried.length} edits checked. `
        : "") +
      `Bounded SAT · reset at step 1 · compare steps 2–${n} · ${proved ? "example stimulus" : "counterexample"}`;
    $("seqFix").hidden = proved;
    $("seqFail").hidden = proved;
    $("seqView").hidden = false;
    $("benchRTL").disabled = false;
    $("seqCursor").max = n;
    jump(at);
  }
  const hex = (v) => v.toString(16).toUpperCase();
  function jump(i) {
    at = Math.max(0, Math.min(n - 1, i));
    const r = result.rows[at];
    $("seqIndex").textContent = `Step ${at + 1} / ${n}`;
    $("seqCursor").value = at + 1;
    $("seqBack").disabled = !at;
    $("seqNext").disabled = at === n - 1;
    $("seqRead").textContent =
      `${signal} = ${r[signal]} · output XOR = 0x${hex((r.expected ^ r.got) >>> 0)}`;
    $("seqLegend").textContent = "HEX   /   STEP " + (at + 1);
    const block = (s, t, x, y, w) =>
      `<button data-wire="${s}" class="${signal === s ? "lit" : ""}" style="left:${x}%;top:${y}px;width:${w}%"><span>${t}</span><b>${hex(r[s])}</b></button>`;
    $("seqCircuit").innerHTML =
      `<svg viewBox="0 0 100 154" preserveAspectRatio="none" aria-hidden="true"><path d="M22 76H30V39H39M30 76V115H39M61 39H70V68H78M61 115H70V86H78" stroke="#8193a9" stroke-width="2" vector-effect="non-scaling-stroke" fill="none"/></svg>${block("data", "Input · data", 3, 48, 19)}${block("expected", "Reference", 39, 11, 22)}${block("got", key + " · " + esc(op), 39, 87, 22)}${block("mismatch", r.mismatch ? "Mismatch" : "Mismatch flag", 78, 48, 19)}`;
    for (const b of $("seqCircuit").querySelectorAll("button"))
      b.onclick = () => {
        signal = b.dataset.wire;
        jump(at);
        $("seqCircuit")
          .querySelector('[data-wire="' + signal + '"]')
          .focus({ preventScroll: true });
      };
    const w = 112 + n * 54;
    let plot = `<svg role="img" aria-label="Signal values in hexadecimal" viewBox="0 0 ${w} 260"><rect x="${112 + 54 * at}" width="54" height="258" fill="#c1fa7c" opacity=".11"/>`;
    result.rows.forEach((v, j) => {
      let x = 112 + j * 54;
      plot += `<path d="M${x} 0v260" stroke="#314155"/><text x="${x + 27}" y="15" text-anchor="middle" fill="${v.mismatch ? "#ffa38a" : "#9db4c9"}">${j + 1}</text>`;
    });
    S.ports.forEach((s, k) => {
      const y = 24 + 33 * k,
        c =
          s === "mismatch"
            ? "#ff9a80"
            : s === "expected"
              ? "#ae9bff"
              : s === "got"
                ? "#bcf979"
                : "#6ddaca";
      plot += `<text x="8" y="${y + 20}" fill="${signal === s ? "white" : "#b6c6dc"}">${s}</text>`;
      let d = "";
      result.rows.forEach((row, j) => {
        const x = 112 + 54 * j;
        if (["data", "expected", "got"].includes(s)) {
          d += `M${x} ${y + 16}l3 -11h48l3 11 -3 11h-48z`;
          plot += `<text x="${x + 27}" y="${y + 20}" fill="${c}" font-size="9" text-anchor="middle">${hex(row[s])}</text>`;
        } else d += (j ? "V" : "M112 ") + (y + (row[s] ? 6 : 26)) + "h54";
      });
      plot += `<path d="${d}" fill="none" stroke="${c}" stroke-width="${signal === s ? 2.4 : 1.4}"/>`;
    });
    const area = $("seqPlot");
    area.innerHTML = plot + "</svg>";
    area.firstChild.style.minWidth = w + "px";
    const scale = area.firstChild.getBoundingClientRect().width / w,
      x = (112 + at * 54) * scale;
    if (
      x < area.scrollLeft ||
      x + 54 * scale > area.scrollLeft + area.clientWidth
    )
      area.scrollLeft = x - area.clientWidth / 2;
  }
  return { open, stop, snapshot, restore, choose };
})();

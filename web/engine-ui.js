const Engineer = (() => {
  let worker,
    timeout,
    model,
    session,
    active = "design",
    spec = "sum 4 8-bit inputs",
    goal = "balanced",
    family = "FIFO",
    seed = 3780,
    label = 0,
    request = 0;
  const percent = (v, n) => ((100 * v) / n).toFixed(2) + "%";
  const json = (n, obj) => saveLab(n + ".json", JSON.stringify(obj, null, 2));
  const options = (list, v) =>
    list
      .map(
        (x) =>
          "<option " + (x === v ? "selected" : "") + ">" + esc(x) + "</option>",
      )
      .join("");
  function stop() {
    request++;
    worker?.terminate();
    worker = null;
    clearTimeout(timeout);
  }
  function status(msg) {
    if ($("engStatus")) $("engStatus").textContent = msg;
  }
  function job(data, done) {
    stop();
    const w = (worker = new Worker("./engine-worker.js"));
    const finish = (msg) => {
      if (worker !== w) return;
      stop();
      status(msg);
      $("engStop").hidden = true;
      $("engBody").inert = false;
    };
    $("engBody").inert = true;
    $("engStop").hidden = false;
    $("engStop").onclick = () => finish("Stopped. Previous results retained.");
    timeout = setTimeout(
      () => finish("Time limit reached. Try fewer inputs."),
      180000,
    );
    status(
      data.train
        ? "Loading and checking six trace archives…"
        : "Loading the local solver…",
    );
    w.onerror = (e) => finish(e.message || "Worker failed");
    w.onmessage = ({ data: d }) => {
      if (w !== worker) return;
      if (d.message) return status(d.message);
      if (d.error) return finish(d.error);
      finish("");
      done(d);
    };
    w.postMessage(data);
  }
  function open() {
    stop();
    $("workspace").innerHTML =
      `<div id="eng"><div class="between"><div><h1>Engineering assistant</h1><p>Local tools · no API keys</p></div><div class="row">${[
        ["design", "Design & prove"],
        ["model", "Fault model"],
        ["studio", "Studio review"],
      ]
        .map(
          ([id, title]) =>
            '<button data-panel="' +
            id +
            '" class="' +
            (id === active ? "dark" : "") +
            '">' +
            title +
            "</button>",
        )
        .join(
          "",
        )}</div></div><div class="row"><span id="engStatus" role="status"></span><button hidden id="engStop">Stop</button></div><div id="engBody"></div></div>`;
    $("eng")
      .querySelectorAll("[data-panel]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            active = b.dataset.panel;
            open();
          }),
      );
    if (active === "model") return lab();
    if (active === "studio") return review();
    design();
  }
  function design() {
    $("engBody").innerHTML =
      `<section class="card pad"><h2>What should the circuit compute?</h2>
<form id="engForm" class="row"><input id="engSpec" aria-label="Specification" maxlength="90" value="${esc(spec)}"><select id="engGoal" aria-label="Optimize for">${["Balanced", "Low switching", "Short path", "Small area"].map((v, i) => '<option value="' + ["balanced", "activity", "levels", "cells"][i] + '">' + v + "</option>").join("")}</select><button class="action">Generate and optimize</button></form>
<p>Use sum, xor, and, or, max or min with 3–6 unsigned inputs of 2–8 bits. Sums wrap to the selected width.</p></section><div id="engResults"></div>`;
    $("engGoal").value = goal;
    $("engForm").onsubmit = (e) => {
      e.preventDefault();
      spec = $("engSpec").value.trim();
      goal = $("engGoal").value;
      try {
        Forge.parse(spec);
      } catch (e) {
        status(e.message);
        return;
      }
      job({ spec }, ({ rows }) => {
        const winner = Forge.rank(rows, goal)[0];
        session = { spec, rows, goal, shape: winner?.shape || rows[0].shape };
        render();
      });
    };
    if (session) render();
    else
      $("engResults").innerHTML =
        '<section class="card pad"><h2>Three implementations, one specification</h2><p>Generate a serial chain, balanced tree and outside-in reduction. Yosys checks each implementation against a separate reference for every binary input. Explore the winner or introduce an operator error to find a failing input.</p></section>';
  }
  function render() {
    const s = session,
      ranked = Forge.rank(s.rows, s.goal),
      winner = ranked[0];
    $("engResults").innerHTML =
      `<section class="card pad"><div class="between"><h2>${winner ? winner.shape + " selected" : "No verified winner"}</h2><span>${esc(s.spec)} · ${esc(s.goal)}</span></div>
<div class="engScroll"><table><thead><tr><th>Architecture</th><th>SAT result</th><th>Transitions / step</th><th>Logic levels</th><th>Generic cells</th></tr></thead><tbody>${s.rows.map((r, i) => `<tr><td><button data-arch="${i}" class="${r.shape === s.shape ? "dark" : ""}">${r.shape}</button></td><td>${r.proved ? "Proved" : r.unknown ? "Inconclusive" : "Counterexample"}</td><td>${r.activity?.toFixed(2) ?? "—"}</td><td>${r.levels ?? "—"}</td><td>${r.cells ?? "—"}</td></tr>`).join("")}</tbody></table></div>
<p>Only proved candidates with complete metrics qualify. Balanced uses an equal-weight average of metrics divided by their respective maxima. Switching is modeled over 64 vectors. Depth and cell count come from generic synthesis. These are proxies for power, delay and area.</p></section><section class="card pad"><div id="engDiagram"></div></section>`;
    $("engResults")
      .querySelectorAll("[data-arch]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            s.shape = s.rows[+b.dataset.arch].shape;
            s.custom = null;
            render();
          }),
      );
    diagram();
  }
  function diagram() {
    const s = session,
      proof = s.custom || s.rows.find((x) => x.shape === s.shape),
      d = Forge.make(s.spec, s.shape, s.custom?.change),
      {
        nodes,
        spec: { n, bits },
      } = d;
    const { rows } = Forge.trace(d, proof.witness);
    let selected = s.custom?.change.id ?? nodes.length - 1,
      time = 0;
    $("engDiagram").innerHTML =
      `<div class="between"><h2>${s.shape} · signal explorer</h2><button id="engExport">Export evidence</button></div>
<p id="engProof"></p><div class="engScroll"><svg id="engCircuit" role="group" aria-label="Reduction circuit"></svg></div>
<div class="row"><label>Vector <input id="engTime" type="range" min="0" max="63" value="0"></label><strong id="engRead"></strong></div><div class="engScroll"><svg id="engWave" aria-label="Bit waveforms"></svg></div>
<p>Select a circuit node and scrub the vector index. The traces show modeled combinational outputs without propagation delays.</p>
<div class="row"><label>Edit node <select id="engNode">${options(
        nodes.slice(n).map((x) => x.name),
        nodes[selected].name,
      )}</select></label>
<label>Operation <select id="engOp">${options(Object.keys(Forge.ops), s.custom?.change.op ?? (d.spec.op === "xor" ? "sum" : "xor"))}</select></label>
<button id="engCheck">Prove edit</button><button id="engReset">Restore original</button></div>
<details><summary>Verilog and independent reference</summary><pre></pre></details>
<div class="row"><button class="dark" id="engRTL">Open in My RTL</button><button id="engSave">Download Verilog</button></div>`;
    const w = proof.witness;
    if (s.custom)
      $("engDiagram").querySelector("h2").textContent =
        s.shape +
        " · edited " +
        nodes[selected].name +
        " → " +
        s.custom.change.op;
    $("engProof").textContent = w
      ? "Counterexample at vector 0 · inputs " +
        rows[0].values.slice(0, n).join(", ") +
        " · expected " +
        parseInt(w.expected, 2) +
        " · got " +
        parseInt(w.got, 2)
      : proof.proved
        ? "Proved equivalent for all 2^" +
          n * bits +
          " binary input combinations."
        : "Inconclusive. No equivalence claim.";
    $("engDiagram").querySelector("pre").textContent =
      d.rtl + "\n" + d.reference;
    $("engExport").onclick = () =>
      json("engineering-evidence", {
        ...s,
        rtl: d.rtl,
        reference: d.reference,
        rows64: rows,
      });
    $("engSave").onclick = () => saveLab("candidate.v", d.rtl);
    $("engRTL").onclick = () => {
      view = "rtl";
      draw();
      openRTL(Forge.files(d, w));
    };
    $("engReset").onclick = () => {
      s.custom = null;
      diagram();
    };
    $("engCheck").onclick = () => {
      const change = {
        id: n + $("engNode").selectedIndex,
        op: $("engOp").value,
      };
      job({ spec: s.spec, shape: s.shape, change }, ({ rows }) => {
        s.custom = { ...rows[0], change };
        diagram();
      });
    };
    const depth = [];
    nodes.forEach(
      (r, i) =>
        (depth[i] = r.ids.length
          ? 1 + Math.max(...r.ids.map((j) => depth[j]))
          : 0),
    );
    const width = 155 * (depth.at(-1) + 1),
      height = 56 * n;
    const pos = depth.map((v, i) => [
      12 + 155 * v,
      ((depth.slice(0, i).filter((x) => x === v).length + 0.5) * height) /
        depth.filter((x) => x === v).length,
    ]);
    function paint() {
      const vals = rows[time].values,
        r = nodes[selected],
        v = vals[selected];
      $("engRead").textContent =
        time +
        " / 63 · " +
        r.name +
        " = " +
        v +
        " · y = " +
        vals.at(-1) +
        " · expected " +
        rows[time].expected;
      const svg = $("engCircuit");
      svg.setAttribute("viewBox", "0 0 " + width + " " + height);
      svg.style.width = width + "px";
      svg.innerHTML =
        nodes
          .map((r, i) =>
            r.ids
              .map(
                (j) =>
                  `<path d="M${pos[j][0] + 106},${pos[j][1]} C${pos[j][0] + 132},${pos[j][1]} ${pos[i][0] - 24},${pos[i][1]} ${pos[i][0]},${pos[i][1]}" stroke="${i === selected || j === selected ? "#c1fa75" : "#73758e"}" stroke-width="2" fill="none"/>`,
              )
              .join(""),
          )
          .join("") +
        nodes
          .map(
            (node, i) =>
              `<g tabindex="0" role="button" aria-label="Inspect ${node.name}" transform="translate(${pos[i][0]} ${pos[i][1]})"><rect y="-18" width="106" height="36" rx="7" fill="${i === selected ? "#bbf980" : "#363951"}"/><text x="53" y="4" text-anchor="middle" fill="${i === selected ? "#171921" : "white"}">${node.name} ${node.kind || ""} · ${vals[i]}</text></g>`,
          )
          .join("");
      svg.querySelectorAll("g").forEach((g, i) => {
        g.onclick = () => {
          selected = i;
          if (i >= n) $("engNode").selectedIndex = i - n;
          paint();
        };
        g.onkeydown = (e) => {
          if (["Enter", " "].includes(e.key)) {
            e.preventDefault();
            g.onclick();
            svg.querySelectorAll("g")[i].focus();
          }
        };
      });
      const wave = $("engWave");
      wave.setAttribute("viewBox", "0 0 826 " + (bits * 24 + 12));
      wave.innerHTML =
        Array.from(
          { length: bits },
          (_, k) =>
            `<text x="8" y="${20 + 24 * k}" fill="#dddef4">${r.name}[${k}]</text><path fill="none" stroke="#bcfa80" stroke-width="1.6" d="${rows.map((row, j) => (j ? "V" : "M56 ") + (22 + 24 * k - 14 * ((row.values[selected] >> k) & 1)) + "h12").join("")}"/>`,
        ).join("") +
        `<rect x="${56 + 12 * time}" width="12" height="100%" fill="#c0a5ff" opacity=".5"/>`;
    }
    $("engTime").oninput = (e) => {
      time = +e.target.value;
      paint();
    };
    $("engWave").onclick = (e) => {
      const rect = $("engWave").getBoundingClientRect();
      time = Math.max(
        0,
        Math.min(
          63,
          Math.floor((((e.clientX - rect.left) * 826) / rect.width - 56) / 12),
        ),
      );
      $("engTime").value = time;
      paint();
    };
    paint();
  }
  async function lab() {
    const id = request;
    try {
      model ??= await fetch("./attention.json").then((r) => r.json());
      if (request !== id) return;
      const m = model.test;
      $("engBody").innerHTML =
        `<section class="card pad"><h2>Graph transformer · fault localization</h2>
<p>100,800 Icarus simulations across six blocks. Each trace records differences at four internal signals over 32 cycles. One transient fault site per case.</p>
<div class="synSummary"><div>Training<strong>${model.train}</strong></div><div>Validation<strong>${model.curve[0].n}</strong></div><div>Test accuracy<strong>${percent(m.correct, m.n)}</strong></div><div>Mismatch baseline<strong>${percent(m.baseline, m.n)}</strong></div></div>
<div class="row"><button class="dark" id="engTrain">Retrain locally</button><button id="engWeights">Export weights</button><button id="engData">Export corpus</button></div>
<details><summary>Results by family and training method</summary><div class="engScroll"><table><tr><th>Family</th><th>Correct</th><th>Baseline</th></tr>${Object.entries(
          model.byFamily,
        )
          .map(
            ([k, v]) =>
              `<tr><td>${k}</td><td>${v.correct} / ${v.n}</td><td>${v.baseline} / ${v.n}</td></tr>`,
          )
          .join("")}</table></div>
<p>After excluding duplicate family and trace pairs from earlier splits and within the test set, the model localized ${model.distinct.correct} of ${model.distinct.n} cases. The mismatch baseline localized ${model.distinct.baseline}.</p>
<p>One attention head attends to each node and its upstream neighbors. A local residual branch preserves node features. Six epochs, checkpoint selected by validation loss at epoch ${model.epoch}. Test seeds 3780–4199 use the same six instrumented designs. Results do not establish accuracy on other RTL. The baseline chooses the largest mismatch count.</p></details></section>
<section class="card pad"><h2>Inspect a held-out fault</h2><div class="row"><label>Family <select id="engFamily">${options(Attention.families, family)}</select></label><label>Seed <input type="number" id="engSeed" min="3780" max="4199" value="${seed}"></label><label>Site <select id="engSite">${options(["1", "2", "3", "4"], String(label + 1))}</select></label><button id="engPredict">Predict site</button><button id="engMiss">Find a miss</button></div><p id="engPrediction"></p><div id="engScores" class="synSummary"></div><button id="engReplay">Download replay RTL</button></section>`;
      $("engTrain").onclick = () =>
        job({ train: true }, ({ trained }) => {
          model = trained;
          lab();
          status("Local training completed. Export weights before refreshing.");
        });
      $("engWeights").onclick = () => json("attention", model);
      $("engData").onclick = async () => {
        try {
          const archive = {};
          for (const f of Attention.families) {
            const r = await fetch("./traces-" + f + ".json").then((r) =>
              r.json(),
            );
            archive[f + ".bin"] = fflate.gunzipSync(
              Uint8Array.from(atob(r.gzip), (v) => v.charCodeAt(0)),
            );
          }
          archive["README.txt"] = fflate.strToU8(
            "For each family, seed 0..4199 then site 0..3. Each 16-byte record stores four little-endian uint32 mismatch masks, cycle 0 in bit 0. Train 0..3359, validation 3360..3779, test 3780..4199. See web/circuits.js and training/corpus.cjs.",
          );
          archive["designs.json"] = fflate.strToU8(
            JSON.stringify(Circuits.designs),
          );
          saveLab("fault-traces.zip", fflate.zipSync(archive, { level: 1 }));
        } catch (e) {
          status(e.message);
        }
      };
      let seq = 0;
      const predict = async (miss = false) => {
        const ticket = ++seq;
        try {
          family = $("engFamily").value;
          seed = +$("engSeed").value;
          label = $("engSite").selectedIndex;
          if (!Number.isInteger(seed) || seed < 3780 || seed > 4199)
            throw Error("Use a test seed from 3780 to 4199.");
          const data = await fetch("./traces-" + family + ".json").then((r) =>
            r.json(),
          );
          if (id !== request || ticket !== seq) return;
          const bytes = fflate.gunzipSync(
            Uint8Array.from(atob(data.gzip), (v) => v.charCodeAt(0)),
          );
          let y;
          for (let i = 0; i < (miss ? 1680 : 1); i++) {
            const j = ((seed - 3780) * 4 + label + i) % 1680,
              s = 3780 + (j >> 2),
              k = j % 4;
            y = Attention.predict(
              model.model,
              Attention.record(bytes, family, s, k),
            );
            if (!miss || y.index !== k) {
              seed = s;
              label = k;
              break;
            }
            if (i === 1679) {
              status("No misses in this family. Try FIFO or FSM.");
              return;
            }
          }
          $("engSeed").value = seed;
          $("engSite").selectedIndex = label;
          const names = Circuits.designs[family][0];
          $("engPrediction").textContent =
            "Injected at " +
            names[label] +
            " · predicted " +
            names[y.index] +
            " · model scores";
          $("engScores").innerHTML = y.p
            .map(
              (p, i) =>
                "<div>" +
                names[i] +
                "<strong>" +
                percent(p, 1) +
                "</strong></div>",
            )
            .join("");
          const f = family,
            j = seed;
          $("engReplay").onclick = async () => {
            try {
              const { encoder } = await fetch("./graphs.json").then((r) =>
                r.json(),
              );
              const files = Circuits.files(f, encoder, j, 1, true);
              saveLab(
                f + "-" + j + ".zip",
                fflate.zipSync(
                  Object.fromEntries(
                    Object.entries(files).map(([k, v]) => [
                      k,
                      fflate.strToU8(v),
                    ]),
                  ),
                ),
              );
            } catch (e) {
              status(e.message);
            }
          };
        } catch (e) {
          status(e.message);
        }
      };
      $("engPredict").onclick = () => predict();
      $("engMiss").onclick = () => predict(true);
      for (const k of ["Family", "Seed", "Site"])
        $("eng" + k).onchange = () => {
          status("");
          predict();
        };
      await predict();
    } catch (e) {
      if (id === request) status(e.message);
    }
  }
  function review() {
    const board = PCB.design(),
      checks = Board.verify(board),
      failed = checks.filter((c) => !c[1]);
    const { model } = MLStudio.snapshot(),
      ranked = MLStudio.ranking(),
      best = ranked.find((r) => !r.gaps.length);
    const rtl = openRTL.snapshot(),
      state = openRTL.status(),
      names = RTL.modules(rtl.files);
    const cards = [
      [
        "My RTL",
        names.length + " modules · " + state,
        state === "Failed"
          ? "Inspect failing CHECK signals and compare edits."
          : "Choose a testbench as top and run verification.",
        "rtl",
      ],
      [
        "PCB Studio",
        board.chip +
          " · " +
          (checks.length - failed.length) +
          " / " +
          checks.length +
          " behavioral checks",
        failed.length
          ? "Review " + failed.map((x) => x[0]).join(", ")
          : "Check sensor readings and electrical limits before building.",
        "pcb",
      ],
      [
        "ML Studio",
        model.layers.length + " layers · " + model.params + " parameters",
        best
          ? "Best feasible estimate with current budgets: " +
            best.name +
            " · " +
            best.bits +
            " bits · " +
            best.ms.toFixed(3) +
            " ms"
          : "Review model budgets and validation samples. No feasible candidate.",
        "ml",
      ],
      [
        "FPGA lab",
        model.name || "Current ML model",
        "Use Accelerator Studio to prepare supported dense layers, then map and route on iCE40.",
        "fpga",
      ],
    ];
    $("engBody").innerHTML =
      `<section class="card pad"><h2>Review the current workspace</h2><p>Try “build a water purifier alarm after 500 L” or “sum 4 8-bit inputs”. Review uses the loaded files, board configuration and model. ML recommendations use estimated device budgets and the current board peripherals.</p><div class="row"><input id="engAsk" aria-label="Engineering request" placeholder="Verify RTL, check PCB, optimize ML or deploy FPGA"><button class="dark" id="engGuide">Suggest next step</button></div><p id="engAdvice"></p></section><div class="engCards">${cards.map(([name, value, note, k]) => `<section class="card pad"><h2>${name}</h2><strong>${esc(value)}</strong><p>${esc(note)}</p><button data-dest="${k}">Open ${name}</button></section>`).join("")}</div>`;
    $("engGuide").onclick = () => {
      const q = $("engAsk").value.toLowerCase(),
        k = /fpga|deploy|ice40/.test(q)
          ? 3
          : /pcb|board|alarm|sensor/.test(q)
            ? 1
            : /ml|model|quant|neural/.test(q)
              ? 2
              : /rtl|verilog|verify|debug|fault/.test(q)
                ? 0
                : -1;
      if (
        /^(build|make|generate) .*?(purifier|temperature|moisture|filter|soil|water)/.test(
          q,
        )
      ) {
        try {
          const proposal = Board.generate(q),
            trials = Board.verify(proposal);
          $("engAdvice").textContent =
            proposal.chip +
            " · " +
            Board.profiles[proposal.type].name +
            " · threshold " +
            proposal.threshold +
            " · " +
            trials.filter((t) => t[1]).length +
            "/" +
            trials.length +
            " behavioral checks. ";
          const load = document.createElement("button");
          load.textContent = "Replace current PCB design";
          load.onclick = () => {
            if (
              confirm(
                "Replace the current PCB design? Save any unsaved changes first.",
              )
            ) {
              PCB.generate(q);
              view = "pcb";
              draw();
            }
          };
          $("engAdvice").append(load);
        } catch (e) {
          $("engAdvice").textContent = e.message;
        }
        return;
      }
      if (
        /^(?:build |generate |make )?(?:sum|add|xor|and|or|max|min) /i.test(q)
      ) {
        try {
          Forge.parse(q);
          spec = q;
          active = "design";
          open();
          $("engForm").requestSubmit();
        } catch (e) {
          $("engAdvice").textContent = e.message;
        }
        return;
      }
      $("engAdvice").textContent =
        k < 0
          ? "Choose RTL, PCB, ML or FPGA in your request."
          : cards[k].slice(0, 3).join(" · ");
      $("engBody")
        .querySelectorAll("[data-dest]")
        .forEach((b, i) => b.classList.toggle("dark", i === k));
    };
    $("engBody")
      .querySelectorAll("[data-dest]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            const k = b.dataset.dest;
            view = k === "fpga" ? "ml" : k;
            if (view === "ml") MLStudio.selectTool(k === "fpga" ? 6 : 1);
            draw();
          }),
      );
  }
  return { open, stop };
})();

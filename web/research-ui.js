const LabUI = (() => {
  let tab = "graph",
    session,
    bench,
    job,
    timer,
    token = 0;
  const R = Research,
    percent = (v) => (100 * v).toFixed(1) + "%",
    opts = (values, x) =>
      values
        .map(
          (v) =>
            "<option " + (v === x ? "selected" : "") + ">" + v + "</option>",
        )
        .join("");
  const button = (id, label, cls = "") =>
    '<button class="' + cls + '" id="lab' + id + '">' + label + "</button>";
  const on = (id, fn) => ($("lab" + id).onclick = fn);
  function stop() {
    token++;
    clearTimeout(timer);
    job?.terminate();
    job = null;
  }
  function lock(v) {
    for (const el of $("labBody").querySelectorAll("button,select,input"))
      el.disabled = v;
    $("labCancel").hidden = !v;
  }
  function finish(msg) {
    stop();
    lock(false);
    $("labStatus").textContent = msg;
  }
  function start(msg) {
    stop();
    lock(true);
    $("labStatus").textContent = msg;
    const id = token;
    timer = setTimeout(() => {
      if (id === token) finish("Time limit reached. Try fewer examples.");
    }, 180000);
    return id;
  }
  function open() {
    stop();
    $("workspace").innerHTML =
      '<div id="research"><div class="between"><h1>Research Lab</h1><div class="labTabs">' +
      button("Graph", "Cross-family", tab === "graph" ? "selected" : "") +
      button("Fault", "Fault localization", tab === "fault" ? "selected" : "") +
      button("PPA", "Architecture search", tab === "ppa" ? "selected" : "") +
      '</div></div><div class="row"><div id="labStatus" role="status"></div><button id="labCancel" hidden>Stop</button></div><div id="labBody"></div></div>';
    on("Graph", () => {
      tab = "graph";
      open();
    });
    on("Fault", () => {
      tab = "fault";
      open();
    });
    on("PPA", () => {
      tab = "ppa";
      open();
    });
    on("Cancel", () => finish("Stopped. No incomplete run was saved."));
    if (tab === "fault") faultPage();
    else if (tab === "graph") graphPage();
    else architecture();
  }
  let family = "FIFO",
    corpus,
    ice;
  const checkpoints = new Map();
  async function graphPage() {
    const view = token;
    try {
      corpus ??= await fetch("./graphs.json").then((r) => r.json());
      if (view !== token) return;
      const G = GraphLab,
        key = "silicon.graph.v1." + family;
      let cp = checkpoints.get(family);
      if (!cp)
        try {
          const stored = JSON.parse(localStorage.getItem(key));
          if (G.valid(stored, family)) cp = stored;
        } catch {}
      const round = cp?.round || 0;
      const test = G.split(corpus.rows, family, 1).test;
      const [names, edges] = Circuits.designs[family];
      const label = {
        FIFO: "FIFO occupancy and flags",
        FSM: "Handshake state machine",
        RV32I: "RV32I ADDI datapath",
        ALU: "Arithmetic and logic selector",
        Multiplier: "Truncated partial products",
        Encoder: "Open-source priority encoder",
      }[family];
      $("labBody").innerHTML = `
<section class="card pad labStack">
<div class="between"><h2>Can the model localize faults in an unfamiliar circuit?</h2><span class="labBadge">Round ${round} / 3</span></div>
<p>Train on five circuit families and keep the sixth out of training and validation. The model ranks four instrumented signals using paired traces from Icarus.</p>
<div class="labFields"><label>Held-out family<select id="labFamily">${opts(G.families, family)}</select></label><div><p>${label} · 128 test cases</p><p>Training on ${G.families.filter((x) => x !== family).join(" · ")}</p></div></div>
<div class="row">${round < 3 ? button("GraphRun", round ? "Continue training" : "Train and compare", "dark") : ""}${cp ? button("Store", "Export checkpoint") + button("ResetGraph", "Forget checkpoint") : ""}${button("Corpus", "Download dataset")}</div>
<details><summary>Signals, data and training method</summary>
<p>Each round adds 160 training cases and replays prior cases. Four width and learning-rate combinations compete in round one. Later rounds tune two learning rates at the saved width. We retain the best validation loss, including the previous checkpoint. Weights and scores save in this browser per held-out family.</p>
<p>The dataset contains transient XOR injections in six fixed RTL blocks. Signal mismatch rates, early mismatches, bit differences and divergence from upstream signals feed a directed graph convolution. Each example needs internal reference and faulty traces. The baseline picks the most frequently mismatched node, breaking ties in signal order.</p>
<p>Five blocks are teaching examples. The encoder uses Alex Forencich’s <a href="https://github.com/alexforencich/verilog-axis/blob/master/rtl/priority_encoder.v" target="_blank" rel="noopener">priority encoder</a> with instrumentation. The dataset includes its original source and license. RV32I covers only ADDI. FIFO covers control logic.</p></details></section><div id="graphResult" class="labStack"></div>`;
      $("labFamily").onchange = (e) => {
        family = e.target.value;
        open();
      };
      on("Corpus", () =>
        saveLab(
          "circuit-graphs.json",
          JSON.stringify({ ...corpus, designs: Circuits.designs }),
        ),
      );
      if (round < 3)
        on("GraphRun", () => {
          const id = start("Comparing graph models…");
          const w = (job = new Worker("./graph-worker.js"));
          w.onerror = (e) => {
            if (id === token) finish(e.message || "Worker failed");
          };
          w.onmessage = ({ data }) => {
            if (token !== id) return;
            if (data.error) return finish(data.error);
            if (data.progress) {
              $("labStatus").textContent =
                "Evaluated " + data.progress + " candidate runs…";
              return;
            }
            checkpoints.set(family, data.result);
            let msg = "Checkpoint saved on this device.";
            try {
              localStorage.setItem(key, JSON.stringify(data.result));
            } catch {
              msg = "Browser storage unavailable. Export before reloading.";
            }
            finish(msg);
            graphPage();
          };
          w.postMessage({ rows: corpus.rows, family, checkpoint: cp });
        });
      if (!cp) return;
      on("Store", () =>
        saveLab("graph-" + family + ".json", JSON.stringify(cp)),
      );
      on("ResetGraph", () => {
        if (!confirm("Remove the saved " + family + " checkpoint?")) return;
        try {
          localStorage.removeItem(key);
        } catch {}
        checkpoints.delete(family);
        open();
      });
      const m = G.metrics(cp.model, test);
      const diff = (m.accuracy - m.baseline) * 100;
      $("graphResult").innerHTML =
        `<section class="card pad labStack"><h2>${family} · held-out results</h2>
<div class="labScores"><div class="picked">Graph accuracy<strong>${percent(m.accuracy)}</strong></div><div>Baseline<strong>${percent(m.baseline)}</strong></div><div>Difference<strong>${diff > 0 ? "+" : ""}${diff.toFixed(1)} pp</strong></div><div>Validation loss<strong>${Number(cp.loss).toFixed(4)}</strong></div></div>
<p>${diff > 0 ? "Graph model leads" : diff < 0 ? "Baseline leads" : "Both methods tie"} on this family. Each round reuses the same 128 test cases. Test scores do not select checkpoints.</p>
<details><summary>Training history and tuning</summary><div class="mlScroll"><table><thead><tr><th>Round</th><th>Train</th><th>Validation</th><th>Test accuracy</th><th>Test loss</th></tr></thead><tbody>${cp.history.map((h, i) => `<tr><td>${i + 1}</td><td>${160 * (i + 1)}</td><td>160</td><td>${percent(h.accuracy)}</td><td>${h.loss.toFixed(4)}</td></tr>`).join("")}</tbody></table></div>
<p id="trialReport"></p></details></section>
<section class="card pad labStack"><div class="between"><h2>Inspect a test case</h2><label>Case <input id="labCase" type="number" min="1" max="128" value="1"></label></div>
<div id="graphScores"></div><p id="graphVerdict"></p><div class="row">${button("ReplayGraph", "Replay with Icarus", "dark")}${button("GraphRTL", "Download RTL and testbench")}</div></section>`;
      $("trialReport").textContent =
        "Latest search · " +
        cp.trials
          .map(
            (t) =>
              t.width + " channels at " + t.rate + " → " + t.loss.toFixed(4),
          )
          .join(" · ") +
        (cp.epoch === 0
          ? " · Previous weights retained"
          : " · Selected " +
            cp.model.w.length +
            " channels at " +
            cp.rate +
            ", epoch " +
            cp.epoch);
      function inspect() {
        const index = Math.max(
          1,
          Math.min(128, Math.trunc(+$("labCase").value) || 1),
        );
        $("labCase").value = index;
        const r = test[index - 1],
          p = G.evaluate(cp.model, r);
        $("graphScores").innerHTML =
          '<div class="labScores">' +
          names
            .map(
              (name, i) =>
                `<div class="${i === G.best(p) ? "picked" : ""}">${name}<strong>${percent(p[i])}</strong><small>${edges[i].length ? "From " + edges[i].map((j) => names[j]).join(", ") : "Input stage"}</small></div>`,
            )
            .join("") +
          "</div>";
        $("graphVerdict").textContent =
          "Injected at " +
          names[r.label] +
          " · predicted " +
          names[G.best(p)] +
          " · seed " +
          r.seed;
        const files = Circuits.files(family, corpus.encoder, r.seed, 1);
        on("GraphRTL", () =>
          saveLab(
            family + "-" + r.seed + ".zip",
            fflate.zipSync(
              Object.fromEntries(
                Object.entries(files).map(([k, v]) => [k, fflate.strToU8(v)]),
              ),
            ),
          ),
        );
        on("ReplayGraph", async () => {
          const id = start("Checking all four injection sites…");
          try {
            const iv = await simulator(id);
            if (!iv) return;
            const tr = RTL.analyze(
              await iv.run(RTL.options(files, "tb", false)),
            );
            if (id !== token) return;
            const records = Circuits.parse(tr.log, family);
            if (
              tr.status !== "Bench reported PASS" ||
              JSON.stringify(records) !==
                JSON.stringify(test.filter((x) => x.seed === r.seed))
            )
              throw Error("Replay differs from the stored data.");
            finish(
              "Matched all four sites across 128 simulated cycles · seed " +
                r.seed,
            );
          } catch (e) {
            if (id === token) finish(e.message);
          }
        });
      }
      $("labCase").onchange = () => {
        $("labStatus").textContent = "";
        inspect();
      };
      inspect();
    } catch (e) {
      if (view === token) finish(e.message);
    }
  }
  function faultPage() {
    const s = session?.settings || {
      count: 4096,
      seed: 42,
      epochs: 10,
      rank: 2,
    };
    $("labBody").innerHTML =
      `<section class="card pad labStack"><div><h2>Train a stage localizer</h2><p>Generate four-stage, 8-bit rotate-and-add circuits. Predict where a single fault occurred from paired reference and faulty outputs plus the circuit’s rotation settings.</p></div>
 <div class="labFields"><label>Faulty designs<select id="labCount">${opts([1024, 4096, 8192], s.count)}</select></label><label>Seed<input id="labSeed" type="number" min="1" max="999999" value="${s.seed}"></label><label>Epochs per run<input id="labEpochs" min="1" max="30" type="number" value="${s.epochs}"></label><label>LoRA rank<select id="labRank">${opts([1, 2, 4], s.rank)}</select></label></div>
 <div class="row">${button("Train", "Generate and train", "dark")}${button("Dataset", "Download dataset")}</div>
 <details><summary>Training method and limits</summary><p>All four fault locations for a circuit stay in one split. Roughly 70% of circuits train the model, 15% select checkpoints and 15% test them. The base network trains on bit inversions. Full tuning and LoRA start from that checkpoint and train on inversions, increments and stuck bits. LoRA freezes both dense layers and biases and learns low-rank updates to both weight matrices.</p><p>Each synthetic record has 32 input vectors. Labels come from a deterministic arithmetic simulator. You can independently replay individual records with Icarus. Accuracy applies only to this circuit family. Settings apply to the next run. Download models before refreshing.</p></details></section><div id="labResults" class="labStack"></div>`;
    function launch(archive) {
      const settings = {
        count: +$("labCount").value,
        seed: +$("labSeed").value,
        epochs: +$("labEpochs").value,
        rank: +$("labRank").value,
      };
      const id = start(
        archive
          ? "Packaging SystemVerilog and labels…"
          : "Generating labeled circuits…",
      );
      try {
        const w = (job = new Worker("./research-worker.js"));
        w.onerror = (e) => {
          if (id === token) finish(e.message || "Training worker stopped.");
        };
        w.onmessage = ({ data: d }) => {
          if (id !== token) return;
          if (d.error) return finish(d.error);
          if (d.progress) {
            const p = d.progress;
            $("labStatus").textContent =
              p.name +
              " · epoch " +
              p.e +
              " / " +
              settings.epochs +
              " · validation loss " +
              p.loss.toFixed(4);
            return;
          }
          if (d.zip) {
            saveLab("silicon-faults-" + settings.seed + ".zip", d.zip);
            finish(
              "Dataset exported. Each JSONL row includes both RTL versions, traces and the split.",
            );
            return;
          }
          session = d;
          finish(
            "Training complete · best validation loss from " +
              d.report.best +
              ".",
          );
          results();
        };
        w.postMessage({ settings, archive });
      } catch (e) {
        finish(e.message);
      }
    }
    on("Train", () => launch(false));
    on("Dataset", () => launch(true));
    if (session) results();
  }
  function results() {
    const { settings, report, tests } = session;
    $("labResults").innerHTML =
      `<section class="card pad labStack"><div class="between"><div><h2>Benchmark</h2><p>${settings.count} designs · seed ${settings.seed} · rank ${settings.rank} · ${tests.length} held-out cases</p></div>${button("Models", "Export trained models")}</div>
 <div class="mlScroll"><table><thead><tr><th>Version</th><th>Trainable</th><th>Best epoch</th><th>Validation loss</th><th>Test accuracy</th></tr></thead><tbody>${report.versions.map((v) => "<tr><td>" + v.name + (v.name === report.best ? " ✓" : "") + "</td><td>" + v.trainable + "</td><td>" + v.epoch + "</td><td>" + v.validation.loss.toFixed(5) + '</td><td><div class="labBar"><i style="width:' + percent(v.test.accuracy) + '"></i></div>' + percent(v.test.accuracy) + "</td></tr>").join("")}</tbody></table></div>
 <p>✓ Lowest validation loss. Each test score uses the same unseen circuits. Export includes frozen weights, adapters, confusion matrices and run settings.</p></section>
 <section class="card pad labStack"><div class="between"><h2>Inspect a test case</h2><div class="row"><select aria-label="Model version" id="labVersion">${opts(["Base", "Full", "LoRA"], report.best)}</select><label>Case <input type="number" id="labCase" min="1" max="${tests.length}" value="1"></label></div></div>
 <div id="labPrediction"></div><div class="row">${button("Replay", "Replay with Icarus", "dark")}${button("Source", "Download case")}</div><div id="labReplayResult" role="status"></div></section>`;
    on("Models", () =>
      saveLab(
        "silicon-localizer-" + settings.seed + ".json",
        JSON.stringify(
          {
            format: "silicon-stage-v1",
            settings,
            features:
              "8 XOR bit rates, 8 unsigned difference bit rates (observed minus expected modulo 256), mismatch rate, 3 downstream rotate counts minus one. Bits LSB first.",
            inference:
              "Dense tanh then dense softmax. W effective = w + B times A where adapters exist. Output index is zero-based stage.",
            ...report,
          },
          null,
          2,
        ),
      ),
    );
    function inspect() {
      const input = $("labCase"),
        r = tests[+input.value - 1] || tests[0];
      input.value = tests.indexOf(r) + 1;
      const v = report.versions[$("labVersion").selectedIndex],
        prediction = R.predict(v.model, r.x);
      $("labReplayResult").textContent = "";
      $("labPrediction").innerHTML =
        "<p>Design " +
        r.id +
        " · " +
        R.faults[r.kind] +
        " · injected at stage " +
        (r.stage + 1) +
        " · predicted stage " +
        (prediction.stage + 1) +
        '</p><div class="labScores">' +
        prediction.p
          .map(
            (n, i) =>
              '<div class="' +
              (i === prediction.stage ? "picked" : "") +
              '">Stage ' +
              (i + 1) +
              "<strong>" +
              percent(n) +
              "</strong></div>",
          )
          .join("") +
        "</div><details><summary>Faulty RTL and reference traces</summary><pre>" +
        esc(R.rtl(r)) +
        "</pre><p>Expected · " +
        r.expected.join(" ") +
        "</p><p>Observed · " +
        r.actual.join(" ") +
        "</p></details>";
      on("Source", () =>
        saveLab(
          "case-" + r.id + ".zip",
          fflate.zipSync(
            Object.fromEntries(
              Object.entries({
                ...R.faultFiles(r),
                "reference.txt": R.rtl(r, true),
              }).map(([k, x]) => [k, fflate.strToU8(x)]),
            ),
          ),
        ),
      );
      on("Replay", async () => {
        const id = start("Replaying clean and faulty RTL…");
        try {
          const iv = await simulator(id);
          if (!iv) return;
          for (const clean of [true, false]) {
            const tr = RTL.analyze(
              await iv.run(RTL.options(R.faultFiles(r, clean), "tb", false)),
            );
            if (id !== token) return;
            const expected = clean ? r.expected : r.actual;
            if (
              tr.status !== (clean ? "Passed" : "Failed") ||
              tr.checks.length !== expected.length ||
              tr.checks.some((x, i) => Number(x.actual) !== expected[i])
            )
              throw Error("RTL replay differs from the generated trace.");
          }
          finish("");
          $("labReplayResult").textContent =
            "Both traces reproduced · 64 output words checked. The injected fault caused " +
            r.actual.filter((x, i) => x !== r.expected[i]).length +
            " mismatches.";
        } catch (e) {
          if (id === token) finish(e.message);
        }
      });
    }
    $("labVersion").onchange = $("labCase").onchange = inspect;
    inspect();
  }
  async function simulator(id) {
    const { Icarus } = await import("./icarus/dist/browser.js");
    if (id !== token) return null;
    const iv = await Icarus.load();
    if (id !== token) {
      iv.terminate();
      return null;
    }
    return (job = iv);
  }
  async function architecture() {
    const viewId = token;
    try {
      if (!bench) {
        const response = await fetch("./reductions.json");
        if (!response.ok) throw Error("Training measurements unavailable.");
        const dataset = await response.json();
        bench = { dataset, ...R.benchmark(dataset.rows) };
      }
      if (!ice) {
        const rows = await fetch("./ice.json").then((r) => r.json());
        ice = { rows, ...R.benchmark(rows, ["luts", "carry", "ffs"]) };
      }
      if (viewId !== token) return;
      const { model, mae, n: held, dataset } = bench;
      $("labBody").innerHTML =
        `<section class="card pad labStack"><div><h2>Discover an adder architecture</h2><p>Compare balanced trees and serial chains with one or two clock cycles of latency. All designs accept one vector per cycle and return the unsigned sum modulo 2 raised to the selected bit width.</p></div>
 <div class="labFields"><label>Word width<select id="labWidth">${opts(Reduction.widths, 10)}</select></label><label>Inputs<select id="labSize">${opts(Reduction.sizes, 12)}</select></label><label>Minimize<select id="labGoal"><option value="cells">Cell count</option><option value="levels">Logic depth</option><option value="activity">Switching</option><option value="latency">Latency</option></select></label></div>
 <details><summary>iCE40 resource calibration</summary><p>Yosys synth_ice40 mapped 120 adders. The table shows predicted LUTs, carry cells and flip-flops alongside stored mapping counts where available. Fresh validation reruns generic synthesis only. Resource counts exclude placement, routing, timing and physical power.</p><p>Mean absolute error on 20 held-out 16-bit cases · ${ice.mae.luts.toFixed(2)} LUTs · ${ice.mae.carry.toFixed(2)} carry cells · ${ice.mae.ffs.toFixed(3)} flip-flops.</p></details>
<details><summary>PPA model and benchmark</summary><p>Ridge regression trained locally on ${dataset.rows.length} generated designs. Activity counts sampled bit transitions per input across internal sums, pipeline registers and output. Yosys provides logic levels and generic cell counts. These proxies omit glitches, clock power, routing and technology libraries. No watts, MHz or physical area are measured.</p>
 <p>Mean absolute error on ${held} held-out 16-bit designs · ${mae.activity.toFixed(2)} transitions · ${mae.levels.toFixed(2)} levels · ${mae.cells.toFixed(2)} cells. The deployed estimator refits all rows after evaluation.</p>${button("PpaExport", "Export model and training data")}</details></section>
 <section class="card pad labStack"><div id="labPick"></div><div id="labTable" class="mlScroll"></div><p>★ Pareto-efficient across latency, levels, switching and cells. Validate candidates to replace estimated rankings with RTL simulation and synthesis results.</p><div class="row">${button("Check", "Validate all four", "dark")}${button("Winner", "Download selected RTL")}</div></section>`;
      on("PpaExport", () =>
        saveLab(
          "reduction-model.json",
          JSON.stringify(
            {
              format: "silicon-reduction-v1",
              ice40: ice,
              model,
              mae,
              features: "See geometry() in web/research.js v2.2",
              dataset,
            },
            null,
            2,
          ),
        ),
      );
      const draw = () => {
        const goal = $("labGoal").value,
          options = R.discover(
            model,
            +$("labWidth").value,
            +$("labSize").value,
            goal,
          );
        const name = (x) =>
          (x.tree ? "Balanced" : "Serial") +
          " · " +
          x.latency +
          " cycle" +
          (x.pipe ? "s" : "");
        function resource(x) {
          const actual = ice.rows.find((y) =>
            ["bits", "n", "tree", "pipe"].every((k) => x[k] === y[k]),
          );
          const describe = (r) =>
            [r.luts, r.carry, r.ffs].map(Math.round).join(" / ");
          return (
            "</td><td>" +
            describe(R.estimate(ice.model, x)) +
            "</td><td>" +
            (actual ? describe(actual) : "—")
          );
        }
        function show(rows, verified) {
          const best = rows[0];
          $("labPick").innerHTML =
            "<h2>" +
            (verified ? "Verified selection" : "Predicted selection") +
            " · " +
            name(best) +
            "</h2>";
          $("labTable").innerHTML =
            "<table><thead><tr><th>Architecture</th><th>Switches / input</th><th>Logic levels</th><th>Cells</th><th>iCE40 estimate · LUT / carry / FF</th><th>Stored mapping</th></tr></thead><tbody>" +
            rows
              .map(
                (x) =>
                  "<tr><td>" +
                  name(x) +
                  (x.front ? " ★" : "") +
                  "</td><td>" +
                  x.activity.toFixed(1) +
                  "</td><td>" +
                  x.levels.toFixed(1) +
                  "</td><td>" +
                  Math.round(x.cells) +
                  resource(x) +
                  "</td></tr>",
              )
              .join("") +
            "</tbody></table>";
          on("Winner", () =>
            saveLab(
              "reduction.zip",
              fflate.zipSync(
                Object.fromEntries(
                  Object.entries({
                    ...Reduction.make(best),
                    "results.json": JSON.stringify(
                      { verified, goal, rows },
                      null,
                      2,
                    ),
                  }).map(([k, x]) => [k, fflate.strToU8(x)]),
                ),
              ),
            ),
          );
        }
        $("labStatus").textContent = "";
        show(options, false);
        on("Check", async () => {
          const id = start("Simulating all candidates…");
          try {
            const iv = await simulator(id);
            if (!iv) return;
            const measured = [];
            for (const x of options) {
              const tr = RTL.analyze(
                await iv.run(RTL.options(Reduction.make(x), "tb", false)),
              );
              if (id !== token) return;
              if (tr.status !== "Passed" || tr.checks.length !== 64)
                throw Error("Simulation failed. Predictions retained.");
              measured.push({
                ...x,
                activity: Number(tr.log.match(/SWITCH (\d+)/)[1]) / 63,
              });
            }
            iv.terminate();
            const w = (job = new Worker("./synthesis-worker.js"));
            let done = 0;
            w.onerror = (e) => {
              if (id === token) finish(e.message || "Synthesis failed");
            };
            w.onmessage = ({ data }) => {
              if (id !== token) return;
              if (data.error) return finish(data.error);
              if (data.start)
                $("labStatus").textContent =
                  "Synthesizing " + (done + 1) + " of 4…";
              if (data.report) {
                const { cells, levels } = data.report.after;
                if (!cells || !levels)
                  return finish("Incomplete synthesis. Predictions retained.");
                Object.assign(measured[done++], { cells, levels });
              }
              if (data.done && done === 4) {
                show(R.rank(measured, goal), true);
                finish(
                  "256 simulation checks passed · four Yosys runs completed.",
                );
              }
            };
            w.postMessage(
              options.map((x) => ({
                label: name(x),
                top: "reduction",
                units: ["reduction.sv"],
                files: { "reduction.sv": Reduction.make(x)["reduction.sv"] },
              })),
            );
          } catch (e) {
            if (id === token) finish(e.message);
          }
        });
      };
      for (const k of ["Width", "Size", "Goal"]) $("lab" + k).onchange = draw;
      draw();
    } catch (e) {
      if (viewId === token) finish(e.message);
    }
  }
  return { open, stop };
})();

const AdvisorUI = (() => {
  let engine,
    epoch = 0,
    timer;
  function stop() {
    epoch++;
    engine?.terminate();
    engine = null;
    clearTimeout(timer);
  }
  function open(
    page,
    {
      model,
      samples,
      isDemo,
      select,
      number,
      stats,
      table,
      fmt,
      csv,
      hasRows,
      enable,
      apply,
    },
  ) {
    let layers;
    try {
      layers = Dense.network(model);
    } catch (e) {
      page.textContent = e.message;
      return;
    }
    const modes = (a, b) => [
      ["auto", "Explore both"],
      ["0", a],
      ["1", b],
    ];
    page.innerHTML =
      '<div class="between"><div><h2>Design advisor</h2><p>' +
      esc(model.name) +
      " · " +
      (samples.length
        ? isDemo
          ? "Demo labels"
          : "CSV labels"
        : "Synthetic probes") +
      '</p></div><div class="row"><button id="advCSV">Load labeled CSV</button>' +
      (hasRows
        ? '<button id="advUse">' +
          (samples.length ? "Use probes" : "Include labeled rows") +
          "</button>"
        : "") +
      "</div></div>" +
      '<form class="card pad" id="advForm"><div class="mlFields">' +
      select(
        "Priority",
        "Optimize for",
        [
          ["area", "Multiplier area proxy"],
          ["activity", "Low product switching"],
          ["cycles", "Core latency"],
          ["rom", "Parameter storage"],
          ["rmse", "Score fidelity"],
        ],
        "area",
      ) +
      number("Match", "Min agreement · %", 100, 0, 100, "any") +
      (samples.length
        ? number("Correct", "Min accuracy · %", isDemo ? 95 : 0, 0, 100, "any")
        : "") +
      number("Limit", "Max cycles", 100, 1, 1000000) +
      number("Bytes", "Max ROM · bytes", 4096, 1, 10000000) +
      select(
        "Lanes",
        "Max lanes",
        [1, 2, 4, 8].map((n) => [n, String(n)]),
        4,
      ) +
      select("Storage", "Weight ROM", modes("Async", "Prefetch"), "auto") +
      select("Stages", "Product stage", modes("Direct", "Registered"), "auto") +
      select(
        "Target",
        "FPGA",
        Object.entries(FPGA.boards).map(([k, v]) => [k, v.name]),
        "up5k",
      ) +
      select(
        "Rate",
        "UART baud",
        [9600, 57600, 115200].map((n) => [n, String(n)]),
        115200,
      ) +
      '</div><p>12 MHz board clock · 8, 12 and 16 signed bits · all fractional widths. Labeled rows are opt-in for uploaded data and also become eligible for project export.</p></form><div id="advOutput" role="status">Evaluating fixed-point predictions…</div>';
    $("advCSV").onclick = csv;
    if (hasRows) $("advUse").onclick = enable;
    const box = $("advOutput"),
      form = $("advForm"),
      value = (k) => $("ml" + k).value;
    let scan;
    const worker = (engine = new Worker("./advisor-worker.js"));
    worker.onerror = (e) => {
      stop();
      box.textContent = e.message || "Search failed.";
    };
    worker.onmessage = ({ data }) => {
      stop();
      if (data.error) {
        box.textContent = data.error;
        return;
      }
      scan = data;
      render();
    };
    worker.postMessage({ layers, samples });
    form.oninput = render;
    form.onsubmit = (e) => e.preventDefault();
    function render() {
      if (!scan) return;
      stop();
      if (!form.checkValidity()) {
        box.textContent = "Check the limits above.";
        return;
      }
      const config = { target: value("Target"), baud: +value("Rate"), mhz: 12 };
      const limits = {
        ...config,
        goal: value("Priority"),
        cycles: +value("Limit"),
        rom: +value("Bytes"),
        lanes: +value("Lanes"),
        accuracy: samples.length ? +value("Correct") : 0,
        agree: +value("Match"),
        memory: value("Storage"),
        pipeline: value("Stages"),
      };
      const {
        best: b,
        valid,
        frontier,
        ordered,
        witness: w,
        flip,
        wireUs,
        repairs,
      } = Advisor.rank(scan.rows, limits);
      const label = (r) =>
        r.bits +
        "b / F" +
        r.frac +
        " · ×" +
        r.lanes +
        " · " +
        (r.pipe ? "Registered" : "Direct") +
        " · " +
        (r.sync ? "Prefetch" : "Async");
      const evidence = {
        version: "1.5",
        model: model.name,
        limits,
        source: samples.length ? (isDemo ? "demo" : "csv") : "synthetic",
        wireUs,
        skipped: scan.skipped,
        selected: b || null,
        alternative: w || null,
        flip,
        repairs,
        ranked: ordered.map(({ changes, ...rest }) => rest),
      };
      const delta = (g) =>
        Object.entries(g)
          .map(
            ([k, v]) =>
              k +
              " " +
              (k === "agreement" || k === "accuracy" ? "−" : "+") +
              fmt(v),
          )
          .join(", ");
      box.innerHTML =
        '<div class="between"><h2>' +
        valid.length +
        " eligible / " +
        ordered.length +
        ' designs</h2><button id="advSave">Export evidence JSON</button></div><p>Evaluated the first ' +
        ordered[0].count +
        " " +
        (samples.length
          ? "labeled rows. These rows informed selection. Validate on separate data."
          : "synthetic probes. Agreement only measures consistency with the float reference.") +
        " " +
        scan.skipped.length +
        " formats excluded for bias overflow.</p>";
      $("advSave").onclick = () =>
        saveLab("silicon-evidence.json", JSON.stringify(evidence, null, 2));
      const content = document.createElement("div");
      content.className = "advStack";
      box.append(content);
      if (!b) {
        content.innerHTML =
          '<div class="card pad"><h2>No feasible design</h2><p>' +
          (Object.keys(repairs).length
            ? "Relax any one limit by the amount shown. Accuracy and agreement use percentage points."
            : "Multiple constraints must change.") +
          "</p>" +
          table(
            ["Constraint", "Smallest independent change"],
            Object.entries(repairs).map(([k, v]) => [k, delta({ [k]: v })]),
          ) +
          table(
            ["Candidate", "Required changes"],
            ordered.slice(0, 4).map((x) => [label(x), delta(x.gaps)]),
          ) +
          "</div>";
        return;
      }
      const other =
        frontier.find(
          (x) =>
            x.sync !== b.sync &&
            x.frac === b.frac &&
            x.bits === b.bits &&
            x.pipe === b.pipe &&
            x.lanes === b.lanes,
        ) ||
        valid.find(
          (x) => x.bits !== b.bits || x.lanes !== b.lanes || x.pipe !== b.pipe,
        );
      const pair = other ? [b, other] : [b];
      const fast = Math.min(...valid.map((x) => x.coreUs));
      const maxSaving = (100 * (b.coreUs - fast)) / (wireUs + b.coreUs);
      const chart = (name, v, max) =>
        '<div class="advBar"><span>' +
        name +
        '</span><meter min="0" max="' +
        max +
        '" value="' +
        v +
        '"></meter><strong>' +
        fmt(v) +
        " µs</strong></div>";
      content.innerHTML =
        '<div class="card pad advHero"><div class="between"><div><p>RECOMMENDED · ' +
        esc($("mlPriority").selectedOptions[0].textContent) +
        "</p><h2>" +
        label(b) +
        '</h2></div><button class="dark" id="advApply">Open in FPGA lab →</button></div>' +
        stats([
          ["Float agreement", fmt(b.agreement) + "%"],
          ["Label accuracy", b.accuracy == null ? "—" : fmt(b.accuracy) + "%"],
          ["Parameter ROM", b.rom + " B"],
          ["Compute", b.cycles + " cycles"],
        ]) +
        "<p>Score RMSE " +
        fmt(b.rmse) +
        " · " +
        b.saturations +
        " saturated activations · " +
        b.inputClips +
        " clipped features · " +
        b.parameterClips +
        " clipped weights. Class agreement can hide score distortion.</p></div>" +
        '<div class="mlSplit"><div class="card pad"><h2>Would faster compute matter?</h2>' +
        chart("Core", b.coreUs, Math.max(wireUs, b.coreUs)) +
        chart("UART floor", wireUs, Math.max(wireUs, b.coreUs)) +
        "<p>Switching to the fastest eligible core saves " +
        fmt(b.coreUs - fast) +
        " µs, or " +
        fmt(maxSaving) +
        "% of a sequential estimate. UART assumes one 12-byte request and reply pair per feature and score plus four control transactions, 8N1. Polling and host delays vary.</p></div>" +
        '<div class="card pad"><h2>Prediction check</h2><p>' +
        (flip
          ? "Row " +
            flip.row +
            " · float class " +
            flip.ref +
            " → class " +
            flip.q +
            " at " +
            label(w) +
            ". The selected design keeps class " +
            flip.ref +
            "."
          : "No additional class change found at the same or lower width. Replay checks the selected core.") +
        '</p><button id="advReplay">' +
        (flip ? "Replay both in RTL" : "Test selected RTL") +
        '</button><p id="advTest"></p></div></div>' +
        '<div class="card pad"><div class="between"><h2>Board synthesis · ' +
        FPGA.boards[config.target].name +
        '</h2><button id="advMap">Map ' +
        pair.length +
        " design" +
        (other ? "s" : "") +
        "</button></div><p>Compare the selected design" +
        (other ? " with " + label(other) : "") +
        '. Yosys reports mapped resources. Use FPGA lab for routing and clock validation.</p><div id="advMapped"></div></div>' +
        '<div class="card pad"><h2>Trade-offs · ' +
        frontier.length +
        " non-dominated</h2><p>Ranked by your priority, then multiplier area, cycles, storage and prediction quality. Area uses lanes × bits². Switching counts average product bit transitions per input from zero across MAC groups. Both are proxies. Neither measures watts or physical area.</p>" +
        table(
          [
            "Design",
            "Cycles",
            "ROM B",
            "Area proxy",
            "Transitions",
            "Match %",
            "RMSE",
            "",
          ],
          frontier
            .slice(0, 16)
            .map((x, i) => [
              label(x),
              x.cycles,
              x.rom,
              x.area,
              fmt(x.activity),
              fmt(x.agreement),
              fmt(x.rmse),
              '<button id="advPick' + i + '">Open</button>',
            ]),
        ) +
        "<p>Showing up to 16 designs. Export the full ranking to inspect exclusions.</p></div>";
      $("advApply").onclick = () => apply(b, config);
      frontier
        .slice(0, 16)
        .forEach((x, i) => ($("advPick" + i).onclick = () => apply(x, config)));
      const build = (r) => Dense.build(layers, r.bits, r.frac, r, samples);
      function lock(run) {
        $("advMap").disabled = $("advReplay").disabled = run;
      }
      $("advReplay").onclick = async () => {
        const id = ++epoch,
          out = $("advTest");
        lock(true);
        out.textContent = "Running Icarus…";
        try {
          const { Icarus } = await import("./icarus/dist/browser.js");
          if (id !== epoch) return;
          const iv = await Icarus.load();
          if (id !== epoch) {
            iv.terminate();
            return;
          }
          engine = iv;
          const runs = [];
          for (const r of flip ? [b, w] : [b]) {
            const p = build(r);
            const log = RTL.analyze(
              await iv.run(RTL.options(p.files, "tb", false)),
            );
            if (id !== epoch) return;
            const result = Dense.verdict(p.report, log);
            if (!result.ok) throw Error(result.message);
            runs.push({
              design: label(r),
              checks: result.observed,
              observedClass: flip
                ? log.checks.find(
                    (x) => Number(x.cycle) === flip.row - 1 && x.signal === "class",
                  ).actual
                : null,
            });
          }
          evidence.simulation = runs;
          out.textContent =
            "Passed · " +
            runs
              .map(
                (x) =>
                  x.checks +
                  " checks" +
                  (flip
                    ? " · row " + flip.row + " class " + x.observedClass
                    : ""),
              )
              .join(" / ");
        } catch (e) {
          out.textContent = e.message;
        } finally {
          if (id === epoch) {
            stop();
            lock(false);
          }
        }
      };
      $("advMap").onclick = () => {
        const out = $("advMapped");
        lock(true);
        const finish = (msg) => {
          stop();
          lock(false);
          if (msg) out.textContent = msg;
        };
        try {
          const jobs = pair.map((r) =>
            FPGA.design(build(r), config.target, 12, config.baud),
          );
          const worker = (engine = new Worker("./fpga-worker.js"));
          evidence.mapped = [];
          timer = setTimeout(() => finish("Mapping timed out."), 480000);
          worker.onerror = (e) => finish(e.message || "Mapping failed.");
          worker.onmessage = ({ data: x }) => {
            if (x.error) return finish(x.error);
            if (x.progress != null)
              out.textContent =
                "Mapping " + (x.progress + 1) + " / " + pair.length + "…";
            if (x.mapped) {
              const { use, gaps, version } = x.mapped;
              evidence.mapped.push({
                design: label(pair[x.index]),
                use,
                gaps,
                version,
              });
            }
            if (x.done) {
              finish();
              out.innerHTML = table(
                ["Design", "LUT4", "FF", "DSP", "BRAM", "Over limit", ""],
                evidence.mapped.map(({ design, use, gaps }, i) => [
                  design,
                  use.lut,
                  use.ff,
                  use.dsp,
                  use.bram,
                  gaps.join(", ") || "None",
                  '<button id="advBoard' + i + '">Open</button>',
                ]),
              );
              pair.forEach(
                (x, i) => ($("advBoard" + i).onclick = () => apply(x, config)),
              );
            }
          };
          worker.postMessage({ jobs });
        } catch (e) {
          finish(e.message);
        }
      };
    }
  }
  return { open, stop };
})();

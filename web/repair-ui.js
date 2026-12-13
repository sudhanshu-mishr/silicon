const RepairUI = (() => {
  const R = Repair,
    E = Electronics;
  let active = null;
  function stop() {
    active?.abort();
    active = null;
  }
  function begin() {
    stop();
    const ctrl = (active = new AbortController());
    return ctrl.signal;
  }
  function worker(name, data, signal) {
    return new Promise((resolve, reject) => {
      const w = new Worker("./" + name + ".js");
      const end = (err, out) => {
        w.terminate();
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        err ? reject(Error(err)) : resolve(out);
      };
      const cancel = () => end("Stopped.");
      const timer = setTimeout(() => end("Time limit reached."), 240000);
      signal.addEventListener("abort", cancel);
      w.onerror = (e) => end(e.message || "Worker failed");
      w.onmessage = ({ data: x }) => {
        if (x.error) return end(x.error);
        if (x.rows) return end(null, x);
        if (x.mapped) {
          const { use, gaps, version } = x.mapped;
          end(null, { use, gaps, version });
        }
      };
      w.postMessage(data);
    });
  }
  async function simulate(project, signal) {
    const { Icarus } = await import("./icarus/dist/browser.js");
    signal.throwIfAborted();
    const iv = await Icarus.load();
    const cancel = () => iv.terminate();
    signal.addEventListener("abort", cancel);
    try {
      signal.throwIfAborted();
      const out = RTL.analyze(
        await iv.run(RTL.options(project.files, "tb", false)),
      );
      signal.throwIfAborted();
      return {
        ...Dense.verdict(project.report, out),
        predictions: out.checks
          .filter((x) => x.signal === "class")
          .map((x) => +x.actual),
      };
    } finally {
      signal.removeEventListener("abort", cancel);
      iv.terminate();
    }
  }
  function current(layers, d) {
    const row = Dense.choose(
      Dense.plans(layers, d.bits),
      d.budget,
      d.deadline,
      d.goal,
      d.pipe,
    );
    if (!row) throw Error("Set a valid baseline in Accelerator Studio.");
    return { ...row, bits: d.bits, frac: d.frac, sync: !!d.sync };
  }
  const label = (r) =>
    r.bits +
    "b / F" +
    r.frac +
    " · ×" +
    r.lanes +
    " · " +
    (r.pipe ? "registered" : "direct") +
    " · " +
    (r.sync ? "prefetch" : "async");
  const val = (k) => $("ml" + k).value,
    num = (k) => +val(k);
  const storageKey = "silicon.dna.16";
  function memory() {
    const a = JSON.parse(localStorage.getItem(storageKey) || "[]");
    return Array.isArray(a)
      ? a
          .filter(
            (x) =>
              typeof x?.shape === "string" &&
              /^\d+-\d+-\d+-[01]-[01]$/.test(x.key),
          )
          .slice(-64)
      : [];
  }
  function open(
    page,
    {
      model,
      design,
      samples,
      isDemo,
      select,
      number,
      table,
      stats,
      fmt,
      csv,
      hasRows,
      enable,
      apply,
      toTwin,
    },
  ) {
    let layers, base;
    try {
      layers = Dense.network(model);
      base = current(layers, design);
    } catch (e) {
      page.textContent = e.message;
      return;
    }
    const { train, test } = R.split(layers, samples);
    page.innerHTML =
      '<div class="between"><div><h2>Autonomous repair</h2><p>' +
      esc(model.name) +
      " · " +
      label(base) +
      '</p></div><div class="row"><button id="rpCSV">Load labeled CSV</button>' +
      (hasRows
        ? '<button id="rpUse">' +
          (samples.length ? "Use probes" : "Include CSV rows") +
          "</button>"
        : "") +
      "</div></div>" +
      '<form class="card pad" id="rpForm"><div class="mlFields">' +
      select(
        "Objective",
        "Minimize",
        [
          ["area", "Multiplier area"],
          ["cycles", "Cycles"],
          ["activity", "Product switching"],
          ["rmse", "Score error"],
          ["rom", "ROM bytes"],
        ],
        "area",
      ) +
      number("Agreement", "Min agreement %", 100, 0, 100, "any") +
      (train.length
        ? number("Accuracy", "Min accuracy %", isDemo ? 95 : 0, 0, 100, "any")
        : "") +
      number("Cycles", "Max cycles", 100, 1, 1000000) +
      number("Cap", "Max ROM bytes", 4096, 1, 10000000) +
      select(
        "MaxLanes",
        "Max multipliers",
        [1, 2, 4, 8].map((n) => [n, String(n)]),
        4,
      ) +
      select(
        "Device",
        "FPGA",
        Object.entries(FPGA.boards).map(([k, v]) => [k, v.name]),
        "up5k",
      ) +
      select(
        "Map",
        "Verification",
        [
          [0, "RTL simulation"],
          [1, "RTL + board synthesis"],
        ],
        0,
      ) +
      select(
        "Guard",
        "Score protection",
        [
          [1, "Preserve or improve"],
          [0, "Allow score drift"],
        ],
        1,
      ) +
      number("Luts", "LUT cap if mapped", 5280, 1, 7680) +
      "</div><p>" +
      (train.length
        ? train.length +
          " selection rows · " +
          test.length +
          " final rows reserved from the end. Reusing this split can bias later decisions."
        : "Six synthetic probes only. No accuracy claim or independent validation.") +
      " Score protection rejects any increase in score RMSE, clipped weights, clipped inputs or saturation count. Multiplier area uses lanes × bits². Synthesis ranks the shortlist by mapped LUTs for the area goal. Switching is a proxy for activity.</p>" +
      '<div class="row"><button class="dark" id="rpStart">Run optimization &amp; repair</button><button type="button" id="rpStop" hidden>Stop</button></div></form>' +
      '<div class="card pad"><div class="between"><h2>Design DNA</h2><button id="rpForget">Clear saved decisions</button></div><label class="dnaOpt"><input type="checkbox" id="rpDNA"> Use my accepted designs to break ties on this browser</label><p id="rpMemory">Off by default. Save a decision explicitly after validation. Only topology, target, goal and architecture are stored. No weights or inputs.</p></div>' +
      '<div role="status" id="rpState">Ready to compare the baseline with up to two generated alternatives.</div><div id="rpResults" class="advStack"></div>';
    $("rpCSV").onclick = csv;
    if (hasRows) $("rpUse").onclick = enable;
    const form = $("rpForm"),
      state = $("rpState"),
      box = $("rpResults"),
      dna = $("rpDNA"),
      note = $("rpMemory");
    function clear() {
      stop();
      box.replaceChildren();
      state.textContent = "Settings changed. Run again.";
    }
    function lock(b) {
      form
        .querySelectorAll("input,select,#rpStart")
        .forEach((x) => (x.disabled = b));
      dna.disabled = $("rpForget").disabled = b;
      $("rpStop").hidden = !b;
    }
    $("rpStop").onclick = () => {
      stop();
      lock(false);
      state.textContent = "Stopped. No design was applied.";
    };
    form.oninput = clear;
    dna.onchange = () => {
      clear();
      try {
        note.textContent = dna.checked
          ? memory().length +
            " local decisions. Only matching topologies, boards and goals count."
          : "Off. Saved choices stay local until cleared.";
      } catch {
        note.textContent = "Local storage unavailable.";
        dna.checked = false;
      }
    };
    $("rpForget").onclick = () => {
      clear();
      try {
        localStorage.removeItem(storageKey);
        note.textContent = "Local design history cleared.";
      } catch {
        note.textContent = "Storage unavailable.";
      }
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const signal = begin();
      box.replaceChildren();
      lock(true);
      try {
        const c = {
          guard: !!num("Guard"),
          goal: val("Objective"),
          agree: num("Agreement"),
          accuracy: train.length ? num("Accuracy") : 0,
          rom: num("Cap"),
          cycles: num("Cycles"),
          lanes: num("MaxLanes"),
          target: val("Device"),
          map: !!num("Map"),
          lut: num("Luts"),
        };
        const shape = JSON.stringify([
            layers.map((l) => [l.k, l.n, l.relu]),
            c.target,
            c.goal,
          ]),
          votes = {};
        if (dna.checked)
          for (const a of memory())
            if (a.shape === shape) votes[a.key] = (votes[a.key] || 0) + 1;
        state.textContent =
          "Searching fixed-point formats and execution schedules…";
        const { rows, skipped } = await worker(
          "advisor-worker",
          { layers, samples: train },
          signal,
        );
        signal.throwIfAborted();
        const { choices, eligible, repairs, whatIf } = R.plan(
          rows,
          base,
          c,
          votes,
        );
        const ref = R.evaluate(layers, train, base);
        const trials = [];
        const report = {
          version: "1.6",
          model: model.name,
          limits: c,
          source: train.length ? (isDemo ? "demo" : "csv") : "synthetic",
          searched: rows.length,
          skipped,
          eligible,
          repairs,
          whatIf,
          trials,
        };
        const change = (n) => (n > 0 ? "+" + fmt(n) : fmt(n));
        const counter = table(
          ["What if…", "Design", "Δ cycles", "Δ ROM B", "Δ agreement (pp)"],
          whatIf.map(({ name, row: r }) => [
            name,
            label(r),
            change(r.cycles - base.cycles),
            change(r.rom - base.rom),
            change(r.agreement - ref.p.report.agreement),
          ]),
        );
        function paint() {
          box.innerHTML =
            '<div class="card pad"><h2>Repair trials</h2><p>' +
            eligible +
            " of " +
            rows.length +
            " schedules fit the search limits without new reference disagreements.</p>" +
            table(
              [
                "Design",
                "Agreement",
                "Changed rows¹",
                "RMSE",
                "Saturations",
                "Cycles",
                "Activity",
                "RTL checks",
                "LUT4",
                "Prior votes",
              ],
              trials.map((t) => [
                label(t.r),
                fmt(t.check.agreement) + "%",
                t.r.changes
                  .map((y) => y.row)
                  .slice(0, 8)
                  .join(", ") || "—",
                fmt(t.r.rmse),
                t.r.saturations,
                t.r.cycles,
                fmt(t.r.activity),
                t.sim.ok ? t.sim.observed : "Failed",
                t.mapping?.use.lut ?? (t.error ? "Error" : "—"),
                t.votes,
              ]),
            ) +
            "<p>¹ First eight selection rows where the fixed-point class differs from the float reference. Simulation checks scores, class and cycles against each design’s own integer model.</p>" +
            trials
              .map((t) =>
                t.error || !t.sim.ok
                  ? "<p>" + esc(t.error || t.sim.message) + "</p>"
                  : "",
              )
              .join("") +
            '</div><div class="card pad"><h2>Counterfactuals</h2>' +
            counter +
            "<p>Each change starts from the original design. Narrowing clamps fractional bits if necessary. Area and activity estimates exclude routing and clocks.</p></div>";
        }
        for (const [i, r] of choices.entries()) {
          state.textContent =
            "Simulating " +
            (i + 1) +
            " of " +
            choices.length +
            " · " +
            label(r);
          const sample = R.evaluate(layers, train, r);
          const t = {
            r,
            votes: votes[R.key(r)] || 0,
            check: R.gate(ref, sample, c),
            sim: { ok: false },
          };
          trials.push(t);
          try {
            t.sim = await simulate(sample.p, signal);
            if (c.map && t.sim.ok) {
              state.textContent =
                "Mapping " + (i + 1) + " of " + choices.length + " with Yosys…";
              const job = FPGA.design(sample.p, c.target, 12, 115200);
              t.mapping = await worker("fpga-worker", { jobs: [job] }, signal);
            }
          } catch (err) {
            signal.throwIfAborted();
            t.error = err.message;
          }
          signal.throwIfAborted();
          paint();
        }
        const win = R.select(trials, c);
        if (win && test.length) {
          state.textContent =
            "Testing the frozen selection on " +
            test.length +
            " reserved rows…";
          const hold = R.evaluate(layers, test, win.r);
          report.final = R.gate(R.evaluate(layers, test, base), hold, c);
          report.final.sim = await simulate(hold.p, signal);
          signal.throwIfAborted();
        }
        const pass =
          win && (!test.length || (report.final.ok && report.final.sim.ok));
        report.accepted = pass ? R.key(win.r) : null;
        const card = document.createElement("div");
        card.className = "card pad advHero";
        box.prepend(card);
        const status = !win
          ? "No eligible trial passed all enabled gates."
          : !pass
            ? "Final check failed. Original retained."
            : !test.length
              ? "Provisional result · no reserved rows"
              : win === trials[0]
                ? "Baseline retained"
                : "Repair passed";
        state.textContent = status;
        const hold = report.final;
        card.innerHTML =
          '<div class="between"><h2>' +
          status +
          '</h2><button id="rpReport">Export run JSON</button></div>' +
          (win
            ? "<p>" +
              label(win.r) +
              " · " +
              win.check.fixed.length +
              " reference disagreements fixed on selection rows.</p>"
            : "<p>" +
              esc(
                Object.entries(repairs)
                  .map(([k, v]) => k + " limit needs " + fmt(v) + " adjustment")
                  .join(" · ") ||
                  "Review the limits, failed checks or mapped resource counts.",
              ) +
              "</p>") +
          (hold
            ? stats([
                ["Reserved rows", hold.count],
                ["Agreement", fmt(hold.agreement) + "%"],
                ["Label accuracy", fmt(hold.accuracy) + "%"],
                ["New disagreements", hold.regressions.length],
              ]) +
              "<p>" +
              esc(
                hold.sim.message +
                  " · RMSE " +
                  fmt(hold.rmse) +
                  (hold.degraded.length
                    ? " · Increased " + hold.degraded.join(", ")
                    : ""),
              ) +
              "</p>"
            : "") +
          (pass
            ? '<div class="row"><button id="rpFpga" class="dark">Use in FPGA lab</button><button id="rpTwin">Use in board twin</button><button id="rpZip">Download RTL ZIP</button>' +
              (dna.checked && test.length
                ? '<button id="rpLearn">Remember selection</button>'
                : "") +
              "</div><p>Opening a studio updates the working accelerator. ZIP includes parameters and quantized test features. Device timing requires routing.</p>"
            : "");
        $("rpReport").onclick = () =>
          saveLab("repair-evidence.json", JSON.stringify(report, null, 2));
        if (pass) {
          $("rpFpga").onclick = () =>
            apply(win.r, { target: c.target, mhz: 12, baud: 115200 });
          $("rpTwin").onclick = () => toTwin(win.r);
          $("rpZip").onclick = () => {
            const p = R.evaluate(layers, samples, win.r).p;
            saveLab("repair.zip", Dense.archive(fflate, p.files, p.report));
          };
          if ($("rpLearn"))
            $("rpLearn").onclick = () => {
              try {
                localStorage.setItem(
                  storageKey,
                  JSON.stringify(
                    [...memory(), { shape, key: R.key(win.r) }].slice(-64),
                  ),
                );
                $("rpLearn").disabled = true;
                note.textContent = "Saved this selection on this browser.";
              } catch {
                note.textContent = "Storage unavailable.";
              }
            };
        }
      } catch (err) {
        if (!signal.aborted) state.textContent = err.message;
      } finally {
        if (!signal.aborted) lock(false);
      }
    };
  }
  function twin(
    page,
    { model, samples, design, number, select, table, stats, fmt },
  ) {
    const board = PCB.design(),
      unit = Board.profiles[board.type].unit;
    let layers, r;
    try {
      layers = Dense.network(model);
      r = current(layers, design);
    } catch (e) {
      page.textContent = e.message;
      return;
    }
    const names = R.catalog(board);
    const profile = board.threshold;
    const rows = [Math.max(0, profile - 1), profile, profile + 1];
    const fields = (v) => '<div class="mlFields">' + v + "</div>";
    page.innerHTML =
      "<div><h2>Board twin</h2><p>" +
      esc(model.name) +
      " · " +
      label(r) +
      " · " +
      esc(Board.profiles[board.type].name) +
      " · " +
      board.chip +
      "</p></div>" +
      '<div class="card pad"><h2>Sensor replay</h2><p>Each reading drives the AVR alarm reference and one ML feature. The other features use ' +
      (samples.length ? "the first included sample" : "zeros") +
      ". The accelerator and firmware run separately. This is a configurable test harness. Confirm your model’s feature scaling and meaning.</p>" +
      '<form id="twReplay">' +
      fields(
        number("Channel", "Feature index · zero based", 0, 0, layers[0].k - 1) +
          number("Offset", "Subtract", profile, -100000, 100000, "any") +
          number("Div", "Then divide by", 1, 0.00001, 100000, "any") +
          select(
            "Fault",
            "Firmware fault",
            Object.entries(Board.faults).map(([k, v]) => [k, v[0]]),
            "none",
          ),
      ) +
      "<label>Sensor (" +
      unit +
      '), LED (0/1), class, accelerator cycles · optional measured columns<textarea id="twRows" rows="4" maxlength="8192">' +
      rows.join("\n") +
      '</textarea></label><div class="row"><button class="dark" id="twRun">Replay firmware + RTL</button><button type="button" id="twImport">Import trace CSV</button><input type="file" id="twFile" hidden accept=".csv,.txt"></div><p>1–32 numeric rows without headers. Example: ' +
      profile +
      ",1,2," +
      r.cycles +
      '. AVR is a reference implementation, including on non-Uno boards. Physical measurements are user supplied.</p></form><div id="twResult" role="status"></div></div>' +
      '<div class="card pad"><h2>India sourcing · controller and sensor BOM</h2><p>Plan a prototype batch using the PCB Studio modules. Excludes FPGA, programming, enclosure, tax and shipping. Area sums occupied footprints and does not verify routing or production rules.</p>' +
      '<form id="twPlan">' +
      fields(
        number("Batch", "Units", 10, 1, 100000) +
          number("BudgetIN", "Batch budget ₹", 10000, 0, 1e10, "any") +
          number("Assembly", "Assembly ₹ / unit", 75, 0, 100000, "any") +
          number("Area", "Max area mm²", 5000, 1, 1e6) +
          number("Days", "Max lead days", 14, 0, 3650) +
          select(
            "Policy",
            "Missing quotes",
            [
              [0, "Allow estimates"],
              [1, "Require quotes"],
            ],
            0,
          ),
      ) +
      '<label>Local quotes · exact part name, unit INR, available units, lead days<textarea id="twPrices" rows="3" maxlength="8192" placeholder="ESP32,390,25,7"></textarea></label><details><summary>Available part names</summary><p>' +
      names.map(esc).join(" · ") +
      '</p></details><p>Use your supplier quotes. Missing prices use planning assumptions with unknown stock and delivery unless quotes are required.</p><button>Compare substitutions</button></form><div id="twQuote"></div></div>';
    const result = $("twResult"),
      box = $("twQuote"),
      form = $("twReplay");
    form.oninput = () => {
      stop();
      $("twRun").disabled = false;
      result.replaceChildren();
    };
    $("twImport").onclick = () => $("twFile").click();
    $("twFile").onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      form.oninput();
      if (f.size > 8192) {
        result.textContent = "Trace limit is 8 KiB.";
        return;
      }
      const s = await f.text();
      if (!form.isConnected) return;
      $("twRows").value = s;
      form.oninput();
      e.target.value = "";
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const signal = begin();
      result.textContent = "Executing AVR firmware and generated RTL…";
      $("twRun").disabled = true;
      try {
        const errors = E.checks(board);
        if (errors.length) throw Error(errors.join(" "));
        const trace = R.readings($("twRows").value),
          channel = num("Channel"),
          offset = num("Offset"),
          scale = num("Div"),
          fault = val("Fault");
        const sample = R.twin(
          layers,
          r,
          trace,
          channel,
          offset,
          scale,
          samples[0]?.x,
        );
        const avr = await import("./avr.js");
        signal.throwIfAborted();
        const fw = E.simulate(
          board,
          AlarmImage,
          avr,
          trace.map((x) => x.value),
          fault,
        );
        const sim = await simulate(sample.p, signal);
        signal.throwIfAborted();
        if (!sim.ok) throw Error(sim.message);
        const data = trace.map((x, i) => {
          const predicted = {
            led: +fw[i].led,
            prediction: sim.predictions[i],
            cycles: r.cycles,
          };
          const measured = Object.keys(predicted).filter((k) => x[k] != null);
          return {
            input: x,
            reference: sample.classes[i].ref,
            predicted,
            firmware: fw[i],
            measured,
            mismatch: measured.filter((k) => x[k] !== predicted[k]),
          };
        });
        const deviations = data.filter((y) => y.mismatch.length).length;
        result.innerHTML =
          stats([
            ["RTL checks", sim.observed],
            [
              "Observed fields",
              data.reduce((n, x) => n + x.measured.length, 0),
            ],
            ["Rows with drift", deviations],
            ["Clipped inputs", sample.p.report.inputClips],
          ]) +
          table(
            [
              "Sensor",
              "AVR cycles",
              "LED",
              "Float class",
              "RTL class",
              "Core cycles",
              "Measured differences",
            ],
            data.map((d) => [
              d.input.value,
              d.firmware.cycles,
              d.predicted.led,
              d.reference,
              d.predicted.prediction,
              r.cycles,
              d.measured.length
                ? d.mismatch
                    .map((k) => k + " " + d.input[k] + " vs " + d.predicted[k])
                    .join(", ") || "Match"
                : "No observations",
            ]),
          ) +
          '<button id="twSave">Export twin trace</button>';
        $("twSave").onclick = () =>
          saveLab(
            "twin.json",
            JSON.stringify(
              {
                model: model.name,
                r,
                board,
                channel,
                offset,
                scale,
                fault,
                data,
              },
              null,
              2,
            ),
          );
      } catch (err) {
        if (!signal.aborted) result.textContent = err.message;
      } finally {
        if (!signal.aborted) $("twRun").disabled = false;
      }
    };
    $("twPlan").oninput = () => box.replaceChildren();
    function price(e) {
      e?.preventDefault();
      try {
        const c = {
          qty: num("Batch"),
          assembly: num("Assembly"),
          area: num("Area"),
          days: num("Days"),
          strict: !!num("Policy"),
          budget: num("BudgetIN"),
        };
        const list = R.source(board, $("twPrices").value, c);
        const valid = list.filter((x) => x.ok);
        if (!list.length)
          throw Error(
            "Resolve PCB wiring or missing parts before comparing substitutions.",
          );
        const pick = valid[0];
        const display = list.slice(0, 6);
        box.innerHTML =
          "<p>" +
          valid.length +
          " / " +
          list.length +
          " configurations eligible · controller and modules only.</p>" +
          table(
            ["Parts", "Batch ₹", "mm²", "Est. mW", "Unquoted", "Decision"],
            display.map((x) => [
              x.names.map(esc).join(" · "),
              fmt(x.total),
              x.area,
              fmt(x.power),
              x.missing.length,
              x.ok
                ? "Eligible"
                : [
                    x.total > c.budget ? "Budget" : "",
                    x.area > c.area ? "Area" : "",
                    x.blocked.length
                      ? "Supply · " + x.blocked.map(esc).join(", ")
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · "),
            ]),
          ) +
          (pick
            ? '<div class="row"><button id="twApply">Use lowest cost in PCB Studio</button><button id="twBom">Export batch plan</button></div><p>Applies controller and part substitutions to the active PCB. Check pin assignments before use.</p>'
            : "<p>No configuration meets all constraints.</p>");
        if (pick) {
          $("twApply").onclick = () => {
            PCB.useBoard(pick.board);
            view = "pcb";
            draw();
          };
          $("twBom").onclick = () =>
            saveLab(
              "batch-plan.json",
              JSON.stringify(
                {
                  limits: c,
                  quotes: $("twPrices").value,
                  selected: pick,
                  options: list,
                },
                null,
                2,
              ),
            );
        }
      } catch (err) {
        box.textContent = err.message;
      }
    }
    $("twPlan").onsubmit = price;
    price();
  }
  return { open, stop, twin };
})();

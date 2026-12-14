const ArchitectUI = (() => {
  let engine,
    epoch = 0,
    brief = Architect.examples[0];
  function stop() {
    epoch++;
    engine?.terminate();
    engine = null;
  }
  function open(
    page,
    {
      model,
      samples,
      hasRows,
      enable,
      csv,
      select,
      number,
      table,
      stats,
      fmt,
      launch,
      launchSoc,
    },
  ) {
    page.innerHTML =
      '<div class="between"><div><h2>Chip architect</h2><p>Describe a compute block, compare schedules and verify the generated system.</p></div><span class="badge">Local compiler · v1.7</span></div>' +
      '<form class="card pad advHero advStack" id="arForm"><div class="row">' +
      ["Threshold alarm", "Window average", "Dot product", "Current classifier"]
        .map(
          (x, i) =>
            '<button type="button" id="arEx' + i + '">' + x + "</button>",
        )
        .join("") +
      '</div><label>Design brief<textarea rows="3" maxlength="600" id="arBrief"></textarea></label><div class="between"><div class="row"><button class="dark" id="arRun">Generate &amp; verify</button><button type="button" hidden id="arCancel">Stop</button></div><div class="row"><button type="button" id="arCsv">Load labels</button>' +
      (hasRows
        ? '<button type="button" id="arToggle">' +
          (samples.length ? "Use probes" : "Include labels") +
          "</button>"
        : "") +
      "</div></div>" +
      "<details><summary>Supported instructions and defaults</summary><p>Use one template. Signed 8, 12 or 16-bit data (default 12), optional F followed by fractional bits, 1/2/4/8 lanes, direct or registered products, async or prefetch ROM, UP5K or HX8K at 12 MHz. Specify a core limit in cycles or µs. Minimize area, latency or storage. Default is fastest on UP5K. Area uses lane count. The host supplies each input window over UART. No sensor driver or automatic sampling is generated.</p><p>Classifier uses " +
      esc(model.name) +
      " · " +
      (samples.length ? "included labels" : "synthetic probes") +
      ". Check generated scores before using a model. Arithmetic outputs saturate. Alarm thresholds are inclusive integers. Use powers of two for 2–64 samples. Dot product weights are fixed at compile time.</p></details></form>" +
      '<div id="arState" role="status">Choose a template or edit the brief above.</div><div class="advStack" id="arView"></div>' +
      '<form id="arCost" class="card pad advStack"><h2>Prototype budget · INR</h2><div class="mlFields">' +
      number("Units", "Units", 1, 1, 100000) +
      number("Kit", "FPGA kit ₹ / unit", 0, 0, 1e7, "any") +
      number("Extras", "Parts + assembly ₹ / unit", 0, 0, 1e7, "any") +
      number("Setup", "Batch setup ₹", 0, 0, 1e7, "any") +
      '</div><p id="arTotal"></p></form>';
    const box = $("arView"),
      input = $("arBrief"),
      state = $("arState"),
      form = $("arForm");
    let cost = null;
    input.value = brief;
    function price() {
      cost = null;
      const total = $("arTotal");
      if (!$("arCost").checkValidity() || !+$("mlKit").value) {
        total.textContent =
          "Enter a kit quote and any extra costs. No live supplier or fabrication pricing.";
        return;
      }
      cost = Architect.budget(
        ...["Units", "Kit", "Extras", "Setup"].map((k) => +$("ml" + k).value),
      );
      total.textContent =
        "Estimated batch ₹" +
        fmt(cost.total) +
        " · ₹" +
        fmt(cost.perUnit) +
        " per prototype. Based on entered amounts only.";
    }
    $("arCost").oninput = price;
    $("arCost").onsubmit = (e) => e.preventDefault();
    price();
    function lock(b) {
      form.querySelectorAll("button,textarea").forEach((x) => (x.disabled = b));
      $("arCancel").hidden = !b;
      $("arCancel").disabled = false;
    }
    function clear() {
      stop();
      lock(false);
      brief = input.value;
      box.replaceChildren();
      state.textContent = "Ready to generate.";
    }
    input.oninput = clear;
    Architect.examples.forEach(
      (x, i) =>
        ($("arEx" + i).onclick = () => {
          input.value = x;
          clear();
        }),
    );
    $("arCancel").onclick = () => {
      clear();
      state.textContent = "Stopped. No project accepted.";
    };
    $("arCsv").onclick = csv;
    if (hasRows) $("arToggle").onclick = enable;
    form.onsubmit = async (e) => {
      e.preventDefault();
      clear();
      lock(true);
      const id = epoch;
      try {
        const result = Architect.compile(brief, model, samples),
          { spec, description, eligible, plans, layers, rows } = result;
        const trials = eligible
          .slice(0, 3)
          .map((p) => ({ p, ...result.build(p) }));
        const details = trials[0].core.report;
        box.innerHTML =
          '<div class="card pad advStack"><h2>' +
          esc(description) +
          "</h2>" +
          stats([
            ["Target", spec.target.toUpperCase() + " · 12 MHz"],
            ["Signed format", spec.bits + "b / F" + spec.frac],
            [
              "Core deadline",
              spec.deadline === 1e6 ? "Open" : spec.deadline + " cycles",
            ],
            ["Window", details.input + " words"],
          ]) +
          '<div class="denseFlow">' +
          [
            "UART · 115200",
            "AXI4-Lite",
            "Feature registers",
            layers.map((l) => l.k + " × " + l.n).join(" → ") + " MAC",
            details.output + " score(s)",
          ]
            .map((x) => "<span>" + x + "</span>")
            .join("<b>→</b>") +
          '</div><p>Each request writes all inputs, starts the core and reads results after completion. The core deadline excludes serial and host time.</p></div><div class="card pad"><h2>Architecture comparison</h2><div id="arCompare"></div></div><div id="arResult"></div>';
        function compare() {
          $("arCompare").innerHTML = table(
            [
              "Lanes",
              "Products",
              "Cycles",
              "Core µs",
              "ROM B",
              "Core simulation",
            ],
            plans.map((p) => {
              const t = trials.find((t) => t.p === p);
              return [
                p.lanes,
                p.pipe ? "Registered" : "Direct",
                p.cycles,
                fmt(p.cycles / 12),
                p.rom,
                t
                  ? esc(t.status || "Pending")
                  : p.cycles > spec.deadline
                    ? "Over deadline"
                    : "Outside shortlist",
              ];
            }),
          );
        }
        compare();
        state.textContent = "Loading Icarus Verilog…";
        const { Icarus } = await import("./icarus/dist/browser.js");
        if (id !== epoch) return;
        const iv = await Icarus.load();
        if (id !== epoch) {
          iv.terminate();
          return;
        }
        engine = iv;
        const run = async (files) =>
          RTL.analyze(await iv.run(RTL.options(files, "tb", false)));
        for (const [i, t] of trials.entries()) {
          state.textContent =
            "Verifying architecture " + (i + 1) + " of " + trials.length + "…";
          const out = await run(t.core.files);
          if (id !== epoch) return;
          t.test = Dense.verdict(t.core.report, out);
          t.status = t.test.ok
            ? t.test.observed + " checks passed"
            : t.test.message;
          compare();
        }
        const chosen = trials.find((t) => t.test.ok);
        if (!chosen) throw Error("No schedule passed core simulation.");
        const { core, board, p } = chosen,
          r = core.report;
        state.textContent =
          "Checking UART transactions, registers and signed scores…";
        const out = await run({ ...board.files, ...board.test });
        if (id !== epoch) return;
        if (
          out.status !== "Passed" ||
          out.checks.length !== r.input + r.output + 6 ||
          !/^PASS\s*$/m.test(out.log)
        )
          throw Error("Interface test failed. " + out.log.slice(-300));
        state.textContent =
          "Simulation passed · " +
          chosen.test.observed +
          " core checks and " +
          out.checks.length +
          " interface checks on the selected design.";
        const map = [
          ["0x00", "R/W", "Start · busy · done"],
          ["0x04", "R", "Class index"],
          ["0x08", "R", "Core cycles"],
          ["0x0C", "R", "Protocol ID"],
          ["0x100 + 4i", "W", r.input + " signed inputs"],
          ["0x400 + 4j", "R", r.output + " signed scores"],
        ];
        const meaning =
          spec.kind === "alarm"
            ? "Read 0x04 for the alarm flag."
            : spec.kind === "classifier"
              ? "Read 0x04 for class and 0x400 onward for logits."
              : "Read 0x400 for the signed result. Class index is unused.";
        $("arResult").innerHTML =
          '<div class="card pad advStack"><h2>' +
          p.lanes +
          " lanes · " +
          (p.pipe ? "registered" : "direct") +
          " · " +
          (spec.sync ? "prefetched" : "async") +
          " ROM</h2><p>" +
          meaning +
          " " +
          (spec.kind === "classifier"
            ? "Float agreement " +
              fmt(r.agreement) +
              "% on " +
              r.count +
              " rows · " +
              r.saturations +
              " saturated activations · " +
              r.parameterClips +
              " clipped parameters. RTL checks verify the quantized model."
            : "Independent arithmetic checks passed on " +
              result.expected.length +
              " vectors.") +
          "</p>" +
          '<div class="row"><button class="dark" id="arFPGA">Map in FPGA lab →</button><button id="arSoc">Build SoC</button><button id="arDownload">Download project ZIP</button><button id="arRTL">Inspect board RTL</button></div><p>Source project includes weights, quantized inputs, testbenches, constraints, build script and report. Run synthesis and routing in FPGA lab for timing and bitstream.</p><details><summary>Register map · 32-bit AXI4-Lite</summary>' +
          table(["Offset", "Mode", "Function"], map) +
          "</details><details><summary>Generated SystemVerilog</summary><pre>" +
          esc(core.files["network.sv"]) +
          "</pre></details></div>";
        $("arSoc").onclick = () => launchSoc(brief);
        $("arDownload").onclick = () => {
          const report = {
            brief,
            spec,
            description,
            meaning,
            map,
            cost,
            expected: result.expected,
            comparison: trials.map((t) => ({ plan: t.p, test: t.test })),
            interfaceChecks: out.checks.length,
          };
          const files = fflate.unzipSync(
            FPGA.archive(fflate, board, null, null, { architect: report }),
          );
          for (const [k, v] of Object.entries(core.files))
            files["core/" + k] = fflate.strToU8(v);
          files["core/README.txt"] = fflate.strToU8(
            description +
              "\n" +
              meaning +
              "\nRun in core/ with iverilog -g2012 -s tb -o sim network.sv tb.sv && vvp sim\n",
          );
          saveLab("silicon-architect.zip", fflate.zipSync(files, { level: 1 }));
        };
        $("arRTL").onclick = () => {
          view = "rtl";
          draw();
          openRTL({ ...board.files, ...board.test });
        };
        $("arFPGA").onclick = () =>
          launch({ layers, rows, description, spec, p });
      } catch (err) {
        if (id === epoch) state.textContent = err.message;
      } finally {
        if (id === epoch) {
          stop();
          lock(false);
        }
      }
    };
  }
  return {
    open,
    stop,
    snapshot: () => brief,
    restore: (b) => {
      brief = b;
    },
  };
})();

const FPGALab = (() => {
  const F = FPGA;
  let running,
    engine,
    timeout,
    epoch = 0;
  const config = { target: "up5k", mhz: 12, baud: 115200, goal: "cycles" };
  function stop() {
    epoch++;
    clearTimeout(timeout);
    running?.terminate();
    running = null;
    engine?.terminate();
    engine = null;
  }
  async function serial(d, id) {
    if (!navigator.serial)
      throw Error(
        "Web Serial is unavailable here. Use a browser and host that allow serial device access.",
      );
    const port = await navigator.serial.requestPort();
    if (id !== epoch) return;
    await port.open({ baudRate: d.baud });
    let reader, writer;
    try {
      reader = port.readable.getReader();
      writer = port.writable.getWriter();
      const queue = [];
      return await F.benchmark(d, async (packet) => {
        if (id !== epoch) throw Error("Benchmark stopped.");
        await writer.write(packet);
        while (queue.length < 5) {
          const timer = setTimeout(() => reader.cancel().catch(() => {}), 2500);
          try {
            const { value, done } = await reader.read();
            if (done) throw Error("No complete response from board.");
            queue.push(...value);
          } finally {
            clearTimeout(timer);
          }
        }
        const [status, ...data] = queue.splice(0, 5);
        if (status) throw Error("Device returned status " + status);
        return new DataView(Uint8Array.from(data).buffer).getUint32(0, true);
      });
    } finally {
      reader?.releaseLock();
      writer?.releaseLock();
      await port.close();
    }
  }
  function open(
    page,
    { model, custom, design, samples, back, select, number, stats, table, fmt },
  ) {
    let layers;
    try {
      layers = custom ?? Dense.network(model);
    } catch (e) {
      page.innerHTML =
        '<div class="card pad"><h2>FPGA deployment</h2><p>' +
        esc(e.message) +
        "</p></div>";
      return;
    }
    const plans = Dense.plans(layers, design.bits).filter(
      (p) =>
        p.lanes <= design.budget &&
        p.cycles <= design.deadline &&
        p.pipe === design.pipe,
    );
    page.innerHTML =
      '<div class="between"><div><h2>FPGA deployment</h2><p>' +
      esc(model.name) +
      " · " +
      design.bits +
      " bits · " +
      (design.pipe ? "Registered" : "Direct") +
      " · " +
      (design.sync ? "Prefetched ROM · " : "Async ROM · ") +
      design.budget +
      ' lane limit</p></div><button id="fpBack">Edit accelerator</button></div>' +
      '<form class="card pad" id="fpForm"><div class="mlFields">' +
      select(
        "Board",
        "Board",
        Object.entries(F.boards).map(([k, v]) => [k, v.name]),
        config.target,
      ) +
      number("MHz", "Input clock · MHz", config.mhz, 1, 100, "any") +
      select(
        "Baud",
        "UART · 8N1",
        [9600, 57600, 115200].map((b) => [b, String(b)]),
        config.baud,
      ) +
      select(
        "Plan",
        "After lane sweep",
        [
          ["cycles", "Fewest cycles"],
          ["lut", "Fewest LUTs"],
        ],
        config.goal,
      ) +
      "</div><p>Both profiles assume a 12 MHz oscillator. Match the physical clock. This constraint also sets the UART divider. Changing it does not generate a new clock.</p></form>" +
      '<div id="fpView"></div>';
    if (custom) $("fpBack").textContent = "Back to architect";
    $("fpBack").onclick = back;
    const form = $("fpForm"),
      box = $("fpView");
    let rows,
      current,
      busy = false;
    function init(e) {
      e?.preventDefault();
      stop();
      if (!form.checkValidity()) {
        box.textContent = "Check the clock constraint.";
        return;
      }
      Object.assign(config, {
        target: $("mlBoard").value,
        mhz: +$("mlMHz").value,
        baud: +$("mlBaud").value,
        goal: $("mlPlan").value,
      });
      try {
        if (!plans.length)
          throw Error(
            "No architecture meets the current cycle deadline. Edit accelerator to adjust it.",
          );
        rows = plans.map((p) => {
          const dp = Dense.build(
            layers,
            design.bits,
            design.frac,
            { ...p, sync: design.sync },
            samples.slice(0, 1),
          );
          return {
            job: F.design(dp, config.target, config.mhz, config.baud),
            results: {},
          };
        });
        current = rows.find(
          (r) =>
            r.job.report.lanes ===
            Dense.choose(
              plans,
              design.budget,
              design.deadline,
              design.goal,
              design.pipe,
            ).lanes,
        );
        busy = false;
        paint(
          "Ready. Run the interface test or map the complete board design.",
        );
      } catch (err) {
        box.textContent = err.message;
      }
    }
    function paint(message) {
      const { job: d, mapped, routed, results } = current;
      const r = d.report,
        b = F.boards[d.target];
      const metrics = [
        ["MAC lanes", r.lanes],
        ["Core cycles", r.cycles],
        ["At target clock", fmt(r.cycles / d.mhz) + " µs"],
        ["UART divider", d.div],
      ];
      const status = results.test || "Interface test pending";
      const fits = mapped && !mapped.gaps.length;
      const act = (id, label, disabled = false, cls = "") =>
        '<button id="fp' +
        id +
        '" class="' +
        cls +
        '" ' +
        (disabled ? "disabled" : "") +
        ">" +
        label +
        "</button>";
      box.innerHTML =
        '<div class="card pad denseBoard"><div class="between"><h2>' +
        b.name +
        "</h2><span>" +
        b.pkg.toUpperCase() +
        " · " +
        d.mhz +
        ' MHz</span></div><div class="denseFlow">' +
        [
          "UART · " + d.baud,
          "AXI4-Lite · 32 bit",
          "Control + counters",
          "Dense · " + r.lanes + " lanes",
        ]
          .map((x) => "<div><b>" + x + "</b></div>")
          .join("<i>→</i>") +
        "</div></div>" +
        stats(metrics) +
        '<div class="card pad"><div class="between"><h2>Board build</h2><div class="row">' +
        (busy
          ? act("Stop", "Stop")
          : act("Sim", "Test UART + AXI") +
            act("Map", "Map FPGA") +
            act("Sweep", "Compare lanes") +
            act("Route", "Route + pack", !fits, "action")) +
        '</div></div><p id="fpStatus" role="status"></p>' +
        "<p>" +
        esc(status) +
        " · The test sends one probe at an accelerated serial rate. Mapping uses Yosys. Routing downloads the target database and can take several minutes.</p>" +
        table(
          ["Lanes", "Cycles", "LUT4", "FF", "BRAM", "DSP", "Capacity", "Build"],
          rows.map((row, i) => {
            const use = row.mapped?.use;
            return [
              row.job.report.lanes,
              row.job.report.cycles,
              ...["lut", "ff", "bram", "dsp"].map((k) =>
                use ? fmt(use[k]) + " / " + fmt(b[k]) : "—",
              ),
              row.routed
                ? "Routed"
                : row.mapped
                  ? row.mapped.gaps.join(", ") || "Within counts"
                  : "Pending",
              act(
                "Pick" + i,
                row === current ? "Selected" : "Select",
                busy || row === current,
              ),
            ];
          }),
        ) +
        "<p>Compare lanes maps all configurations allowed by the accelerator budget and deadline. Selection uses mapped resource limits, then the chosen objective. Placement, routing and timing still need to pass. Zero BRAM means no block RAM was inferred.</p>" +
        (routed
          ? stats([
              [
                "Routed logic cells",
                fmt(routed.timing.utilization.ICESTORM_LC.used),
              ],
              [
                "Lowest clock Fmax",
                fmt(
                  Math.min(
                    ...Object.values(routed.timing.fmax).map((x) => x.achieved),
                  ),
                ) + " MHz",
              ],
              ["Bitstream", fmt(routed.bin.length) + " B"],
            ])
          : "") +
        '<div class="row">' +
        act(
          "Zip",
          routed ? "Download bitstream ZIP" : "Download project ZIP",
          busy,
          "dark",
        ) +
        act("RTL", "Open in My RTL", busy) +
        "</div><p>ZIP contains parameters, one quantized input and reference outputs. A successful route adds the bitstream and timing report. Confirm board revision and pinout before programming. No automatic flashing.</p></div>" +
        '<div class="card pad"><div class="between"><h2>Hardware benchmark</h2>' +
        act("Serial", "Connect & benchmark", busy) +
        "</div><p>Use a matching programmed board and a Web Serial capable browser. Runs five inferences and compares all scores, class and cycles. Host latency includes serial polling. No measurements are assumed.</p>" +
        (results.hardware
          ? table(
              ["Trial", "Device cycles", "Prediction", "Host ms"],
              results.hardware.map((s, i) => [
                i + 1,
                s.cycles,
                s.prediction,
                fmt(s.hostMs),
              ]),
            )
          : "") +
        "<details><summary>Register map and board pins</summary><p>Clock " +
        b.pins[0] +
        " · RX " +
        b.pins[1] +
        " · TX " +
        b.pins[2] +
        "</p>" +
        table(
          ["Byte offset", "Access", "Function"],
          [
            ["0x00", "R/W", "Start bit 0 · busy bit 0 · done bit 1"],
            ["0x04", "R", "Prediction"],
            ["0x08", "R", "Core cycles"],
            ["0x0C", "R", "Protocol ID"],
            ["0x100 + 4i", "W", "Feature i"],
            ["0x400 + 4j", "R", "Signed score j"],
          ],
        ) +
        '<a href="pnr/NOTICE.txt" target="_blank">Tool licenses</a></details></div>';
      $("fpStatus").textContent = message;
      form.querySelectorAll("select,input").forEach((x) => (x.disabled = busy));
      if (busy) {
        $("fpStop").onclick = () => finish("Stopped. Completed data retained.");
        return;
      }
      rows.forEach(
        (x, i) =>
          ($("fpPick" + i).onclick = () => {
            current = x;
            paint("Selected " + x.job.report.lanes + " lanes.");
          }),
      );
      $("fpRTL").onclick = () => {
        view = "rtl";
        draw();
        openRTL({ ...d.files, ...d.test });
      };
      $("fpZip").onclick = () =>
        saveLab(
          "silicon-" + d.target + ".zip",
          F.archive(fflate, d, mapped, routed, results),
        );
      $("fpMap").onclick = () => work([current]);
      $("fpSweep").onclick = () => work(rows);
      $("fpRoute").onclick = () => work([current], true);
      $("fpSim").onclick = async () => {
        const id = ++epoch;
        busy = true;
        paint("Simulating serial frames and AXI transactions…");
        try {
          const { Icarus } = await import("./icarus/dist/browser.js");
          if (id !== epoch) return;
          const iv = await Icarus.load();
          if (id !== epoch) {
            iv.terminate();
            return;
          }
          engine = iv;
          const result = RTL.analyze(
            await iv.run(RTL.options({ ...d.files, ...d.test }, "tb", false)),
          );
          if (id !== epoch) return;
          const want = r.input + r.output + 6;
          const ok =
            result.status === "Passed" &&
            result.checks.length === want &&
            /^PASS\s*$/m.test(result.log);
          results.test = ok
            ? want + " UART replies matched"
            : "Interface test failed";
          finish(
            ok
              ? "Passed · class, scores, latency and register responses matched."
              : result.log.slice(-580),
          );
        } catch (e) {
          if (id === epoch) finish(e.message);
        }
      };
      $("fpSerial").onclick = async () => {
        const id = ++epoch;
        busy = true;
        paint("Waiting for a matching board…");
        try {
          const data = await serial(d, id);
          if (id === epoch) {
            results.hardware = data;
            finish("Five device runs matched the reference.");
          }
        } catch (e) {
          if (id === epoch) finish(e.message);
        }
      };
    }
    function finish(s) {
      stop();
      busy = false;
      paint(s);
    }
    function work(batch, route = false) {
      const id = ++epoch;
      busy = true;
      paint(route ? "Placing and routing with nextpnr…" : "Loading Yosys…");
      try {
        const w = (running = new Worker("./fpga-worker.js"));
        const reset = () => {
          clearTimeout(timeout);
          timeout = setTimeout(
            () => finish("Time limit reached. Try fewer lanes."),
            route ? 600000 : 240000,
          );
        };
        reset();
        w.onerror = (e) => {
          if (id === epoch)
            finish(e.message || "Worker stopped. Check available memory.");
        };
        w.onmessage = ({ data: x }) => {
          if (id !== epoch) return;
          if (x.error) return finish(x.error);
          if (x.progress != null) {
            reset();
            $("fpStatus").textContent =
              "Mapping " +
              batch[x.progress].job.report.lanes +
              " lanes · " +
              (x.progress + 1) +
              " / " +
              batch.length;
          }
          if (x.mapped) {
            const row = batch[x.index];
            row.mapped = x.mapped;
            row.routed = null;
            paint("Mapped " + row.job.report.lanes + " lanes.");
          }
          if (x.routed) current.routed = x.routed;
          if (x.done) {
            if (route)
              return finish(
                "Timing passed. Packed bitstream ready for download.",
              );
            const best = F.compare(batch, config.goal);
            if (best) current = best;
            finish(
              best
                ? "Mapped · " +
                    best.job.report.lanes +
                    " lanes selected within resource counts."
                : "No mapped design fits this board.",
            );
          }
        };
        w.postMessage({
          jobs: batch.map((x) => x.job),
          netlist: route ? current.mapped.netlist : null,
        });
      } catch (e) {
        finish(e.message);
      }
    }
    form.onchange = form.onsubmit = init;
    init();
  }
  return { open, stop, configure: (options) => Object.assign(config, options) };
})();

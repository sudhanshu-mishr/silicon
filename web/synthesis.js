const Synthesis = (() => {
  let routing, deadline;
  function invalidate() {
    routing?.terminate();
    routing = null;
    clearTimeout(deadline);
    if ($("deviceOut")) {
      $("deviceOut").replaceChildren();
      $("deviceRun").hidden = false;
      $("deviceStop").hidden = true;
    }
  }
  function displayGraph(g) {
    const block = document.createElement("details");
    block.open = true;
    block.innerHTML =
      "<summary>Elaborated graph · " +
      g.nodes.length +
      " nodes · " +
      g.edges.length +
      ' connections</summary><p>Flattened Yosys operators and ports before generic mapping. Select a node to trace its immediate neighbors. Constants are omitted.</p><div class="row"><select aria-label="Graph node" style="max-width:100%"></select><button>Export graph</button></div><div class="synScroll"></div>';
    const pick = block.querySelector("select"),
      out = block.lastElementChild;
    const label = (i) => g.nodes[i].type + " · " + g.nodes[i].name;
    const options = new Set(g.nodes.slice(0, 500).map((_, i) => i));
    function draw(id) {
      if (!options.has(id)) {
        pick.add(new Option(label(id), id));
        options.add(id);
      }
      pick.value = String(id);
      out.replaceChildren();
      const loc = document.createElement("p");
      loc.textContent = g.nodes[id].source;
      out.append(loc);
      const diagram = document.createElement("div");
      diagram.className = "logic26";
      const center = document.createElement("div");
      center.textContent = label(id);
      if (["input", "output"].includes(g.nodes[id].type)) {
        const follow = document.createElement("button");
        follow.textContent = "Find in waveforms";
        follow.onclick = () => {
          const filter = $("rtlFilter");
          if (!filter) {
            follow.textContent = "Run with Auto VCD first";
            return;
          }
          filter.value = g.nodes[id].name;
          filter.dispatchEvent(new Event("input"));
          filter.scrollIntoView({ block: "center" });
          filter.focus({ preventScroll: true });
        };
        center.append(follow);
      }
      out.append(diagram);
      for (const side of ["to", "from"]) {
        const links = g.edges.filter((e) => e[side] === id);
        const wrap = document.createElement("div");
        wrap.className = "logicSide";
        const head = document.createElement("strong");
        head.textContent =
          (side === "to" ? "Drivers" : "Loads") + " · " + links.length;
        wrap.append(head);
        for (const e of links.slice(0, 32)) {
          const k = side === "to" ? e.from : e.to,
            button = document.createElement("button");
          button.textContent = label(k) + " · " + e.bits + "b";
          button.onclick = () => draw(k);
          wrap.append(button);
        }
        diagram.append(wrap);
        if (side === "to") diagram.append(center);
      }
    }
    for (const i of options) pick.add(new Option(label(i), i));
    if (g.nodes.length > 500)
      block
        .querySelector("p")
        .append(
          " Showing the first 500 nodes and up to 32 neighbors per direction. Export for all edges.",
        );
    pick.onchange = () => draw(+pick.value);
    if (g.nodes.length)
      draw(
        Math.max(
          0,
          g.nodes.findIndex((n) => n.type === "output"),
        ),
      );
    block.querySelector("button").onclick = () =>
      saveLab("rtl-graph.json", JSON.stringify(g, null, 2));
    $("synDetail").prepend(block);
    const panel = document.createElement("div");
    panel.className = "rank26";
    block.querySelector("summary").after(panel);
    panel.textContent = "Ranking operator neighborhoods…";
    fetch("./structure.json")
      .then((r) => r.json())
      .then(({ model, metrics }) => {
        if (!panel.isConnected) return;
        const { picks, depth, deepest } = Structure.rank(g, model);
        panel.innerHTML =
          "<strong>Graph transformer · depth estimates</strong><p>Top prediction hit a deepest operator on " +
          metrics.hits +
          " of " +
          metrics.test +
          " PCIe test designs. Each button shows the computed logic depth before mapping. Use these levels to explore structure only.</p>";
        const row = document.createElement("div");
        row.className = "row";
        for (const [i, p] of [
          ...picks,
          { id: deepest, level: depth },
        ].entries()) {
          const b = document.createElement("button");
          b.textContent =
            (i === picks.length ? "Computed maximum" : "#" + (i + 1)) +
            " · " +
            g.nodes[p.id].type +
            " · " +
            p.level;
          b.onclick = () => draw(p.id);
          row.append(b);
        }
        panel.append(row);
      })
      .catch((e) => (panel.textContent = "Ranking unavailable. " + e.message));
  }
  function devices(box, job) {
    const panel = document.createElement("details");
    panel.className = "card pad syn";
    panel.id = "devicePanel";
    panel.innerHTML = `<summary>FPGA timing and board power</summary>
    <p>Uses the synthesis top and selected files above. Choose a clocked design. nextpnr assigns unconstrained pins for exploration only.</p>
    <div class="row"><label>Device <select id="deviceType"><option value="up5k">iCE40 UP5K · SG48</option><option value="hx8k">iCE40 HX8K · CT256</option></select></label><label>Target MHz <input type="number" id="deviceFreq" min="1" max="100" value="12"></label><button id="deviceRun" class="dark">Map and route</button><button id="deviceStop" hidden>Stop routing</button></div>
    <p id="deviceOut" role="status"></p>
    <details><summary>Estimate power from board measurements</summary>
    <p>Enter two measured currents at different clocks for this same design, device, supply and workload. Linear interpolation estimates input power at the target frequency. It includes board overhead and cannot predict chip power from RTL alone.</p>
    <div id="powerInputs" class="row">${["Supply V", "Low MHz", "Low mA", "High MHz", "High mA"].map((t) => "<label>" + t + ' <input type="number" min="0" step="any" style="width:85px"></label>').join("")}</div><button id="boardCalc">Estimate board power</button><p id="powerOut" role="status"></p></details>`;
    box.append(panel);
    const out = $("deviceOut"),
      freq = () => Number($("deviceFreq").value);
    $("boardCalc").onclick = () => {
      const fields = [...$("powerInputs").querySelectorAll("input")];
      try {
        const [v, l, a, h, b] = fields.map((x) => x.valueAsNumber);
        $("powerOut").textContent =
          $("deviceType").value.toUpperCase() +
          " · " +
          SynthCore.power(freq(), l, h, a, b, v).toFixed(2) +
          " mW at " +
          freq() +
          " MHz · interpolated";
      } catch (e) {
        $("powerOut").textContent = e.message;
      }
    };
    panel.oninput = (e) => {
      $("powerOut").textContent = "";
      if (!e.target.closest("#powerInputs")) invalidate();
    };
    $("synOptions").oninput = () => {
      invalidate();
      $("powerOut").textContent = "";
    };
    $("deviceStop").onclick = invalidate;
    $("deviceRun").onclick = () => {
      invalidate();
      try {
        const design = job()[0],
          target = $("deviceType").value,
          mhz = freq();
        SynthCore.deviceJob(design, target, mhz);
        const w = (routing = new Worker("./fpga-worker.js"));
        $("deviceRun").hidden = true;
        $("deviceStop").hidden = false;
        out.textContent = "Mapping design with Yosys…";
        const end = (msg) => {
          if (w !== routing) return;
          invalidate();
          out.textContent = msg;
        };
        deadline = setTimeout(
          () => end("Routing timed out. Try a smaller design."),
          180000,
        );
        w.onerror = (e) => end(e.message || "Routing worker failed.");
        w.onmessage = ({ data: d }) => {
          if (w !== routing) return;
          if (d.error) return end(d.error);
          if (d.progress) return (out.textContent = d.progress);
          const clocks = Object.entries(d.timing.fmax || {});
          end(
            design.top +
              " · " +
              target +
              " · " +
              d.use.lut +
              " LUTs · " +
              d.use.ff +
              " FFs · " +
              (clocks.length
                ? clocks
                    .map(
                      ([name, c]) =>
                        name +
                        " · " +
                        c.achieved.toFixed(2) +
                        " MHz estimated · " +
                        (c.achieved >= mhz ? "meets" : "misses") +
                        " " +
                        mhz +
                        " MHz",
                    )
                    .join(" / ")
                : "No timed register path found."),
          );
          const save = document.createElement("button");
          save.textContent = "Export timing";
          save.onclick = () =>
            saveLab(
              "timing.json",
              JSON.stringify({ target, mhz, top: design.top, ...d }, null, 2),
            );
          out.append(" ", save);
        };
        w.postMessage({ analysis: { job: design, target, mhz } });
      } catch (e) {
        invalidate();
        out.textContent = e.message;
      }
    };
  }
  let worker, timer;
  const records = [];
  function stop() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }
  function show(box, jobs, source) {
    stop();
    box.innerHTML =
      '<section class="card pad syn"><div class="between"><div><h2>Logic synthesis</h2><p>Yosys 0.60 · local WebAssembly · generic gates</p></div><div class="row"><button id="synExport">Export runs</button><button id="synStop" hidden>Stop</button><button class="dark" id="synRun">Synthesize</button></div></div><div id="synOptions"></div><p id="synStatus" role="status"></p><div id="synData"></div><details><summary>How to read these results</summary><p>Both flows lower processes, flatten hierarchy, check connectivity and map memories. Baseline maps immediately to generic cells and removes unused logic. Optimized also simplifies logic and reduces word widths before mapping, then optimizes again. Reductions are relative to this baseline. Recheck behavior separately.</p><p>Multiplier operators are counted before mapping. Register bits count mapped flip-flops. Longest combinational path counts logic levels between sequential boundaries. No timing library, routing, power, DSP allocation or physical area is modeled.</p><p>Runs stay in this tab. Export includes the last 20 results, file names, source hashes, warnings and internal paths. Review before sharing. <a href="yosys/NOTICE.txt" target="_blank">Licenses</a></p></details></section>';
    const opts = $("synOptions"),
      status = $("synStatus"),
      run = $("synRun"),
      cancel = $("synStop"),
      data = $("synData");
    function render() {
      $("synExport").disabled = !records.length;
      if (!records.length) {
        data.innerHTML = "";
        return;
      }
      const current = records[0],
        { before, after } = current;
      const fmt = (x) => (x == null ? "—" : x.toLocaleString("en-US"));
      const pct = (r) =>
        r.before.cells
          ? (r.delta > 0 ? "+" : "") +
            ((100 * r.delta) / r.before.cells).toFixed(1) +
            "%"
          : "—";
      data.innerHTML =
        '<div class="synSummary">' +
        [
          ["Latest · generic cells", fmt(after.cells)],
          ["Change", pct(current)],
          ["Flip-flop bits", fmt(after.registerBits)],
          ["Logic levels", fmt(after.levels)],
        ]
          .map(([k, v]) => "<div>" + k + "<strong>" + v + "</strong></div>")
          .join("") +
        '</div><div class="synScroll"><table><thead><tr><th>Recent runs</th><th>Baseline</th><th>Optimized</th><th>Δ cells</th><th>FF bits</th><th>Multiplies</th><th>Levels before → after</th></tr></thead><tbody>' +
        records
          .map(
            (r, i) =>
              '<tr><td><button data-index="' +
              i +
              '">' +
              esc(r.label) +
              "</button></td><td>" +
              fmt(r.before.cells) +
              "</td><td>" +
              fmt(r.after.cells) +
              "</td><td>" +
              pct(r) +
              "</td><td>" +
              fmt(r.after.registerBits) +
              "</td><td>" +
              fmt(r.multipliers) +
              "</td><td>" +
              fmt(r.before.levels) +
              " → " +
              fmt(r.after.levels) +
              "</td></tr>",
          )
          .join("") +
        '</tbody></table></div><div id="synDetail"></div>';
      const detail = (i) => {
        const r = records[i],
          b = r.before,
          a = r.after;
        const types = [
          ...new Set([...Object.keys(b.types), ...Object.keys(a.types)]),
        ].sort();
        $("synDetail").innerHTML =
          "<p><b>" +
          esc(r.label) +
          "</b> · " +
          esc(r.units.join(", ")) +
          " · " +
          r.sourceHash.slice(0, 12) +
          "</p>" +
          (a.residual || a.latches
            ? "<p>Contains unmapped cells or latches. Depth is unavailable.</p>"
            : "") +
          '<details><summary>Cell inventory and longest path</summary><div class="synScroll"><table><tr><th>Cell</th><th>Baseline</th><th>Optimized</th></tr>' +
          types
            .map(
              (t) =>
                "<tr><td>" +
                esc(t) +
                "</td><td>" +
                (b.types[t] || 0) +
                "</td><td>" +
                (a.types[t] || 0) +
                "</td></tr>",
            )
            .join("") +
          "</table></div><pre>" +
          esc(a.path) +
          "</pre></details>" +
          (r.warnings
            ? "<details open><summary>Yosys messages</summary><pre>" +
              esc(r.warnings) +
              "</pre></details>"
            : "");
        if (r.graph) displayGraph(r.graph);
      };
      data
        .querySelectorAll("button")
        .forEach((b) => (b.onclick = () => detail(+b.dataset.index)));
      detail(0);
    }
    render();
    $("synExport").onclick = () =>
      saveLab(
        "silicon-synthesis.json",
        JSON.stringify(
          { schema: "silicon.synthesis.v1", runs: records },
          null,
          2,
        ),
      );
    function finish(s) {
      stop();
      status.textContent = s;
      cancel.hidden = true;
      run.disabled = false;
      opts
        .querySelectorAll("input,select")
        .forEach((x) => (x.disabled = false));
    }
    cancel.onclick = () => finish("Stopped. Completed runs are retained.");
    run.onclick = () => {
      try {
        const list = jobs();
        if (!list.length) throw Error("Choose a synthesizable module.");
        status.textContent = "Loading Yosys locally…";
        run.disabled = true;
        cancel.hidden = false;
        opts
          .querySelectorAll("input,select")
          .forEach((x) => (x.disabled = true));
        const w = (worker = new Worker("./synthesis-worker.js"));
        let count = 0;
        const reset = () => {
          clearTimeout(timer);
          timer = setTimeout(
            () => finish("Stopped after 120 seconds. Try a smaller design."),
            120000,
          );
        };
        reset();
        w.onerror = (e) => {
          if (w === worker)
            finish(e.message || "Worker unavailable. Reload and retry.");
        };
        w.onmessage = ({ data: d }) => {
          if (w !== worker) return;
          if (d.error) return finish(d.error);
          if (d.start) {
            reset();
            status.textContent =
              "Synthesizing " +
              d.start +
              " · " +
              (count + 1) +
              " / " +
              list.length;
          }
          if (d.report) {
            records.unshift(d.report);
            records.splice(20);
            count++;
            render();
          }
          if (d.done)
            finish(
              "Completed " +
                count +
                " / " +
                list.length +
                " · " +
                source +
                ". Select a run for its inventory.",
            );
        };
        w.postMessage(list);
      } catch (e) {
        finish(e.message);
      }
    };
    return opts;
  }
  function rtl(files) {
    const box = $("rtlSynth");
    if (!box) return;
    const mods = RTL.modules(files).filter((m) => m.score !== 2);
    invalidate();
    const job = () => {
      const units = [...opts.querySelectorAll("input:checked")].map(
        (x) => x.value,
      );
      const top = $("synTop").value.trim();
      const design = Object.fromEntries(
        Object.entries(files).filter(
          ([k]) => !/[.]s?v$/.test(k) || units.includes(k),
        ),
      );
      RTL.validate(design);
      return [{ files: design, top, units, label: top, extract: true }];
    };
    const opts = show(box, job, "My RTL");
    opts.innerHTML =
      '<div class="row"><label>Design top <input id="synTop" placeholder="module" list="synList"></label><datalist id="synList"></datalist><span>Design files</span></div><p>Exclude testbenches. Headers and memory files are included automatically. Use synthesizable Verilog or the supported SystemVerilog subset.</p>';
    $("synList").replaceChildren(
      ...mods.map((m) => new Option(m.name, m.name)),
    );
    $("synTop").value =
      mods.find((m) => m.score === 0)?.name || mods[0]?.name || "";
    for (const k of Object.keys(files).filter((k) => /[.]s?v$/.test(k))) {
      const label = document.createElement("label"),
        cb = document.createElement("input");
      cb.type = "checkbox";
      cb.value = k;
      cb.checked =
        mods.some((m) => m.file === k) ||
        !RTL.modules({ [k]: files[k] }).length;
      label.append(cb, " " + k);
      opts.firstChild.append(label);
    }
    devices(box, job);
  }
  function array(box, m, index, n, bits) {
    const opts = show(
      box,
      () =>
        ($("synAll").checked ? [2, 4, 8] : [n]).map((size) => {
          const t = Accelerator.tile(m, index, size, bits),
            unit = "silicon_tile.sv";
          return {
            files: { [unit]: Accelerator.rtl(t)[unit] },
            top: "silicon_tile",
            units: [unit],
            label: size + "×" + size + " INT" + bits,
            config: { size, bits },
          };
        }),
      "array hardware",
    );
    opts.innerHTML =
      '<label><input type="checkbox" id="synAll"> Compare 2×2, 4×4 and 8×8 at INT' +
      bits +
      "</label><p>Measures the configurable array datapath. Model weights are streamed through its ports. Larger runs may take a minute.</p>";
  }
  function metrics(n, bits) {
    const r = records.find(
      (x) => x.config?.size === n && x.config.bits === bits,
    );
    return r
      ? {
          cells: r.after.cells,
          levels: r.after.levels,
          sourceHash: r.sourceHash,
        }
      : null;
  }
  function dense(box, { files, report: r }) {
    const design = Object.fromEntries(
      ["network.sv", "weights.hex", "bias.hex"].map((k) => [k, files[k]]),
    );
    const opts = show(
      box,
      () => [
        {
          files: design,
          top: "silicon_dense",
          units: ["network.sv"],
          label:
            "Dense · " +
            r.lanes +
            " lanes · " +
            r.bits +
            " bit" +
            (r.pipe ? " · pipelined" : ""),
        },
      ],
      "dense classifier",
    );
    opts.innerHTML =
      "<p>Maps the classifier, parameter memories, control and activation banks. Large ROMs can require substantial memory. Results include auxiliary arithmetic.</p>";
  }
  return { invalidate, stop, rtl, array, metrics, dense };
})();

const Synthesis = (() => {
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
    const opts = show(
      box,
      () => {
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
        return [{ files: design, top, units, label: top }];
      },
      "My RTL",
    );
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
  return { stop, rtl, array, metrics, dense };
})();

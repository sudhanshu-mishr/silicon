const MLStudio = (() => {
  const M = MLCore,
    E = Electronics,
    A = Accelerator;
  const targets = structuredClone(M.targets);
  const sections = [
    "Model",
    "Optimize",
    "Array lab",
    "LLM memory",
    "Design search",
    "Accelerator Studio",
    "FPGA lab",
    "Design advisor",
    "Repair lab",
    "Board twin",
    "Chip architect",
    "Firmware",
    "Compare designs",
  ];
  const settings = { limit: 100, reserve: 8, accuracy: 95, goal: "Balanced" };
  const llm = {
    params: 7,
    bits: 4,
    layers: 32,
    heads: 8,
    dim: 128,
    context: 4096,
    batch: 1,
    cache: 16,
    overhead: 15,
  };
  const bytesDemo = () =>
    Uint8Array.from(atob(MLDemo.onnx), (c) => c.charCodeAt(0));
  const nameDemo = "Sensor classifier.onnx";
  let bytes = bytesDemo(),
    model = M.analyze(ModelReader.parse(nameDemo, bytes)),
    isDemo = true;
  let results = [32, 8, 4].map((b) =>
    M.evaluate(model, b, M.csv(model, MLDemo.rows.join("\n"))),
  );
  let section =
      location.hash === "#compare"
        ? 12
        : location.hash === "#soc"
          ? 11
          : location.hash === "#architect"
            ? 10
            : location.hash === "#repair"
              ? 8
              : location.hash === "#twin"
                ? 9
                : location.hash === "#advisor"
                  ? 7
                  : location.hash === "#fpga"
                    ? 6
                    : location.hash === "#accelerator"
                      ? 5
                      : 0,
    selected = 0,
    precision = 8,
    n = 4,
    cycle = 0,
    play,
    task,
    runId = 0,
    packet,
    check;
  const fmt = (n) =>
    n == null
      ? "—"
      : Number(n.toFixed(4)).toLocaleString("en-US", {
          maximumFractionDigits: 4,
        });
  function size(v) {
    if (v == null) return "—";
    const j = Math.min(4, Math.max(0, Math.floor(Math.log2(v || 1) / 10)));
    return fmt(v / 1024 ** j) + " " + ["B", "KiB", "MiB", "GiB", "TiB"][j];
  }
  const bit = (b) => (b === 32 ? "FP32" : "INT" + b);
  const shape = (a) => (a?.length ? a.map((x) => x || "?").join(" × ") : "—");
  const stats = (items) =>
    '<div class="metrics10">' +
    items
      .map(([l, v]) => "<div><p>" + l + "</p><strong>" + v + "</strong></div>")
      .join("") +
    "</div>";
  const button = (id, text, style = "") =>
    '<button class="' + style + '" id="ml' + id + '">' + text + "</button>";
  const on = (id, f) => ($("ml" + id).onclick = f);
  const table = (head, rows) =>
    '<div class="mlScroll"><table><thead><tr>' +
    head.map((x) => "<th>" + x + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (cells) =>
          "<tr>" + cells.map((x) => "<td>" + x + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>";
  const select = (id, label, items, v) =>
    "<label>" +
    label +
    '<select id="ml' +
    id +
    '">' +
    items
      .map(
        ([key, s]) =>
          '<option value="' +
          key +
          '" ' +
          (v === key ? "selected" : "") +
          ">" +
          esc(s) +
          "</option>",
      )
      .join("") +
    "</select></label>";
  const number = (id, label, v, min, max, step = 1) =>
    "<label>" +
    label +
    '<input id="ml' +
    id +
    '" type="number" value="' +
    v +
    '" min="' +
    min +
    '" max="' +
    max +
    '" step="' +
    step +
    '" required></label>';
  const supported = (l) => l.matrix && model.tensors.get(l.matrix.weight)?.data;
  const eligible = () =>
    model.layers
      .map((l, i) => [i, l.name])
      .filter(([i]) => supported(model.layers[i]));
  const notice = (s) => {
    if ($("mlNote")) $("mlNote").textContent = s;
  };
  function stop() {
    Explorer.stop();
    SocUI.stop();
    ArchitectUI.stop();
    RepairUI.stop();
    AdvisorUI.stop();
    FPGALab.stop();
    Synthesis.stop();
    clearInterval(play);
    play = null;
    task?.terminate();
    runId++;
  }
  function board(name) {
    const c = { ...PCB.design(), chip: name },
      e = E.estimate(c),
      p = E.boards[name];
    return {
      ...e,
      errors: E.checks(c),
      active:
        e.power + p.v * (p.active - p.idle) * (1 - 2 / E.config(c).period),
    };
  }
  function ranking() {
    return M.rank(model, results, targets, board, settings);
  }
  async function load(file, kind) {
    const id = ++runId;
    task?.terminate();
    notice("Analyzing locally…");
    try {
      if (file && file.size > (kind === "csv" ? 2 : 64) * 1024 ** 2)
        throw Error("Model limit 64 MiB. Validation CSV limit 2 MiB.");
      const next =
        kind === "csv"
          ? bytes
          : kind === "demo"
            ? bytesDemo()
            : new Uint8Array(await file.arrayBuffer());
      const validation =
        kind === "csv"
          ? await file.text()
          : kind === "demo"
            ? MLDemo.rows.join("\n")
            : null;
      if (id !== runId) return;
      const worker = (task = new Worker("./ml-worker.js"));
      const timer = setTimeout(() => {
        worker.terminate();
        if (id === runId)
          notice("Analysis exceeded 20 seconds. Try a smaller model.");
      }, 20000);
      const finish = () => {
        clearTimeout(timer);
        worker.terminate();
      };
      worker.onerror = () => {
        finish();
        if (id === runId)
          notice("Model reader stopped. Try a smaller local file.");
      };
      worker.onmessage = ({ data }) => {
        finish();
        if (id !== runId) return;
        if (data.error) return notice(data.error);
        packet = null;
        bytes = next;
        model = data.m;
        results = data.results;
        denseSamples = data.samples;
        includeRows = kind === "demo";
        lastDense = null;
        isDemo = kind === "demo";
        check = null;
        selected = 0;
        cycle = 0;
        settings.accuracy = validation ? 95 : 0;
        limits.floor = settings.accuracy;
        runSheet = null;
        verifiedLayers.clear();
        section =
          section >= 7 ? section : kind === "csv" && section === 5 ? 5 : 0;
        open();
      };
      worker.postMessage({
        name:
          kind === "csv" ? model.name : kind === "demo" ? nameDemo : file.name,
        bytes: next,
        validation,
      });
    } catch (e) {
      notice(e.message);
    }
  }
  const system = () => section >= 10;
  function switchStudio(soc) {
    if (soc !== system()) section = soc ? 12 : 0;
  }
  function open() {
    stop();
    const groups = [
      ["Model", [0, 1, 2, 3]],
      ["Hardware", [4, 5, 6]],
      ["Review", [7, 8, 9]],
      ["SoC", [10, 12, 11]],
    ];
    const group = groups.findIndex(([, items]) => items.includes(section));
    $("breadcrumb").textContent = system() ? "SoC Studio" : "ML Studio";
    for (const b of $("nav").children)
      b.classList.toggle("active", b.dataset.key === (system() ? "soc" : "ml"));
    $("workspace").innerHTML =
      '<div id="mlApp"><div class="between mlNav"><div class="row">' +
      (system()
        ? ""
        : '<select aria-label="Tool group" id="mlGroup">' +
          groups
            .slice(0, 3)
            .map(
              ([name], i) =>
                '<option value="' +
                i +
                '" ' +
                (i === group ? "selected" : "") +
                ">" +
                name +
                "</option>",
            )
            .join("") +
          "</select>") +
      groups
        .map(
          ([, items], j) =>
            '<div class="row" ' +
            (group === j ? "" : "hidden") +
            ">" +
            items
              .map((i) =>
                button("Tab" + i, sections[i], section === i ? "selected" : ""),
              )
              .join("") +
            "</div>",
        )
        .join("") +
      '</div><details class="modelMenu"><summary>Model files</summary><div class="card pad advStack"><p>ONNX · TFLite dense · SafeTensors weights · 64 MiB</p>' +
      button("Demo", "Load demo") +
      button("File", "↑  Open model", "dark") +
      button("Report", "Export report") +
      "</div></details></div>" +
      '<input type="file" hidden id="mlInput" accept=".onnx,.tflite,.safetensors"><input type="file" hidden id="mlCsv" accept=".csv">' +
      '<p role="status" id="mlNote"></p><div id="mlPage"></div></div>';
    if ($("mlGroup"))
      $("mlGroup").onchange = (e) => {
        section = groups[+e.target.value][1][0];
        open();
      };
    sections.forEach((_, i) =>
      on("Tab" + i, () => {
        section = i;
        open();
      }),
    );
    on("File", () => $("mlInput").click());
    $("mlInput").onchange = (e) => {
      if (e.target.files.length) load(e.target.files[0], "model");
      e.target.value = "";
    };
    $("mlCsv").onchange = (e) => {
      if (e.target.files.length) load(e.target.files[0], "csv");
      e.target.value = "";
    };
    on("Demo", () => load(null, "demo"));
    on("Report", () =>
      saveLab(
        "silicon-ml.json",
        JSON.stringify(
          {
            name: model.name,
            format: model.format,
            params: model.params,
            macs: model.macs,
            complete: model.complete,
            layers: model.layers,
            results,
            settings,
            targets,
            board: PCB.design(),
            denseAccelerator: lastDense,
            estimates: model.complete && model.allFloat ? ranking() : [],
            arrayCheck: check,
            designSearch: runSheet,
            capacityGiB: capacity,
            llm,
            projection: M.llm(llm),
            notes:
              "Storage and board figures are estimates. ms = max(compute, memory), energy in mJ. No measured device timing.",
          },
          null,
          2,
        ),
      ),
    );
    [
      explore,
      optimize,
      arrayLab,
      memory,
      designSearch,
      denseStudio,
      fpgaPage,
      advisorPage,
      advisorPage,
      advisorPage,
      architectPage,
      socPage,
      (page) =>
        Explorer.open(page, {
          model,
          samples: includeRows ? denseSamples : [],
          table,
          launch: (brief, plan) => {
            SocUI.restore(null);
            socBrief = brief;
            socPlan = plan;
            section = 11;
            open();
          },
        }),
    ][section]($("mlPage"));
  }
  let denseSamples = M.csv(model, MLDemo.rows.join("\n")),
    includeRows = true,
    lastDense = null;
  const design = {
    bits: 12,
    frac: 6,
    budget: 4,
    deadline: 1000,
    goal: "fast",
    pipe: false,
  };
  let socBrief, socPlan;
  function socPage(page) {
    SocUI.open(page, {
      model,
      samples: includeRows ? denseSamples : [],
      brief: socBrief,
      preferred: socPlan,
      stats,
      table,
      fmt,
    });
  }
  function architectPage(page) {
    ArchitectUI.open(page, {
      launchSoc: (brief) => {
        socBrief = brief;
        SocUI.restore(null);
        socPlan = null;
        section = 11;
        open();
      },
      model,
      samples: includeRows ? denseSamples : [],
      hasRows: denseSamples.length > 0,
      enable: () => {
        includeRows = !includeRows;
        open();
      },
      csv: () => $("mlCsv").click(),
      select,
      number,
      stats,
      fmt,
      table,
      launch: ({ layers, rows, description, spec, p }) => {
        FPGALab.configure({
          target: spec.target,
          mhz: 12,
          baud: 115200,
          goal: "cycles",
        });
        FPGALab.open(page, {
          model: { name: description },
          custom: layers,
          samples: rows,
          design: {
            bits: spec.bits,
            frac: spec.frac,
            budget: p.lanes,
            deadline: p.cycles,
            pipe: p.pipe,
            sync: spec.sync,
            goal: "fast",
          },
          back: open,
          select,
          number,
          stats,
          table,
          fmt,
        });
      },
    });
  }
  function advisorPage(page) {
    (section === 7
      ? AdvisorUI.open
      : section === 8
        ? RepairUI.open
        : RepairUI.twin)(page, {
      design,
      toTwin: (r) => {
        Object.assign(design, {
          bits: r.bits,
          frac: r.frac,
          budget: r.lanes,
          deadline: r.cycles,
          goal: "fast",
          pipe: r.pipe,
          sync: r.sync,
        });
        lastDense = null;
        section = 9;
        open();
      },
      model,
      samples: includeRows ? denseSamples : [],
      isDemo,
      select,
      number,
      table,
      stats,
      fmt,
      csv: () => $("mlCsv").click(),
      hasRows: denseSamples.length > 0,
      enable: () => {
        includeRows = !includeRows;
        open();
      },
      apply: (r, config) => {
        Object.assign(design, {
          bits: r.bits,
          frac: r.frac,
          budget: r.lanes,
          deadline: r.cycles,
          goal: "fast",
          pipe: r.pipe,
          sync: r.sync,
        });
        FPGALab.configure(config);
        lastDense = null;
        section = 6;
        open();
      },
    });
  }
  function fpgaPage(page) {
    FPGALab.open(page, {
      model,
      design,
      samples: includeRows ? denseSamples : [],
      back: () => {
        section = 5;
        open();
      },
      select,
      number,
      stats,
      table,
      fmt,
    });
  }
  function denseStudio(page) {
    let layers;
    try {
      layers = Dense.network(model);
    } catch (e) {
      page.innerHTML =
        '<div class="card pad"><h2>Accelerator Studio</h2><p>' +
        esc(e.message) +
        "</p><p>Supports batch-one ONNX and TFLite dense chains, optional biases and ReLU, and final Softmax for classification.</p></div>";
      return;
    }
    const d = design;
    page.innerHTML =
      '<div class="between"><div><h2>Accelerator Studio</h2><p>' +
      esc(model.name) +
      " · " +
      layers.length +
      " dense stages · " +
      fmt(model.macs) +
      " MACs per input</p></div>" +
      button("DenseCSV", "Load labeled CSV") +
      '</div><form class="card pad" id="mlDesign"><div class="mlFields">' +
      select(
        "Width",
        "Signed precision",
        [8, 12, 16].map((b) => [b, b + " bits"]),
        d.bits,
      ) +
      number("Frac", "Fractional bits", d.frac, 0, d.bits - 1) +
      select(
        "Budget",
        "Multiplier budget",
        [1, 2, 4, 8].map((n) => [n, n + " lanes"]),
        d.budget,
      ) +
      number("Deadline", "Max cycles", d.deadline, 1, 1000000) +
      select(
        "Goal",
        "Select architecture",
        [
          ["fast", "Fewest cycles"],
          ["small", "Fewest multipliers"],
        ],
        d.goal,
      ) +
      select(
        "Pipeline",
        "Product stage",
        [
          [0, "Direct"],
          [1, "Registered"],
        ],
        +d.pipe,
      ) +
      select(
        "ROM",
        "Weight ROM",
        [
          [0, "Asynchronous"],
          [1, "Prefetched"],
        ],
        +!!d.sync,
      ) +
      select(
        "Vectors",
        "Test inputs",
        [
          [0, "Synthetic probes"],
          ...(denseSamples.length
            ? [[1, isDemo ? "Demo validation" : "Include CSV features"]]
            : []),
        ],
        +includeRows,
      ) +
      '</div><p>Weights and biases are embedded in every project. Including validation data also writes quantized inputs to the bench files. Uploaded CSV features are excluded by default.</p></form><div id="mlDense"></div>';
    on("DenseCSV", () => $("mlCsv").click());
    const box = $("mlDense");
    function refresh(e) {
      e?.preventDefault();
      const id = ++runId;
      Synthesis.stop();
      lastDense = null;
      $("mlFrac").max = +$("mlWidth").value - 1;
      if (!$("mlDesign").checkValidity()) {
        box.textContent =
          "Enter a valid deadline and a fractional width smaller than the word length.";
        return;
      }
      Object.assign(d, {
        bits: +$("mlWidth").value,
        frac: +$("mlFrac").value,
        budget: +$("mlBudget").value,
        deadline: +$("mlDeadline").value,
        pipe: !!+$("mlPipeline").value,
        sync: !!+$("mlROM").value,
        goal: $("mlGoal").value,
      });
      includeRows = !!+$("mlVectors").value;
      const rows = Dense.plans(layers, d.bits);
      const best = Dense.choose(rows, d.budget, d.deadline, d.goal, d.pipe);
      const compare =
        '<div class="card pad"><h2>Architecture comparison</h2>' +
        table(
          ["Lanes", "Products", "Cycles", "ROM", "MAC utilization", "Decision"],
          rows.map((r) => [
            r.lanes,
            r.pipe ? "Registered" : "Direct",
            fmt(r.cycles),
            size(r.rom),
            fmt(r.util) + "%",
            r === best
              ? "✓ Selected"
              : [
                  r.pipe !== d.pipe ? "Stage" : "",
                  r.lanes > d.budget ? "Budget" : "",
                  r.cycles > d.deadline ? "Deadline" : "",
                ]
                  .filter(Boolean)
                  .join(" · ") || "Eligible",
          ]),
        ) +
        "<p>Cycles run from input acceptance to done. A registered product stage adds one drain clock per neuron. A shorter combinational path may support a higher clock. Confirm timing on the target device.</p></div>";
      if (!best) {
        box.innerHTML =
          '<p class="mlWarn">No design meets this cycle limit and multiplier budget.</p>' +
          compare;
        return;
      }
      let project;
      try {
        project = Dense.build(
          layers,
          d.bits,
          d.frac,
          { ...best, sync: d.sync },
          includeRows ? denseSamples : [],
        );
        RTL.validate(project.files);
      } catch (e) {
        box.textContent = e.message;
        return;
      }
      const { files, report: r } = project;
      const state = (lastDense = { ...r, verification: null });
      const node = (a, b) =>
        "<div><small>" + a + "</small><b>" + b + "</b></div>";
      const percent = (x) => (x == null ? "Unlabeled" : fmt(x) + "%");
      box.innerHTML =
        '<div class="card pad denseBoard"><div class="between"><h2>Shared datapath</h2><span>Signed ' +
        r.bits +
        "-bit · scale 1/" +
        r.scale +
        '</span></div><div class="denseFlow">' +
        [
          node("INPUT", r.input + " features"),
          node("ACTIVATIONS", "2 × " + r.width + " words"),
          node("MAC ARRAY", r.lanes + " multipliers"),
          node("ACCUMULATE", "48-bit sum"),
          node("OUTPUT", r.output + " scores"),
        ].join("<i>→</i>") +
        '</div><div class="denseFlow">' +
        node("PARAMETER ROM", size(r.rom)) +
        node("CONTROLLER", "MAC → " + (r.pipe ? "Drain → " : "") + "Write") +
        node("DECISION", "Argmax") +
        "</div></div>" +
        stats([
          ["Cycles per input", fmt(r.cycles)],
          ["Activation banks", size(r.activationBytes)],
          ["Fixed top-1", percent(r.accuracy)],
          ["Float top-1", percent(r.floatAccuracy)],
        ]) +
        '<div class="card pad"><div class="between"><h2>End-to-end verification</h2><div class="row">' +
        button("VerifyNet", "Verify network", "action") +
        button("EditNet", "Open in My RTL") +
        button("Deploy", "FPGA lab →") +
        button("Zip", "Download ZIP", "dark") +
        '</div></div><p role="status" id="mlNetStatus">RTL pending · ' +
        r.count +
        " " +
        (includeRows ? "validation rows" : "synthetic probes") +
        "</p>" +
        table(
          ["Stage", "Input", "Output", "Activation", "Clocks"],
          layers.map((l, i) => [
            esc(l.name),
            l.k,
            l.n,
            l.relu ? "ReLU" : "Linear",
            l.n * (Math.ceil(l.k / r.lanes) + 1 + Number(r.pipe)),
          ]),
        ) +
        "<p>Fixed and floating class agreement · " +
        percent(r.agreement) +
        " · Score RMSE " +
        fmt(r.rmse) +
        " · Clipped parameters " +
        r.parameterClips +
        " · Clipped inputs " +
        r.inputClips +
        " · Saturated activations " +
        r.saturations +
        "</p>" +
        "<p>Scores are pre-Softmax. Final Softmax is omitted because it preserves the highest class. Each layer uses an arithmetic right shift followed by saturation. Verification compares every score, class and cycle count to an integer reference. At most the first 100 rows and 1,000 scores are used.</p></div>" +
        compare +
        '<div id="mlDenseSynth"></div>';
      Synthesis.dense($("mlDenseSynth"), project);
      on("Deploy", () => {
        section = 6;
        open();
      });
      on("EditNet", () => {
        view = "rtl";
        draw();
        openRTL({ ...files });
      });
      on("Zip", () =>
        saveLab("silicon-dense.zip", Dense.archive(fflate, files, state)),
      );
      on("VerifyNet", async () => {
        const status = $("mlNetStatus"),
          btn = $("mlVerifyNet");
        btn.disabled = true;
        status.textContent = "Running generated testbench…";
        state.verification = null;
        let engine;
        try {
          const { Icarus } = await import("./icarus/dist/browser.js");
          if (id !== runId) return;
          engine = await Icarus.load();
          const out = RTL.analyze(
            await engine.run(RTL.options(files, "tb", false)),
          );
          if (id !== runId) return;
          state.verification = Dense.verdict(r, out);
          status.textContent = state.verification.message;
        } catch (e) {
          status.textContent = e.message;
        } finally {
          engine?.terminate();
          btn.disabled = false;
        }
      });
    }
    $("mlDesign").onchange = refresh;
    $("mlDesign").onsubmit = refresh;
    refresh();
  }

  function explore(page) {
    const m = model,
      weightsOnly = !m.layers.length;
    page.innerHTML =
      '<div class="between"><div><h2>' +
      esc(m.name) +
      "</h2><p>" +
      m.format +
      " · " +
      size(m.bytes) +
      " · " +
      (isDemo ? "Synthetic demo · 100 held-out examples" : "Local file") +
      "</p></div>" +
      button("Next", "Compare hardware →", "action") +
      "</div>" +
      stats([
        ["Initializer elements", fmt(m.params)],
        [
          "MACs" + (m.complete ? "" : " · partial"),
          weightsOnly ? "—" : fmt(m.macs),
        ],
        ["FLOPs · 2 per MAC", weightsOnly ? "—" : fmt(2 * m.macs)],
        ["Peak live activations", weightsOnly ? "—" : size(m.peak * 4)],
      ]) +
      (m.dynamic
        ? '<p class="mlWarn">Unspecified leading dimensions assumed to be 1. Confirm before relying on estimates.</p>'
        : "") +
      (weightsOnly
        ? '<p class="mlWarn">Weights only. Upload ONNX or dense TFLite to inspect topology, compute and target fit.</p>'
        : m.unknown
          ? '<p class="mlWarn">' +
            m.unknown +
            " unresolved nodes. Totals cover recognized operations only. Ranking is disabled.</p>"
          : "") +
      (weightsOnly
        ? ""
        : '<div class="mlSplit"><div class="card mlGraph"><div class="between"><h2>Data flow</h2><span>' +
          m.layers.length +
          ' nodes</span></div><div id="mlGraph"></div></div><div id="mlDetail" class="card pad"></div></div>') +
      '<div class="card pad"><div class="between"><h2>Weight precision</h2><div class="row">' +
      (M.classifier(m) ? button("Validate", "Load labeled CSV") : "") +
      (isDemo
        ? button("Example", "Save demo CSV") +
          button("Onnx", "Save ONNX") +
          button("Lite", "Save TFLite")
        : "") +
      "</div></div>" +
      table(
        [
          "Format",
          "Weight storage",
          "Reduction",
          "Weight RMSE",
          "Top-1",
          "Correct",
        ],
        results.map((r) => [
          bit(r.bits),
          size(r.bytes),
          fmt(100 * (1 - r.bytes / (results[0].bytes || 1))) + "%",
          r.rmse == null ? "—" : r.rmse.toPrecision(4),
          r.accuracy == null ? "Unverified" : fmt(r.accuracy) + "%",
          r.samples ? r.correct + " / " + r.samples : "—",
        ]),
      ) +
      "<p>Symmetric quantization per matrix, one FP32 scale each. Vectors stay FP32. RMSE covers " +
      fmt(results[0].sampled) +
      " readable FP32 matrix elements. Storage assumes re-encoding as shown. Accuracy uses reconstructed weights and JavaScript arithmetic.</p><p>" +
      (M.classifier(m)
        ? "CSV without header · zero-based class, then " +
          m.shapes.get(m.inputs[0])[1] +
          " numeric features. Use independent labeled data for validation."
        : "CSV evaluation requires a batch-one FP32 chain of dense layers with optional ReLU and final Softmax.") +
      "</p></div>" +
      '<details class="card pad"><summary>Tensor inventory · ' +
      m.tensors.size +
      "</summary>" +
      table(
        ["Tensor", "Shape", "Type", "Elements"],
        [...m.tensors.values()].map((t) => [
          esc(t.name),
          shape(t.shape),
          esc(t.dtype),
          fmt(ModelReader.count(t.shape)),
        ]),
      ) +
      "</details>" +
      '<details class="card pad"><summary>How to interpret the analysis</summary><p>MACs cover supported Gemm, MatMul and 2D Conv nodes. FLOPs exclude biases, nonlinearities and data movement. Memory tracks live FP32 graph inputs and outputs without in-place reuse. Workspace, runtime and code require extra space.</p><p>Only embedded FP32 tensors up to 2M elements each are decoded for numerical tests. Unsupported formats and dynamic shapes may require re-export. Model code and external files are never executed.</p></details>';
    on("Next", () => {
      section = 1;
      open();
    });
    if ($("mlValidate")) on("Validate", () => $("mlCsv").click());
    if (isDemo) {
      on("Example", () => saveLab("held-out.csv", MLDemo.rows.join("\n")));
      on("Lite", () =>
        saveLab(
          "sensor.tflite",
          Uint8Array.from(atob(MLDemo.lite), (c) => c.charCodeAt(0)),
        ),
      );
      on("Onnx", () => saveLab("sensor.onnx", bytes));
    }
    if (!weightsOnly) graph();
  }
  function graph() {
    const layers = model.layers,
      l = layers[selected];
    const start = Math.max(0, Math.min(layers.length - 6, selected - 2));
    const shown = layers.slice(start, start + 6);
    const edges = [];
    shown.forEach((item, j) =>
      item.dependencies.forEach((d) => {
        const i = d - start;
        if (i < 0 || i >= j) return;
        const x = 232 + i * 284,
          y = 52,
          end = j * 284 + 18;
        edges.push(
          j - i === 1
            ? "M" + x + " 52 H" + end
            : "M" +
                x +
                " 52 C" +
                (x + 24) +
                " 122 " +
                (end - 24) +
                " 122 " +
                end +
                " 52",
        );
      }),
    );
    $("mlGraph").innerHTML =
      '<div class="mlFlow" style="width:' +
      shown.length * 284 +
      'px"><svg width="100%" height="115">' +
      edges
        .map(
          (d) =>
            '<path d="' +
            d +
            '" fill="none" stroke="#b8ef89" stroke-width="2"/>',
        )
        .join("") +
      "</svg>" +
      shown
        .map(
          (item, j) =>
            '<button id="mlNode' +
            j +
            '" style="left:' +
            (18 + j * 284) +
            'px" class="' +
            (start + j === selected ? "focus" : "") +
            '"><small>' +
            String(start + j + 1).padStart(2, "0") +
            " / " +
            esc(item.op) +
            "</small><b>" +
            esc(item.name) +
            "</b><span>" +
            shape(item.y) +
            "</span></button>",
        )
        .join("") +
      "</div>";
    shown.forEach((_, j) =>
      on("Node" + j, () => {
        selected = start + j;
        graph();
      }),
    );
    $("mlGraph").scrollLeft =
      (selected - start) * 284 + 125 - $("mlGraph").clientWidth / 2;
    $("mlDetail").innerHTML =
      '<div class="between"><h2>Layer inspector</h2>' +
      button("Prev", "←") +
      button("After", "→") +
      "</div>" +
      select(
        "Layer",
        "Node",
        layers.map((a, i) => [i, i + 1 + " · " + a.name]),
        selected,
      ) +
      "<p>" +
      esc(l.ins.join(" + ")) +
      " → " +
      esc(l.outs.join(", ")) +
      "</p>" +
      stats([
        ["MACs", fmt(l.ops)],
        [
          "FP32 output",
          size(ModelReader.count(l.y) ? 4 * ModelReader.count(l.y) : null),
        ],
        ["Weights + constants", fmt(l.weights)],
        ["Live memory", size(l.allocation * 4)],
      ]) +
      (supported(l) ? button("Build", "Explore array →", "action") : "");
    on("Prev", () => {
      selected = (selected + layers.length - 1) % layers.length;
      graph();
    });
    on("After", () => {
      selected = (selected + 1) % layers.length;
      graph();
    });
    $("mlLayer").onchange = (e) => {
      selected = +e.target.value;
      graph();
    };
    if ($("mlBuild"))
      on("Build", () => {
        section = 2;
        cycle = 0;
        open();
      });
  }

  const canExport = () => M.classifier(model) && model.params <= 50000;
  function comparison(best, alternative) {
    if (!best)
      return "<p>Check the Result column to see which constraints blocked each choice.</p>";
    if (!alternative)
      return "<p>Only one option passed all enabled checks.</p>";
    const changes = [
      ["ms", "latency"],
      ["energy", "energy"],
      ["bytes", "weight storage"],
      ["cost", "cost"],
      ["area", "footprint"],
    ].flatMap(([key, label]) => {
      if (best[key] === alternative[key] || !alternative[key]) return [];
      const diff = 100 * (best[key] / alternative[key] - 1);
      return [
        fmt(Math.abs(diff)) + "% " + (diff < 0 ? "less " : "more ") + label,
      ];
    });
    return (
      "<p>Compared with " +
      alternative.name +
      " / " +
      bit(alternative.bits) +
      ", the first choice has " +
      (changes.join(", ") || "equal modeled metrics") +
      ".</p>"
    );
  }
  function optimize(page) {
    if (!model.complete || !model.allFloat)
      return (page.innerHTML =
        '<div class="card pad"><h2>Hardware comparison unavailable</h2><p>Use an ONNX or dense FP32 TFLite graph with supported operators, resolved shapes and floating-point initializers. Load the demo to try the comparison.</p></div>');
    const inputs = ["flash", "ram", "rate", "bw"];
    page.innerHTML =
      '<form id="mlForm" class="card pad"><h2>Design constraints</h2><div class="mlFields">' +
      select(
        "Goal",
        "Optimize for",
        [
          ["Balanced", "Balanced"],
          ["ms", "Latency"],
          ["energy", "Energy per inference"],
          ["bytes", "Weight storage"],
          ["cost", "Parts cost"],
          ["area", "Board footprint"],
        ],
        settings.goal,
      ) +
      number("limit", "Deadline · ms", settings.limit, 0.0001, 1e6, "any") +
      number("reserve", "Extra RAM · KiB", settings.reserve, 0, 65536, "any") +
      number("accuracy", "Min top-1 · %", settings.accuracy, 0, 100, "any") +
      "</div><details><summary>Adjust target assumptions</summary>" +
      table(
        ["Controller", "Storage KiB", "RAM KiB", "MMAC/s", "MB/s"],
        targets.map((t, i) => [
          t.name,
          ...inputs.map((k) => number(k + i, k, t[k], 0.0001, 1e7, "any")),
        ]),
      ) +
      '</details><p>Illustrative budgets and effective rates. Replace with your own measurements. The same rates apply to each precision.</p><button class="dark">Recalculate</button></form><div id="mlRank"></div>';
    function update(e) {
      e?.preventDefault();
      if (!$("mlForm").reportValidity()) return;
      settings.goal = $("mlGoal").value;
      for (const k of ["limit", "reserve", "accuracy"])
        settings[k] = +$("ml" + k).value;
      targets.forEach((t, i) =>
        inputs.forEach((k) => (t[k] = +$("ml" + k + i).value)),
      );
      const rows = ranking(),
        best = rows.find((r) => !r.gaps.length);
      $("mlRank").innerHTML =
        '<div class="card pad"><div class="between"><div><h2>' +
        (best
          ? "Projected fit · " + best.name + " / " + bit(best.bits)
          : "No candidate meets all constraints") +
        "</h2><p>Using the current PCB circuit · " +
        esc(PCB.design().chip) +
        " selected</p></div>" +
        (best
          ? button("Send", "Use " + best.name + " in PCB →", "action")
          : "") +
        "</div>" +
        comparison(best, rows.filter((r) => !r.gaps.length)[1]) +
        (results[0].accuracy == null
          ? '<p class="mlWarn">Accuracy unverified. A zero threshold permits speculative comparisons.</p>'
          : "") +
        table(
          [
            "Controller",
            "Weights",
            "Storage",
            "RAM",
            "ms",
            "mJ",
            "₹",
            "mm²",
            "Top-1",
            "Bound by",
            "Score",
            "Result",
          ],
          rows.map((r) => [
            r.name,
            bit(r.bits),
            size(r.bytes),
            size(r.arena),
            fmt(r.ms),
            fmt(r.energy),
            fmt(r.cost),
            fmt(r.area),
            r.accuracy == null ? "—" : fmt(r.accuracy) + "%",
            r.bottleneck,
            fmt(r.score),
            r.gaps.join(" · ") || (r.pareto ? "◆ Pareto" : "Eligible"),
          ]),
        ) +
        "<p>◆ No eligible design improves one of the five objectives without worsening another. Balanced score uses relative ranges across eligible designs, with 30% latency, 25% energy, 20% weight storage, 15% cost and 10% area.</p><p>Optimistic delay uses the slower of compute and memory transfer. Energy uses estimated active board power. Board footprint is summed part area. Verify runtime support, code size, power and timing on the device before committing to hardware.</p></div>";
      if (best)
        on("Send", () => {
          packet = { bits: best.bits };
          if (best.bits !== 32) precision = best.bits;
          PCB.setTarget(best.name);
          view = "pcb";
          draw();
        });
    }
    $("mlForm").onsubmit = update;
    $("mlForm").onchange = update;
    update();
  }
  function pcbPanel() {
    if (!packet) return;
    const r = ranking().find(
      (x) => x.bits === packet.bits && x.name === PCB.design().chip,
    );
    document
      .querySelector("#board .title")
      .insertAdjacentHTML(
        "afterend",
        '<div id="mlPanel" class="card pad between"><div><h2>TinyML · ' +
          esc(model.name) +
          " / " +
          bit(packet.bits) +
          "</h2><p>" +
          (r
            ? size(r.bytes) +
              " weights · " +
              size(r.arena) +
              " RAM · " +
              fmt(r.ms) +
              " ms estimated · " +
              (r.gaps.join(", ") || "Within budgets") +
              (r.accuracy == null ? " · Accuracy unverified" : "")
            : "Unknown target") +
          "</p><p>Model budget only. Firmware simulation runs the board logic. " +
          (canExport()
            ? "C export uses float arithmetic."
            : "C export requires a supported dense classifier up to 50k parameters.") +
          '</p></div><div class="row">' +
          button("Back", "Compare in ML") +
          (canExport() ? button("C", "Save model.h", "dark") : "") +
          button("Remove", "Detach") +
          "</div></div>",
      );
    on("Back", () => {
      section = 1;
      view = "ml";
      draw();
    });
    if (canExport())
      on("C", () => saveLab("model.h", A.header(model, packet.bits)));
    on("Remove", () => {
      packet = null;
      $("mlPanel").remove();
    });
  }
  const limits = {
    cellCap: 0,
    pe: 64,
    buffer: 512,
    clock: 200,
    bw: 800,
    deadline: 100,
    floor: 95,
    goal: "us",
  };
  let runSheet = null;
  const verifiedLayers = new Map();
  function layerChecks(index) {
    if (!verifiedLayers.has(index)) verifiedLayers.set(index, {});
    return verifiedLayers.get(index);
  }
  function designSearch(page) {
    const list = eligible();
    if (!list.length)
      return (page.innerHTML =
        '<div class="card pad"><h2>No eligible layer</h2><p>Use the demo or select a model with readable dense or ungrouped convolution weights.</p></div>');
    if (!list.some(([i]) => i === selected)) selected = list[0][0];
    page.innerHTML =
      '<form id="mlSearch" class="card pad"><div class="between"><h2>Accelerator design space</h2><button class="dark">Run search</button></div><div class="mlFields">' +
      select("Source", "Layer", list, selected) +
      select(
        "Objective",
        "Minimize",
        [
          ["us", "Latency"],
          ["buffer", "Tile memory"],
          ["pe", "MAC units"],
          ["bytes", "I/O traffic"],
          ["mhz", "Clock"],
        ],
        limits.goal,
      ) +
      number("cellCap", "Cell budget · 0 disables", limits.cellCap, 0, 1e9) +
      number("pe", "Max MAC units", limits.pe, 1, 1024) +
      number("buffer", "Tile buffer · B", limits.buffer, 1, 1e9) +
      number("clock", "Clock cap · MHz", limits.clock, 1, 1000) +
      number("bw", "Bandwidth · MB/s", limits.bw, 0.001, 1e8, "any") +
      number(
        "deadline",
        "Layer deadline · µs",
        limits.deadline,
        0.000001,
        1e12,
        "any",
      ) +
      number("floor", "Min weight top-1 · %", limits.floor, 0, 100, "any") +
      '</div><p>Search 2×2, 4×4 and 8×8 arrays at INT4 or INT8 and 50, 100 or 200 MHz. Run synthesis in Array lab to populate generic cell counts. A positive cell budget requires a result from this tab. Clock targets are hypothetical. Layer estimates assume fully overlapped transfers and compute.</p></form><div id="mlSweep"></div>';
    const panel = $("mlSweep");
    function run(e) {
      e?.preventDefault();
      const id = ++runId;
      runSheet = null;
      if (!$("mlSearch").checkValidity()) {
        panel.textContent = "Correct invalid constraints to update the search.";
        return;
      }
      selected = +$("mlSource").value;
      limits.goal = $("mlObjective").value;
      for (const k in limits) if (k !== "goal") limits[k] = +$("ml" + k).value;
      const l = model.layers[selected],
        mat = l.matrix;
      let rows;
      try {
        rows = A.sweep(mat, results, limits, Synthesis.metrics);
      } catch (e) {
        panel.textContent = e.message;
        return;
      }
      const valid = rows.filter((r) => !r.gaps.length),
        best = valid[0],
        checks = layerChecks(selected);
      runSheet = { layer: selected, limits: { ...limits }, rows, checks };
      const key = (r) => r.n + "/" + r.bits;
      const unique = [...new Map(valid.map((r) => [key(r), r])).values()];
      function paint(busy = false) {
        panel.innerHTML =
          '<div class="card pad"><div class="between"><h2>' +
          (best
            ? "First choice · " +
              best.n +
              "×" +
              best.n +
              " INT" +
              best.bits +
              " · " +
              best.mhz +
              " MHz"
            : "No feasible design") +
          "</h2>" +
          (best && !busy
            ? button("Batch", "Verify eligible RTL", "action")
            : "") +
          "</div><p>" +
          esc(l.name) +
          " · " +
          mat.rows +
          " × " +
          mat.k +
          " by " +
          mat.k +
          " × " +
          mat.n +
          " · " +
          valid.length +
          " of 18 eligible · " +
          valid.filter((r) => r.pareto).length +
          " Pareto</p>" +
          (best
            ? stats([
                ["Projected layer", fmt(best.us) + " µs"],
                ["Tile launches", fmt(best.tiles)],
                ["MAC utilization", fmt(best.utilization) + "%"],
                ["Tile buffer", size(best.buffer)],
              ])
            : "") +
          '<p class="mlWarn">Top-1 measures the complete classifier with reconstructed weights only. Integer activations and end-to-end hardware accuracy remain unverified. ' +
          (results[0].accuracy == null
            ? "No labels loaded. A zero floor permits estimates."
            : "") +
          "</p>" +
          '<p role="status">' +
          (busy ? "Running Icarus… " : "") +
          unique.filter((r) => checks[key(r)]?.ok).length +
          " / " +
          unique.length +
          " unique eligible arrays passed. Each check covers one tile with synthetic inputs. Clock variants share RTL.</p>" +
          table(
            [
              "Array",
              "Bits",
              "MHz",
              "Cells",
              "Levels",
              "µs",
              "Cycles",
              "Buffer",
              "Traffic",
              "Top-1",
              "Bound",
              "Fit",
              "RTL",
              "Inspect",
            ],
            rows.map((r, i) => [
              r.n + "×" + r.n,
              r.bits,
              r.mhz,
              fmt(r.synthesis?.cells),
              fmt(r.synthesis?.levels),
              fmt(r.us),
              fmt(r.cycles),
              size(r.buffer),
              size(r.bytes),
              r.accuracy == null ? "—" : fmt(r.accuracy) + "%",
              r.bound,
              r.gaps.join(" · ") || (r.pareto ? "◆ Pareto" : "Eligible"),
              esc(checks[key(r)]?.message || "—"),
              button("Inspect" + i, "Open " + (i + 1)),
            ]),
          ) +
          "<p>◆ No other eligible row improves latency, buffer, MAC count, traffic or clock without a trade-off. Ties use those metrics in order. Open any row to inspect its array in Array lab. The clock is a planning input only.</p><details><summary>Schedule assumptions</summary><p>Count full padded tiles, up to 16 reduction steps each, one reset per tile, no reuse. Each slice writes 32-bit partial sums. An external accumulator combines slices. Timing excludes its overhead, control, requantization and other layers. Buffer covers one input pair and one output tile.</p></details></div>";
        rows.forEach((r, i) =>
          on("Inspect" + i, () => {
            n = r.n;
            precision = r.bits;
            cycle = 0;
            section = 2;
            const c = checks[key(r)];
            if (c) check = { ...c, key: [selected, n, precision].join("/") };
            open();
          }),
        );
        if (best && !busy)
          on("Batch", async () => {
            let engine;
            paint(true);
            try {
              const { Icarus } = await import("./icarus/dist/browser.js");
              engine = await Icarus.load();
              for (const r of unique) {
                if (id !== runId) return;
                const t = A.tile(model, selected, r.n, r.bits);
                const out = RTL.analyze(
                  await engine.run(RTL.options(A.rtl(t), "tb", false)),
                );
                if (id !== runId) return;
                const ok =
                  t.match &&
                  out.status === "Passed" &&
                  out.checks.length === r.pe;
                checks[key(r)] = {
                  ok,
                  message: ok
                    ? "Passed · " + r.pe + " outputs"
                    : "Incomplete · " + out.status,
                };
                paint(true);
              }
            } catch (e) {
              if (id === runId) notice(e.message);
            } finally {
              engine?.terminate();
              if (id === runId) paint();
            }
          });
      }
      paint();
    }
    $("mlSearch").onchange = run;
    $("mlSearch").onsubmit = run;
    run();
  }

  function arrayLab(page) {
    const list = eligible();
    if (!list.length)
      return (page.innerHTML =
        '<div class="card pad"><h2>No supported weight matrix</h2><p>Use a Gemm or MatMul layer with readable embedded FP32 weights. Try Load demo.</p></div>');
    if (!list.some(([i]) => i === selected)) selected = list[0][0];
    const t = A.tile(model, selected, n, precision);
    cycle = Math.min(cycle, t.cycles - 1);
    const key = [selected, n, precision].join("/");
    const status = () =>
      layerChecks(selected)[n + "/" + precision]?.message ||
      (check?.key === key
        ? check.message
        : "RTL has not run for this configuration.");
    page.innerHTML =
      '<div class="card pad"><div class="mlFields">' +
      select("Matrix", "Weight source", list, selected) +
      select(
        "N",
        "Processing elements",
        [2, 4, 8].map((v) => [v, v + " × " + v]),
        n,
      ) +
      select(
        "Bits",
        "Signed precision",
        [
          [4, "INT4"],
          [8, "INT8"],
        ],
        precision,
      ) +
      "</div></div>" +
      stats([
        ["Tile cycles", t.cycles],
        ["Useful MACs", t.useful],
        ["Utilization", fmt((100 * t.useful) / (t.cycles * n * n)) + "%"],
        ["JS reference", t.match ? "Match" : "Mismatch"],
      ]) +
      '<div class="mlSplit"><div class="card pad mlDark"><div class="between"><h2>Partial sums</h2><span id="mlTime"></span></div><div id="mlGrid" style="grid-template-columns:repeat(' +
      n +
      ',1fr)"></div><input id="mlSlider" type="range" min="0" max="' +
      (t.cycles - 1) +
      '" aria-label="Cycle"><div class="between">' +
      button("Play", "▶ Play") +
      "<span>Green · active MAC</span>" +
      button("Step", "Step →") +
      '</div></div><div class="card pad"><h2>Systolic array</h2><p>Signed inputs move right and weights move down. Each cell keeps a 32-bit sum. This test uses synthetic inputs and the first ' +
      t.k +
      " rows × " +
      t.cols +
      ' columns of quantized weights. Unused columns are zero.</p><p>Check the generated SystemVerilog against the direct matrix product with Icarus in this browser.</p><div class="row">' +
      button("Verify", "Verify RTL", "action") +
      button("RTL", "Open in My RTL →") +
      '</div><p role="status" id="mlStatus">' +
      esc(status()) +
      "</p><p>Checks cover one tile, excluding the full network, physical timing and silicon area.</p></div></div>";
    const synthesis = document.createElement("div");
    page.append(synthesis);
    Synthesis.array(synthesis, model, selected, n, precision);
    function paint() {
      const f = t.frames[cycle];
      $("mlGrid").innerHTML = f.sum
        .map((row, i) =>
          row
            .map(
              (v, j) =>
                '<span class="' +
                (f.busy[i][j] ? "hot" : "") +
                '">' +
                v +
                "</span>",
            )
            .join(""),
        )
        .join("");
      $("mlTime").textContent = "Cycle " + (cycle + 1) + " / " + t.cycles;
      $("mlSlider").value = cycle;
      $("mlPlay").textContent = play ? "Pause" : "▶ Play";
    }
    paint();
    function pause() {
      clearInterval(play);
      play = null;
    }
    $("mlSlider").oninput = (e) => {
      pause();
      cycle = +e.target.value;
      paint();
    };
    on("Step", () => {
      pause();
      cycle = (cycle + 1) % t.cycles;
      paint();
    });
    on("Play", () => {
      if (play) pause();
      else {
        if (cycle === t.cycles - 1) cycle = 0;
        play = setInterval(() => {
          if (++cycle === t.cycles - 1) pause();
          paint();
        }, 360);
      }
      paint();
    });
    for (const id of ["N", "Matrix", "Bits"])
      $("ml" + id).onchange = () => {
        n = +$("mlN").value;
        precision = +$("mlBits").value;
        selected = +$("mlMatrix").value;
        cycle = 0;
        open();
      };
    on("RTL", () => {
      view = "rtl";
      draw();
      openRTL(A.rtl(t));
    });
    on("Verify", async () => {
      const id = runId;
      $("mlVerify").disabled = true;
      $("mlStatus").textContent = "Compiling and simulating…";
      let engine;
      try {
        const { Icarus } = await import("./icarus/dist/browser.js");
        engine = await Icarus.load();
        const out = RTL.analyze(
          await engine.run(RTL.options(A.rtl(t), "tb", false)),
        );
        if (id !== runId) return;
        const ok = out.status === "Passed" && out.checks.length === t.n * t.n;
        check = {
          key,
          ok,
          message: ok
            ? "Passed · " + out.checks.length + " outputs matched"
            : "Verification incomplete · " + out.status,
        };
        layerChecks(selected)[n + "/" + precision] = check;
        $("mlStatus").textContent = status();
      } catch (e) {
        if (id === runId) $("mlStatus").textContent = e.message;
      } finally {
        engine?.terminate();
        if (id === runId) $("mlVerify").disabled = false;
      }
    });
  }
  let capacity = 8;
  function memory(page) {
    const labels = [
      "Parameters · billions",
      "Weight bits",
      "Layers",
      "KV heads",
      "Head dimension",
      "Context tokens",
      "Batch size",
      "Cache bits",
      "Extra memory · %",
    ];
    page.innerHTML =
      '<form id="mlMemory" class="card pad"><h2>LLM inference budget</h2><div class="mlFields">' +
      Object.entries(llm)
        .map(([k, v], i) =>
          number(
            k,
            labels[i],
            v,
            k === "overhead" ? 0 : k === "params" ? 0.000001 : 1,
            [1e5, 32, 1024, 2048, 4096, 1e7, 4096, 32, 500][i],
            i === 0 ? "any" : 1,
          ),
        )
        .join("") +
      number("Cap", "Available GiB", capacity, 0.01, 1e7, "any") +
      '</div></form><div id="mlProjection"></div>';
    function refresh(e) {
      e?.preventDefault();
      if (!$("mlMemory").checkValidity())
        return ($("mlProjection").textContent =
          "Enter values within the input limits.");
      for (const k in llm) llm[k] = +$("ml" + k).value;
      capacity = +$("mlCap").value;
      const { weights, kv, total } = M.llm(llm),
        left = capacity * 2 ** 30 - total;
      $("mlProjection").innerHTML =
        stats([
          ["Weights", size(weights)],
          ["KV cache", size(kv)],
          ["Total with overhead", size(total)],
          [left >= 0 ? "Headroom" : "Shortfall", size(Math.abs(left))],
        ]) +
        '<div class="card pad"><h2>Context sweep</h2>' +
        table(
          ["Tokens", "Cache", "Total", "Budget"],
          [0.5, 1, 2, 4].map((x) => {
            const context = Math.max(1, Math.round(x * llm.context)),
              r = M.llm({ ...llm, context });
            return [
              context,
              size(r.kv),
              size(r.total),
              r.total <= capacity * 2 ** 30 ? "Fits" : "Over",
            ];
          }),
        ) +
        "<p>Independent estimate for a dense decoder with a full key and value cache. Two tensors × layers × KV heads × head dimension × tokens × batch × cache bytes. Overhead applies to weights and cache. Actual runtime allocation varies.</p></div>";
    }
    $("mlMemory").oninput = refresh;
    $("mlMemory").onsubmit = refresh;
    refresh();
  }
  function snapshot() {
    return {
      model,
      bytes,
      isDemo,
      results,
      denseSamples,
      includeRows,
      socBrief,
      socPlan,
      settings,
      design,
      targets,
      llm,
    };
  }
  function restore(data) {
    ({
      model,
      bytes,
      isDemo,
      results,
      denseSamples,
      includeRows,
      socBrief,
      socPlan,
    } = data);
    for (const [obj, key] of [
      [settings, "settings"],
      [design, "design"],
      [targets, "targets"],
      [llm, "llm"],
    ])
      Object.assign(obj, data[key]);
    limits.floor = settings.accuracy;
  }
  return {
    open,
    stop,
    ranking,
    pcbPanel,
    system,
    switchStudio,
    snapshot,
    restore,
    setBrief(text) {
      if (
        socBrief !== text ||
        (SocUI.snapshot() && SocUI.snapshot().text !== text)
      ) {
        socBrief = text;
        socPlan = null;
        SocUI.restore(null);
      }
    },
    selectTool: (i) => {
      section = i;
    },
  };
})();

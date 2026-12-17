const PCB = (() => {
  const B = Board,
    E = Electronics;
  const modes = [
    "Design",
    "Wire",
    "Operate",
    "Instruments",
    "Faults",
    "Optimize",
    "Review",
  ];
  let promptText = B.profiles.flow.prompt,
    c = B.generate(promptText),
    base = structuredClone(c),
    mode = "Design",
    value = 0,
    fault = "none",
    rate = 10,
    timer,
    selected = "chip",
    rows = [],
    notes = [];
  function pause() {
    clearInterval(timer);
    timer = null;
  }
  function log(s) {
    notes.unshift(s);
    notes = notes.slice(0, 6);
  }
  function reset() {
    pause();
    fault = "none";
    value = B.profiles[c.type].start;
    rows = [];
    notes = [];
    selected = "chip";
  }
  function install(next) {
    c = next;
    reset();
    mode = "Design";
    open();
  }
  function btn(id, label, cls = "") {
    return (
      '<button type="button" id="bd' +
      id +
      '" class="' +
      cls +
      '">' +
      label +
      "</button>"
    );
  }
  function options(items, current) {
    return items
      .map(
        (k) =>
          "<option " +
          (k === current ? "selected" : "") +
          ">" +
          esc(k) +
          "</option>",
      )
      .join("");
  }
  const on = (id, fn) => ($("bd" + id).onclick = fn);
  const state = () => B.evaluate(c, value, fault);
  const labels = {
    sensor: "S1",
    reset: "SW1",
    chip: "U1",
    led: "D1",
    buzzer: "BZ1",
  };
  function part(id, r) {
    const [x, y] = c.positions[id],
      active = r[id];
    const label = B.parts(c)[id],
      chip = id === "chip";
    const pin = Array.from(
      { length: 9 },
      (_, i) =>
        '<rect x="-71" y="' +
        (-59 + i * 14) +
        '" width="142" height="6" rx="2" fill="#dcb875"/>',
    ).join("");
    const shapes = {
      chip:
        pin +
        '<rect x="-57" y="-73" width="114" height="146" rx="7" fill="#0c111a" stroke="#677178" stroke-width="2"/><rect x="-49" y="-65" width="98" height="130" rx="4" fill="#212936"/><circle cx="-36" cy="-51" r="4" fill="#66768a"/><path d="M-17 -5l9-10h25l-9 10zm0 14 9-10h25L8 9z" fill="#bcf78a"/><text y="36">' +
        label +
        "</text>",
      sensor:
        '<rect x="-42" y="-40" width="84" height="80" rx="9" fill="#193e47" stroke="#7ba8a4"/><circle r="29" fill="#101e27" stroke="#9bb8b7" stroke-width="4"/><path d="M-20 0 H-10 L-4 -14 L5 14 L10 0 H20" fill="none" stroke="#87efde" stroke-width="3"/>',
      reset:
        '<rect x="-28" y="-28" width="56" height="56" rx="7" fill="#bdc7d4"/><circle r="21" fill="#222d38"/><circle r="14" fill="#606d7a"/>',
      led:
        '<circle r="27" fill="#16261f" stroke="#d6cda0" stroke-width="3"/><circle r="19" fill="' +
        (active ? "#ff8153" : "#783e36") +
        '"/><ellipse cx="-6" cy="-7" rx="7" ry="4" fill="#fff" opacity=".4"/>',
      buzzer:
        '<circle r="33" fill="#131820" stroke="#495560" stroke-width="3"/><circle r="11" fill="#05090e" stroke="#363d49"/><text x="-12" y="-13">+</text>' +
        (active
          ? '<path d="M40 -13 Q52 0 40 13 M48 -21 Q68 0 48 21" stroke="#ffbd77" stroke-width="3" fill="none"/>'
          : ""),
    };
    const broken = fault === id || (id === "chip" && fault === "power");
    return (
      '<g data-block="' +
      id +
      '" tabindex="0" role="button" aria-label="' +
      label +
      ' block" transform="translate(' +
      x +
      " " +
      y +
      ')"><rect x="-70" y="' +
      (chip ? -89 : -60) +
      '" width="140" height="' +
      (chip ? 178 : 125) +
      '" fill="transparent" rx="11" stroke="' +
      (broken ? "#ff9572" : selected === id ? "#bafa8d" : "transparent") +
      '" stroke-dasharray="5 5"/>' +
      shapes[id] +
      '<text y="' +
      (chip ? 104 : 58) +
      '" class="bdSilk">' +
      labels[id] +
      " · " +
      (chip ? "Controller" : label) +
      "</text></g>"
    );
  }
  function paint() {
    const r = state(),
      p = B.profiles[c.type],
      svg = $("bdSvg");
    const [x, y] = c.positions.chip;
    const wiring = E.parts(c);
    svg.innerHTML =
      B.nets(c)
        .map(([id, n, port], i) => {
          const connection = wiring.find((a) => a.role === id);
          if (!connection.pin) return "";
          port = connection.pin;
          const [a, b] = c.positions[id],
            sign = a < x ? -1 : 1,
            dy = -56 + connection.index * 22.4;
          const elbow = Math.round((a + x) / 2);
          return (
            '<path d="M' +
            a +
            " " +
            b +
            " H" +
            elbow +
            " V" +
            (y + dy) +
            " H" +
            (x + sign * 60) +
            '" class="bdNet ' +
            (fault === id || fault === "power"
              ? "broken"
              : r[id] || id === "sensor"
                ? "high"
                : "") +
            '"><title>' +
            n +
            " · " +
            port +
            "</title></path>"
          );
        })
        .join("") +
      Object.keys(labels)
        .filter((id) => c[id])
        .map((id) => part(id, r))
        .join("");
    $("bdReading").textContent = (r.reading ?? "—") + " " + p.unit;
    $("bdStatus").textContent = r.status;
    $("bdStatus").className = r.alarm ? "warn" : "";
    $("bdOut").textContent =
      "LED " +
      (c.led ? (r.led ? "ON" : "OFF") : "—") +
      "   /   BZ " +
      (c.buzzer ? (r.buzzer ? "ON" : "OFF") : "—");
    if ($("bdEvents"))
      $("bdEvents").textContent =
        notes.join("\n") || "Change a reading to see events.";
  }
  function update(v) {
    const before = state().status;
    value = v;
    if (state().status !== before)
      log(value + " " + B.profiles[c.type].unit + " · " + state().status);
    paint();
  }
  function inspect(id, activate = false) {
    selected = id;
    if (activate && mode === "Operate" && id === "reset" && fault !== "power") {
      update(0);
      log("Service reset");
    }
    paint();
    const a = E.parts(c).find((a) => a.role === id);
    $("bdSelection").textContent =
      labels[id] +
      " · " +
      (a
        ? a.name + " · " + a.signal + " / " + (a.pin || "Open")
        : c.chip + " · Controller");
  }
  function open() {
    pause();
    c.lab = E.config(c);
    const p = B.profiles[c.type],
      flow = c.type === "flow";
    $("workspace").innerHTML =
      '<div id="board"><div class="between title"><div><h1>PCB Studio</h1><p>Behavioral prototype · Runs on this device</p></div><div class="row">' +
      btn("AI","AI mode") + btn("Load", "Import board") +
      btn("Save", "Export board", "dark") +
      '<input id="bdFile" type="file" accept=".json" hidden></div></div>' +
      '<form id="bdPrompt" class="card"><input aria-label="Describe your alarm" maxlength="300" id="bdText" required><button class="action">Generate board</button></form><div id="bdSamples" class="row">' +
      Object.entries(B.profiles)
        .map(([k, v]) => btn(k, v.name))
        .join("") +
      '<span id="bdMsg" role="status"></span></div>' +
      '<div class="between"><h2>' +
      p.name +
      '</h2><div class="row">' +
      modes.map((k) => btn(k, k, mode === k ? "dark" : "")).join("") +
      "</div></div>" +
      '<div class="bdGrid"><div class="card bdSurface"><div class="between"><span id="bdStatus"></span><strong id="bdReading"></strong><span id="bdOut"></span></div><svg id="bdSvg" viewBox="0 0 720 425" aria-label="Interactive board layout"></svg><div class="between"><span id="bdSelection"></span><span>' +
      (mode === "Design" ? "Drag blocks to move" : "Select a block") +
      '</span></div></div><div id="bdPanel" class="card pad"></div></div>' +
      '<div id="bench9"></div><p>Module-level prototype · Operate uses the behavioral model. Instruments executes an AVR reference. Verify hardware separately. ' +
      (flow
        ? "Usage is a maintenance reminder. It cannot determine whether water is safe."
        : "") +
      "</p></div>";
    on("AI",()=>PCBDesigner.open());
    $("bdText").value = promptText;
    $("bdText").oninput = (e) => (promptText = e.target.value);
    $("bdPrompt").onsubmit = (e) => {
      e.preventDefault();
      try {
        install(B.generate(promptText));
      } catch (err) {
        $("bdMsg").textContent = err.message;
      }
    };
    for (const k in B.profiles)
      on(k, () => {
        promptText = B.profiles[k].prompt;
        install(B.generate(promptText));
      });
    for (const k of modes)
      on(k, () => {
        mode = k;
        open();
      });
    on("Save", () =>
      saveLab(
        "silicon-board.json",
        JSON.stringify({ version: 1, design: c }, null, 2),
      ),
    );
    on("Load", () => $("bdFile").click());
    $("bdFile").onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        if (file.size > 64000) throw Error("Project exceeds 64 KB.");
        const data = JSON.parse(await file.text());
        if (data.version !== 1) throw Error("Unsupported project version.");
        const next = B.validate(data.design);
        next.lab = E.config({ ...next, lab: data.design.lab });
        if (!$("bdFile")) return;
        promptText = "";
        install(next);
      } catch (err) {
        if ($("bdMsg"))
          $("bdMsg").textContent = "Cannot open project. " + err.message;
      }
    };
    const svg = $("bdSvg");
    let drag;
    const point = (e) =>
      new DOMPoint(e.clientX, e.clientY).matrixTransform(
        svg.getScreenCTM().inverse(),
      );
    svg.onpointerdown = (e) => {
      const id = e.target.closest("[data-block]")?.dataset.block;
      if (!id) return;
      if (mode === "Design") {
        const pt = point(e);
        drag = {
          id,
          dx: c.positions[id][0] - pt.x,
          dy: c.positions[id][1] - pt.y,
        };
        svg.setPointerCapture(e.pointerId);
      }
      inspect(id, true);
    };
    svg.onpointermove = (e) => {
      if (!drag) return;
      const pt = point(e),
        clip = (n, min, max) => Math.min(max, Math.max(min, Math.round(n)));
      c.positions[drag.id] = [
        clip(pt.x + drag.dx, 72, 648),
        clip(
          pt.y + drag.dy,
          drag.id === "chip" ? 95 : 72,
          drag.id === "chip" ? 308 : 340,
        ),
      ];
      paint();
    };
    svg.onlostpointercapture =
      svg.onpointerup =
      svg.onpointercancel =
        () => (drag = null);
    svg.onkeydown = (e) => {
      if (e.key === "Enter" && e.target.dataset.block)
        inspect(e.target.dataset.block, true);
    };
    const panel = $("bdPanel");
    if (["Wire", "Optimize", "Instruments"].includes(mode)) {
      instruments(c, mode, value, fault, open);
    } else if (mode === "Operate" && E.checks(c).length) {
      panel.innerHTML =
        "<h2>Resolve wiring first</h2><p>" +
        esc(E.checks(c).join(" ")) +
        "</p>" +
        btn("Repair", "View connections");
      on("Repair", () => {
        mode = "Wire";
        open();
      });
    } else if (mode === "Design") {
      const gaps = B.issues(c);
      panel.innerHTML =
        '<h2>Components</h2><label>Controller<select id="bdChip">' +
        options(B.chips, c.chip) +
        "</select></label><label>Alarm " +
        (c.type === "soil" ? "at or below" : "at or above") +
        " (" +
        p.unit +
        ')<input id="bdLimit" type="number" min="1" max="' +
        p.max +
        '" value="' +
        c.threshold +
        '"></label><div class="bdParts">' +
        Object.entries(B.parts(c))
          .filter(([k]) => k !== "chip" && (k !== "reset" || flow))
          .map(
            ([k, v]) =>
              '<label><input type="checkbox" id="bd' +
              k +
              '" ' +
              (c[k] ? "checked" : "") +
              "> " +
              v +
              "</label>",
          )
          .join("") +
        "</div><p>" +
        (gaps.join(" ") ||
          "Required blocks present. Use Wire for pin assignments and parts prices.") +
        "</p>" +
        (gaps.length
          ? btn("Rescue", "Restore missing blocks", "action")
          : btn("Start", "▶  Try operation", "action"));
      $("bdChip").onchange = (e) => {
        c.chip = e.target.value;
        open();
      };
      $("bdLimit").onchange = (e) => {
        if (e.target.value && e.target.validity.valid) {
          c.threshold = +e.target.value;
          rows = [];
        }
        e.target.value = c.threshold;
        paint();
      };
      for (const id in labels)
        if (id !== "chip" && $("bd" + id))
          $("bd" + id).onchange = (e) => {
            c[id] = e.target.checked;
            reset();
            open();
          };
      if (gaps.length) on("Rescue", () => install(B.rescue(c)));
      else
        on("Start", () => {
          mode = "Operate";
          open();
        });
    } else if (mode === "Operate") {
      panel.innerHTML =
        "<h2>Operation</h2><p>Alarm " +
        (c.type === "soil" ? "≤" : "≥") +
        " " +
        c.threshold +
        " " +
        p.unit +
        " · " +
        B.faults[fault][0] +
        "</p><label>" +
        (flow
          ? "Flow (L per simulated minute)"
          : p.sensor + " (" + p.unit + ")") +
        '<input id="bdLevel" type="range" min="0" max="' +
        (flow ? 100 : p.max) +
        '" value="' +
        (flow ? rate : value) +
        '"><output id="bdNumber">' +
        (flow ? rate : value) +
        "</output></label>" +
        (flow
          ? '<div class="row">' +
            btn("Play", "Start flow", "action") +
            btn("Step", "+1 min") +
            "</div><p>1 real second = 1 simulated minute</p>"
          : "") +
        btn("Trip", "Jump to threshold") +
        (flow && c.reset ? btn("Clear", "Service reset") : "") +
        '<pre id="bdEvents"></pre>';
      $("bdLevel").oninput = (e) => {
        const n = +e.target.value;
        $("bdNumber").textContent = n;
        if (flow) rate = n;
        else update(n);
      };
      const tick = () => update(B.advance(c, value, rate, fault));
      if (flow) {
        on("Step", tick);
        on("Play", () => {
          if (timer) pause();
          else timer = setInterval(tick, 1000);
          $("bdPlay").textContent = timer ? "Pause flow" : "Start flow";
        });
        if (c.reset) on("Clear", () => inspect("reset", true));
      }
      on("Trip", () => {
        if (flow)
          update(B.advance(c, value, Math.max(0, c.threshold - value), fault));
        else {
          $("bdLevel").value = c.threshold;
          $("bdNumber").textContent = c.threshold;
          update(c.threshold);
        }
      });
    } else if (mode === "Faults") {
      panel.innerHTML =
        "<h2>Inject a fault</h2><p>The selected fault stays active in Operation.</p>" +
        Object.entries(B.faults)
          .filter(([k]) => k === "none" || k === "power" || c[k])
          .map(([k, [name]]) =>
            btn("Fault" + k, name, k === fault ? "dark" : ""),
          )
          .join("") +
        "<p>" +
        B.faults[fault][1] +
        "</p>";
      for (const k in B.faults)
        if ($("bdFault" + k))
          on("Fault" + k, () => {
            fault = k;
            if (k === "reset") value = 0;
            log(B.faults[k][0]);
            open();
          });
    } else {
      const checks = B.verify(c),
        diff = B.compare(base, c);
      const old = E.config(base);
      for (const k of ["pins", "choices", "period", "duty", "prices"]) {
        if (JSON.stringify(old[k]) !== JSON.stringify(c.lab[k]))
          diff.push(k + " changed");
      }
      panel.innerHTML =
        "<h2>Model checks</h2>" +
        checks
          .map(
            ([name, ok]) =>
              '<div class="between">' +
              name +
              '<b class="' +
              (ok ? "bdPass" : "bdFail") +
              '">' +
              (ok ? "Pass" : "Gap") +
              "</b></div>",
          )
          .join("") +
        btn("Docs", "Download report") +
        "<h2>RTL cross-check</h2><p>Compare the threshold and fault logic with the model. Supply accumulated usage as the reading.</p>" +
        btn("Check", "Simulate RTL", "action") +
        btn("Export", "Save SystemVerilog") +
        '<p id="bdResult" role="status"></p>' +
        "<h2>Revision changes</h2><p>" +
        esc(diff.join(" · ") || "Matches the saved baseline.") +
        "</p>" +
        btn("Base", "Set baseline") +
        '<h2>Compare observations</h2><p>Import normal-operation CSV with header reading,led,buzzer and 0/1 outputs.</p><input type="file" aria-label="Import measurement CSV" id="bdCsv" accept=".csv"><pre id="bdCompare"></pre>';
      on("Export", () => saveLab("alarm.sv", B.rtl(c)));
      on("Check", async () => {
        const button = $("bdCheck"),
          status = $("bdResult");
        button.disabled = true;
        status.textContent = "Running Icarus Verilog…";
        const opts = RTL.options({ "alarm.sv": B.rtl(c) }, "tb", false);
        let engine;
        try {
          const { Icarus } = await import("./icarus/dist/browser.js");
          engine = await Icarus.load();
          const result = RTL.analyze(await engine.run(opts));
          status.textContent =
            result.status +
            " · " +
            (result.checks.length - result.bad.length) +
            " / " +
            result.checks.length +
            " comparisons matched" +
            (result.status === "Passed"
              ? ""
              : " · " + result.log.slice(0, 180));
        } catch (e) {
          status.textContent = e.message;
        } finally {
          engine?.terminate();
          button.disabled = false;
        }
      });
      on("Docs", () =>
        saveLab(
          "board-review.md",
          B.report(c) +
            "\n\n## Module pin map and estimated prices\n" +
            E.parts(c)
              .map(
                (a) =>
                  "- " +
                  a.name +
                  " · " +
                  a.signal +
                  " → " +
                  (a.pin || "Open") +
                  " · ₹" +
                  a.price,
              )
              .join("\n") +
            "\n" +
            E.checks(c).join("\n") +
            "\n\nBoard planning estimates (mW, mA, mm², ms, INR)\n" +
            JSON.stringify(E.estimate(c)) +
            "\n\n## Changes from baseline\n" +
            (diff.join("\n") || "None") +
            "\n\n## Observation comparison\n" +
            $("bdCompare").textContent,
        ),
      );
      on("Base", () => {
        base = structuredClone(c);
        open();
      });
      const show = () => {
        $("bdCompare").textContent = rows.length
          ? rows.filter((x) => x.errors.length).length +
            " mismatches / " +
            rows.length +
            " rows\n" +
            rows
              .filter((x) => x.errors.length)
              .slice(0, 20)
              .map((x) => "Row " + x.line + " · " + x.errors.join(", "))
              .join("\n")
          : "No measurements loaded.";
      };
      show();
      $("bdCsv").onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const prev = c;
        try {
          if (file.size > 100000) throw Error("CSV exceeds 100 KB.");
          const data = await file.text();
          if (prev !== c || !e.target.isConnected) return;
          rows = B.replay(c, data);
          show();
        } catch (err) {
          rows = [];
          if ($("bdCompare")) $("bdCompare").textContent = err.message;
        }
      };
    }
    inspect(selected);
    MLStudio.pcbPanel();
  }
  return {
    open,
    pause,
    design: () => structuredClone(c),
    snapshot: () => ({ c, base, promptText, mode }),
    restore: (data) => {
      ({ c, base, promptText, mode } = data);
      reset();
    },
    generate: (text) => {
      const next = B.generate(text);
      promptText = text;
      install(next);
    },
    applyAI(next,text) {
      const design={...B.validate(next),lab:E.config(next)};
      if(E.checks(design).length)throw Error("Resolve board conflicts first.");
      c=design;promptText=text;reset();mode="Operate";open();
    },
    useBoard(next) {
      const clean = { ...B.validate(next), lab: E.config(next) };
      if (E.checks(clean).length) throw Error("Resolve board conflicts first.");
      c = clean;
      reset();
      mode = "Wire";
    },
    setTarget(name) {
      c.chip = name;
      mode = "Wire";
      rows = [];
    },
  };
})();

const PCBStudio = (() => {
  const E = Engineer40,
    F = Fab40,
    labels = ["Divider", "Low-pass", "High-pass", "Sensor alarm"];
  let text = E.samples[0],
    worker,
    timer,
    lastSpec;
  const fmt = (n) => Number(n.toPrecision(5));
  function stop() {
    Agent41.stop();
    worker?.terminate();
    worker = null;
    clearTimeout(timer);
  }
  function board(d, layer) {
    const b = d.layouts;
    return `<svg viewBox="-1 -1 ${b.width + 2} ${b.height + 2}" role="img" aria-label="Routed board with ${b.layers} copper layers"><rect width="${b.width}" height="${b.height}" rx=".35" fill="#114537" stroke="#2a6a56" stroke-width=".22"/>
${b.tracks.map((t) => `<path class="copper" d="M${t.x} ${t.y}L${t.u} ${t.v}" stroke="${["#65eab9", "#76bbff", "#d99afa", "#fd9684"][t.layer]}" opacity="${layer < 0 || t.layer === layer ? 1 : 0.08}" stroke-linecap="round" stroke-width=".35"><title>${t.net} · ${F.names(b.layers)[t.layer]}</title></path>`).join("")}
${b.fs.map((f) => `<g transform="translate(${f.x} ${f.y})"><title>${f.ref} · ${F.unit(f)}</title><rect x="${-f.radius + 0.4}" y="-1.35" width="${2 * f.radius - 0.8}" height="${f.pitch + 2.7}" fill="none" stroke="#d5e6d7" stroke-width=".12"/><text text-anchor="middle" y="-2.45" fill="#fff" font-size="1.5" font-family="monospace">${f.ref}</text></g>`).join("")}
${b.pins.map((p) => `<g><title>${p.ref}.${p.pad} · ${p.net}</title><circle cx="${p.x}" cy="${p.y}" r="1" fill="#f4cd78"/><circle cx="${p.x}" cy="${p.y}" r="${p.drill / 2}" fill="#102427"/></g>`).join("")}</svg>`;
  }
  function chart(sim) {
    const a = sim.ac,
      db = (n) => 20 * Math.log10(Math.max(n, 1e-6)),
      y = (n) => 15 - Math.max(-50, db(n)) * 2;
    return `<svg class="curve40" viewBox="0 0 500 145" aria-label="AC gain in dB on logarithmic frequency axis" role="img">
${[0, 20, 40].map((n) => `<path d="M45 ${15 + n * 2}h440" stroke="#dce6e6"/><text x="0" y="${19 + n * 2}">−${n} dB</text>`).join("")}
<path d="M265 10v106" stroke="#a9bcba" stroke-dasharray="3 3"/><polyline fill="none" stroke="#08785e" stroke-width="2.4" points="${a.map(([f, v], i) => [45 + (440 * i) / (a.length - 1), y(v)].join(",")).join(" ")}"/><circle cx="265" cy="${y(a[40][1])}" r="4" fill="#166656"/>
${[0, 40, 80].map((i, j) => `<text x="${[45, 265, 485][j]}" y="137" text-anchor="${["start", "middle", "end"][j]}">${fmt(a[i][0])} Hz</text>`).join("")}</svg>`;
  }
  function open() {
    stop();
    PCB.pause();
    $("projectSave").hidden = $("projectStatus").hidden = true;
    $("workspace").innerHTML =
      `<div class="p39 p40"><div class="between"><div><div class="micro39">PCB STUDIO &nbsp; / &nbsp; 4.2</div><h1>PCB engineer</h1></div><div class="pExamples"><button id="ref42">Bare-chip references</button><button id="agent41" class="primary">Hardware agent</button><button id="a40">Alarm studio</button><button id="m40">Manual studio ↗</button></div></div>
<div class="pGrid"><div class="pPanel"><label>What should the circuit do?<textarea rows="3" maxlength="480" id="q40"></textarea></label><div class="pExamples">${labels.map((label, i) => `<button data-brief="${i}">${label}</button>`).join("")}</div><button id="read40" class="primary39">Interpret brief →</button><div id="fields40"></div><p role="status" id="result40"></p></div>
<div class="pView"><div class="between"><b>Board preview</b><select aria-label="Visible copper" id="l40" hidden></select></div><div id="pSVG"></div><div id="pLegend" class="between"></div></div></div>
<div id="evidence40"></div><details><summary>Training data &amp; limits</summary><p>A neural placement prior learned component origins from eight Adafruit EAGLE layouts. The Metro M0 Express project was held out. Search handles clearances and routing. The generated signal stages use through-hole parts and plated pads for layer changes. The alarm studio uses a separate module adapter. These tools do not design arbitrary ICs, supplies or safety-critical hardware.</p><a href="placement-notices.txt" target="_blank" rel="noopener">Adafruit design credits · CC BY-SA 3.0</a> · <a href="ngspice-COPYING.txt">ngspice licenses</a></details></div>`;
    $("ref42").onclick = ReferenceUI42.open;
    $("agent41").onclick = Agent41.open;
    $("m40").onclick = () => {
      stop();
      draw();
    };
    $("a40").onclick = () => {
      stop();
      PCBDesigner.open();
    };
    $("q40").value = text;
    function clear() {
      stop();
      $("l40").hidden = true;
      $("result40").textContent = "";
      $("pSVG").textContent = "Review your requirements to generate a layout";
      $("pLegend").innerHTML = $("evidence40").innerHTML = "";
    }
    $("q40").oninput = () => {
      text = $("q40").value;
      lastSpec = null;
      clear();
      $("fields40").innerHTML = "";
    };
    function interpret(auto = false) {
      clear();
      $("fields40").innerHTML = "";
      try {
        const spec = lastSpec || E.parse(text);
        if (spec.kind === "alarm") {
          text = E.samples[0];
          PCBDesigner.open($("q40").value);
          return;
        }
        const div = spec.kind === "divider";
        const values = [
          ["input", "Input · V"],
          ["target", div ? "Output ceiling · V" : "Cutoff · Hz"],
          ["width", "Width · mm"],
          ["height", "Height · mm"],
          ...(div ? [["limit", "Current limit · µA"]] : []),
        ];
        $("fields40").innerHTML =
          `<h2>${div ? "Signal divider" : spec.kind === "high" ? "High-pass filter" : "Low-pass filter"}</h2><p>Review interpreted values and defaults. Assumes an ideal input and unloaded output.</p><form id="form40"><div class="pFields">${values.map(([id, label]) => `<label>${label}<input required type="number" step="any" name="${id}" value="${spec[id] ?? ""}" placeholder="Required"></label>`).join("")}<label>Copper layers<select name="layers">${[2, 4].map((n) => `<option ${spec.layers === n ? "selected" : ""}>${n}</option>`).join("")}</select></label></div><button class="primary39">Route &amp; simulate</button></form>`;

        const f = $("form40");
        f.oninput = () => {
          lastSpec = null;
          clear();
        };
        f.onsubmit = (e) => {
          e.preventDefault();
          clear();
          lastSpec = {
            kind: spec.kind,
            ...Object.fromEntries(
              [...new FormData(f)].map(([k, v]) => [k, +v]),
            ),
          };
          start(lastSpec);
        };
        if (![2, 4].includes(spec.layers))
          throw Error("Select 2 or 4 copper layers before continuing.");
        if (!spec.input || !spec.target)
          $("result40").textContent =
            "Fill in the missing " +
            [
              !spec.input && "input voltage",
              !spec.target && (div ? "output ceiling" : "cutoff frequency"),
            ]
              .filter(Boolean)
              .join(" and ") +
            ".";
        else if (auto) f.requestSubmit();
      } catch (e) {
        $("result40").textContent = e.message;
      }
    }
    $("read40").onclick = () => {
      lastSpec = null;
      interpret();
    };
    document.querySelectorAll("[data-brief]").forEach(
      (b) =>
        (b.onclick = () => {
          lastSpec = null;
          text = $("q40").value = E.samples[+b.dataset.brief];
          interpret(true);
        }),
    );
    function start(spec) {
      let d;
      const done = (msg) => {
        stop();
        $("result40").textContent = msg;
      };
      $("result40").textContent = "Searching layouts…";
      worker = new Worker("pcb-worker.js");
      timer = setTimeout(() => done("Timed out. Try a smaller board."), 45000);
      worker.onerror = (e) => done(e.message || "Worker failed");
      worker.onmessage = ({ data: r }) => {
        if (r.error) return done(r.error);
        if (r.d) {
          d = r.d;
          const b = d.layouts;
          $("result40").textContent = "Running local ngspice…";
          const select = $("l40");
          select.hidden = false;
          select.innerHTML = ["All layers", ...F.names(b.layers)]
            .map((name, i) => `<option value="${i - 1}">${name}</option>`)
            .join("");
          select.onchange = () => {
            $("pSVG").innerHTML = board(d, +select.value);
          };
          select.onchange();
          $("pLegend").innerHTML =
            `<span>${b.width} × ${b.height} mm · ${b.layers} layers</span><span>${fmt(b.length)} mm copper</span>`;
          render(d, null);
          return;
        }
        if (r.sim) {
          done(
            r.sim.pass
              ? "DC and AC checks matched."
              : "Simulation mismatch. Review the circuit.",
          );
          render(d, r.sim);
        }
      };
      worker.postMessage(spec);
    }
    interpret(true);
  }
  function circuit(d) {
    const sym = (f) =>
      f.ref[0] === "R"
        ? '<path d="M-42 0H-29l5 -9 10 18 10 -18 10 18 10 -18 10 18 4 -9H42"/>'
        : '<path d="M-42 0H-5M-5 -15V15M5 -15V15M5 0H42"/>';
    const [a, b] = d.list.slice(2);
    return `<svg role="img" aria-label="Signal stage schematic" viewBox="0 0 440 188" class="sketch40">
    <g stroke="#126959" stroke-width="2.3" fill="none">
      <path d="M40 56H131M215 56H398M260 56V63M260 147V155M40 155H398"/>
      <g transform="translate(173 56)">${sym(a)}</g><g transform="translate(260 105) rotate(90)">${sym(b)}</g>
      <path d="M260 155v9m-14 0h28m-22 6h16m-11 6h6"/>
      <circle cx="260" cy="56" r="3" fill="#126959"/>
      ${[40, 398].map((x) => [56, 155].map((y) => `<circle cx="${x}" cy="${y}" r="4" fill="white"/>`).join("")).join("")}
    </g><g fill="#14283b" font-size="13" font-family="monospace"><text x="18" y="34">J1 IN</text><text x="372" y="34">J2 OUT</text>
    <text x="173" y="27" text-anchor="middle">${a.ref} · ${F.unit(a)}</text><text x="287" y="111">${b.ref} · ${F.unit(b)}</text><text x="65" y="143">GND</text></g></svg>`;
  }
  function render(d, sim) {
    const errors = F.inspect(d, sim),
      p = d.pick,
      b = d.layouts,
      div = d.spec.kind === "divider",
      u = div ? "V" : "Hz";
    $("evidence40").innerHTML =
      `<form class="change40" id="change40"><input aria-label="Refine this design" maxlength="180" placeholder="Refine this design, e.g. 4 layers and 45 × 30 mm" required><button>Update design</button></form><div role="status" id="refine40"></div><div class="pPanel"><div class="between"><h2>Engineering review</h2><button id="cad40">KiCad project ↓</button></div>
<div class="pStats"><span><b>${fmt(p.result)} ${u}</b>${div ? "Nominal output" : "Calculated cutoff"}</span><span><b>${fmt(p.low)} – ${fmt(p.high)} ${u}</b>Component tolerance range</span><span><b>${fmt(p.current * 1e6)} µA</b>${div ? "Worst-case DC current" : "Step current bound"}</span></div>
<div class="split40"><div><h2>Parts &amp; connections</h2>${d.list
        .map((f) => {
          const a = E.parts[f.ref[0]];
          return `<div class="pPart"><b>${f.ref} · ${F.unit(f)}</b><span>${f.nets.join(" → ")}</span><a href="${a.url}" target="_blank" rel="noopener">${a.name} ↗</a></div>`;
        })
        .join("")}
${d.correction ? `<p><b>Automatic correction</b> · The closest nominal pair would reach ${div && d.correction.high > d.spec.target ? fmt(d.correction.high) + " V at the tolerance limit" : fmt(d.correction.current * 1e6) + " µA"}. The selected pair stays inside the limit.</p>` : ""}
<p>${d.options} feasible pairs ranked. ${d.rejected} excluded for current or voltage. The router compared ${b.tries} attempts from ${b.placements} candidate placements.</p></div>
<div><h2>Signal path</h2>${circuit(d)}<h2>ngspice · frequency response</h2>${sim ? chart(sim) + `<p>DC output ${fmt(sim.dc)} V · 81 AC samples · ideal components</p>` : "<p>Waiting for simulation…</p>"}</div></div>
<details><summary>Power, temperature &amp; design assumptions</summary><p>Estimated copper drop ≤ ${fmt(d.drop * 1000)} mV using the full routed length, 35 µm copper and 0.35 mm traces. Resistor screening uses 25 °C ambient and an assumed 150 K/W. No enclosure, return plane, parasitic or thermal field model.</p>${d.loads.map((x) => `<p>${x.ref} · ${fmt(x.watts * 1000)} mW · ${fmt(x.temp)} °C screening estimate</p>`).join("")}
${Object.values(E.parts)
  .filter((a) => d.list.some((x) => E.parts[x.ref[0]] === a))
  .map((a) => `<p>${a.name} · ${a.pitch} mm pitch · ${a.limit}</p>`)
  .join("")}</details>
<details><summary>SPICE netlist</summary><pre>${esc(E.deck(d))}</pre></details>
<div class="release40"><h2>Prototype fabrication files</h2><p>${errors.length ? esc(errors.join(" · ")) : "Local clearance, connectivity, power and nominal simulation checks passed."} Confirm component dimensions, loading, stackup and fab rules in KiCad. Validate on hardware before production.</p>
<label><input id="ack40" type="checkbox" ${errors.length ? "disabled" : ""}> I understand this is a prototype requiring independent review.</label><button id="fab40" disabled>Gerber &amp; drill package ↓</button></div></div>`;
    $("change40").querySelector("input").disabled = !sim;
    $("change40").querySelector("button").disabled = !sim;
    $("change40").onsubmit = (ev) => {
      ev.preventDefault();
      try {
        const next = E.parse(ev.target.querySelector("input").value, d.spec);
        const inputs = $("form40").elements;
        if (![2, 4].includes(next.layers))
          throw Error("Only 2 or 4 layers are available.");
        for (const k of Object.keys(next))
          if (inputs.namedItem(k)) inputs.namedItem(k).value = next[k];
        $("form40").requestSubmit();
      } catch (error) {
        $("refine40").textContent = error.message;
      }
    };
    $("ack40").onchange = () => {
      $("fab40").disabled = errors.length > 0 || !$("ack40").checked;
    };
    const download = (fab) =>
      FailureUI.zip(
        F.bundle(d, sim, fab),
        fab ? "prototype-fab.zip" : "signal-stage.zip",
      );
    $("cad40").onclick = () => download(false);
    $("fab40").onclick = () => download(true);
  }
  return { open, stop };
})();

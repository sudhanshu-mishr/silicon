const PCBDesigner = (() => {
  let brief =
      "Low power water purifier alarm after 500 L with ESP32, LED and buzzer",
    goal = "Auto",
    chip = "Auto",
    plan,
    layer = "Both";
  function svg(d) {
    return `<svg role="img" aria-label="Routed passive interface, dimensions in millimetres" viewBox="-2 -2 ${d.width + 4} ${d.height + 4}">
<rect width="${d.width}" height="${d.height}" rx=".2" fill="#115245" stroke="#498d78" stroke-width=".16"/>
${d.traces
  .filter((t) => layer === "Both" || t.back === (layer === "Back"))
  .map(
    (t) =>
      `<path class="copper" d="M${t.x} ${t.y} L${t.u} ${t.v}" stroke="${t.back ? "#88baff" : "#6ddbb1"}" stroke-width="${t.w}" stroke-linecap="round"><title>${t.net}</title></path>`,
  )
  .join("")}
${d.footprints
  .map(
    (
      f,
    ) => `<g transform="translate(${f.x} ${f.y})"><title>${f.ref} · ${f.value}</title>
<rect x="-1.35" y="-1.35" width="2.7" height="7.78" stroke="#dfecdc" fill="none" stroke-width=".12"/>
${f.nets.map((n, i) => `<g transform="translate(0 ${i * f.pitch})"><title>${n}</title><rect x="-.9" y="-.9" width="1.8" height="1.8" rx="${i ? 0.9 : 0}" fill="#ffce78"/><circle r=".5" fill="#122333"/></g>`).join("")}</g>`,
  )
  .join("")}
${d.labels.map(([x, y, l]) => `<text x="${x}" y="${y + 0.34}" fill="white" text-anchor="middle" font-family="monospace" font-size="1.05">${l}</text>`).join("")}</svg>`;
  }
  function open(request) {
    if(request){brief=request;goal=chip='Auto'}
    PCB.pause();
    $("projectSave").hidden = true;
    $("projectStatus").hidden = true;
    const options = (xs, current) =>
      ["Auto", ...xs]
        .map((k) => `<option ${k === current ? "selected" : ""}>${k}</option>`)
        .join("");
    $("workspace").innerHTML =
      `<div class="p39"><div class="between"><div><div class="micro39">PCB STUDIO &nbsp; / &nbsp; AI MODE</div><h1>Design a sensor interface</h1></div><div class="pExamples"><button id="back40">PCB engineer</button><button id="manual39">Manual studio ↗</button></div></div>
<div class="pGrid"><div class="pPanel"><label for="brief39">Describe your board</label><textarea id="brief39" maxlength="400" rows="4"></textarea>
<div class="pExamples">${["Filter", "Temperature", "Moisture"].map((k, i) => `<button data-sample="${i}">${k}</button>`).join("")}</div>
<div class="pFields"><label>Controller<select id="chip39">${options(Board.chips, chip)}</select></label><label>Optimize for<select id="goal39">${options(Object.keys(Electronics.goals), goal)}</select></label></div>
<button class="primary39" id="generate39">Design board →</button>
<p>Passive adapter for external modules. The controller and sensors connect by cable.</p><p id="pStatus" role="status"></p><div id="pSummary"></div>
</div><div class="pView"><div class="between"><b>Board preview</b><select id="layer39" aria-label="Copper layer">${["Both", "Front", "Back"].map((k) => `<option ${layer === k ? "selected" : ""}>${k}</option>`).join("")}</select></div><div id="pSVG"></div><div class="between" id="pLegend"></div></div></div>
<div id="pReview"></div>
<details><summary>Model and design limits</summary><p>Two small neural classifiers trained on 7,200 generated phrases interpret the application and goal. A constraints engine compares module choices. The router builds a fixed two-layer topology for external modules. It cannot design arbitrary circuits or confirm real component compatibility. The physical board includes the headers and capacitors only. Prices and power are planning estimates for the external modules.</p></details></div>`;
    $("brief39").value = brief;
    $("back40").onclick=()=>PCBStudio.open();
    $("manual39").onclick = () => draw();
    const reset = () => {
      plan = null;
      $("pSummary").innerHTML =
        $("pReview").innerHTML =
        $("pLegend").innerHTML =
          "";
      $("pSVG").textContent = "Generate a board to preview its copper layers";
      $("pStatus").textContent = "";
      $("layer39").disabled = true;
    };
    $("brief39").oninput = (e) => {
      brief = e.target.value;
      reset();
    };
    $("goal39").onchange = (e) => {
      goal = e.target.value;
      reset();
    };
    $("chip39").onchange = (e) => {
      chip = e.target.value;
      reset();
    };
    $("layer39").onchange = (e) => {
      layer = e.target.value;
      if (plan) $("pSVG").innerHTML = svg(plan.layout);
    };
    document.querySelectorAll("[data-sample]").forEach(
      (b) =>
        (b.onclick = () => {
          brief = Object.values(Board.profiles)[+b.dataset.sample].prompt;
          $("brief39").value = brief;
          chip = goal = $("chip39").value = $("goal39").value = "Auto";
          generate();
        }),
    );
    function generate() {
      reset();
      try {
        const p = BoardAI.plan(brief, goal, chip),
          d = p.layout,
          c = p.c,
          a = p.pick,
          profile = Board.profiles[c.type];
        const errors = BoardAI.inspect(d);
        if (errors.length) throw Error(errors.join(" "));
        plan = p;
        $("layer39").disabled = false;
        $("pSVG").innerHTML = svg(d);
        $("pLegend").innerHTML =
          `<span>${d.width} × ${d.height} mm</span><span>Front · mint &nbsp; Back · blue</span>`;
        $("pSummary").innerHTML =
          `<h2>${profile.name}</h2><p>${c.chip} · ${d.rail} · ${c.type === "soil" ? "≤" : "≥"} ${c.threshold} ${profile.unit}</p>
<div class="pStats"><span><b>₹${a.cost}</b>Modules</span><span><b>${a.power.toFixed(1)} mW</b>Estimated</span><span><b>${a.period} ms</b>Sample period</span></div><p>${p.goal} · ${p.count} feasible configurations</p>
${p.checks.some((x) => !x[1]) ? '<p class="warn39">Single indicator selected. No backup if it fails.</p>' : ""}
<button id="operate39">Simulate alarm →</button> <button id="zip39">Export KiCad ↓</button>`;
        $("pReview").innerHTML =
          `<div class="pPanel"><h2>Wiring &amp; review</h2><p>Passive adapter only. Use one regulated ${d.rail} rail and external, logic-compatible modules. Pin 1 is positive, pin 2 signal, pin 3 ground.</p>
${d.parts.map((part, i) => `<div class="pPart"><b>J${i * 2 + 1} · ${part.pin}</b><span>→ J${i * 2 + 2} · ${part.name}</span><span>₹${part.price}</span></div>`).join("")}
<p>Local checks passed for pin assignments, routing clearance and connectivity. Verify module pinouts, footprints, current and sensor calibration before fabrication.</p>
${c.type === "flow" ? "<p>Maintenance reminder only. This cannot determine water quality.</p>" : ""}
<details><summary>Behavior checks · ${p.checks.filter((x) => x[1]).length} of ${p.checks.length} passed</summary>${p.checks.map(([name, ok]) => `<p>${ok ? "Pass" : "Review"} · ${name}</p>`).join("")}</details></div>`;
        $("operate39").onclick = () => {
          PCB.applyAI(c, brief);
          draw();
        };
        $("zip39").onclick = () =>
          FailureUI.zip(BoardAI.bundle(p), "silicon-interface.zip");
      } catch (e) {
        $("pStatus").textContent = e.message;
      }
    }
    $("generate39").onclick = generate;
    generate();
  }
  return { open };
})();

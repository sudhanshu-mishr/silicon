const EvidenceUI = (() => {
  const C = Clocked;
  const list = (a) =>
    a.map((x, i) => `<option value="${i}">${esc(x)}</option>`).join("");
  const hex = (x) => "0x" + x.toString(16).padStart(2, "0").toUpperCase();
  function graph(spec, analysis, openNode) {
    const m = Knowledge.current(),
      host = $("evView");
    const rows = [
      ...(analysis?.recipe
        ? [{ r: analysis.recipe, source: "Current run" }]
        : []),
      ...m.recipes
        .filter((r) => JSON.stringify(r) !== JSON.stringify(analysis?.recipe))
        .slice()
        .reverse()
        .map((r) => ({ r, source: "Saved" })),
    ];
    host.innerHTML = `<section class="evCard"><div class="between"><div><div class="kicker">EXPERIENCE GRAPH</div><h2>From failure to regression</h2></div><span class="evTag">${m.recipes.length} saved · ${m.enabled ? "local memory" : "memory off"}</span></div><p>Choose a case to follow the failing signal through the repaired modules. Select a module to inspect its current source.</p>
 ${rows.length ? `<label>Case <select id="evCase">${list(rows.map(({ r, source }) => source + " · " + r.kind + " · " + r.width + "b / " + r.size + " · " + r.signal + " @ " + (r.length - 1)))}</select></label><div id="evPath"></div>` : `<div class="evEmpty">Generate a fault in the workbench to see a live case. Choose <b>Reset + wiring</b> to trace a two-module failure.</div>`}
 <h3>Board constraints</h3>${m.boards.length ? m.boards.map((b) => `<div class="evStrip"><b>${esc(b.profile)}</b> → build ${hex(b.id)} → ${b.matched}/${b.total} matched → ${b.matched === b.total ? (b.energy ? b.energy + " nJ/op" : "eligible") : "excluded"}</div>`).join("") : "<p>No physical replays saved. Architecture IDE links physical evidence by board profile and build ID.</p>"}</section>`;
    if (!rows.length) return;
    function draw() {
      const { r } = rows[+$("evCase").value],
        current = Evidence.compatible(r, spec);
      const related = rows.filter(
        (v) => v.r !== r && v.r.labels.some((i) => r.labels.includes(i)),
      );
      const names = r.labels.map((i) => C.files[i]);
      const constraint =
        r.kind === "FIFO"
          ? r.size + " × " + r.width + " bits"
          : r.kind === "Pipeline"
            ? r.size + " stages · " + r.width + " bits"
            : r.kind === "FSM"
              ? r.size + " clocks"
              : "8N1";
      $("evPath").innerHTML =
        `<div class="evGraph"><div><small>Architecture</small><b>${esc(r.kind)}</b><span>${constraint}</span></div><i>→</i><div><small>First mismatch</small><b>${esc(r.signal)}</b><span>Cycle ${r.length - 1}</span></div><i>→</i><section>${names.map((f, j) => `<button data-source="${r.labels[j]}" ${current ? "" : "disabled"}>${f} ↗</button>`).join("")}</section><i>→</i><div><small>Repair verified</small><b>576 checks</b><span>${names.length === 2 ? "Joint replacement" : "Single module"}</span></div></div>
 <div class="evStrip">${r.labels.length === 2 ? "Both original traces · 144 cycles" : "Original prefix · " + r.length + (r.length === 1 ? " cycle" : " cycles")} · 40 extra stress cycles · Related cases sharing a module · ${related.length}</div>
 <div class="evChips">${related.map((v) => `<button data-related="${rows.indexOf(v)}">${esc(v.r.kind)} · cycle ${v.r.length - 1} ↗</button>`).join("")}</div>
 <p>${current ? "This recipe matches the active configuration. Replaying checks the current editor contents." : "Switch the workbench to the same configuration to replay or inspect these modules."}</p>
 <button id="evBench">Export regression bench</button> ${current ? '<button id="evReplay" class="dark">Run on current RTL →</button>' : ""}`;
      $("evPath")
        .querySelectorAll("[data-source]")
        .forEach((b) => (b.onclick = () => openNode(+b.dataset.source)));
      $("evPath")
        .querySelectorAll("[data-related]")
        .forEach(
          (b) =>
            (b.onclick = () => {
              $("evCase").value = b.dataset.related;
              draw();
            }),
        );
      const stimulus = Evidence.regressions(r, [r])[0].rows;
      $("evBench").onclick = () =>
        saveLab("regression.sv", C.bench(stimulus, true));
      if (current) $("evReplay").onclick = () => openNode(null, r);
    }
    $("evCase").onchange = draw;
    draw();
  }
  async function training() {
    const host = $("evView");
    host.innerHTML =
      '<section class="evCard">Loading local simulation records…</section>';
    try {
      const response = await fetch("./field.json");
      if (!response.ok) throw Error("Simulation records unavailable");
      const data = await response.json();
      if (host !== $("evView") || host.dataset.mode !== "2") return;
      host.innerHTML = `<div class="evCard"><div class="kicker">OPEN RTL &nbsp; / &nbsp; INPUT SELECTION</div><h2>Which byte exposes more faults?</h2><p>Fit eight logistic classifiers on Icarus observations from each upstream design. Rank unseen bytes by the predicted number of detected faults. Each label comes from an injected RTL change.</p>
 <div class="ckControls"><label>Source<select id="evData">${list(data.map((d) => d.title))}</select></label><button class="dark" id="evTrain">Train in browser →</button></div><div id="evResult"></div></div>`;
      function fit() {
        const d = data[+$("evData").value],
          m = Evidence.train(d),
          picked = m.ranking[0];
        $("evResult").innerHTML =
          `<div class="evMetrics"><div><small>Training bytes</small><b>${m.trained}</b></div><div><small>Held out</small><b>${m.tested}</b></div><div><small>First pick · ${hex(picked.x)}</small><b>${picked.hits}/8</b></div><div><small>Random expectation</small><b>${m.baseline.toFixed(2)}/8</b></div></div>
 <p>Each bar is one held-out byte, sorted by predicted coverage. Height shows actual detections. Select a bar to inspect the evidence.</p>
 <div class="evBars">${m.ranking.map((v, i) => `<button aria-label="${hex(v.x)} · ${v.hits} detected" title="${hex(v.x)} · ${v.hits}/8" data-index="${i}" style="height:${8 + v.hits * 11}%"></button>`).join("")}</div><div id="evByte"></div>
 <p>Source · ${esc(d.project)} / ${esc(d.upstream)}<br>Git blob · <code>${esc(d.hash)}</code></p>
 <button id="evWeights">Export trained model</button> <small>Local fit · 32 epochs · synthetic mutations on upstream RTL</small>`;
        const bars = Array.from(host.querySelector(".evBars").children);
        function show(i) {
          const v = m.ranking[i];
          bars.forEach((b, j) => b.setAttribute("aria-pressed", i === j));
          $("evByte").innerHTML =
            `<div class="evStrip"><b>${hex(v.x)}</b> · predicted ${v.score.toFixed(2)} · observed ${v.hits}/8</div><div class="evChips">${d.labels.map((name, k) => `<span class="${(v.mask >> k) & 1 ? "" : "evMiss"}">${(v.mask >> k) & 1 ? "✓" : "×"} ${esc(name)}</span>`).join("")}</div>`;
        }
        bars.forEach((b, i) => (b.onclick = () => show(i)));
        show(0);
        $("evWeights").onclick = () =>
          saveLab(
            "byte-model.json",
            JSON.stringify(
              {
                ...m,
                labels: d.labels,
                source: d.hash,
                schema: "byte-logistic-v1",
              },
              null,
              2,
            ),
          );
      }
      $("evTrain").onclick = fit;
      $("evData").onchange = fit;
      fit();
    } catch (e) {
      if (host.dataset.mode === "2") host.textContent = e.message;
    }
  }
  return { graph, training };
})();

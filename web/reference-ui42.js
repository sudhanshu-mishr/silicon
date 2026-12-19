const ReferenceUI42 = (() => {
  const R = Reference42;
  function copper(b, bindings) {
    const xy = b.traces.flatMap((t) => [t.a, t.b]);
    if (
      !xy.length ||
      xy.some((p) => p.length !== 2 || !p.every(Number.isFinite))
    )
      return "No previewable tracks";
    const axis = (i) => [
      Math.min(...xy.map((p) => p[i]).slice(0, 50000)),
      Math.max(...xy.map((p) => p[i]).slice(0, 50000)),
    ];
    const [x, u] = axis(0),
      [y, v] = axis(1),
      selected = bindings.map((p) => p.label);
    const paths = ["", "", ""];
    for (const t of b.traces) {
      const i = selected.includes(t.net) ? 2 : t.layer === "F.Cu" ? 1 : 0;
      paths[i] += "M" + t.a.join(" ") + "L" + t.b.join(" ");
    }
    return `<svg viewBox="${x - 2} ${y - 2} ${u - x + 4} ${v - y + 4}" aria-label="Routed tracks with selected interface highlighted in gold" role="img">
 ${paths.map((d, i) => `<path d="${d}" stroke="${["#5f9daf", "#5ecdab", "#ffdb78"][i]}" stroke-width="${i === 2 ? 0.42 : 0.17}" fill="none" stroke-linecap="round"/>`).join("")}
 ${[...b.parts].map(([ref, p]) => (p.at.slice(0, 2).length === 2 && p.at.slice(0, 2).every(Number.isFinite) ? `<circle cx="${p.at[0]}" cy="${p.at[1]}" r=".42" fill="#f5f9ff"><title>${esc(ref + " · " + p.value)}</title></circle>` : "")).join("")}</svg>`;
  }
  function open() {
    PCBStudio.stop();
    PCB.pause();
    $("projectSave").hidden = $("projectStatus").hidden = true;
    $("workspace").innerHTML = `<div class="p39 p40 ag41 lab42">
 <div class="between"><div><div class="micro39">PCB STUDIO &nbsp; / &nbsp; 4.2</div><h1>Bare-chip references</h1></div><button id="exit42">Circuit editor</button></div>
 <div class="pGrid">
 <section class="pPanel"><b>Start with a reference</b>
 <p>Bind one peripheral to existing header pins. Generate a KiCad schematic, routed reference board and a MicroPython bench script.</p>
 <label>Chip<select id="chip42"><option value="rp">RP2040 · minimal</option><option value="esp">ESP32-C3FH4 · review only</option></select></label>
 <label>What should the header do?<textarea id="q42" maxlength="400" rows="2">Connect an I2C sensor over two wires</textarea></label>
 <button id="suggest42">Suggest interface</button>
 <p id="hint42" aria-live="polite"></p>
 <label>Confirm interface<select id="port42"><option value="i2c">I²C</option><option value="spi">SPI</option><option value="uart">UART</option><option value="gpio">GPIO input</option></select></label>
 <button class="primary" id="build42">Generate reference</button>
 <details open><summary>Bring edits back from KiCad</summary>
 <p>Choose both edited files for the selected variant. Check the pin map and preserve external edits in a new review ZIP.</p>
 <input aria-label="Edited KiCad pair" id="files42" type="file" multiple accept=".kicad_pcb,.kicad_sch">
 <button id="read42">Compare revision</button>
 </details>
 <details><summary>Local model &amp; evidence</summary><div id="bench42"></div></details>
 </section><section class="pView" id="result42" aria-live="polite"></section></div></div>`;
    const root = $("result42"),
      chip = $("chip42"),
      port = $("port42"),
      q = $("q42"),
      files = $("files42");
    let generation = 0;
    function clear() {
      generation++;
      root.textContent = "Generate or compare a pair for this selection.";
    }
    $("exit42").onclick = PCBStudio.open;
    const bench = BoardRank42.result;
    $("bench42").innerHTML =
      `<p>The local language model routes words to four interface types. It learned word frequencies and continuations from ${Language42.documents} lines across eight SDK documents. The selected chip and interface control generation. Other prompt constraints are not applied.</p>
 <p>The experimental pin ranker trained on ${bench.trainPairs} generated RP2040 fault pairs. On ${bench.testPairs} ESP32-C3 pairs it preferred the original ${bench.wins} times, tied ${bench.ties} times and lost ${bench.losses} times. One held-out board. This model cannot approve exports.</p>
 <p>${Language42.sources.map((s) => `<a target="_blank" rel="noopener" href="${s}">${s.split("/").at(-1)}</a>`).join(" · ")}</p>`;
    function suggest() {
      clear();
      const r = R.interpret(q.value);
      if (r.chosen) port.value = r.chosen;
      $("hint42").textContent =
        (r.chosen
          ? "Suggested " + r.chosen.toUpperCase() + " · confirm below."
          : "Select one interface manually.") +
        " Only the chip and interface selections affect the circuit.";
    }
    $("suggest42").onclick = suggest;
    q.oninput = () => {
      clear();
      $("hint42").textContent = "Run the suggestion again or select manually.";
    };
    chip.onchange = port.onchange = () => {
      clear();
      files.value = "";
    };
    files.onchange = clear;
    async function build(imported) {
      clear();
      const id = generation;
      try {
        const d = R.generate(chip.value, port.value),
          p = R.profiles[d.key];
        if (imported) {
          const items = Array.from(files.files);
          if (items.length !== 2)
            throw Error("Choose one schematic and one PCB together.");
          for (const type of ["sch", "pcb"]) {
            const f = items.find((f) => f.name.endsWith(".kicad_" + type));
            if (!f || f.size > 8000000)
              throw Error(
                "Select the matching .kicad_sch and .kicad_pcb, each under 8 MB.",
              );
            d[type] = await f.text();
          }
          d.imported = true;
        }
        if (id !== generation || !root.isConnected) return;
        const x = R.inspect(d);
        const status = x.issues.length
          ? "Revision conflicts"
          : d.key === "esp"
            ? "Blocked for fabrication"
            : imported
              ? "External edits · rerun checks"
              : "Reference checked in KiCad";
        root.innerHTML = `<div class="between"><b>${p.name}</b><span class="${x.blocked ? "hold42" : "pass42"}">${status}</span></div>
 <div class="copper42">${copper(x, d.bindings)}</div>
 <small>${x.parts.size} footprints · ${x.traces.length} straight segments · gold highlights the interface. Planes and pads omitted.</small>
 <table><thead><tr><th>Signal</th><th>GPIO</th><th>Chip pin</th><th>Header</th></tr></thead><tbody>${d.bindings.map((b) => `<tr><td>${b.role}</td><td>${b.gpio}</td><td>${b.chip}</td><td>${b.header}</td></tr>`).join("")}</tbody></table>
 <p>3.3 V · ${p.power} &nbsp; Ground · ${p.ground}</p>
 ${d.key === "esp" ? '<p class="hold42">11 baseline DRC errors involving antenna copper and USB hole clearance. Check regulator identity and U0 / UO serial labels. Do not fabricate.</p>' : "<p>Original generated variants passed error-level KiCad ERC, DRC and parity checks. No hardware validation.</p>"}
 <p>${x.issues.length ? esc(x.issues.slice(0, 8).join(" · ")) : "Reference pin and value checks matched."}</p>
 <p>${esc(x.changes.slice(0, 10).join(" · "))}</p>
 <details><summary>Baseline report and bench script</summary><pre>${esc(x.baseline + "\\n" + R.firmware(d))}</pre><a target="_blank" rel="noopener" href="${R.source(d.key).url}">Upstream reference ↗</a></details>
 <p>Browser checks compare bindings, pads and values. They cannot prove wire continuity or clearances. Review any changes in KiCad before use.</p>
 <button class="primary" id="zip42" ${x.issues.length ? "disabled" : ""}>Download ${d.key === "esp" ? "diagnostic" : "review"} ZIP</button>`;
        $("zip42").onclick = () =>
          FailureUI.zip(R.bundle(d), d.key + "-" + d.topic + "-review.zip");
      } catch (e) {
        if (generation === id) root.textContent = e.message;
      }
    }
    $("build42").onclick = () => build(false);
    $("read42").onclick = () => build(true);
    suggest();
    build(false);
  }
  return { open };
})();

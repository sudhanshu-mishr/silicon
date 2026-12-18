const Agent41 = (() => {
  const E = Carrier41,
    el = (id) => document.getElementById(id + "41");
  let worker, timer;
  function stop() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }
  function preview(b) {
    return `<svg viewBox="-1 -1 ${b.W + 2} ${b.H + 2}" role="img" aria-label="Two layer carrier with sensor header on the left">
<rect width="${b.W}" height="${b.H}" rx=".4" fill="#103e36"/>
${b.tracks.map((t) => `<path d="M${t.a.join(" ")}L${t.b.join(" ")}" fill="none" stroke="${t.layer === "F.Cu" ? "#75f5bf" : "#82bcff"}" stroke-width="${t.width || b.width}" stroke-linecap="round"><title>${t.net}</title></path>`).join("")}
${b.parts
  .map(({ ref, pads }) => {
    const [x, y] = pads[0].xy,
      [u, v] = pads.at(-1).xy;
    return (
      `<rect x="${Math.min(x, u) - 1.2}" y="${y - 1.2}" width="${Math.abs(u - x) + 2.4}" height="${v - y + 2.4}" fill="none" stroke="#a5cbbb" stroke-width=".1"/>
<text x="${x - 1}" y="${y - 1.4}" font-size="1.1" fill="white">${ref}</text>` +
      pads
        .map(
          ({ xy, num, net }) =>
            `<g><title>${ref}.${num} · ${net || "unused"}</title><rect x="${xy[0] - 0.9}" y="${xy[1] - 0.9}" width="1.8" height="1.8" rx="${num === 1 ? 0 : 0.9}" fill="#f8cf83"/><circle cx="${xy[0]}" cy="${xy[1]}" r="${b.drill / 2}" fill="#0c2633"/></g>`,
        )
        .join("")
    );
  })
  .join("")}
<text x="${23 + b.desc.span / 2}" y="${b.H / 2}" font-size="2" text-anchor="middle" fill="#e1fff1">${b.s.board === "esp" ? "ESP32-C3" : "RP2040"}</text></svg>`;
  }
  async function readFile(file) {
    if (file.size > 12000000) throw Error("Choose a file under 12 MB.");
    if (!/\.pdf$/i.test(file.name)) return file.text();
    const pdf = await import("./pdf.min.mjs");
    pdf.GlobalWorkerOptions.workerSrc = "./pdf.worker.min.mjs";
    const task = pdf.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      isEvalSupported: false,
      useSystemFonts: true,
    });
    try {
      const doc = await task.promise;
      let text = "";
      for (let i = 1; i <= Math.min(60, doc.numPages); i++) {
        const page = await doc.getPage(i),
          content = await page.getTextContent();
        text +=
          content.items
            .map((item) => item.str + (item.hasEOL ? "\n" : " "))
            .join("") + "\n";
        if (text.length > 300000) break;
      }
      return text;
    } finally {
      await task.destroy();
    }
  }
  function open() {
    PCBStudio.stop();
    PCB.pause();
    $("projectSave").hidden = $("projectStatus").hidden = true;
    $("workspace").innerHTML = `<div class="p39 p40 ag41">
 <div class="between"><div><div class="micro39">PCB STUDIO &nbsp; / &nbsp; 4.1 PREVIEW</div><h1>Hardware agent</h1></div><button id="back41">Circuit editor</button></div>
 <div class="pGrid"><section class="pPanel">
 <b>Describe a temperature monitor</b>
 <p>USB-powered Pico or ESP32-C3-DevKitM-1 · SHT31 breakout · optional red LED. Local, rule-based design session.</p>
 <div id="log41" aria-live="polite"></div>
 <form id="chat41"><textarea required maxlength="1200" rows="3" aria-label="Design brief or revision" id="input41"></textarea>
 <div class="pExamples"><button type="button" id="pico41">Pico example</button><button type="button" id="esp41">ESP32 example</button><button type="button" id="reset41">Reset</button></div>
 <button class="primary" id="apply41">Apply brief</button></form>
 <details><summary>Sensor datasheet</summary><p>Local text PDF (first 60 pages) or TXT. Check each proposed limit against the original operating table. Scans and complex tables may be missed.</p>
 <input type="file" accept=".pdf,.txt" id="file41" aria-label="Sensor datasheet">
 <textarea maxlength="300000" rows="3" id="data41" aria-label="Datasheet excerpt" placeholder="VDD 2.15 to 5.5 V"></textarea>
 <button id="extract41">Find constraints</button><div id="facts41"></div></details>
 <details><summary>Fabricator and bus feedback</summary>
 <label>Minimum trace · mm<input type="number" min="0.01" step="0.01" id="trace41" value="0.30"></label>
 <label>Minimum drill · mm<input type="number" min="0.01" step="0.01" id="hole41" value="1.00"></label>
 <p>For measured bus capacitance, send a revision such as “220 pF”.</p></details>
 <button id="rerun41">Rebuild with constraints</button>
 </section><section class="pView" id="result41" aria-live="polite"></section></div>
 <details><summary>Model and review limits</summary><p>Eight licensed Adafruit layouts trained the placement prior. One was held out. It ranks three legal resistor positions. Board topology and language rules are authored. Only the facts you select enter the review ZIP. Nothing is uploaded or used for training.</p></details></div>`;
    el("back").onclick = PCBStudio.open;
    const root = el("result"),
      log = el("log"),
      input = el("input"),
      facts = el("facts");
    let state = {},
      fields = [],
      version = 0;
    input.oninput = () => {
      const zip = el("zip");
      if (zip) {
        clear();
      }
    };
    const clear = () => {
      stop();
      root.textContent =
        "Apply your brief or rebuild to check the revised constraints.";
    };
    function add(q) {
      if (log.children.length > 39) log.firstElementChild.remove();
      const p = document.createElement("p");
      p.textContent = q;
      log.append(p);
      log.scrollTop = log.scrollHeight;
    }
    function run() {
      clear();
      const issues = E.needs(state);
      if (issues.length) {
        root.textContent = issues.join(" ");
        add(issues[0]);
        return;
      }
      try {
        const rules = {};
        for (const id of ["trace", "hole"]) {
          if (!el(id).value || !el(id).checkValidity())
            throw Error("Enter valid positive shop limits in mm.");
          rules[id] = Number(el(id).value);
        }
        const b = E.build(
          state,
          fields.filter((f, i) => el("pick" + i)?.checked),
          rules,
        );
        const s = b.s,
          d = b.desc;
        root.innerHTML = `<div class="between"><b>${d.name}</b><small>2 layers</small></div>
 <div class="board41">${preview(b)}</div>
 <small>${b.W.toFixed(2)} × ${b.H.toFixed(2)} mm · green front / blue back</small>
 <p><b>Power</b> · USB on development board → 3.3 V rail</p>
 <p><b>Sensor</b> · SHT31 ${b.address} · SDA GP${d.sda} / SCL GP${d.scl} · ${b.khz} kHz · ${s.pf} pF · 2 × ${b.best.r} Ω</p>
 <p><b>Firmware</b> · serial every ~${s.period} s${s.led ? ` · LED GP${d.led} ${s.low ? "below" : "above"} ${s.limit} °C` : " · LED omitted"}</p>
 <p><b>J1</b> · ${b.parts[2].pads.map((p) => p.net).join(" → ")} from top</p>
 <p id="sim41">Checking the pull-up transient in ngspice…</p>
 <details><summary>Compare pull-ups and inspect firmware</summary><p>Estimated 30–70% rise with +1% resistance</p>${b.candidates.map((c) => `<div>${c.r} Ω · ${c.ns.toFixed(1)} ns · ${c.ns <= (b.khz === 400 ? 300 : 1000) ? "within budget" : "too slow"}</div>`).join("")}<pre id="source41"></pre></details>
 <p>Review prototype only. Confirm <a href="${d.source}" target="_blank" rel="noopener">board pinout</a>, external sensor without pull-ups, address, header fit and all requirements before use. No board-level or hardware validation.</p>
 <label><input id="review41" type="checkbox"> I checked the interpreted scope and pin map.</label>
 <button id="zip41" class="primary" disabled>Download KiCad + MicroPython</button>`;
        el("source").textContent = E.firmware(b);
        add(
          [
            d.name + " · " + b.khz + " kHz · " + b.best.r + " Ω",
            ...b.changes,
          ].join(" "),
        );
        const sim = el("sim"),
          zip = el("zip"),
          review = el("review");
        const current = (worker = new Worker("bus41.js"));
        function finish({ ns, error }) {
          if (worker !== current) return;
          stop();
          if (error) {
            sim.textContent = error;
            return;
          }
          sim.textContent =
            "ngspice · " +
            ns.toFixed(1) +
            " ns rise / " +
            (b.khz === 400 ? 300 : 1000) +
            " ns limit · ideal RC line only";
          review.onchange = () => (zip.disabled = !review.checked);
          zip.disabled = !review.checked;
          zip.onclick = () =>
            FailureUI.zip(
              E.bundle(b, ns),
              "silicon-" + s.board + "-review.zip",
            );
        }
        current.onmessage = (e) => finish(e.data);
        current.onerror = () =>
          finish({ error: "Simulation worker failed. Rebuild to retry." });
        timer = setTimeout(
          () => finish({ error: "Transient simulation timed out." }),
          20000,
        );
        current.postMessage(b);
      } catch (e) {
        root.textContent = e.message;
        add(e.message);
      }
    }
    el("chat").onsubmit = (e) => {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      state = E.discuss(state, q);
      add("You · " + q);
      input.value = "";
      input.placeholder =
        "Try “switch to ESP32”, “no LED” or “every 10 seconds”";
      el("apply").textContent = "Apply revision";
      run();
    };
    el("rerun").onclick = run;
    el("reset").onclick = open;
    for (const id of ["pico", "esp"])
      el(id).onclick = () => {
        clear();
        input.value =
          id === "pico"
            ? E.sample
            : E.sample.replace("a Pico", "an ESP32-C3-DevKitM-1");
        input.focus();
      };
    function invalidate() {
      clear();
      fields = [];
      facts.replaceChildren();
    }
    el("data").oninput = () => {
      version++;
      invalidate();
    };
    for (const id of ["hole", "trace"]) el(id).oninput = clear;
    el("extract").onclick = () => {
      invalidate();
      fields = E.extract(el("data").value);
      facts.textContent = fields.length
        ? "Select verified constraints, then rebuild."
        : "No supported limits found. Paste the operating range manually.";
      fields.forEach((f, i) => {
        const label = document.createElement("label"),
          box = document.createElement("input");
        box.type = "checkbox";
        box.id = "pick" + i + "41";
        box.onchange = clear;
        label.append(box, f.kind + " · " + f.line);
        facts.append(label);
      });
    };
    el("file").onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      invalidate();
      const seq = ++version;
      el("data").value = "";
      facts.textContent = "Reading locally…";
      try {
        const text = await readFile(file);
        if (root.isConnected && seq === version) {
          el("data").value = text.slice(0, 300000);
          el("extract").click();
        }
      } catch (err) {
        if (seq === version) facts.textContent = err.message;
      }
    };
    input.value = E.sample;
    root.textContent =
      "Apply the sample or write your own brief. I’ll ask about missing details before routing.";
  }
  return { open, stop };
})();

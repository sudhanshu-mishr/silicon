const SocUI = (() => {
  let draft,
    engine,
    epoch = 0,
    timer;
  function stop() {
    epoch++;
    clearTimeout(timer);
    engine?.terminate();
    engine = null;
  }
  function open(page, { model, samples, brief, preferred, stats, table, fmt }) {
    page.innerHTML =
      '<div class="between"><div><h2>Firmware</h2><p>RV32I subset · 512 B instruction ROM · 1 KiB RAM · memory-mapped accelerator</p></div><button id="scDesign">Chip architect</button></div>' +
      '<div class="card pad advStack advHero"><div class="row" id="scExamples"></div><label>System brief<textarea id="scBrief" rows="2" maxlength="600"></textarea></label><div class="row"><button id="scBuild" class="dark">Generate system</button><span>Regenerating replaces the firmware editor.</span></div></div><div id="scState" role="status"></div><div id="scSystem" class="advStack"></div>';
    const input = $("scBrief"),
      status = $("scState"),
      box = $("scSystem");
    input.value =
      draft?.origin === brief && draft
        ? draft.text
        : brief || Architect.examples[0];
    const hex = (n) => "0x" + n.toString(16).padStart(3, "0");
    function invalidate() {
      draft = { origin: brief, text: input.value };
      stop();
      box.replaceChildren();
      status.textContent = "Generate a system for this brief.";
    }
    input.oninput = invalidate;
    ["Alarm", "Average", "Dot product", "Current classifier"].forEach(
      (name, i) => {
        const b = document.createElement("button");
        b.textContent = name;
        b.onclick = () => {
          input.value = Architect.examples[i];
          invalidate();
        };
        $("scExamples").append(b);
      },
    );
    $("scDesign").onclick = () => $("mlTab10").click();
    function build(resume = false) {
      const prior = resume === true && draft?.origin === brief ? draft : null;
      invalidate();
      try {
        const design = Architect.compile(input.value, model, samples),
          plan =
            (input.value === brief &&
              design.eligible.find(
                (p) =>
                  p.lanes === preferred?.lanes && p.pipe === preferred.pipe,
              )) ||
            design.eligible[0],
          first = design.build(plan).core.report;
        const initial = Soc.make(design, plan, 0);
        box.innerHTML =
          '<div class="card pad advStack"><h2>' +
          esc(design.description) +
          '</h2><div class="denseFlow"><span>Program ROM</span> → <span>RV32 CPU</span> ↔ <span>32-bit bus</span> ↔ <span>RAM · Timer · GPIO · MAC</span></div>' +
          stats([
            [
              "MAC lanes",
              plan.lanes + (plan.pipe ? " · registered" : " · direct"),
            ],
            ["Format", first.bits + "b / F" + first.frac],
            ["Core cycles", plan.cycles],
            ["FPGA", initial.target.toUpperCase()],
          ]) +
          "<details><summary>Address map and instruction set</summary>" +
          table(["Bytes", "Mode", "Peripheral"], Soc.registers) +
          "<p>Separate instruction ROM. Use x0 through x31, ADDI, ADD, SUB, XOR, OR, AND, LW, SW, BEQ, BNE and EBREAK. Use labels for branches. Misaligned or unmapped accesses halt with a trap. EBREAK ends the test. This educational core has no OS, interrupts or external sensor drivers.</p></details></div>" +
          '<div class="mlSplit"><div class="card pad advStack"><div class="between"><h2>Assembly editor</h2><button id="scRestore">Restore generated code</button></div><textarea id="scCode" aria-label="Assembly editor" spellcheck="false" rows="18" maxlength="8192"></textarea><div class="row"><button class="dark" id="scRun">Assemble &amp; simulate</button><button hidden id="scStop">Stop</button><button id="scAll">Run all vectors</button><button id="scCompare">Compare accelerators</button></div></div>' +
          '<div class="card pad advStack"><label>Boot vector<select id="scVector">' +
          Array.from(
            { length: first.count },
            (_, i) =>
              '<option value="' + i + '">Vector ' + (i + 1) + "</option>",
          ).join("") +
          '</select></label><div id="scData"></div><p>Raw signed words. GPIO returns a class index or scalar score. Each simulation starts with initialized RAM.</p><div id="scSummary" role="status"></div></div></div><div id="scResults" class="advStack"></div>';
        const code = $("scCode"),
          vector = $("scVector"),
          out = $("scResults"),
          summary = $("scSummary");
        code.value = prior?.code ?? initial.program;
        vector.value = String(
          prior?.index < first.count
            ? prior.index
            : design.spec.kind === "alarm"
              ? 3
              : 0,
        );
        function remember() {
          draft = {
            origin: brief,
            text: input.value,
            code: code.value,
            edited: code.value !== initial.program,
            index: +vector.value,
          };
        }
        remember();
        const project = (i) => Soc.make(design, plan, i, code.value);
        function lock(b) {
          for (const x of [
            code,
            vector,
            $("scRestore"),
            $("scRun"),
            $("scAll"),
            $("scCompare"),
            $("scMap"),
          ])
            if (x) x.disabled = b;
          $("scStop").hidden = !b;
        }
        function reset() {
          remember();
          stop();
          lock(false);
          out.replaceChildren();
          summary.textContent = "Ready to boot.";
          const p = Soc.make(design, plan, +vector.value);
          $("scData").innerHTML =
            "<h3>Input words</h3><p>" +
            p.inputs.join(" · ") +
            "</p><h3>Expected RAM scores</h3><p>" +
            p.scores.join(" · ") +
            "</p><h3>Expected GPIO</h3><strong>" +
            p.gpio +
            "</strong>";
        }
        reset();
        vector.onchange = reset;
        code.oninput = () => {
          remember();
          stop();
          out.replaceChildren();
          summary.textContent = "Firmware changed. Reassemble to verify.";
        };
        $("scRestore").onclick = () => {
          code.value = initial.program;
          reset();
        };
        $("scStop").onclick = () => {
          reset();
          summary.textContent = "Stopped.";
        };
        status.textContent =
          "Generated " +
          initial.listing.length +
          " instructions. Simulation checks inputs, completion, RAM writes, scores and GPIO.";
        async function run(all, compare = false) {
          reset();
          lock(true);
          const id = epoch;
          try {
            const start = +vector.value;
            let p = project(start),
              trace,
              mapped;
            const { Icarus } = await import("./icarus/dist/browser.js");
            if (id !== epoch) return;
            const iv = await Icarus.load();
            if (id !== epoch) {
              iv.terminate();
              return;
            }
            engine = iv;
            const order = all
              ? Array.from(
                  { length: first.count },
                  (_, i) => (i + start) % first.count,
                )
              : [start];
            let checked = 0,
              passed = 0;
            for (const index of order) {
              summary.textContent =
                "Booting vector " + (index + 1) + " · " + passed + " passed";
              const current = project(index);
              const output = RTL.analyze(
                await iv.run(
                  RTL.options(
                    { ...current.files, "tb.sv": current.bench },
                    "tb",
                    false,
                  ),
                ),
              );
              if (id !== epoch) return;
              const t = Soc.verify(current, output);
              checked += t.checks;
              if (!t.ok || index === start) {
                p = current;
                trace = t;
                vector.value = String(index);
                remember();
              }
              if (!t.ok) break;
              passed++;
            }
            const audit = Evidence.audit(p, trace);
            const comparisons = [];
            if (compare) {
              for (const choice of design.eligible.slice(0, 8)) {
                summary.textContent =
                  "Comparing accelerator " +
                  (comparisons.length + 1) +
                  " of " +
                  Math.min(8, design.eligible.length);
                const trial = Soc.make(design, choice, start, code.value);
                const result = await iv.run(
                  RTL.options(
                    { ...trial.files, "tb.sv": trial.bench },
                    "tb",
                    false,
                  ),
                );
                if (id !== epoch) return;
                const t = Soc.verify(trial, RTL.analyze(result)),
                  review = Evidence.audit(trial, t);
                comparisons.push({
                  name:
                    choice.lanes +
                    (choice.lanes === 1 ? " lane · " : " lanes · ") +
                    (choice.pipe ? "registered" : "direct"),
                  cycles: t.cycles,
                  wait: review.wait,
                  ok: t.ok && !review.notes.length,
                });
              }
            }
            const fastest = comparisons
              .filter((c) => c.ok)
              .sort((a, b) => a.cycles - b.cycles)[0];
            const show = trace.events,
              fail = trace.trap
                ? "CPU trap"
                : trace.cycles == null
                  ? "Simulation incomplete"
                  : "Verification failed";
            summary.textContent =
              (trace.ok ? "Passed" : fail) +
              " · " +
              passed +
              "/" +
              order.length +
              " vectors · " +
              checked +
              " checks · trace for vector " +
              (p.index + 1) +
              Intelligence.firmware(trace, design);
            if (p.index !== start)
              $("scData").textContent =
                "Failing inputs " +
                p.inputs.join(", ") +
                " · expected scores " +
                p.scores.join(", ") +
                " · GPIO " +
                p.gpio;
            out.innerHTML =
              '<div class="card pad advStack">' +
              stats([
                ["System cycles", trace.cycles ?? "—"],
                ["MAC cycles", plan.cycles],
                ["Final PC", trace.pc == null ? "—" : hex(trace.pc)],
                ["Bus events", show.length],
              ]) +
              '<div class="row"><button id="scRTL">Inspect RTL</button>' +
              (trace.ok
                ? '<button class="dark" id="scZip">Download SoC ZIP</button><button id="scMap">Synthesize SoC</button>'
                : "") +
              '</div><p id="scMapped">Export includes firmware, selected input, weights, testbench and trace. Target synthesis checks resources only. Pin assignment and timing are outside this preview.</p>' +
              (!trace.ok
                ? "<pre>" + esc(trace.log.slice(-1400)) + "</pre>"
                : "") +
              `<div class="evStrip"><b>RV32 → accelerator review</b><p>${audit.wait === null ? "No complete launch and ready interval." : "Launch at cycle " + audit.launch + " · completion observed at " + audit.ready + " · " + audit.wait + " cycles in between. " + (audit.other === null ? "" : "Remaining system cycles · " + audit.other)}</p>${
                audit.notes.length
                  ? audit.notes
                      .slice(0, 8)
                      .map(
                        (n) =>
                          "<p>" +
                          (n.line ? "Assembly line " + n.line + " · " : "") +
                          esc(n.text) +
                          "</p>",
                      )
                      .join("")
                  : "The observed input writes, start, completion, scores and GPIO agree with the expected transaction sequence."
              }</div>` +
              (comparisons.length
                ? `<h2>Same firmware · same vector</h2>${table(
                    [
                      "MAC configuration",
                      "Total cycles",
                      "Launch to ready",
                      "Review",
                    ],
                    comparisons.map((c) => [
                      c.name,
                      c.cycles ?? "—",
                      c.wait ?? "—",
                      c.ok ? "Pass" : "Investigate",
                    ]),
                  )}<p>${
                    fastest
                      ? "Lowest passing cycle count · " +
                        comparisons
                          .filter((c) => c.ok && c.cycles === fastest.cycles)
                          .map((c) => c.name)
                          .join(" and ") +
                        " (" +
                        fastest.cycles +
                        ")"
                      : "No candidate passed all checks."
                  } ${comparisons.length === 1 ? "Relax lane or pipeline constraints to compare more designs." : ""} Clock frequency and physical timing are unmeasured.</p>`
                : "") +
              '<h2>Bus trace</h2><p>Successful polling reads are shown once ready. Waiting polls are omitted.</p><div class="scTrace">' +
              table(
                ["Cycle", "PC", "Instruction", "Access", "Address", "Word"],
                show.map((e) => [
                  e.cycle,
                  hex(e.pc),
                  esc(p.listing[e.pc / 4]?.s || ""),
                  e.op,
                  hex(e.address),
                  e.value,
                ]),
              ) +
              "</div>" +
              "<details><summary>Machine code</summary>" +
              table(
                ["PC", "Word", "Assembly"],
                p.listing.map((x) => [hex(x.pc), x.hex, esc(x.s)]),
              ) +
              "</details></div>";
            $("scRTL").onclick = () => {
              view = "rtl";
              draw();
              openRTL({ ...p.files, "tb.sv": p.bench });
            };
            if (trace.ok) {
              $("scZip").onclick = () =>
                saveLab(
                  "silicon-soc.zip",
                  Soc.archive(fflate, p, trace, mapped),
                );
              $("scMap").onclick = () => {
                lock(true);
                const token = ++epoch,
                  el = $("scMapped");
                el.textContent = "Synthesizing CPU, accelerator and memories…";
                const finish = (msg) => {
                  if (token !== epoch) return;
                  stop();
                  lock(false);
                  el.textContent = msg;
                };
                try {
                  const w = (engine = new Worker("./fpga-worker.js"));
                  timer = setTimeout(
                    () => finish("Mapping timed out."),
                    240000,
                  );
                  w.onerror = (e) => finish(e.message || "Mapping failed.");
                  w.onmessage = ({ data: d }) => {
                    if (token !== epoch) return;
                    if (d.error) finish(d.error);
                    if (d.mapped) {
                      mapped = d.mapped;
                      const u = mapped.use;
                      finish(
                        "Mapped · " +
                          fmt(u.lut) +
                          " LUT4 · " +
                          fmt(u.ff) +
                          " FF · " +
                          u.dsp +
                          " DSP · " +
                          u.bram +
                          " BRAM · " +
                          (mapped.gaps.length
                            ? "Over capacity " + mapped.gaps.join(", ")
                            : "Within resource counts") +
                          ". Netlist included in ZIP.",
                      );
                    }
                  };
                  w.postMessage({
                    jobs: [
                      { files: p.files, command: p.command, target: p.target },
                    ],
                  });
                } catch (e) {
                  finish(e.message);
                }
              };
            }
          } catch (e) {
            if (id === epoch) summary.textContent = e.message;
          } finally {
            if (id === epoch) {
              stop();
              lock(false);
            }
          }
        }
        $("scRun").onclick = () => run(false);
        $("scAll").onclick = () => run(true);
        $("scCompare").onclick = () => run(false, true);
      } catch (e) {
        status.textContent = e.message;
      }
    }
    $("scBuild").onclick = build;
    build(true);
  }
  return {
    open,
    stop,
    snapshot: () => draft,
    restore: (d) => {
      draft = d;
    },
  };
})();

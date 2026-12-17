const ReviewUI = (() => {
  let key = "demo",
    last,
    custom;
  const showCheck = (f) =>
    f
      ? `${esc(f.signal)} at cycle ${esc(f.cycle)} · expected ${esc(f.expected)}, observed ${esc(f.actual)}`
      : "Check signature changed";
  const diff = (c) =>
    c.edits
      .map(
        (e) =>
          `<div class="rDiff"><small>Line ${e.line}</small><code>− ${esc(e.before.trim())}</code><code>+ ${esc(e.after.trim())}</code></div>`,
      )
      .join("");
  function show(rows) {
    last = rows;
    const total = (set, k) => set.filter((r) => r[k]).length;
    const group = (name, set) =>
      `<h2>${name}</h2><div class="rChart">${["previous", "winner"].map((k, i) => `<div>v3.${8 + i}<span><i style="width:${(100 * total(set, k)) / set.length}%"></i></span><b>${total(set, k)} / ${set.length}</b></div>`).join("")}</div>`;
    $("vResult").innerHTML =
      `<section><div class="dgRow"><h2>Repair evidence</h2><button id="rSave">Export review ↓</button></div>
${rows.length > 1 ? group("Historical · development cases", rows.slice(0, 4)) + group("Synthetic · held out of training", rows.slice(4)) + "<p>Each score counts patches passing expanded checks. The two UART cases share a revision. Search budgets differ between engines.</p>" : ""}
${rows
  .map(
    (
      r,
      i,
    ) => `<details ${i === 0 ? "open" : ""}><summary>${esc(r.job.title)} <span class="rBadge">${r.winner ? r.count + " checks passed" : "Unresolved"}</span></summary>
<p>${showCheck(r.first)}</p>
${r.winner ? `<b>${esc(r.winner.kind)}</b>${diff(r.winner)}` : "<p>No candidate passed both benches.</p>"}
<p>v3.8 · ${r.previous === null ? "unavailable" : r.previous ? "passed" : "unresolved"} &nbsp; / &nbsp; v3.9 · ${r.attempts} tried, ${r.invalid} invalid, ${r.rejected.length} rejected on retest</p>
${r.baselineError ? `<p>${esc(r.baselineError)}</p>` : ""}
${r.rejected.map((c) => `<details open><summary>Counterexample · ${showCheck(c.first)}</summary>${diff(c.candidate)}</details>`).join("")}
<details><summary>Candidate lines and graph scores</summary><p>Ordered by proximity to the failing signal, then by learned score. Scores are relative, not probabilities of correctness.</p>
${r.ranked.map((n) => `<div class="rLine"><span>L${n.line} · ${esc(n.net)}</span><meter max="1" value="${n.score}"></meter> ${n.score.toFixed(3)}</div>`).join("")}</details>
<details><summary>Inspect original RTL</summary><pre>${esc(r.job.small[r.job.file])}</pre></details></details>`,
  )
  .join("")}
<p>Passing finite checks leaves other behavior unverified. Review the diff before using it.</p></section>`;
    $("rSave").onclick = () => {
      const files = {};
      for (const { job, ...r } of rows) {
        const dir = job.key + "/";
        for (const [name, s] of Object.entries(job.small))
          files[dir + "initial/" + name] = s;
        for (const [name, s] of Object.entries(job.full))
          files[dir + "expanded/" + name] = s;
        if (job.license) files[dir + "LICENSE"] = job.license;
        if (r.winner)
          files[dir + "candidate/" + job.file] = Structural.patch(
            job.small[job.file],
            r.winner.edits,
          );
        files[dir + "evidence.json"] = JSON.stringify(
          { version: "3.9", title: job.title, ...r },
          null,
          2,
        );
      }
      FailureUI.zip(files, "silicon-review-39.zip");
    };
  }
  function open(run) {
    $("vControls").innerHTML = `<h2>Find a repair that survives retesting</h2>
<p>Compare two engines on the same failure. Inspect each proposed change and see which tests ruled it out.</p>
<div class="dgRow"><select id="rSelect" aria-label="Repair case"><option value="demo">Demo · misleading inputs</option><option value="all">Compare all 10 cases</option><option value="custom">My RTL + two benches</option><optgroup label="Historical"><option value="imm">SERV · immediate</option><option value="rf">SERV · register write</option><option value="tx">UART · transmit</option><option value="rx">UART · receive</option></optgroup></select><button class="dgPrimary" id="rStart">Run repair →</button></div>
<div id="rCustom" hidden><p>Provide one design and two self-checking benches named tb. Each must emit CHECK records, expose a mismatch and end with COMPLETE and the check count. Use more checks in the expanded bench.</p><label>Top module<input id="rTop"></label>${["Design", "Initial bench", "Expanded bench"].map((t, i) => `<label>${t}<textarea spellcheck="false" rows="6" id="rText${i}"></textarea></label>`).join("")}</div>
<details><summary>How the engine works</summary><p>The graph model learned from changed assignment lines in verilog-axis and verilog-ethernet. The search tries up to 32 edits. Both engines run with Icarus in this browser. The baseline uses the v3.7 solver shipped with v3.8. No design leaves the browser.</p><a href="repair-graph.json" download>Download model and training provenance ↓</a></details>`;
    if (!custom) {
      const d = RepairSuite.demo();
      custom = [d.top, d.small[d.file], d.small["tb.sv"], d.full["tb.sv"]];
    }
    const clear = () => {
      last = null;
      $("vResult").innerHTML = "";
      $("vStatus").textContent = "";
    };
    ["rTop", "rText0", "rText1", "rText2"].forEach((id, i) => {
      $(id).value = custom[i];
      $(id).oninput = () => {
        custom[i] = $(id).value;
        clear();
      };
    });
    $("rSelect").value = key;
    $("rCustom").hidden = key !== "custom";
    $("rSelect").onchange = () => {
      clear();
      key = $("rSelect").value;
      $("rCustom").hidden = key !== "custom";
    };
    $("rStart").onclick = () => {
      clear();
      let job;
      if (key === "custom") {
        const [top, src, a, b] = custom,
          file = "design.sv";
        if (!/^[A-Za-z_]\w*$/.test(top)) {
          $("vStatus").textContent = "Enter a simple top module name.";
          return;
        }
        const pack = (tb) => ({ [file]: src, "tb.sv": tb });
        job = { top, file, title: top, key, small: pack(a), full: pack(b) };
        try {
          RTL.validate(job.small);
          RTL.validate(job.full);
        } catch (e) {
          $("vStatus").textContent = e.message;
          return;
        }
      }
      run({ mode: "repair", job, key }, show);
    };
    if (last) show(last);
  }
  return { open };
})();

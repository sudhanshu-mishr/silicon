// Bounded search over the compiler's eligible schedules. All rows use identical stimuli.
const Explorer = (() => {
  const F = typeof module !== "undefined" ? require("./fpga") : FPGA;
  const S = typeof module !== "undefined" ? require("./soc") : Soc;
  const R = typeof module !== "undefined" ? require("./rtl-core") : RTL;
  function shortlist(d, n) {
    const plans = d.eligible,
      unique = [];
    const add = (p) => {
      if (p && !unique.includes(p)) unique.push(p);
    };
    const max = Math.max(...d.layers.map((l) => l.k));
    const useful = plans.filter(
      (p) => p.lanes <= 2 ** Math.ceil(Math.log2(max)),
    );
    const pool = useful.length ? useful : plans;
    add(pool[0]);
    add([...pool].sort((a, b) => a.cycles - b.cycles || a.lanes - b.lanes)[0]);
    add([...pool].sort((a, b) => a.lanes - b.lanes || a.cycles - b.cycles)[0]);
    add(pool.find((p) => p.pipe !== pool[0].pipe));
    pool.forEach(add);
    return unique.slice(0, n);
  }
  function rank(rows, goal, budget = 0) {
    const valid = rows.filter(
      (x) =>
        x.state === "Fits" &&
        (!budget || (x.price > 0 && x.price <= budget)) &&
        (goal !== "price" || x.price > 0),
    );
    const keys = ["cycles", "peak", "activity"];
    if (valid.length && valid.every((x) => x.price > 0)) keys.push("price");
    const front = valid.filter(
      (x) =>
        !valid.some(
          (y) =>
            keys.every((k) => y[k] <= x[k]) && keys.some((k) => y[k] < x[k]),
        ),
    );
    front.sort(
      (a, b) =>
        a[goal] - b[goal] ||
        a.cycles - b.cycles ||
        a.peak - b.peak ||
        a.activity - b.activity,
    );
    return front;
  }
  // Count sampled transitions on the same 128 signals for every architecture.
  function instrument(bench) {
    return bench
      .replace(
        "integer t=0",
        `reg [127:0] prior;
 wire [127:0] sample={dut.pc,dut.core.acc,dut.core.partial};
 integer changes=0,j;
 integer t=0`,
      )
      .replace("reset=0;", "reset=0; prior=sample;")
      .replace(
        "if((dut.rd",
        `for(j=0;j<128;j=j+1)
         if((prior[j]^sample[j])===1'b1)changes=changes+1;
       prior=sample;
       if((dut.rd`,
      )
      .replace(
        '$display("END',
        '$display("ACTIVITY %0d",changes);\n   $display("END',
      );
  }
  async function measure(d, p, iv, progress) {
    const base = S.make(d, p, 0),
      count = base.r.count;
    let activity = 0,
      cycles = 0,
      checks = 0;
    for (let i = 0; i < count; i++) {
      progress(i, count);
      const job = i ? S.make(d, p, i) : base;
      const tr = S.verify(
        job,
        R.analyze(
          await iv.run(
            R.options(
              { ...job.files, "tb.sv": instrument(job.bench) },
              "tb",
              false,
            ),
          ),
        ),
      );
      const a = tr.log.match(/^ACTIVITY (\d+)/m);
      if (!tr.ok || !a)
        throw Error("Vector " + (i + 1) + " failed · " + tr.log.slice(-160));
      cycles = Math.max(cycles, tr.cycles);
      activity += +a[1];
      checks += tr.checks;
    }
    return { base, metrics: { cycles, activity, checks, count } };
  }
  let cancel, draft;
  function stop() {
    cancel?.();
    cancel = null;
  }
  function open(page, { model, samples, table, launch }) {
    page.innerHTML = `<div><h1>Compare SoC designs</h1><p>Test the same firmware on different accelerators, then synthesize the passing designs in your browser.</p></div>
 <div class="card pad advStack" id="xp">
 <div class="between"><label for="xpBrief">Design brief</label><select aria-label="Example brief" id="xpExample"><option>Water filter alarm</option><option>Moving average</option><option>Dot product</option><option>Current classifier</option></select></div>
 <textarea rows="2" id="xpBrief" maxlength="600"></textarea>
 <div class="row"><label>Priority <select id="xpGoal"><option value="cycles">Fewest cycles</option><option value="peak">Lowest resource use</option><option value="activity">Least switching</option><option value="price">Lowest board cost</option></select></label>
 <label>Designs per board <select id="xpN"><option>2</option><option>3</option><option>4</option></select></label></div>
 <details><summary>Board options and INR budget</summary><div class="advStack">
 <label><input type="checkbox" id="xpBoth"> Also test the other FPGA family</label>
 <div class="row">${["up5k", "hx8k", "budget"].map((k) => "<label>" + k.toUpperCase() + ' ₹ <input type="number" min="0" step="any" placeholder="Optional" id="xp' + k + '"></label>').join("")}</div><p>Enter your supplier prices per board. A budget excludes unpriced boards. All designs on one board share its price.</p></div></details>
 <div class="row"><button class="dark" id="xpRun">Run comparison</button><button id="xpStop" hidden>Stop</button><span id="xpHint"></span></div></div>
 <div id="xpHistory" hidden></div><div role="status" id="xpStatus"></div><div id="xpOut" class="advStack"></div>
 <details class="card pad"><summary>How the comparison works</summary><p>We sample eligible schedules starting with the compiler choice, fastest schedule, fewest lanes and a different pipeline when possible. Each row must pass every provided vector. Cycles include boot and firmware and show the worst case tested. Synthesis uses the first boot image. Peak is the largest fraction of LUT, flip-flop, block RAM or DSP capacity used. Fits means resource counts only. Routing and clock frequency remain unverified.</p><p>Switching counts known bit transitions on the program counter, accumulator and partial sum across all tests. This limited proxy omits clock trees, glitches and other signals. It cannot establish power in watts. Ranking excludes failed, over-capacity and over-budget designs, then removes designs beaten or matched on every metric with at least one strict improvement. Ties favor fewer cycles, then lower peak usage.</p></details>`;
    const brief = $("xpBrief"),
      example = $("xpExample"),
      out = $("xpOut"),
      status = $("xpStatus"),
      goal = $("xpGoal"),
      run = $("xpRun"),
      halt = $("xpStop");
    let rows = [],
      running = false;
    const num = (k) => Number($("xp" + k).value) || 0;
    function candidates() {
      const text = brief.value;
      const d = Architect.compile(text, model, samples);
      const targets = [text];
      if ($("xpBoth").checked) {
        const alt = d.spec.target === "up5k" ? "hx8k" : "up5k";
        targets.push(
          /\b(up5k|hx8k)\b/i.test(text)
            ? text.replace(/\b(up5k|hx8k)\b/i, alt)
            : text + " on " + alt,
        );
      }
      const history = Intelligence.memory();
      const ordered = targets.flatMap((b, i) => {
        const design = i ? Architect.compile(b, model, samples) : d;
        const pool = shortlist(design, 8);
        const choices = Intelligence.prioritize(
          history,
          design,
          pool,
          goal.value,
        );
        const chosen = choices.slice(0, num("N"));
        // Reserve a challenger slot so successful history cannot freeze exploration.
        const unseen = choices.find((c) => !c.estimate);
        if (unseen && chosen.every((c) => c.estimate))
          chosen[chosen.length - 1] = unseen;
        return chosen.map(({ plan, estimate }) => ({
          estimate,
          design,
          plan,
          brief: b,
          target: design.spec.target,
          state: "Queued",
        }));
      });
      const messages = ordered
        .filter((x) => x.estimate)
        .map(
          ({ target, plan, estimate: e }) =>
            target.toUpperCase() +
            " · " +
            plan.lanes +
            "× " +
            (plan.pipe ? "registered" : "direct") +
            " · " +
            e.cases +
            (e.cases === 1 ? " similar case · " : " similar cases · ") +
            Math.round(e.cycles) +
            " cycles · " +
            Math.round(e.peak * 100) +
            "% peak · " +
            Math.round(e.fit * 100) +
            "% fit history",
        );
      $("xpHistory").hidden = !messages.length;
      $("xpHistory").textContent =
        "Historical estimates for queued designs · " +
        messages.join(" / ") +
        ". New checks decide the result.";
      return ordered;
    }
    function refresh() {
      $("xpHistory").hidden = true;
      rows = [];
      out.replaceChildren();
      status.textContent = "";
      try {
        const n = candidates().length;
        $("xpHint").textContent =
          n +
          " eligible trial" +
          (n === 1 ? "" : "s") +
          " · allow a few minutes";
        run.disabled = false;
      } catch (e) {
        $("xpHint").textContent = e.message;
        run.disabled = true;
      }
    }
    example.onchange = () => {
      brief.value = Architect.examples[example.selectedIndex];
      refresh();
    };
    if (draft) {
      example.selectedIndex = draft.example;
      brief.value = draft.text;
      for (const k of ["N", "Goal", "up5k", "hx8k", "budget"])
        $("xp" + k).value = draft[k];
      $("xpBoth").checked = draft.both;
      refresh();
    } else example.onchange();
    function remember() {
      draft = {
        text: brief.value,
        example: example.selectedIndex,
        both: $("xpBoth").checked,
      };
      for (const k of ["N", "Goal", "up5k", "hx8k", "budget"])
        draft[k] = $("xp" + k).value;
    }
    $("xp").addEventListener("input", remember);
    $("xp").addEventListener("change", remember);
    brief.oninput = refresh;
    $("xpN").onchange = refresh;
    $("xpBoth").onchange = refresh;
    const title = (x) =>
      x.target.toUpperCase() +
      " · " +
      x.plan.lanes +
      "× " +
      (x.plan.pipe ? "registered" : "direct");
    function render() {
      if (!rows.length) return;
      if ($("xp").querySelector(":invalid")) {
        out.textContent = "Correct the price or budget to update the ranking.";
        return;
      }
      rows.forEach((x) => (x.price = num(x.target)));
      const front = rank(rows, goal.value, num("budget")),
        best = front[0];
      const data = rows.map(({ design, ...rest }) => rest);
      out.innerHTML =
        '<div class="card pad advStack">' +
        (!running
          ? best
            ? '<div class="between"><div><h2>' +
              title(best) +
              "</h2><p>Best tested fit for " +
              goal.selectedOptions[0].textContent.toLowerCase() +
              " · " +
              best.checks +
              " checks passed · " +
              best.cycles +
              " cycles · " +
              best.use.lut +
              ' LUTs</p></div><button class="dark" id="xpUse">Open in firmware</button></div>'
            : "<h2>No qualifying design</h2><p>Check the failed rows, board prices and budget.</p>"
          : "") +
        table(
          [
            "Design",
            "Status",
            "Cycles",
            "Peak",
            "Switches",
            "₹",
            "LUT / FF",
            "DSP / RAM",
          ],
          rows.map((x) => [
            title(x),
            esc(x.state),
            x.cycles ?? "—",
            x.peak == null ? "—" : (100 * x.peak).toFixed(1) + "%",
            x.activity ?? "—",
            x.price || "—",
            x.use ? x.use.lut + " / " + x.use.ff : "—",
            x.use ? x.use.dsp + " / " + x.use.bram : "—",
          ]),
        ) +
        "<p>Peak shows the busiest FPGA resource. Switches are a partial activity count. Prices are your inputs.</p>" +
        (!running
          ? '<div><button id="xpSave">Export comparison</button></div>'
          : "") +
        "</div>";
      if ($("xpUse")) $("xpUse").onclick = () => launch(best.brief, best.plan);
      if ($("xpSave"))
        $("xpSave").onclick = () =>
          saveLab(
            "soc-comparison.json",
            JSON.stringify(
              {
                goal: goal.value,
                budgetINR: num("budget"),
                winner: best ? title(best) : null,
                rows: data,
              },
              null,
              2,
            ),
          );
    }
    for (const el of [goal, $("xpbudget"), $("xpup5k"), $("xphx8k")])
      el.oninput = () => (rows.length ? render() : refresh());
    function lock(v) {
      running = v;
      halt.hidden = !v;
      for (const el of $("xp").querySelectorAll("input,textarea,select,#xpRun"))
        el.disabled = v;
    }
    run.onclick = async () => {
      if (
        !$("xp").querySelectorAll(":invalid").length &&
        ((goal.value !== "price" && !num("budget")) ||
          candidates().some((x) => num(x.target) > 0))
      )
        status.textContent = "Loading simulator…";
      else {
        status.textContent =
          "Enter valid board prices under Board options and INR budget.";
        $("xpBoth").closest("details").open = true;
        return;
      }
      rows = candidates();
      lock(true);
      render();
      let dead = false,
        iv,
        abort;
      cancel = () => {
        dead = true;
        iv?.terminate();
        abort?.();
      };
      halt.onclick = () => {
        stop();
        lock(false);
        rows = [];
        out.replaceChildren();
        status.textContent = "Stopped. No recommendation issued.";
      };
      try {
        const { Icarus } = await import("./icarus/dist/browser.js");
        if (dead) return;
        iv = await Icarus.load();
        if (dead) {
          iv.terminate();
          return;
        }
        for (const [i, x] of rows.entries()) {
          const prefix =
            "Design " +
            (i + 1) +
            " of " +
            rows.length +
            " · " +
            title(x) +
            " · ";
          try {
            x.state = "Verifying";
            render();
            const { base, metrics } = await measure(
              x.design,
              x.plan,
              iv,
              (j, n) => {
                if (dead) throw Error("Stopped");
                status.textContent = prefix + "vector " + (j + 1) + " of " + n;
              },
            );
            if (dead) return;
            Object.assign(x, metrics);
            x.state = "Synthesizing";
            render();
            status.textContent = prefix + "synthesizing…";
            const { use, gaps, version } = await new Promise(
              (resolve, reject) => {
                const w = new Worker("./fpga-worker.js");
                const end = (error, result) => {
                  clearTimeout(timer);
                  w.terminate();
                  abort = null;
                  if (error) reject(Error(error));
                  else resolve(result);
                };
                const timer = setTimeout(
                  () => end("Synthesis timed out"),
                  240000,
                );
                abort = () => end("Stopped");
                w.onerror = (e) => end(e.message || "Worker error");
                w.onmessage = ({ data }) => {
                  if (data.error || data.mapped) end(data.error, data.mapped);
                };
                w.postMessage({
                  jobs: [
                    {
                      files: base.files,
                      command: base.command,
                      target: x.target,
                    },
                  ],
                });
              },
            );
            if (dead) return;
            const peak = Math.max(
              ...Object.entries(use).map(([k, v]) =>
                v ? v / F.boards[x.target][k] : 0,
              ),
            );
            Object.assign(x, {
              use,
              peak,
              version,
              state: gaps.length ? "Over " + gaps.join(", ") : "Fits",
            });
          } catch (e) {
            if (dead) return;
            x.state = "Failed · " + e.message.slice(-160);
          }
          render();
        }
        const learned = Intelligence.record(Intelligence.designRows(rows));
        status.textContent =
          "Finished · " +
          rows.filter((x) => x.state === "Fits").length +
          " of " +
          rows.length +
          " fit the resource limits." +
          (learned ? " Local learning updated." : "");
      } catch (e) {
        if (!dead) status.textContent = e.message;
      } finally {
        if (!dead) {
          iv?.terminate();
          cancel = null;
          lock(false);
          render();
        }
      }
    };
  }
  return {
    open,
    stop,
    rank,
    shortlist,
    measure,
    snapshot: () => draft,
    restore: (d) => {
      draft = d;
    },
  };
})();
if (typeof module !== "undefined") module.exports = Explorer;

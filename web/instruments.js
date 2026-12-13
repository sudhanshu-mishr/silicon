function instruments(c, mode, value, fault, redraw) {
  const E = Electronics,
    x = c.lab,
    m = E.boards[c.chip],
    panel = $("bdPanel"),
    work = $("bench9");
  const loads = E.parts(c),
    errors = E.checks(c),
    current = E.estimate(c);
  const fmt = (n) => Number(n.toFixed(2)).toLocaleString("en-IN");
  const btn = (id, label, style = "") =>
    '<button id="' + id + '" class="' + style + '">' + label + "</button>";
  const options = (arr, sel) =>
    arr
      .map(
        (s, i) =>
          '<option value="' +
          i +
          '" ' +
          (i === sel ? "selected" : "") +
          ">" +
          esc(s) +
          "</option>",
      )
      .join("");
  const info = errors.length
    ? '<div class="bdFail">' + errors.map(esc).join("<br>") + "</div>"
    : '<b class="bdPass">Pin and profile checks passed</b>';
  const summary =
    '<div class="stats9">' +
    [
      ["Average power", fmt(current.power) + " mW"],
      ["Poll interval", x.period + " ms"],
      ["Parts area", fmt(current.area) + " mm²"],
      ["Parts cost", "₹" + fmt(current.cost)],
    ]
      .map(([k, v]) => "<div><p>" + k + "</p><b>" + v + "</b></div>")
      .join("") +
    "</div>";
  const controller =
    '<label>Controller<select id="ctrl9">' +
    options(Board.chips, Board.chips.indexOf(c.chip)) +
    "</select></label>";
  const connect = () => {
    $("ctrl9").onchange = (e) => {
      c.chip = Board.chips[e.target.selectedIndex];
      redraw();
    };
  };
  const download = () => {
    if (!errors.length) {
      $("c9").onclick = () => saveLab("alarm.c", E.firmware(c, AlarmImage));
      $("sch9").onclick = () => saveLab("alarm.kicad_sch", schematic(c, E));
    }
  };
  function editor() {
    return (
      '<div class="card pad"><div class="between"><h2>Parts &amp; connections</h2><b>₹' +
      fmt(current.cost) +
      '</b></div><p>Choose a module and route its signal to a controller pin. Rails and ground are shared. Edit the sample INR prices to use your own quotes.</p><div class="scroll"><table><thead><tr><th>Signal</th><th>Part</th><th>Controller pin</th><th>Rail</th><th>Load</th><th>Area</th><th>₹ / unit</th></tr></thead><tbody>' +
      [
        {
          i: -1,
          name: c.chip,
          v: m.v,
          price: x.prices[c.chip] ?? m.price,
          ma: m.active,
          area: m.area,
        },
        ...loads,
      ]
        .map(
          (a) =>
            "<tr><td>" +
            (a.signal || "MCU") +
            "</td><td>" +
            (a.i < 0
              ? a.name
              : '<select aria-label="' +
                a.signal +
                ' part" id="part9' +
                a.i +
                '">' +
                options(
                  E.list(c, a.i).map((z) => z[0]),
                  x.choices[a.i],
                ) +
                "</select>") +
            "</td><td>" +
            (a.i < 0
              ? "—"
              : '<select aria-label="' +
                a.signal +
                ' pin" id="pin9' +
                a.i +
                '">' +
                options(["Disconnect", ...m.pins], a.index + 1) +
                "</select>") +
            "</td><td>" +
            (a.v ? a.v + " V" : "Dual") +
            "</td><td>" +
            a.ma +
            " mA</td><td>" +
            a.area +
            ' mm²</td><td><input type="number" min="0" max="1000000" step="0.01" aria-label="' +
            (a.signal || "MCU") +
            ' price" id="price9' +
            a.i +
            '" value="' +
            a.price +
            '"></td></tr>',
        )
        .join("") +
      "</tbody></table></div><p>Illustrative module profiles. Dual means the model accepts either rail. Costs exclude assembly, PCB, tax and shipping. VALID is a digital sensor-health input. Decoded sensor values come from the simulation adapter.</p></div>"
    );
  }
  if (mode === "Wire") {
    panel.innerHTML =
      "<h2>Wiring checks</h2>" +
      controller +
      info +
      btn("route9", "Restore default pins") +
      (errors.length
        ? ""
        : btn("sch9", "Export KiCad schematic", "action") +
          btn("c9", "Export embedded C")) +
      "<p>Checks for shared or missing GPIOs, rail mismatches and direct loads above 8 mA. Use the table below to rewire. These are preliminary checks only.</p>";
    work.innerHTML =
      editor() +
      "<p>KiCad export contains embedded interface symbols and labeled nets. Logical connector numbers only. No footprints. C export includes application logic and requires a sensor adapter. ESP32 and Pico also need platform GPIO and timer implementations.</p>";
    connect();
    download();
    $("route9").onclick = () => {
      x.pins = E.defaults().pins;
      redraw();
    };
    for (const a of [{ i: -1, name: c.chip }, ...loads]) {
      if (a.i >= 0) {
        $("part9" + a.i).onchange = (e) => {
          x.choices[a.i] = e.target.selectedIndex;
          redraw();
        };
        $("pin9" + a.i).onchange = (e) => {
          x.pins[a.i] = e.target.selectedIndex - 1;
          redraw();
        };
      }
      $("price9" + a.i).onchange = (e) => {
        if (e.target.value && e.target.validity.valid)
          x.prices[a.name] = +e.target.value;
        redraw();
      };
    }
  } else if (mode === "Instruments") {
    panel.innerHTML =
      "<h2>AVR bench</h2>" +
      controller +
      info +
      "<p>ATmega328P reference · 16 MHz. " +
      (c.chip === "Arduino Uno"
        ? "Uno PORTD pin assignments."
        : "Equivalent ports on the AVR reference only. Select Uno for matching pins.") +
      " The emulator receives decoded readings. Power, sensor and indicator faults are modeled. Current fault · " +
      Board.faults[fault][0] +
      "</p>" +
      (errors.length
        ? ""
        : btn("run9", "Run AVR sweep", "action") +
          btn("c9", "Save embedded C") +
          btn("sch9", "Save KiCad schematic")) +
      '<p id="msg9" role="status"></p>';
    connect();
    download();
    work.innerHTML =
      '<div class="card pad"><h2>Oscilloscope &amp; multimeter</h2><p>Run a 32-sample threshold sweep from the current reading. Select a sample to inspect logic levels and estimated board current.</p><div id="scope9"></div></div>';
    if (errors.length) return;
    $("run9").onclick = async (e) => {
      const button = e.target;
      button.disabled = true;
      const status = $("msg9");
      try {
        const avr = await import("./avr.js");
        if (!button.isConnected) return;
        const values = Array.from({ length: 32 }, (_, i) =>
          i === 0
            ? value
            : Math.max(
                0,
                Math.min(
                  c.type === "flow" ? 65535 : Board.profiles[c.type].max,
                  c.threshold +
                    Math.round(6 * Math.sin(((i - 8) * Math.PI) / 8)),
                ),
              ),
        );
        const data = E.simulate(c, AlarmImage, avr, values, fault);
        const matched = data.filter((a) => {
          const b = Board.evaluate(c, a.reading, fault);
          return a.led === b.led && a.buzzer === b.buzzer;
        }).length;
        status.textContent =
          matched + " / 32 output pairs matched the board model.";
        const scope = $("scope9");
        scope.innerHTML =
          '<div id="wave9"></div><input aria-label="Scope cursor" id="cursor9" type="range" min="0" max="31" value="8"><div class="stats9" id="meter9"></div><p>Ideal module-side levels. Load current assumes an active controller. Time is the scheduled sample time. Cycles count AVR instructions including startup on the first sample, excluding host waits.</p>' +
          btn("csv9", "Save trace CSV");
        $("csv9").onclick = () =>
          saveLab(
            "scope.csv",
            "reading,led,buzzer\n" +
              data
                .map((a) => [a.reading, +a.led, +a.buzzer].join(","))
                .join("\n"),
          );
        function plot() {
          const index = +$("cursor9").value,
            a = data[index],
            rail = fault === "power" ? 0 : m.v;
          const lo = Math.min(...values),
            span = Math.max(...values) - lo || 1;
          let graph =
            '<svg viewBox="0 0 840 184" role="img" aria-label="Reading, LED and buzzer trace">';
          for (let i = 0; i < 32; i++)
            graph +=
              '<path d="M' + (112 + i * 23) + ' 0v184" stroke="#304448"/>';
          for (const [j, k] of ["reading", "led", "buzzer"].entries()) {
            const y = 49 + 58 * j;
            graph +=
              '<text x="12" y="' +
              (y - 9) +
              '" fill="#e2f3ea">' +
              k +
              '</text><path stroke="' +
              ["#91defc", "#bafa8d", "#ffb989"][j] +
              '" fill="none" stroke-width="2.5" d="' +
              data
                .map((v, i) => {
                  const h = y - 32 * (j ? +v[k] : (v[k] - lo) / span);
                  return i ? " H" + (112 + i * 23) + " V" + h : "M112 " + h;
                })
                .join("") +
              '"/>';
          }
          $("wave9").innerHTML =
            graph +
            '<path d="M' +
            (112 + index * 23) +
            ' 0v184" stroke="white"/></svg>';
          const ma = rail
            ? m.active +
              loads.reduce(
                (sum, p) => sum + (p.i < 2 || a[p.role] ? p.ma : 0),
                0,
              )
            : 0;
          $("meter9").innerHTML = [
            ["Time · reading", a.time + " ms · " + a.reading],
            [
              "LED / sound",
              (c.led ? rail * +a.led + " V" : "—") +
                " / " +
                (c.buzzer ? rail * +a.buzzer + " V" : "—"),
            ],
            ["Est. active load", fmt(ma) + " mA"],
            ["AVR execution", a.cycles + " cycles"],
          ]
            .map(([k, v]) => "<div><p>" + k + "</p><b>" + v + "</b></div>")
            .join("");
        }
        $("cursor9").oninput = plot;
        plot();
      } catch (err) {
        status.textContent = err.message;
      } finally {
        button.disabled = false;
      }
    };
  } else {
    const rows = E.optimize(c),
      best = rows[0];
    const goals = Object.keys(E.goals);
    panel.innerHTML =
      '<h2>Optimization goal</h2><label>Prioritize<select id="goal9">' +
      options(goals, goals.indexOf(x.goal)) +
      '</select></label><label>Maximum polling delay<select id="deadline9">' +
      options(
        E.periods.map((t) => t + " ms"),
        E.periods.indexOf(x.deadline),
      ) +
      "</select></label><label>Alarm duty · " +
      x.duty +
      '%<input type="range" aria-label="Alarm duty" id="duty9" min="0" max="100" value="' +
      x.duty +
      '"></label>' +
      info +
      '<label style="display:flex;align-items:center"><input style="width:auto" type="checkbox" id="alt9" ' +
      (x.alternatives ? "checked" : "") +
      "> Compare alternate parts</label>" +
      (best
        ? "<p>Best eligible configuration</p><h2>" +
          best.chip +
          " · " +
          best.period +
          " ms</h2>" +
          (best.changes.length
            ? "<p>Proposed swaps · " + best.changes.join(", ") + "</p>"
            : "") +
          btn("apply9", "Apply configuration", "action")
        : "<p>No eligible configurations. Check your parts and pins in Wire.</p>");
    $("alt9").onchange = (e) => {
      x.alternatives = e.target.checked;
      redraw();
    };
    $("goal9").onchange = (e) => {
      x.goal = goals[e.target.selectedIndex];
      redraw();
    };
    $("deadline9").onchange = (e) => {
      x.deadline = E.periods[e.target.selectedIndex];
      redraw();
    };
    $("duty9").onchange = (e) => {
      x.duty = +e.target.value;
      redraw();
    };
    const fields = ["power", "period", "area", "cost"],
      names = ["power", "polling delay", "area", "cost"];
    const change = best
      ? fields
          .map((k, i) => {
            const d = best[k] - current[k];
            return Math.abs(d) < 1e-6
              ? names[i] + " unchanged"
              : names[i] +
                  " " +
                  (d < 0 ? "↓ " : "↑ ") +
                  (current[k]
                    ? fmt(Math.abs((100 * d) / current[k])) + "%"
                    : fmt(d));
          })
          .join(" · ")
      : "";
    work.innerHTML =
      '<div class="card pad"><div class="between"><h2>Current board · ' +
      c.chip +
      "</h2><span>Planning estimates</span></div>" +
      summary +
      (best
        ? "<p><b>Recommended vs current</b> · " +
          change +
          '</p><p>Longer polling reduces active time but can delay an alarm. Smaller modules reduce occupied area. Only profiles passing the wiring and delay constraints are ranked.</p><div class="scroll"><table><thead><tr><th>Controller</th><th>Avg power</th><th>Poll delay</th><th>Area</th><th>Parts</th><th>Score / 100</th><th>Trade-off</th></tr></thead><tbody>' +
          rows
            .slice(0, 12)
            .map(
              (r, i) =>
                "<tr><td>" +
                r.chip +
                (r.changes.length
                  ? "<br><small>" + r.changes.join("<br>") + "</small>"
                  : "") +
                "</td><td>" +
                fmt(r.power) +
                " mW</td><td>" +
                r.period +
                " ms</td><td>" +
                r.area +
                " mm²</td><td>₹" +
                fmt(r.cost) +
                '</td><td><meter min="0" max="100" value="' +
                r.score +
                '"></meter> ' +
                fmt(r.score) +
                "</td><td>" +
                (r.pareto ? "Pareto" : "Dominated") +
                " " +
                btn("pick9" + i, "Use") +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div>" +
          "<p>Showing " +
          Math.min(12, rows.length) +
          " of " +
          rows.length +
          " eligible designs. Export for all rows. Review substitutions for functionality and real-world compatibility.</p>" +
          btn("report9", "Export comparison")
        : "") +
      "<details><summary>Assumptions and scoring</summary><p>Board estimates only. Power = nominal voltage × average current. Each poll uses 2 ms active, then idle. Sensors stay powered. Indicators draw current for the selected alarm duty. Performance is modeled worst-case polling delay, excluding sensor latency. Area sums module footprints and excludes clearance. INR values are editable examples.</p><p>" +
      Object.entries(E.boards)
        .map(
          ([k, b]) =>
            k +
            " · " +
            b.v +
            " V, active / idle " +
            b.active +
            " / " +
            b.idle +
            " mA",
        )
        .join("<br>") +
      "</p><p>Scores reward lower values using min–max normalization across eligible rows. Weights for power / delay / area / cost are " +
      E.goals[x.goal].map((v) => Math.round(100 * v) + "%").join(" / ") +
      ". Pareto means no other option improves one metric without worsening another. Ties favor power then delay. Changing boards remaps pins by slot. Recheck actual hardware before use.</p></details></div>";
    if (best) {
      function apply(r) {
        c.chip = r.chip;
        x.period = r.period;
        x.choices = [...r.choices];
        redraw();
      }
      $("apply9").onclick = () => apply(best);
      rows
        .slice(0, 12)
        .forEach((r, i) => ($("pick9" + i).onclick = () => apply(r)));
      $("report9").onclick = () =>
        saveLab(
          "planning.json",
          JSON.stringify(
            {
              units: "mW, mA, mm², INR, ms",
              assumptions: "2 ms active per poll, example module values",
              boardProfiles: E.boards,
              parts: loads,
              design: c,
              current,
              rows,
              change,
            },
            null,
            2,
          ),
        );
    }
  }
}

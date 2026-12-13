// The lab never sends user expressions to the server.
const labState = {
  width: 8,
  expressions: ["a + b", "a - b", "a | b", "a & b"],
  index: 2,
};
const opNames = ["ADD", "SUB", "XOR", "AND"];
let labWorker, lastSweep;
const number = (n) => n.toLocaleString("en-US");
function releaseLab() {
  labWorker?.terminate();
  labWorker = null;
}
function saveLab(name, data) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(new Blob([data], { type: "text/plain" }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function openLab() {
  $("workspace").innerHTML = `
 <div class="between title"><div><div class="row"><h1>ALU playground</h1><span class="badge good">Live</span></div>
 <p>Edit the datapath and test every operand pair against four unsigned operations.</p></div><button id="sv">Export SystemVerilog</button></div>
 <div class="labgrid">
 <div class="card pad"><div class="between"><h2>Logic editor</h2><select aria-label="Operand width" id="bits"><option value="4">4 bit</option><option value="6">6 bit</option><option value="8">8 bit</option></select></div>
 <div class="ops">${opNames.map((name, i) => "<label><b>" + name + '</b><input spellcheck="false" autocomplete="off" id="expr' + i + '"><span id="ok' + i + '"></span></label>').join("")}</div>
 <p>Use <code>a b + - &amp; | ^ ~ ( )</code>. Results wrap to the selected width.</p>
 <div class="row"><button class="action" id="sweep">Run all inputs</button><button id="restore">Reset</button></div>
 <p id="status" aria-live="polite"></p>
 </div>
 <div class="card pad"><div class="between"><h2>Failure map</h2><select id="inspect" aria-label="Inspected opcode">${opNames.map((n, i) => '<option value="' + i + '">' + n + "</option>").join("")}</select></div>
 <div id="maparea"></div></div>
 </div>
 <div id="cases"></div>
 <p class="note">Browser expression model · no upload. The exported module includes a self-checking bench enabled with <code>-DTEST</code>.</p>`;
  $("bits").value = labState.width;
  $("inspect").value = labState.index;
  function dirty() {
    releaseLab();
    lastSweep = null;
    $("status").textContent = "Edited · run the sweep again.";
    $("maparea").textContent = "Results will appear after the next run.";
    $("cases").replaceChildren();
    opNames.forEach((_, i) => ($("ok" + i).textContent = ""));
  }
  labState.expressions.forEach((v, i) => {
    const field = $("expr" + i);
    field.value = v;
    field.oninput = () => {
      dirty();
      labState.expressions[i] = field.value;
      labState.index = i;
      $("inspect").value = i;
    };
    field.onkeydown = (e) => {
      if (e.key === "Enter") runLab();
    };
  });
  $("bits").onchange = (e) => {
    labState.width = Number(e.target.value);
    runLab();
  };
  $("inspect").onchange = (e) => {
    labState.index = Number(e.target.value);
    if (lastSweep) labResults();
  };
  $("sweep").onclick = runLab;
  $("restore").onclick = () => {
    labState.expressions = ["a + b", "a - b", "a | b", "a & b"];
    labState.width = 8;
    labState.index = 2;
    openLab();
  };
  $("sv").onclick = () => {
    try {
      saveLab("alu.sv", Logic.emit(labState));
    } catch (e) {
      $("status").textContent = e.message;
    }
  };
  runLab();
}
function runLab() {
  releaseLab();
  $("status").textContent = "Checking all inputs…";
  const input = {
    width: labState.width,
    expressions: labState.expressions.slice(),
  };
  function done(data) {
    if (view !== "lab") return;
    releaseLab();
    if (data.error) {
      $("status").textContent = data.error;
      return;
    }
    lastSweep = data;
    labResults();
  }
  function fallback() {
    try {
      done(Logic.sweep(input));
    } catch (e) {
      done({ error: e.message });
    }
  }
  try {
    const w = (labWorker = new Worker("logic.js"));
    w.onmessage = (e) => {
      if (labWorker === w) done(e.data);
    };
    w.onerror = (e) => {
      e.preventDefault();
      if (labWorker === w) fallback();
    };
    w.postMessage(input);
  } catch {
    fallback();
  }
}
function labResults() {
  const { total, width, rows, failed } = lastSweep;
  const index = labState.index,
    r = rows[index],
    size = (1 << width) / 16;
  $("status").textContent =
    number(total - failed) +
    " / " +
    number(total) +
    " passed · " +
    number(failed) +
    " failed";
  rows.forEach((row, i) => {
    $("ok" + i).textContent = row.failed
      ? number(row.failed) + " failed"
      : "Passed";
    $("ok" + i).className = row.failed ? "red" : "green";
  });
  $("maparea").innerHTML =
    '<div class="heatwrap"><div class="heat"></div><div><b class="large">' +
    number(r.failed) +
    "</b><p>failing pairs for " +
    opNames[index] +
    '</p><p>Rows · a<br>Columns · b</p><p id="bin">Select a square to inspect its inputs.</p></div></div><p>Green passed. Darker purple means more failures.</p>';
  const grid = $("maparea").querySelector(".heat");
  r.bins.forEach((n, i) => {
    const b = document.createElement("button"),
      a0 = (i >> 4) * size,
      b0 = (i % 16) * size;
    b.style.background = n
      ? "rgba(110,65,224," + (0.25 + (0.75 * n) / (size * size)) + ")"
      : "#bcebd7";
    b.title =
      "a " +
      a0 +
      "–" +
      (a0 + size - 1) +
      ", b " +
      b0 +
      "–" +
      (b0 + size - 1) +
      " · " +
      n +
      "/" +
      size * size +
      " failed";
    b.setAttribute("aria-label", b.title);
    b.onclick = () => {
      $("bin").textContent = b.title;
    };
    grid.append(b);
  });
  $("cases").innerHTML =
    '<div class="card pad"><div class="between"><h2>' +
    opNames[index] +
    " · " +
    (r.failed ? "First failing inputs" : "All inputs matched") +
    '</h2><div class="row"><button id="json">Save results</button>' +
    (r.failed
      ? '<button id="correct" class="action">Use reference & retest</button>'
      : "") +
    "</div></div>" +
    (r.failed
      ? '<div class="scroll"><table><thead><tr><th>a</th><th>b</th><th>Expected</th><th>Actual</th><th>Incorrect bits</th></tr></thead><tbody>' +
        r.samples
          .map(
            (s) =>
              "<tr><td>" +
              s.a +
              "</td><td>" +
              s.b +
              "</td><td>" +
              s.expected +
              "</td><td>" +
              s.actual +
              '</td><td class="red">' +
              (s.actual ^ s.expected).toString(2).padStart(width, "0") +
              "</td></tr>",
          )
          .join("") +
        "</tbody></table></div>"
      : "<p>" +
        number(total / 4) +
        " combinations checked at " +
        width +
        " bits.</p>") +
    "</div>";
  $("json").onclick = () =>
    saveLab("alu-results.json", JSON.stringify(lastSweep, null, 2));
  if (r.failed)
    $("correct").onclick = () => {
      const expr = "a " + Logic.ops[index] + " b";
      labState.expressions[index] = expr;
      $("expr" + index).value = expr;
      runLab();
    };
}

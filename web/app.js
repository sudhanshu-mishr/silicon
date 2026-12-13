const $ = (id) => document.getElementById(id);
const paths = {
  folder: "M2 6V4h8l3 3h9v13H2z M2 10h20",
  play: "M6 4v16l13-8z",
  spark: "M10 3Q10 12 2 13Q10 13 10 22Q11 13 19 13Q11 12 10 3 M19 2v7M16 5h6",
  plus: "M4 12h16M12 4v16",
  reset: "M3 4v6h6 M3 10a9 9 0 1 1 2 8",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  trash: "M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3",
  wave: "M1 13h5l3-10 5 18 3-10h6",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3l-1 1v1M12 17v.1",
};
for (const b of document.querySelectorAll("[data-icon]"))
  b.insertAdjacentHTML(
    "afterbegin",
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="' +
      paths[b.dataset.icon] +
      '"/></svg>',
  );
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
let config,
  projects = {},
  key,
  p,
  file,
  result,
  tab = "waves",
  zoom = 1,
  marker = 0,
  busy = false,
  undo,
  timeout;

function toast(msg) {
  $("toast").textContent = msg;
  $("toast").hidden = false;
  clearTimeout(timeout);
  timeout = setTimeout(() => ($("toast").hidden = true), 4200);
}
async function api(route, data) {
  const resp = await fetch(
    "/api/" + route,
    data
      ? {
          method: "POST",
          headers: {
            "X-Silicon": "local",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(data),
        }
      : {},
  );
  const obj = await resp.json();
  if (!resp.ok) throw Error(obj.error || "Request failed");
  return obj;
}

function persist() {
  try {
    localStorage.setItem(
      "silicon-v1",
      JSON.stringify({
        key,
        projects,
      }),
    );
    $("saved").textContent = "Saved locally";
  } catch {
    $("saved").textContent = "Storage full — download files";
  }
}

function button(parent, label, action, cls = "") {
  const b = document.createElement("button");
  b.className = cls;
  b.innerHTML = label;
  b.onclick = action;
  $(parent).append(b);
}

function selectProject(name) {
  key = name;
  p = projects[key];
  result = undo = null;
  $("project").replaceChildren(
    ...Object.keys(projects).map((k) => new Option(k, k)),
  );
  $("project").value = key;
  $("top").value = p.top;
  openFile(Object.keys(p.files).find((x) => x !== p.bench) || p.bench);
  $("reset").hidden = !config.examples[key];
  $("answer").textContent = "";
  $("question").value = "";
  persist();
  show();
  panel(false);
}

function openFile(name) {
  file = name;
  $("tree").replaceChildren();
  const names = Object.keys(p.files);
  for (const n of names)
    button(
      "tree",
      '<span class="tag">SV</span>' + esc(n),
      () => openFile(n),
      n === file ? "selected" : "",
    );
  $("filename").innerHTML = '<span class="tag">SV</span> ' + esc(name);
  $("bench").replaceChildren(...names.map((n) => new Option(n, n)));
  $("bench").value = p.bench;
  $("source").value = p.files[name];
  $("source").scrollTop = 0;
  $("source").scrollLeft = 0;
  paint();
  cursor();
}

function cursor() {
  const s = $("source"),
    a = s.value.slice(0, s.selectionStart).split("\n");
  $("cursor").textContent =
    "Ln " + a.length + "   Col " + (a.at(-1).length + 1);
}

function highlight(line) {
  return line
    .split(
      /(\/\/.*|"(?:[^"\\]|\\.)*"|\b(?:logic|bit|wire|reg|int|module|endmodule|input|output|always_ff|always_comb|always|if|else|case|endcase|for|begin|end|posedge|negedge|initial|assign)\b|\b\d+(?:'[bdh][a-f\d]+)?|\$\w+)/gi,
    )
    .map((x, i) =>
      i % 2
        ? '<span class="' +
          (x.startsWith("//")
            ? "comment"
            : x.startsWith('"')
              ? "str"
              : /^\d/.test(x)
                ? "num"
                : x.startsWith("$")
                  ? "fn"
                  : "kw") +
          '">' +
          esc(x) +
          "</span>"
        : esc(x),
    )
    .join("");
}

function paint() {
  const patch = result?.patch;
  $("paint").innerHTML = $("source")
    .value.split("\n")
    .map(
      (l, i) =>
        '<span class="line ' +
        (patch?.file === file && patch.line === i + 1 ? "hot" : "") +
        '"><i>' +
        (i + 1) +
        "</i>" +
        highlight(l) +
        "</span>",
    )
    .join("");
  sync();
}

function sync() {
  for (const k of ["scrollTop", "scrollLeft"]) $("paint")[k] = $("source")[k];
}

function changed() {
  result = undo = null;
  $("answer").textContent = "";
  persist();
  show();
}
$("source").onscroll = sync;
$("source").oninput = () => {
  p.files[file] = $("source").value;
  changed();
  cursor();
};
$("source").onkeyup = $("source").onclick = cursor;
$("project").onchange = (e) => selectProject(e.target.value);
$("top").oninput = (e) => {
  p.top = e.target.value;
  changed();
};
$("bench").onchange = (e) => {
  p.bench = e.target.value;
  changed();
};
$("help").onclick = () => $("guide").showModal();
$("import").onclick = () => $("upload").click();
const valid = (n) =>
  /^[a-zA-Z0-9_][\w.-]{0,79}\.sv$/.test(n) ||
  /^[a-zA-Z0-9_][\w.-]{0,79}\.v$/.test(n);
$("upload").onchange = async (e) => {
  const list = [...e.target.files];
  e.target.value = "";
  if (!list.length) return;
  if (
    list.length > 32 ||
    list.some((f) => !valid(f.name)) ||
    list.reduce((a, f) => a + f.size, 0) > 900000
  )
    return toast("Choose up to 32 .sv or .v files under 900 KB total.");
  if (
    !confirm(
      "Only run trusted HDL. Simulation has access to your computer. Import into a new local project?",
    )
  )
    return;
  const files = Object.fromEntries(
    await Promise.all(list.map(async (f) => [f.name, await f.text()])),
  );
  let id = 1;
  while (projects["Import " + id]) id++;
  const name = "Import " + id;
  projects[name] = {
    files,
    top: "tb",
    bench:
      list.find((f) => /tb|testbench/i.test(f.name))?.name || list.at(-1).name,
    history: [],
  };
  selectProject(name);
};
$("add").onclick = () => {
  const n = prompt("New source filename", "module.sv");
  if (!n) return;
  if (!valid(n) || n in p.files)
    return toast("Use a unique .sv or .v filename");
  p.files[n] = "";
  openFile(n);
  changed();
};
$("delete").onclick = () => {
  if (Object.keys(p.files).length === 1) return toast("Keep at least one file");
  if (confirm("Remove " + file + " from this workspace?")) {
    delete p.files[file];
    if (file === p.bench) p.bench = Object.keys(p.files).at(-1);
    openFile(Object.keys(p.files)[0]);
    changed();
  }
};
$("reset").onclick = () => {
  if (confirm("Restore the original files in this example?")) {
    projects[key] = demo(key);
    selectProject(key);
  }
};

function download(name, txt) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([txt]));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$("save").onclick = () => download(file, p.files[file]);
$("report").onclick = () =>
  result
    ? download(
        "silicon-report.json",
        JSON.stringify(
          {
            project: key,
            files: p.files,
            top: p.top,
            bench: p.bench,
            result,
          },
          null,
          2,
        ),
      )
    : toast("Run a simulation first");

function panel(ai) {
  $("chat").hidden = !ai;
  $("details").hidden = ai;
  $("assistant").classList.toggle("active", ai);
  $("diagnosis").classList.toggle("active", !ai);
}
$("assistant").onclick = () => panel(true);
$("diagnosis").onclick = () => panel(false);

function lock(value) {
  busy = value;
  document
    .querySelectorAll("button,select,input,textarea")
    .forEach((el) => (el.disabled = value));
}
$("ask").onclick = async () => {
  if (!$("question").value.trim()) return toast("Enter a question");
  lock(true);
  $("answer").textContent = "Waiting for Ollama…";
  try {
    $("answer").textContent = (
      await api("ask", {
        question: $("question").value,
        first: result?.checks.find((c) => !c.ok),
        patch: result?.patch,
        log: result?.log.slice(0, 900),
        files: p.files,
      })
    ).answer;
  } catch (e) {
    $("answer").textContent = e.message;
  } finally {
    lock(false);
  }
};
async function run(debug) {
  if (busy) return;
  lock(true);
  panel(false);
  $("answer").textContent = "";
  $("details").innerHTML = "<p>Running Icarus Verilog…</p>";
  try {
    result = await api(debug ? "debug" : "run", {
      files: p.files,
      bench: p.bench,
      top: p.top,
    });
    const first = result.checks.find((c) => !c.ok);
    marker = first?.time ?? 0;
    zoom = 1;
    tab = result.wave?.signals?.length ? "waves" : "consoleTab";
    if (result.patch) {
      openFile(result.patch.file);
      if (result.patch.line * 24 + 16 > $("source").clientHeight)
        $("source").scrollTop = Math.max(0, (result.patch.line - 6) * 24);
    }
    p.history.unshift({
      at: new Date().toLocaleTimeString(),
      status: result.status,
      log: result.log.slice(0, 2500),
    });
    p.history = p.history.slice(0, 12);
    persist();
  } catch (e) {
    result = {
      status: "error",
      log: e.message,
      checks: [],
    };
    tab = "consoleTab";
  } finally {
    lock(false);
    show();
  }
}
$("debug").onclick = () => run(true);
$("run").onclick = () => run(false);

function show() {
  paint();
  bottom();
  $("history").replaceChildren();
  for (const h of p.history)
    button(
      "history",
      '<span class="' + h.status + '">● ' + h.status + "</span>" + esc(h.at),
      () => download("simulation.log", h.log),
    );
  const d = $("details");
  if (!result) {
    d.innerHTML =
      "<h3>Ready to inspect</h3><p>Run the testbench or choose Debug RTL to search for a repair. Use the help icon for the CHECK format.</p>";
    return;
  }
  const { status, checks, patch, attempts } = result,
    fails = checks.filter((c) => !c.ok),
    f = fails[0];
  d.innerHTML =
    '<div class="row"><h3 class="' +
    status +
    '">' +
    {
      fail: "Mismatch detected",
      pass: "All checks passed",
      unchecked: "No checks found",
      error: "Run stopped",
    }[status] +
    "</h3></div>";
  if (f) {
    d.innerHTML +=
      '<div class="row"><span class="pill">' +
      esc(f.name) +
      '</span><span class="pill">Cycle ' +
      f.cycle +
      '</span><span class="pill">' +
      f.time +
      ' ns</span></div><div class="metrics"><div>Expected<b class="pass">' +
      esc(f.expected) +
      '</b></div><div>Actual<b class="fail">' +
      esc(f.actual) +
      "</b></div></div>";
    const instruction = result.retired?.find((r) => r.cycle === f.cycle);
    if (instruction)
      d.innerHTML +=
        '<p class="fn">PC 0x' +
        instruction.pc +
        " · " +
        esc(instruction.assembly) +
        "</p>";
    if (patch) {
      d.innerHTML +=
        '<hr><div class="row"><b>Suggested fix</b><span class="spacer"></span><span class="pill">' +
        esc(patch.file) +
        ":" +
        patch.line +
        "</span></div><p>" +
        esc(patch.reason) +
        (patch.path?.length > 1
          ? "<br>Traced upstream · " + esc(patch.path.join(" ← "))
          : "") +
        '.</p><pre class="diff"><span class="fail">− ' +
        esc(patch.before.trim()) +
        '</span><span class="pass">+ ' +
        esc(patch.after.trim()) +
        '</span></pre><p class="pass">✓ Trial passed ' +
        checks.length +
        " / " +
        checks.length +
        " checks</p>";
      button(
        "details",
        "Apply & rerun",
        () => {
          undo = {
            name: patch.file,
            src: p.files[patch.file],
          };
          const a = undo.src.split("\n");
          a[patch.line - 1] = patch.after;
          p.files[patch.file] = a.join("\n");
          openFile(patch.file);
          persist();
          run(false);
        },
        "primary",
      );
      if (p.spec || config.specs[key])
        button("details", "Test on more seeds", openSuite);
    } else if (attempts === undefined)
      button("details", "Search for a fix", () => run(true), "primary");
    else
      d.innerHTML +=
        "<p>No passing change in " +
        attempts +
        " trials. Inspect the trace or ask the local model.</p>";
  } else
    d.innerHTML +=
      "<p>" +
      {
        pass:
          checks.length +
          " comparisons passed. This covers only the supplied stimulus.",
        error: "Open Console for details.",
        unchecked: "Simulation finished without CHECK rows. See setup & help.",
      }[status] +
      "</p>";
  if (undo)
    button("details", "Undo repair", () => {
      p.files[undo.name] = undo.src;
      openFile(undo.name);
      undo = null;
      persist();
      run(true);
    });
}
const tabs = ["waves", "checks", "consoleTab"];
for (const id of tabs)
  $(id).onclick = () => {
    tab = id;
    bottom();
  };
$("minus").onclick = () => {
  zoom = Math.max(1, zoom / 2);
  bottom();
};
$("plus").onclick = () => {
  zoom = Math.min(16, zoom * 2);
  bottom();
};

function bottom() {
  const out = $("output");
  for (const id of tabs) $(id).classList.toggle("active", id === tab);
  $("time").textContent = "";
  $("checks").textContent =
    "Checks" +
    (result
      ? " · " +
        result.checks.filter((c) => c.ok).length +
        "/" +
        result.checks.length
      : "");
  for (const k of ["plus", "minus"])
    $(k).style.display = tab === "waves" ? "" : "none";
  if (!result) {
    out.innerHTML = "<p>Run your design to view results.</p>";
    return;
  }
  if (tab === "consoleTab") {
    out.innerHTML = "<pre>" + esc(result.log) + "</pre>";
    return;
  }
  if (tab === "checks") {
    out.innerHTML =
      "<table><tr><th>Cycle</th><th>Time</th><th>Signal</th><th>Expected</th><th>Actual</th><th>Status</th></tr>" +
      result.checks
        .map(
          (c) =>
            "<tr><td>" +
            c.cycle +
            "</td><td>" +
            c.time +
            " ns</td><td>" +
            esc(c.name) +
            "</td><td>" +
            esc(c.expected) +
            "</td><td>" +
            esc(c.actual) +
            '</td><td class="' +
            (c.ok ? "pass" : "fail") +
            '">' +
            (c.ok ? "Pass" : "Fail") +
            "</td></tr>",
        )
        .join("") +
      "</table>";
    return;
  }
  const w = result.wave;
  if (!w?.signals?.length) {
    out.innerHTML =
      "<p>No trace.vcd found. See setup & help for dump commands.</p>";
    return;
  }
  const signals = w.signals
    .slice()
    .sort(
      (a, b) =>
        ["clk", "reset", "enable", "expected", "count"].indexOf(a.name) -
        ["clk", "reset", "enable", "expected", "count"].indexOf(b.name),
    );
  const left = 145,
    width = Math.max(out.clientWidth - left - 30, 430) * zoom,
    end = w.end || 1,
    height = 32 + signals.length * 34,
    x = (t) => left + (t * width) / end;
  $("time").textContent = (w.limited ? "Partial · " : "") + marker + " ns";
  let svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    (left + width + 30) +
    '" height="' +
    height +
    '" fill="#9da5b2" font-size="12">';
  const step = 10 ** Math.floor(Math.log10(end / (width / 75)));
  const interval =
    [1, 2, 5, 10].find((m) => (m * step * width) / end >= 58) * step;
  for (let i = 0; i * interval <= end && i < 500; i++) {
    const t = i * interval;
    svg +=
      '<path stroke="#252930" d="M' +
      x(t) +
      " 22V" +
      height +
      '"/><text x="' +
      x(t) +
      '" y="17" text-anchor="middle">' +
      Number(t.toPrecision(5)) +
      "</text>";
  }
  signals.forEach((s, i) => {
    const y = 32 + i * 34,
      color = ["#b7f977", "#72d9ff", "#b49afa", "#f3be76", "#ff8f9c"][i % 5];
    const value = s.values.filter((a) => a[0] <= marker).at(-1)?.[1] ?? "x";
    svg +=
      '<path stroke="#202329" d="M0 ' +
      (y + 27) +
      "H" +
      (left + width) +
      '"/><g fill="' +
      color +
      '"><text x="16" y="' +
      (y + 14) +
      '">' +
      esc(s.name.slice(0, 12)) +
      '</text><text x="128" y="' +
      (y + 14) +
      '" text-anchor="end">' +
      esc(value.slice(0, 5)) +
      "</text>";
    s.values.forEach(([t, v], j) => {
      const a = x(t),
        b = x(s.values[j + 1]?.[0] ?? end),
        high = v === "1";
      if (s.width === 1 && /^[01]$/.test(v)) {
        svg +=
          '<path fill="none" stroke="' +
          color +
          '" stroke-width="1.6" d="M' +
          a +
          " " +
          (y + (high ? 0 : 18)) +
          "H" +
          b +
          (b < x(end) ? "V" + (y + (high ? 18 : 0)) : "") +
          '"/>';
      } else {
        const k = Math.min((b - a) / 2, 4);
        svg +=
          '<path fill-opacity=".08" stroke="' +
          color +
          '" d="M' +
          a +
          " " +
          (y + 9) +
          "l" +
          k +
          " -9H" +
          (b - k) +
          "l" +
          k +
          " 9 -" +
          k +
          " 9H" +
          (a + k) +
          'Z"/>';
        if (b - a > v.length * 8 + 8)
          svg +=
            '<text x="' +
            (a + b) / 2 +
            '" y="' +
            (y + 13) +
            '" text-anchor="middle">' +
            esc(v) +
            "</text>";
      }
    });
    svg += "</g>";
  });
  svg +=
    '<path stroke="#ff7777" stroke-width="1.5" d="M' +
    x(marker) +
    " 24V" +
    height +
    '"/><path fill="#ff7777" d="M' +
    x(marker) +
    ' 31l-5 -9h10Z"/></svg>';
  out.innerHTML = svg;
  out.firstChild.onclick = (e) => {
    marker =
      Math.round(
        Math.min(
          end,
          Math.max(
            0,
            ((e.clientX - out.firstChild.getBoundingClientRect().left - left) *
              end) /
              width,
          ),
        ) * 1000,
      ) / 1000;
    bottom();
  };
}
window.onresize = bottom;

function demo(k) {
  return {
    files: {
      ...config.examples[k],
    },
    top: "tb",
    bench: "tb.sv",
    history: [],
  };
}
async function start() {
  config = await api("init");
  $("online").textContent = config.installed
    ? "Icarus · Local"
    : "Install Icarus";
  $("model").textContent = config.model;
  const previous = JSON.parse(localStorage.getItem("silicon-v1") || "null");
  for (const k in config.examples) projects[k] = demo(k);
  if (previous) Object.assign(projects, previous.projects);
  selectProject(previous?.key || "counter");
  if (!previous) run(true);
}
start().catch((e) => toast(e.message));

const labOut = $("labResult");
function loadSpec() {
  $("spec").value =
    p.spec ?? JSON.stringify(config.specs[key] || config.specs.alu, null, 2);
}
$("spec").oninput = () => {
  p.spec = $("spec").value;
  labOut.replaceChildren();
  persist();
};
$("restoreSpec").onclick = () => {
  delete p.spec;
  persist();
  loadSpec();
  labOut.replaceChildren();
};
$("verify").onclick = () => {
  $("lab").showModal();
  loadSpec();
  $("specBody").hidden = true;
  labOut.innerHTML =
    "<h3>" +
    esc(key) +
    "</h3><p>Trace signal dependencies with Slang, generate a self-checking bench from a JSON reference, or run lint and simulation with Verilator 5. Choose RV32 trace after running the processor demo.</p><p>Graph and cocotb omit the selected testbench. Select the correct bench in Explorer. Use trusted designs only.</p>";
};
function drawGraph({ edges, roots }) {
  const nodes = [...new Set(edges.flatMap(([a, b]) => [a, b]))].sort();
  if (!nodes.length) {
    labOut.textContent =
      "No dependencies found. Check the selected testbench and source files.";
    return;
  }
  labOut.innerHTML =
    "<p>" +
    esc(roots.join(", ")) +
    " · " +
    nodes.length +
    " signals · " +
    edges.length +
    ' edges. Select a signal or click a connection to follow it.</p><select id="focus" aria-label="Focused signal"></select><div id="net"></div>';
  const focus = $("focus");
  focus.replaceChildren(...nodes.map((n) => new Option(n, n)));
  focus.value =
    nodes.find((n) =>
      n.endsWith("." + result?.checks.find((c) => !c.ok)?.name),
    ) || edges[0][1];
  function renderNet() {
    const active = focus.value;
    $("net").innerHTML =
      '<div id="drivers"><p>Drivers</p></div><b class="pass">' +
      esc(active) +
      '</b><div id="consumers"><p>Loads</p></div>';
    for (const [a, b, kind] of edges) {
      function link(id, n) {
        button(id, esc(n) + " <small>" + esc(kind) + "</small>", () => {
          focus.value = n;
          renderNet();
        });
      }
      if (active === b) link("drivers", a);
      if (active === a) link("consumers", b);
    }
  }
  focus.onchange = renderNet;
  renderNet();
}
function traceTable() {
  const rows = result?.retired;
  if (!rows?.length) {
    labOut.textContent =
      "Run the RV32 demo first, or emit RETIRE rows from your own bench.";
    return;
  }
  labOut.innerHTML =
    "<table><tr><th>Cycle</th><th>PC</th><th>Word</th><th>Instruction</th><th>Checks</th></tr>" +
    rows
      .map((r) => {
        const c = result.checks.filter((x) => x.cycle === r.cycle);
        const status = c.length
          ? c.every((x) => x.ok)
            ? "pass"
            : "fail"
          : "unchecked";
        return (
          "<tr><td>" +
          r.cycle +
          "</td><td>" +
          esc(r.pc) +
          "</td><td>" +
          esc(r.word) +
          "</td><td>" +
          esc(r.assembly) +
          '</td><td class="' +
          status +
          '">' +
          status +
          "</td></tr>"
        );
      })
      .join("") +
    "</table>";
}
async function lab(mode) {
  if (busy) return;
  const specMode = ["specs", "generate", "cocotb"].includes(mode);
  $("specBody").hidden = !specMode;
  for (const el of document.querySelectorAll("#lab nav button"))
    el.classList.toggle("active", el.id === (specMode ? "specs" : mode));
  labOut.replaceChildren();
  if (mode === "specs") return;
  if (mode === "retire") return traceTable();
  lock(true);
  labOut.textContent = "Running " + mode + " locally…";
  try {
    const obj = await api("lab", {
      mode,
      files: p.files,
      bench: p.bench,
      top: p.top,
      spec: specMode ? JSON.parse($("spec").value) : undefined,
    });
    if (mode === "graph") return drawGraph(obj);
    if (mode === "generate") {
      labOut.innerHTML =
        '<p class="pass">' +
        obj.rows.length +
        " samples generated. This will replace the selected testbench in your browser copy.</p>";
      button("labResult", "Replace " + esc(p.bench) + " & debug", () => {
        if (!confirm("Replace " + p.bench + " with the generated testbench?"))
          return;
        p.files[p.bench] = obj.source;
        p.top = "tb";
        $("top").value = "tb";
        openFile(p.bench);
        changed();
        $("lab").close();
        run(true);
      });
      button("labResult", "Download tb.sv", () =>
        download("tb.sv", obj.source),
      );
      const pre = document.createElement("pre");
      pre.textContent = obj.source;
      labOut.append(pre);
    } else {
      labOut.innerHTML =
        '<b class="' +
        (obj.ok ? "pass" : "fail") +
        '">' +
        (obj.ok ? "Tool completed" : "Tool failed") +
        "</b><pre>" +
        esc(obj.log) +
        "</pre>";
    }
  } catch (e) {
    labOut.textContent = e.message;
  } finally {
    lock(false);
  }
}
for (const m of [
  "graph",
  "specs",
  "generate",
  "lint",
  "assert",
  "cocotb",
  "retire",
])
  $(m).onclick = () => lab(m);
$("lab").oncancel = (e) => {
  if (busy) e.preventDefault();
};

function openSuite() {
  $("lab").close();
  $("suiteOut").replaceChildren();
  const ready = p.spec || config.specs[key];
  $("suiteIntro").textContent = ready
    ? (result?.patch
        ? "Compare current RTL and the proposed edit"
        : "Test current RTL") +
      " using the Test generator specification. The original bench stays unchanged. Enter up to 12 distinct seeds."
    : "This project needs a reference specification. Edit and save it under Verify → Test generator, or choose the pipeline, counter or alu demo.";
  $("runSuite").hidden = !ready;
  $("seeds").parentElement.hidden = !ready;
  $("regression").showModal();
}
$("suite").onclick = openSuite;
$("regression").oncancel = (e) => {
  if (busy) e.preventDefault();
};
$("seeds").oninput = () => $("suiteOut").replaceChildren();

function renderSuite(report) {
  const { runs, coverage, groups, unique, patch } = report;
  const target = patch ? "candidate" : "current";
  const selected = runs.filter((r) => r.variant === target);
  const passed = selected.filter((r) => r.status === "pass").length;
  const out = $("suiteOut");
  out.innerHTML =
    '<hr><div class="row"><b class="' +
    (passed === selected.length ? "pass" : "fail") +
    '">' +
    passed +
    " / " +
    selected.length +
    " " +
    target +
    ' runs passed</b><span class="spacer"></span>' +
    unique +
    " distinct completed baseline traces</div>";
  for (const g of groups) {
    const summary = document.createElement("p");
    summary.textContent =
      g.variant + " · " + g.label + " · seeds " + g.seeds.join(", ");
    out.append(summary);
  }
  const table = document.createElement("table");
  table.innerHTML =
    "<tr><th>Seed</th><th>Design</th><th>Status</th><th>Checks</th><th>First mismatch</th></tr>";
  for (const r of runs) {
    const c = r.first;
    const tr = table.insertRow();
    for (const v of [
      r.seed,
      r.variant,
      r.status,
      r.checks,
      c
        ? c.name +
          " @ " +
          c.time +
          " ns · expected " +
          c.expected +
          ", got " +
          c.actual
        : "—",
    ]) {
      tr.insertCell().textContent = v;
    }
    tr.cells[2].className = r.status;
    if (r.detail) {
      const details = document.createElement("details");
      details.innerHTML =
        "<summary>Log</summary><pre>" + esc(r.detail) + "</pre>";
      tr.cells[4].append(details);
    }
  }
  out.append(table);
  const bits = coverage.reduce((n, c) => n + c.width, 0);
  const hit = bits - coverage.reduce((n, c) => n + c.missing.length, 0);
  out.insertAdjacentHTML(
    "beforeend",
    "<hr><b>Input coverage · " +
      hit +
      " / " +
      bits +
      " bits</b><p>Counts bits driven to both 0 and 1 across completed baseline tests. This measures stimulus only.</p>",
  );
  for (const c of coverage) {
    const row = document.createElement("div");
    row.className = "row bin";
    row.innerHTML =
      "<code>" +
      esc(c.name) +
      '</code><progress max="' +
      c.width +
      '" value="' +
      (c.width - c.missing.length) +
      '"></progress><span>' +
      c.distinct +
      " values" +
      (c.missing.length ? " · unexercised bits " + c.missing.join(", ") : "") +
      "</span>";
    out.append(row);
  }
  button("suiteOut", "Download JSON report", () =>
    download("regression.json", JSON.stringify(report, null, 2)),
  );
}

$("runSuite").onclick = async () => {
  const out = $("suiteOut");
  lock(true);
  out.textContent = "Running Icarus simulations…";
  try {
    const seeds = $("seeds")
      .value.split(",")
      .map((n) => {
        if (!/^\d+$/.test(n.trim()))
          throw Error("Enter comma-separated integer seeds.");
        return Number(n);
      });
    const report = await api("regression", {
      files: p.files,
      bench: p.bench,
      top: p.top,
      spec: p.spec ? JSON.parse(p.spec) : config.specs[key],
      seeds,
      patch: result?.patch,
    });
    renderSuite(report);
  } catch (e) {
    out.textContent = e.message;
  } finally {
    lock(false);
  }
};

const hw = $("hwResult");
$("siliconLab").onclick = () => {
  $("dut").value =
    config.specs[key]?.module ??
    (key === "rv32" || key === "fifo" || key === "controller" ? key : "");
  $("golden").value = "";
  hw.replaceChildren();
  $("hardware").showModal();
};
$("hardware").oncancel = (e) => {
  if (busy) e.preventDefault();
};
async function analyze(mode) {
  if (busy) return;
  lock(true);
  hw.textContent = "Running Yosys…";
  try {
    const payload = {
      mode,
      files: p.files,
      bench: p.bench,
      top: $("dut").value.trim(),
    };
    if (mode === "prove") {
      const selected = Array.from($("golden").files);
      if (!selected.length) throw Error("Choose reference RTL files first.");
      payload.golden = Object.fromEntries(
        await Promise.all(selected.map(async (f) => [f.name, await f.text()])),
      );
      payload.depth = Number($("depth").value);
    }
    const report = await api("hardware", payload);
    if (mode === "prove") {
      hw.innerHTML =
        "<h3>" +
        esc(report.status) +
        " · " +
        report.depth +
        " steps</h3><pre>" +
        esc(report.log) +
        "</pre>";
    } else {
      hw.innerHTML =
        "<table><tr><th>ABC</th><th>Cells</th><th>Registers</th><th>Area (GE)</th><th>Delay (ps)</th></tr>" +
        Object.entries(report)
          .map(
            ([name, m]) =>
              "<tr><td>" +
              name +
              "</td><td>" +
              m.cells +
              "</td><td>" +
              m.registers +
              "</td><td>" +
              m.area +
              "</td><td>" +
              m.delay +
              "</td></tr>",
          )
          .join("") +
        "</table><p>Generic gate model without interconnect or process data. Use a characterized library for sign-off.</p>";
      for (const [name, m] of Object.entries(report)) {
        const path = document.createElement("p");
        path.textContent =
          name + " · " + (m.path.join(" → ") || "No combinational path");
        hw.append(path);
      }
      button(
        "hwResult",
        "Suggest optimizations with local Ollama",
        async () => {
          const output = document.createElement("p");
          output.textContent = "Consulting local model…";
          hw.append(output);
          lock(true);
          try {
            const answer = await api("ask", {
              question:
                "Compare these measured mapping flows. Suggest one RTL area experiment and one critical path experiment. Distinguish estimates from evidence. Never claim unmeasured gains.",
              report,
              files: p.files,
            });
            output.textContent = answer.answer;
          } catch (e) {
            output.textContent = e.message;
          } finally {
            lock(false);
          }
        },
      );
    }
    button("hwResult", "Export JSON", () =>
      download(mode + ".json", JSON.stringify(report, null, 2)),
    );
  } catch (e) {
    hw.textContent = e.message;
  } finally {
    lock(false);
  }
}
$("synth").onclick = () => analyze("synth");
$("prove").onclick = () => analyze("prove");

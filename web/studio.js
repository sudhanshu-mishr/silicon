const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const icons = {
 validate:"M4 4h16v16H4zM7 12l3 3 7-7",
 diagnose:"M5 3h14v18H5zM8 12h2l2-5 2 10 2-5h1",
 atlas:"M3 5h18v14H3zM3 12h5l2-4 4 8 2-4h5",
 benchmark:"M3 4h18v16H3zM6 16v-4M11 16V8M16 16v-6",
 explore:"M3 3h7v7H3zM14 14h7v7h-7zM6 10v7h8M10 6h7v8",
 ide:"M3 4h18v16H3zM3 9h18M14 9v11M6 12l3 2-3 2",
 scout:"M3 8V4h5M16 4h5v4M21 16v4h-5M8 20H3v-4M4 12h5l2-4 3 8 2-4h4",
 bench:"M3 4h18v16H3zM6 13h3V8h6v5h3",
 engine:"M3 12h5l3-8 3 16 3-8h4",
 research:"M4 19V5M4 19h16M7 15l4-6 4 3 5-8M16 4h4v4",
 home:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  soc: "M4 4h16v16H4zM9 9h6v6H9zM8 1v3m8-3v3M8 20v3m8-3v3M1 8h3m-3 8h3M20 8h3m-3 8h3",
  ml: "M4 5h4v4H4zM16 5h4v4h-4zM10 15h4v4h-4zM6 9l6 6 6-6M8 7h8",
  pcb: "M3 3h18v18H3zM3 9h6v6h6V9h6M9 3v6m6 6v6",
  rtl: "M4 5h16v14H4zM8 10l3 2-3 2m5 0h3",
  lab: "M9 3h6m-5 0v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M7 15h10",
  chip: "M5 5h14v14H5z M9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3",
  wave: "M2 12h4l3-9 5 18 3-9h5",
  gates: "M4 3h6v6H4zM14 15h6v6h-6zM4 15h6v6H4zM7 9v6m0-3h10v3",
  time: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 3",
  shield: "M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM8 12l3 3 5-6",
  state:
    "M2 6a4 4 0 1 0 8 0 4 4 0 1 0-8 0M14 18a4 4 0 1 0 8 0 4 4 0 1 0-8 0M10 6h8v5m-3-3 3 3 3-3M14 18H6v-5m-3 3 3-3 3 3",
  down: "M12 2v13m-5-5 5 5 5-5M4 16v5h16v-5",
  play: "M6 4v16l13-8z",
  pause: "M7 4v16m10-16v16",
  sparkle: "M10 3Q10 12 2 13Q10 13 10 22Q11 13 19 13Q11 12 10 3 M19 2v7M16 5h6",
  code: "M7 7l-5 5 5 5m10-10 5 5-5 5M14 3l-4 18",
  list: "M8 6h13M8 12h13M8 18h13M3 6h1m-1 6h1m-1 6h1",
  back: "M3 5v6h6M3 11a9 9 0 1 1 2 7",
  tick: "M4 12l5 5L20 6",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6m0-10v.3",
};
const icon = (k) =>
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="' +
  icons[k] +
  '"/></svg>';
const pages = {
 home:"Projects",
 explore:"Explore",
 benchmark:"Benchmarks",
 validate:"Validation lab",
 diagnose:"RTL Intelligence",
 atlas:"Failure Atlas",
 ide:"Design IDE",
 scout:"RTL scan",
 bench:"Verify",
 engine:"Engineer",
  rtl: "My RTL",
  pcb: "PCB Studio",
  ml: "ML Studio",
  soc:"SoC Studio",
  research:"Research Lab",
  lab: "ALU lab",
  wave: "RTL debugger",
  shield: "Formal checks",
  gates: "Synthesis",
  time: "Timing",
  state: "State machine",
};
const designs = {
  pipeline: [
    "Pipeline",
    "Two-stage pipeline",
    "The execute register advances during a stall. Invert the stall condition so both stages freeze together.",
  ],
  counter: [
    "Counter",
    "8-bit counter",
    "The counter advances while enable is low. Restore active-high counting.",
  ],
  alu: [
    "ALU",
    "Arithmetic logic unit",
    "Operation 2 uses OR. XOR must clear bits that are set in both operands.",
  ],
  controller: [
    "Controller",
    "Transfer controller",
    "The waiting state exits without a grant. Require grant before sending.",
  ],
  fifo: [
    "FIFO",
    "Four-entry FIFO",
    "The write guard rejects entry four. Accept writes until all four slots are occupied.",
  ],
  rv32: [
    "RISC-V",
    "RV32 processor",
    "The SUB decode performs addition. Its incorrect writeback changes the branch outcome.",
  ],
};
const live = location.pathname.endsWith("/studio");
let key = "pipeline",
  view = "wave",
  cache = {},
  fixed = {},
  cursor = 0,
  frame = 0,
  zoom = 1,
  source = "",
  opt = "full",
  goal = "area",
  period = 500;
const current = () => cache[key][fixed[key] ? 1 : 0];
const first = () => cache[key][0].sim.checks.find((x) => !x.ok);
const candidate = () => cache[key][0].sim.patch;
function linkList(id, items, selected, click) {
  $(id).innerHTML = Object.entries(items)
    .map(
      ([k, v]) =>
        '<button data-key="' +
        k +
        '" class="' +
        (selected === k ? "active" : "") +
        '">' +
        icon(id !== "designs" ? k : "chip") +
        (id !== "designs" ? v : v[0]) +
        "</button>",
    )
    .join("");
  for (const b of $(id).children) b.onclick = () => click(b.dataset.key);
}
function stop() {
  cancelAnimationFrame(frame);
  frame = 0;
  if ($("play")) $("play").innerHTML = icon("play");
}
async function load(k, page = "wave") {
  MLStudio.stop();
  PCBStudio.stop();
  PCB.pause();
  stop();
  releaseLab();
  key = k;
  view = page;
  zoom = 1;
  $("workspace").innerHTML = "<p>Loading " + designs[k][0] + "…</p>";
  try {
    if (!cache[k]) {
      const response = await fetch((live ? "/samples/" : "./") + k + ".json");
      if (!response.ok)
        throw Error("Run python3 studio.py samples to prepare local results.");
      cache[k] = await response.json();
    }
    if (key !== k) return;
    source = candidate().file;
    cursor = first().time;
    draw();
  } catch (e) {
    if (key === k) $("workspace").textContent = e.message;
  }
}
function mobileNav(open) {
  $("mobileMenu").setAttribute("aria-expanded",String(open));
  $("mobileMenu").textContent=open?"Close ×":"Studios ▾";
  document.querySelector("body > aside").classList.toggle("expanded",open);
}
$("mobileMenu").onclick=()=>mobileNav($("mobileMenu").getAttribute("aria-expanded")!=="true");
function draw() {
  mobileNav(false);
  Bench.stop();
  CompareRTL.stop();
  ScoutUI.stop();
  DesignUI.stop();
  ExploreUI.stop();
  BenchmarkUI.stop();
  FailureUI.stop();
  DiagnosisUI.stop();
  ValidationUI.stop();
  Engineer.stop();
  Synthesis.invalidate();
  LabUI.stop();
  MLStudio.stop();
  PCBStudio.stop();
  PCB.pause();
  releaseLab();
  $("export").hidden = ["lab", "rtl", "pcb", "ml"].includes(view);
  if (!live)
    $("info").textContent = ["rtl", "pcb", "ml"].includes(view)
      ? "In browser"
      : view === "lab"
        ? "Live model"
        : "Recorded runs";
  stop();
  const active=view==="compare"?"bench":view==="ml"&&MLStudio.system()?"soc":view;
  const go=(k)=>{
    if(k==="pcb"){view="pcb";draw();PCBStudio.open();window.scrollTo(0,0);return}
    window.scrollTo(0,0);
    if(k==="soc"||k==="ml"){
      MLStudio.switchStudio(k==="soc");
      view="ml";return draw();
    }
    if (k==="validate" || k==="diagnose" || k==="atlas" || k==="benchmark" || k==="explore" || k==="ide" || k==="scout" || k==="bench" || k==="engine" || k==="research" || k === "home" || k === "pcb" || k === "rtl") {
      view = k==="bench"?"compare":k;
      return draw();
    }
    if (!cache[key]) return load(k === "state" ? "controller" : key, k);
    if (k === "state") load("controller", k);
    else {
      view = k;
      draw();
    }
  };
  const demos=["wave","shield","gates","time","state"];
  const links=(demo)=>Object.fromEntries(Object.entries(pages).filter(([k])=>demos.includes(k)===demo));
  const primary=["home","pcb","rtl","ide","diagnose","validate","ml","soc"];
  const all=links(false);
  linkList("nav",Object.fromEntries(primary.map(k=>[k,all[k]])),active,go);
  linkList("other39",Object.fromEntries(Object.entries(all).filter(([k])=>!primary.includes(k))),active,go);
  $("extra39").open=Object.hasOwn(all,active)&&!primary.includes(active);
  $("workspace").dataset.page=active;
  if(!matchMedia("(prefers-reduced-motion: reduce)").matches)
    $("workspace").animate([{opacity:.55,transform:"translateY(5px)"},{opacity:1,transform:"none"}],{duration:230,easing:"ease-out"});
  linkList("recordedNav",links(true),active,go);
  $("examples").open=demos.includes(view);
  linkList(
    "designs",
    designs,
    ["rtl", "pcb", "ml"].includes(view) ? null : key,
    (k) => load(k),
  );
  $("breadcrumb").textContent = pages[active];
  $("info").hidden=!live && ["rtl","pcb","ml","home"].includes(view);
  $("projectSave").hidden=demos.includes(view)||view==="lab"||view==="research"||view==="engine";
  $("projectStatus").hidden=$("projectSave").hidden;
  if(view==="validate"){$("export").hidden=true;$("info").hidden=true;$("projectSave").hidden=true;$("projectStatus").hidden=true;return ValidationUI.open()}
  if(view==="diagnose"){$("export").hidden=true;$("info").hidden=true;$("projectSave").hidden=true;$("projectStatus").hidden=true;return DiagnosisUI.open()}
  if(view==="atlas"){$("export").hidden=true;$("info").hidden=true;$("projectSave").hidden=true;$("projectStatus").hidden=true;return FailureUI.open()}
  if(view==="benchmark"){$("export").hidden=true;$("info").hidden=true;$("projectSave").hidden=true;$("projectStatus").hidden=true;return BenchmarkUI.open()}
  if(view==="explore"){$("export").hidden=true;$("info").hidden=true;return ExploreUI.open()}
  if(view==="ide"){$("export").hidden=true;$("info").hidden=true;return DesignUI.open()}
  if(view==="scout"){$("export").hidden=true;$("info").hidden=true;return ScoutUI.open()}
  if(view==="compare"){$("export").hidden=true;$("info").hidden=true;return CompareRTL.open()}
  if(view==="bench"){$("export").hidden=true;$("info").hidden=true;return Bench.open()}
  if(view==="engine"){$("export").hidden=true;$("info").hidden=true;return Engineer.open()}
  if(view==="research"){$("export").hidden=true;if(!live)$("info").hidden=true;return LabUI.open()}
  if(view==="home"){$("export").hidden=true;return Projects.home()}
  if (view === "rtl") return openRTL();
  if (view === "ml") return MLStudio.open();
  if (view === "pcb") return PCB.open();
  if (view === "lab") return openLab();
  const ok = fixed[key];
  const title =
    '<div class="between title"><div><div class="row"><h1>' +
    designs[key][1] +
    '</h1><span class="badge ' +
    (ok ? "good" : "") +
    '">' +
    (ok ? "Repaired" : "Mismatch") +
    "</span></div><p>" +
    pages[view] +
    " &nbsp; / &nbsp; " +
    (view === "wave" || view === "state" ? "Icarus Verilog" : "Yosys") +
    " &nbsp; / &nbsp; " +
    current().sim.checks.length +
    ' comparisons</p></div><div class="row">' +
    (view === "wave"
      ? '<button id="replay">' + icon("play") + "Replay</button>"
      : "") +
    '<button class="dark" id="toggle">' +
    icon(ok ? "back" : "tick") +
    (ok ? "Restore fault" : "Apply fix") +
    "</button></div></div>";
  $("workspace").innerHTML = title + '<div id="content"></div>';
  $("toggle").onclick = () => {
    fixed[key] = !fixed[key];
    cursor = first().time;
    draw();
  };
  if (view === "wave") debuggerPanel();
  else if (view === "shield") formal();
  else if (view === "state") fsm();
  else engineering();
}
function debuggerPanel() {
  const s = current().sim,
    p = candidate(),
    bad = first(),
    ok = fixed[key],
    matched = s.checks.filter((c) => c.ok).length;
  $("content").innerHTML =
    '<div class="grid"><div class="card waves"><div class="bar">' +
    icon("wave") +
    '<h2>Waveforms</h2><div class="grow"></div><button id="jump">Cycle ' +
    bad.cycle +
    ' ↗</button><button id="out" aria-label="Zoom out">−</button><button id="in" aria-label="Zoom in">+</button></div><div id="signal" class="sweep"></div><div class="row transport"><button id="play" aria-label="Play or pause">' +
    icon("play") +
    '</button><span id="readout"></span><input aria-label="Trace time" type="range" min="0" max="' +
    s.wave.end +
    '" id="slider"><span>' +
    s.wave.end +
    " ns</span></div></div>" +
    '<div class="card pad diag"><div class="row">' +
    icon("sparkle") +
    "<h2>" +
    (ok ? "Repair verified" : "Diagnosis") +
    '</h2><span class="grow"></span><span class="small mono">' +
    p.file +
    ":" +
    p.line +
    "</span></div><div><h3>" +
    (ok
      ? "All comparisons passed"
      : bad.name + " diverges at " + bad.time + " ns") +
    "</h3><p>" +
    designs[key][2] +
    '</p></div><div class="numbers"><div>Expected<b>' +
    bad.expected +
    '</b></div><div>Actual<b class="' +
    (ok ? "" : "wrong") +
    '">' +
    (ok ? bad.expected : bad.actual) +
    '</b></div></div><div class="patch"><del>− ' +
    esc(p.before.trim()) +
    "</del>\n<ins>+ " +
    esc(p.after.trim()) +
    '</ins></div><div class="grow"></div><button class="action" id="next">' +
    icon("shield") +
    (ok ? "View formal check" : "Review proposed fix") +
    "</button></div>" +
    '<div class="card"><div class="bar">' +
    icon("code") +
    '<h2>Source</h2><div class="grow"></div><select id="files" aria-label="Source file"></select></div><div class="scroll" id="code"></div></div>' +
    '<div class="card"><div class="bar">' +
    icon("list") +
    '<h2>Checks</h2><div class="grow"></div><span class="badge ' +
    (ok ? "good" : "") +
    '">' +
    matched +
    " / " +
    s.checks.length +
    ' passed</span></div><div class="scroll"><table><thead><tr><th>Time</th><th>Signal</th><th>Exp.</th><th>Got</th></tr></thead><tbody>' +
    s.checks
      .map(
        (c) =>
          '<tr data-t="' +
          c.time +
          '" class="' +
          (c.ok ? "" : "miss") +
          '"><td>' +
          c.time +
          " ns</td><td>" +
          esc(c.name) +
          "</td><td>" +
          c.expected +
          "</td><td>" +
          c.actual +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table></div></div></div>";
  $("next").onclick = () => {
    if (ok) {
      view = "shield";
      draw();
    } else {
      source = p.file;
      code();
      $("code").scrollIntoView({
        behavior: matchMedia("(prefers-reduced-motion:reduce)").matches
          ? "instant"
          : "smooth",
        block: "center",
      });
      $("code")
        .querySelector(".focus")
        ?.animate([{ background: "#fee3aa" }, { background: "#fff2e9" }], 700);
    }
  };
  for (const n of Object.keys(current().files))
    $("files").add(new Option(n, n));
  $("files").onchange = () => {
    source = $("files").value;
    code();
  };
  code();
  for (const tr of document.querySelectorAll("tr[data-t]"))
    tr.onclick = () => {
      stop();
      cursor = +tr.dataset.t;
      wave();
    };
  $("play").insertAdjacentHTML(
    "afterend",
    '<select id="speed" aria-label="Playback speed"><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1">1×</option><option value="2">2×</option></select>',
  );
  $("speed").value = speed;
  $("speed").onchange = (e) => (speed = Number(e.target.value));
  $("jump").insertAdjacentHTML(
    "beforebegin",
    '<button id="prevCheck" title="Previous check" aria-label="Previous check">‹</button><button id="nextCheck" title="Next check" aria-label="Next check">›</button>',
  );
  $("prevCheck").onclick = () => seek(-1, false);
  $("nextCheck").onclick = () => seek(1, false);
  if (!ok) {
    $("jump").textContent = "Next error";
    $("jump").onclick = () => seek(1, true);
  } else
    $("jump").onclick = () => {
      stop();
      cursor = bad.time;
      wave();
    };
  $("in").onclick = () => {
    zoom = Math.min(8, zoom * 2);
    wave();
  };
  $("out").onclick = () => {
    zoom = Math.max(1, zoom / 2);
    wave();
  };
  $("slider").oninput = (e) => {
    stop();
    cursor = +e.target.value;
    wave();
  };
  $("play").onclick = () => (frame ? stop() : play());
  $("replay").onclick = () => {
    stop();
    cursor = 0;
    play();
  };
  $("signal").onclick = (e) => {
    const rect = $("trace").getBoundingClientRect();
    cursor = Math.round(
      (Math.max(
        0,
        Math.min(1, (((e.clientX - rect.left) / rect.width) * 760 - 125) / 615),
      ) *
        s.wave.end) /
        zoom +
        Number($("trace").dataset.start),
    );
    stop();
    wave();
  };
  wave();
}
function code() {
  const p = candidate();
  $("files").value = source;
  $("code").innerHTML =
    '<div class="code">' +
    current()
      .files[source].split("\n")
      .map((l, i) => {
        const h = source === p.file && p.line === i + 1;
        return (
          '<div class="' +
          (h ? "focus" : "") +
          (h && fixed[key] ? " fixed" : "") +
          '"><i>' +
          (i + 1) +
          "</i>" +
          esc(l)
            .replace(
              /\b(module|endmodule|input|output|logic|always_ff|posedge|begin|end|if|else|case|wire|reg|bit|assign)\b/g,
              "<b>$1</b>",
            )
            .replace(/(\/\/.*)/, '<span class="comment">$1</span>') +
          "</div>"
        );
      })
      .join("") +
    "</div>";
  $("code").scrollTop = source === p.file ? Math.max(0, (p.line - 6) * 24) : 0;
}
function play() {
  const end = current().sim.wave.end;
  if (cursor >= end) cursor = 0;
  let last = performance.now();
  $("play").innerHTML = icon("pause");
  function tick(now) {
    if (now > last) {
      cursor = Math.min(end, cursor + ((now - last) * end * speed) / 6500);
      last = now;
      wave();
    }
    if (cursor < end) frame = requestAnimationFrame(tick);
    else stop();
  }
  frame = requestAnimationFrame(tick);
}
let speed = 1;
function sampleAt(values, time) {
  let lo = 0,
    hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid][0] <= time) lo = mid + 1;
    else hi = mid;
  }
  return values[lo - 1]?.[1] ?? "x";
}
function moveMarker(signals, x) {
  const chart = $("trace");
  chart
    .querySelector("#marker")
    .setAttribute("transform", "translate(" + x + " 0)");
  const labels = chart.querySelectorAll(".now");
  signals.forEach((s, i) => {
    const v = sampleAt(s.values, cursor);
    const label = v.length > 4 ? "…" + v.slice(-3) : v;
    if (labels[i].textContent !== label) labels[i].textContent = label;
  });
  $("slider").value = cursor;
  $("readout").textContent = Math.round(cursor) + " ns";
}
function wave() {
  const w = current().sim.wave,
    span = w.end / zoom,
    start = Math.min(w.end - span, Math.floor(cursor / span) * span),
    x = (t) => 125 + ((t - start) * 615) / span;
  const order = [
    "clk",
    "reset",
    "stall",
    "enable",
    "request",
    "grant",
    "done",
    "expected",
    first().name,
  ];
  const rank = (a) => (order.includes(a.name) ? order.indexOf(a.name) : 99);
  const signals = [...w.signals].sort((a, b) => rank(a) - rank(b)).slice(0, 8);
  if (
    $("trace") &&
    +$("trace").dataset.start === start &&
    +$("trace").dataset.span === span
  ) {
    moveMarker(signals, x(cursor));
    return;
  }
  const H = 39 + signals.length * 35;
  let html =
    '<svg id="trace" data-start="' +
    start +
    '" data-span="' +
    span +
    '" viewBox="0 0 760 ' +
    H +
    '" font-family="monospace" font-size="13" fill="#aeb7cb">';
  for (let i = 0; i <= 10; i++) {
    const a = 125 + i * 61.5;
    html +=
      '<path stroke="#323746" stroke-dasharray="3 4" d="M' +
      a +
      " 27V" +
      H +
      '"/><text text-anchor="middle" y="17" x="' +
      a +
      '">' +
      Number((start + (i * span) / 10).toFixed(1)) +
      "</text>";
  }
  signals.forEach((s, i) => {
    const y = 36 + 35 * i,
      col = [
        "#bcf782",
        "#79d5ff",
        "#be9bff",
        "#f5c372",
        "#ff9790",
        "#6ae2d3",
        "#9faeff",
        "#d9a6ed",
      ][i];
    const now = sampleAt(s.values, cursor);
    html +=
      '<g fill="' +
      col +
      '"><text x="9" y="' +
      (y + 15) +
      '">' +
      esc(s.name.slice(0, 10)) +
      '</text><text class="now" text-anchor="end" x="114" y="' +
      (y + 15) +
      '">' +
      esc(now.length > 4 ? "…" + now.slice(-3) : now) +
      "</text>";
    s.values.forEach(([t, v], j) => {
      const a = Math.max(125, x(t)),
        b = Math.min(740, x(s.values[j + 1]?.[0] ?? w.end));
      if (a >= b) return;
      const width = b - a;
      if (s.width === 1 && /^[01]$/.test(v)) {
        const high = v === "1";
        if (high)
          html +=
            '<rect x="' +
            a +
            '" y="' +
            y +
            '" width="' +
            width +
            '" height="20" opacity=".09"/>';
        html +=
          '<path fill="none" stroke="' +
          col +
          '" stroke-width="1.8" d="M' +
          a +
          " " +
          (y + (high ? 0 : 20)) +
          "H" +
          b +
          (b < 740 ? "V" + (y + (high ? 20 : 0)) : "") +
          '"/>';
      } else {
        const k = Math.min(4, width / 2);
        html +=
          '<path fill-opacity=".1" stroke="' +
          col +
          '" d="M' +
          a +
          " " +
          (y + 10) +
          "l" +
          k +
          " -10H" +
          (b - k) +
          "l" +
          k +
          " 10 -" +
          k +
          " 10H" +
          (a + k) +
          'Z"/>';
        if (width > v.length * 7 + 6)
          html +=
            '<text x="' +
            (a + b) / 2 +
            '" y="' +
            (y + 15) +
            '" text-anchor="middle">' +
            esc(v) +
            "</text>";
      }
    });
    html += "</g>";
  });
  const marks = [
    ...new Set(
      current()
        .sim.checks.filter((c) => !c.ok)
        .map((c) => c.time),
    ),
  ];
  for (const time of marks)
    if (time >= start && time <= start + span)
      html += '<circle fill="#ff8f79" cx="' + x(time) + '" cy="24" r="2.7"/>';
  $("signal").innerHTML =
    html +
    '<g id="marker"><path stroke="white" d="M0 25V' +
    H +
    '"/><path fill="white" d="M0 34l-6 -10h12Z"/></g></svg>';
  moveMarker(signals, x(cursor));
}
function seek(direction, failures) {
  stop();
  const steps = [
    ...new Set(
      current()
        .sim.checks.filter((c) => !failures || !c.ok)
        .map((c) => c.time),
    ),
  ].sort((a, b) => direction * (a - b));
  if (!steps.length) return;
  cursor = steps.find((t) => direction * (t - cursor) > 0) ?? steps[0];
  wave();
  const row = document.querySelector('tr[data-t="' + cursor + '"]');
  if (row)
    row.parentElement.parentElement.parentElement.scrollTop = Math.max(
      0,
      row.offsetTop - 65,
    );
}
document.addEventListener("keydown", (e) => {
  if (
    view !== "wave" ||
    !$("play") ||
    $("dialog").open ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.target.matches("input,select,textarea,button")
  )
    return;
  if (e.code === "Space") {
    e.preventDefault();
    $("play").click();
  }
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    e.preventDefault();
    seek(e.key === "ArrowRight" ? 1 : -1, e.shiftKey);
  }
});
function stats(pairs) {
  return (
    '<div class="stat">' +
    pairs
      .map(
        ([label, n]) =>
          '<div class="card pad"><p>' +
          label +
          "</p><strong>" +
          n +
          "</strong></div>",
      )
      .join("") +
    "</div>"
  );
}
function formal() {
  const f = current().formal;
  $("content").innerHTML =
    stats([
      ["Bound", f.depth + " steps"],
      ["Initial registers", "Zero"],
      ["Verdict", f.status],
    ]) +
    '<div class="card pad"><h2>Bounded equivalence</h2><p>Yosys SAT compares all outputs to a reference containing the reviewed one-line repair. Inputs are shared and unconstrained. A pass only establishes agreement with that reference for the stated bound. It does not prove the reference implements the full specification.</p><div class="patch">' +
    esc(candidate().after.trim()) +
    "</div><p>" +
    {
      counterexample:
        "The solver found an input sequence that separates the two designs. A high trigger marks divergent outputs.",
      inconclusive:
        "The solver reached its time budget. The simulation outcome remains separate.",
      "bounded pass": "No output differences were found within the bound.",
    }[f.status] +
    '</p></div><br><div class="card waves"><div class="bar">Solver output</div><pre class="log">' +
    esc(f.log) +
    "</pre></div>";
}
function engineering() {
  const maps = current().synthesis,
    m = maps[opt],
    timing = view === "time";
  const win = Object.keys(maps).sort(
    (a, b) => maps[a][goal] - maps[b][goal] || maps[a].area - maps[b].area,
  )[0];
  const bars = Object.entries(m.gates)
    .map(
      ([gate, n]) =>
        '<div class="row"><code>' +
        esc(gate) +
        '</code><div class="track"><span style="width:' +
        (n / Math.max(...Object.values(m.gates))) * 100 +
        '%"></span></div><b>' +
        n +
        "</b></div>",
    )
    .join("");
  $("content").innerHTML =
    stats(
      timing
        ? [
            ["Logic delay", m.delay + " ps"],
            ["Target period", period + " ps"],
            ["Model slack", period - m.delay + " ps"],
          ]
        : [
            ["Mapped cells", m.cells],
            ["Register bits", m.registers],
            ["Estimated area", m.area + " GE"],
          ],
    ) +
    '<div class="grid"><div class="card pad gates"><div class="between"><h2>' +
    (timing ? "Longest combinational path" : "Mapped cell mix") +
    '</h2><select id="map" aria-label="Mapping"><option value="full">ABC standard</option><option value="fast">ABC fast</option></select></div>' +
    (timing
      ? '<div class="path">' +
        m.path.map((t) => "<code>" + esc(t) + "</code>").join(" → ") +
        "</div><p>" +
        m.path.length +
        ' logic levels. Longest modeled path ending at a register input or design output.</p><div class="row"><label for="period">Period (ps)</label><input type="range" id="period" min="50" max="5000" step="10" value="' +
        period +
        '"></div>'
      : bars) +
    '</div><div class="card pad"><h2>Mapping optimizer</h2><p>Compare two Yosys synthesis runs on the same RTL.</p><select id="goal" aria-label="Goal"><option value="area">Minimize area</option><option value="delay">Minimize delay</option></select><div class="scroll"><table><tr><th>Flow</th><th>GE</th><th>ps</th></tr>' +
    Object.entries(maps)
      .map(
        ([name, x]) =>
          "<tr><td>" +
          name +
          "</td><td>" +
          x.area +
          "</td><td>" +
          x.delay +
          "</td></tr>",
      )
      .join("") +
    "</table></div><p>Best measured choice for " +
    goal +
    "<br><b>ABC " +
    (win === "fast" ? "fast" : "standard") +
    "</b> · " +
    maps[win].area +
    " GE · " +
    maps[win].delay +
    ' ps</p><button class="action" id="best">Inspect best mapping</button></div></div><br><p>Generic NAND2 gate equivalents and nominal gate delays. These estimates exclude wire loads, setup time, clock skew and process corners. Use a characterized library for sign-off.</p>';
  $("map").value = opt;
  $("map").onchange = (e) => {
    opt = e.target.value;
    engineering();
  };
  $("goal").value = goal;
  $("goal").onchange = (e) => {
    goal = e.target.value;
    engineering();
  };
  $("best").onclick = () => {
    opt = win;
    engineering();
  };
  if (timing)
    $("period").oninput = (e) => {
      period = Number(e.target.value);
      const n = document.querySelectorAll(".stat strong");
      n[1].textContent = period + " ps";
      n[2].textContent = period - m.delay + " ps";
    };
}
function fsm() {
  const rows = current().sim.checks;
  const names = ["Idle", "Waiting", "Send", "Finish"];
  $("content").innerHTML =
    '<div class="grid"><div class="card diagram"><svg viewBox="0 0 520 350" id="diagram"></svg></div><div class="card pad"><h2>Controller trace</h2><p>Step through the sampled state after each rising edge. Arrows show the intended sequence. The colored node tracks the actual register.</p><div id="stateInfo"></div><div class="row"><button id="prev">←</button><input aria-label="Cycle" type="range" id="cycle" min="0" max="' +
    (rows.length - 1) +
    '"><button id="nextState">→</button></div><button class="action" id="auto">Play trace</button></div></div>';
  let i = first().cycle;
  function paint() {
    const row = rows[i];
    $("diagram").innerHTML =
      '<path d="M165 85H355m-10 -8 10 8-10 8M400 130v90m-8 -10 8 10 8-10M355 265H165m10 -8-10 8 10 8M120 220v-90m-8 10 8-10 8 10" stroke="#a7b3d2" stroke-width="2" fill="none"/><g fill="#b2bed9" font-size="14"><text x="230" y="71">request</text><text x="414" y="177">grant</text><text x="240" y="293">done</text><text x="42" y="177">next tick</text></g>' +
      names
        .map((n, j) => {
          const active = j === +row.actual;
          return (
            '<g transform="translate(' +
            [120, 400, 400, 120][j] +
            " " +
            [85, 85, 265, 265][j] +
            ')"><circle r="44" stroke="' +
            (j === +row.expected ? "#c2fa88" : "#606b81") +
            '" stroke-width="2" fill="' +
            (active ? (row.ok ? "#bafa82" : "#ffa084") : "#282e41") +
            '"/><text y="5" text-anchor="middle" font-size="15" fill="' +
            (active ? "#151720" : "white") +
            '">' +
            n +
            "</text></g>"
          );
        })
        .join("");
    $("cycle").value = i;
    $("stateInfo").innerHTML =
      '<span class="badge ' +
      (row.ok ? "good" : "") +
      '">Cycle ' +
      i +
      " · " +
      row.time +
      ' ns</span><div class="numbers"><div>Expected<b>' +
      names[row.expected] +
      "</b></div><div>Actual<b>" +
      names[row.actual] +
      "</b></div></div>";
  }
  $("prev").onclick = () => {
    i = Math.max(0, i - 1);
    paint();
  };
  $("nextState").onclick = () => {
    i = Math.min(rows.length - 1, i + 1);
    paint();
  };
  $("cycle").oninput = (e) => {
    i = +e.target.value;
    paint();
  };
  $("auto").onclick = () => {
    if (frame) {
      stop();
      $("auto").textContent = "Play trace";
      return;
    }
    $("auto").textContent = "Pause";
    let last = performance.now();
    function step(now) {
      if (now - last > 600) {
        i = (i + 1) % rows.length;
        paint();
        last = now;
      }
      frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
  };
  paint();
}
$("export").innerHTML = icon("down") + "Export report";
$("export").onclick = () => {
  if (!cache[key] || view === "lab") return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(current(), null, 2)], {
      type: "application/json",
    }),
  );
  a.download = key + "-report.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$("about").innerHTML = icon("info") + "About the studio";
$("about").onclick = $("info").onclick = () => {
  $("message").innerHTML =
    "<h2>Silicon AI · Preview</h2><p>Edit logic and exhaustively check operand pairs in the live ALU lab. For waveform playback, press Space to play or pause and use the arrow keys to jump between checks.</p><p>Explore recorded Icarus and Yosys results for six example designs. Apply fix switches to a measured run of the repaired design. No server executes uploaded code in this preview.</p><p>Use My RTL for in-browser simulation. Verify checks clocked components with bounded SAT. Engineer checks combinational reductions. Use Save project to store studio inputs in this browser. Unsaved changes and simulation results are discarded on reload.</p>";
  $("dialog").showModal();
};
if (live) {
  $("info").textContent = "Open editor";
  $("info").onclick = () => location.assign("/");
}
view = location.hash==="#repair-lab"?"validate":["#pcb-ai","#hardware-agent","#reference-lab"].includes(location.hash)?"pcb":location.hash==="#validate"?"validate":location.hash==="#diagnose"?"diagnose":location.hash==="#atlas"?"atlas":location.hash==="#benchmark"?"benchmark":location.hash==="#explore"?"explore":["#learn","#ide"].includes(location.hash)?"ide":location.hash==="#scan"?"scout":location.hash==="#verify"?"compare":location.hash==="#bench"?"bench":location.hash==="#engine"?"engine":location.hash==="#research"?"research":["#ml", "#accelerator", "#fpga", "#advisor", "#repair", "#twin", "#architect","#soc","#compare"].includes(location.hash)
  ? "ml"
  : location.hash === "#pcb"
    ? "pcb"
    : location.hash==="#rtl"?"rtl":"home";
Projects.start().then(()=>{draw();if(location.hash==="#pcb-ai"&&view==="pcb")PCBStudio.open();if(location.hash==="#hardware-agent"&&view==="pcb")Agent41.open();if(location.hash==="#reference-lab"&&view==="pcb")ReferenceUI42.open()});

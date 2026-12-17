const Projects = (() => {
  let db,
    current = { name: "Untitled project", notes: "", task: "" },
    recent = [],
    problem = "",
    selected = "pcb",
    saving = false;
  function connect() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("silicon-workbench", 1);
      req.onupgradeneeded = () => {
        for (const k of ["index", "data"]) req.result.createObjectStore(k);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () =>
        reject(Error("Close other Silicon tabs and reload."));
    });
  }
  function read(store, id) {
    return new Promise((resolve, reject) => {
      const s = db.transaction(store).objectStore(store),
        r = id ? s.get(id) : s.getAll();
      r.onerror = () => reject(r.error);
      r.onsuccess = () => resolve(r.result);
    });
  }
  function write(meta, payload, previous) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["index", "data"], "readwrite"),
        idx = tx.objectStore("index"),
        check = idx.get(meta.id);
      let reason;
      tx.oncomplete = () => resolve();
      tx.onabort = () =>
        reject(reason || tx.error || Error("Storage unavailable"));
      check.onsuccess = () => {
        if (check.result?.revision !== previous) {
          reason = Error(
            "Another tab saved this project. Save a copy to keep both versions.",
          );
          tx.abort();
          return;
        }
        try {
          tx.objectStore("data").put(payload, meta.id);
          idx.put(meta, meta.id);
        } catch (e) {
          reason = e;
          tx.abort();
        }
      };
    });
  }
  const snapshot = () => ({
    exploration: ExploreUI.snapshot(),
    ide: DesignUI.snapshot(),
    scan: ScoutUI.snapshot(),
    comparison: CompareRTL.snapshot(),
    bench: Bench.snapshot(),
    rtl: openRTL.snapshot(),
    pcb: PCB.snapshot(),
    ml: MLStudio.snapshot(),
    firmware: SocUI.snapshot(),
    architect: ArchitectUI.snapshot(),
    explorer: Explorer.snapshot(),
  });
  function restore(p) {
    ExploreUI.restore(p.exploration);
    DesignUI.restore(p.ide);
    ScoutUI.restore(p.scan);
    CompareRTL.restore(p.comparison);
    Bench.restore(p.bench);
    openRTL.restore(p.rtl);
    PCB.restore(p.pcb);
    MLStudio.restore(p.ml);
    SocUI.restore(p.firmware);
    ArchitectUI.restore(p.architect);
    Explorer.restore(p.explorer);
  }
  const link = (id) => (id ? "#project/" + id : "#projects");
  function switchProject(id) {
    if (
      saving ||
      !confirm("Switch workspace? Any unsaved edits will be discarded.")
    )
      return;
    history.replaceState(null, "", link(id));
    location.reload();
  }
  async function remove(m) {
    if (
      saving ||
      !confirm(
        "Delete the saved project “" +
          m.name +
          "” from this browser? This cannot be undone.",
      )
    )
      return;
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(["index", "data"], "readwrite"),
          idx = tx.objectStore("index"),
          r = idx.get(m.id);
        tx.oncomplete = () => resolve();
        tx.onabort = () =>
          reject(
            tx.error ||
              Error(
                "The project changed in another tab. Reload before deleting.",
              ),
          );
        r.onsuccess = () => {
          if (r.result?.revision !== m.revision) {
            tx.abort();
            return;
          }
          idx.delete(m.id);
          tx.objectStore("data").delete(m.id);
        };
      });
      recent = recent.filter((x) => x.id !== m.id);
      if (current.id === m.id) {
        current = {
          name: current.name,
          task: current.task,
          notes: current.notes,
        };
        history.replaceState(null, "", link(null));
        status("Unsaved workspace");
      }
      home();
    } catch (e) {
      alert(e.message);
    }
  }
  function status(msg) {
    $("projectStatus").textContent = msg;
    $("projectStatus").title = msg;
  }
  async function start() {
    $("projectSave").onclick = () => save(false);
    $("workspace").addEventListener("input", () =>
      status("Unsaved edits · " + current.name),
    );
    $("workspace").addEventListener("click", (e) => {
      if (
        e.target.closest("button") &&
        $("projectStatus").textContent.startsWith("Saved ·")
      )
        status(current.name);
    });
    try {
      db = await connect();
      recent = (await read("index")).sort((a, b) => b.time - a.time);
      const id = location.hash.match(/^#project\/([\w-]+)$/)?.[1];
      if (id) {
        const meta = recent.find((x) => x.id === id);
        if (!meta) throw Error("This project is unavailable in this browser.");
        const data = await read("data", id);
        if (data.revision !== meta.revision)
          throw Error("Project changed. Reload to open the latest revision.");
        restore(data);
        current = { ...meta };
      }
    } catch (e) {
      problem = e.message;
    }
    status(current.name);
  }
  async function save(copy) {
    if (saving) return;
    if (!db) {
      alert(
        "Browser storage unavailable. Enable site storage and reload to save.",
      );
      return;
    }
    let name = current.name.trim();
    if (
      copy ||
      (!current.id && name === "Untitled project" && view !== "home")
    ) {
      name = prompt("Project name", name + (copy ? " copy" : ""))?.trim();
      if (!name) return;
    }
    if (!name) {
      alert("Enter a project name.");
      return;
    }
    saving = true;
    status("Saving…");
    const meta = {
      ...current,
      name: name.slice(0, 70),
      id: copy || !current.id ? crypto.randomUUID() : current.id,
      revision: crypto.randomUUID(),
      time: Date.now(),
    };
    try {
      await write(
        meta,
        { ...snapshot(), revision: meta.revision },
        copy ? undefined : current.revision,
      );
      current = { ...meta, notes: current.notes, task: current.task };
      recent = [meta, ...recent.filter((r) => r.id !== meta.id)];
      history.replaceState(null, "", link(meta.id));
      problem = "";
      status("Saved · " + meta.name);
      if (view === "home") home();
    } catch (e) {
      problem = "Save failed. " + e.message;
      status("Save failed");
      alert(problem);
    } finally {
      saving = false;
    }
  }
  function route(k, i) {
    if (i != null) MLStudio.selectTool(i);
    view = k;
    draw();
    window.scrollTo(0, 0);
  }
  function useBrief(text, example = 0) {
    const draft = SocUI.snapshot();
    if (
      draft?.edited &&
      draft.text !== text &&
      !confirm(
        "Replace the edited firmware with this new design? Save a copy first to keep those edits.",
      )
    )
      return;
    MLStudio.setBrief(text);
    Explorer.restore({
      N: "2",
      Goal: "cycles",
      both: false,
      up5k: "",
      hx8k: "",
      budget: "",
      ...Explorer.snapshot(),
      text,
      example,
    });
    ArchitectUI.restore(text);
    route("ml", 12);
  }
  function plan(text, c, rtl, model) {
    const q = text.trim().toLowerCase(),
      checks = Board.verify(c),
      passed = checks.filter((x) => x[1]).length;
    const description =
      c.chip +
      " · " +
      Board.profiles[c.type].name +
      " · " +
      c.threshold +
      " " +
      Board.profiles[c.type].unit;
    if (/scan rtl|rtl scan|unreachable|deadlock|reference.free/.test(q)) return {kind:"scout",message:"Explore one design for absorbing states, coverage and inferred assertions.",action:"Open RTL scan"};
    if (/equivalence|compare rtl|verify revisions/.test(q)) return {kind:"compare",message:"Load a reference and candidate in Verify to compare output behavior.",action:"Compare RTL"};
    const component = q.match(/\b(fifo|fsm|uart|spi|i[²2]c|risc[- ]?v|rv32i|addi)\b/);
    if (component && !/board|sensor|pcb|accelerator|firmware/.test(q)) {
      const block = /risc|rv32i|addi/.test(component[1]) ? "RV32I" : component[1].replace("²","2").toUpperCase();
      return {kind:"bench",block,action:"Open "+block+" in Verify",message:"Open a clocked "+block+" template in Verify. Compare an operator edit with the original using bounded SAT."};
    }
    if (/board.*rtl|pcb.*rtl|alarm.*verilog/.test(q))
      return {
        message:
          description +
          ". Generate behavioral SystemVerilog with a self-checking testbench. This will replace the current editor contents.",
        action: "Generate board RTL",
        kind: "boardRTL",
      };
    if (/classifier|onnx|neural|machine learning|\bml\b|quantiz|model/.test(q))
      return {
        message:
          model.name +
          " · " +
          model.layers.length +
          " layers. Review precision or compare the current dense classifier on FPGA.",
        action: "Analyze model",
        kind: "ml",
        extra: "classifier",
      };
    if (/verilog|rtl|debug|testbench|simulate|waveform/.test(q))
      return {
        message:
          Object.keys(rtl.files).length +
          " source files · top " +
          (rtl.top || "automatic") +
          ". Check the top module and run verification to inspect failing cycles.",
        action: "Open RTL editor",
        kind: "rtl",
      };
    if (
      /water|purifier|filter|flow|temp|heat|soil|moisture/.test(q) &&
      !/(soc|fpga|up5k|hx8k)/.test(q)
    ) {
      const b = Board.generate(q);
      return {
        message:
          Board.profiles[b.type].name +
          " · " +
          b.chip +
          " · " +
          b.threshold +
          " " +
          Board.profiles[b.type].unit +
          ". Review the template settings before replacing your board.",
        kind: "generate",
        action: "Build board",
        board: b,
      };
    }
    if (/average|dot product|alarm at|\d+[- ]bit/.test(q)) {
      const spec = Architect.parse(text);
      return {
        message:
          spec.kind +
          " · " +
          spec.bits +
          " bits · " +
          spec.target.toUpperCase() +
          ". Compare eligible designs using the same test inputs.",
        kind: "brief",
        action: "Compare designs",
        brief: text,
      };
    }
    if (/soc|fpga|optimi|compar|cycle|area|power|firmware|risc/.test(q))
      return {
        message:
          "Compare accelerator schedules for your project, then open the winning design in Firmware.",
        kind: "soc",
        action: "Compare designs",
        extra: "firmware",
      };
    if (/board|pcb|sensor|check|review|verify/.test(q))
      return {
        message:
          description +
          ". " +
          passed +
          "/" +
          checks.length +
          " board checks passed. " +
          checks
            .filter((x) => !x[1])
            .map((x) => x[0])
            .join(", "),
        action: "Inspect board",
        kind: "pcb",
        extra: "boardRTL",
      };
    throw Error(
      "Try a water, temperature or moisture alarm, an RTL check, model analysis or an FPGA comparison.",
    );
  }
  function execute(k, answer) {
    if(k==="scout")return route("scout");
    if(k==="compare")return route("compare");
    if(k==="bench"){Bench.choose(answer.block);return route("bench")}
    if (k === "rtl" || k === "pcb") return route(k);
    if (k === "generate") {
      if (!confirm("Replace the current board with this template?")) return;
      view = "pcb";
      draw();
      PCB.generate(current.task);
      return;
    }
    if (k === "boardRTL") {
      if (openRTL.status() === "Running")
        return alert("Stop the running RTL simulation first.");
      if (
        !confirm(
          "Replace the RTL workspace with the current board logic and testbench? Save the project first to keep a previous version.",
        )
      )
        return;
      const files = { "alarm.sv": Board.rtl(PCB.design()) };
      route("rtl");
      openRTL(files);
      return;
    }
    if (k === "classifier") return useBrief(Architect.examples[3], 3);
    if (k === "brief") return useBrief(answer.brief);
    if (k === "fromBoard") {
      const c = PCB.design();
      return useBrief(
        "Build an alarm at " +
          c.threshold +
          " " +
          Board.profiles[c.type].unit +
          ", 16-bit on UP5K",
      );
    }
    route("ml", { ml: 0, firmware: 11, soc: 12 }[k]);
  }
  function home() {
    const board = PCB.design(),
      profile = Board.profiles[board.type],
      rtl = openRTL.snapshot(),
      ml = MLStudio.snapshot(),
      checks = Board.verify(board);
    const stages = {
      pcb: [
        "Sensor board",
        board.chip + " · " + board.threshold + " " + profile.unit,
        checks.filter((x) => x[1]).length +
          "/" +
          checks.length +
          " behavior checks",
        "Inspect PCB",
        "boardRTL",
        "Generate board RTL",
      ],
      ml: [
        "ML model",
        ml.model.name,
        ml.model.layers.length + " layers",
        "Open ML Studio",
        "classifier",
        "Compare classifier",
      ],
      soc: [
        "SoC design",
        Explorer.snapshot()?.text || "Choose a design brief",
        "FPGA comparison",
        "Compare designs",
        "firmware",
        "Edit firmware",
      ],
      rtl: [
        "RTL verification",
        Object.keys(rtl.files).length + " files · " + (rtl.top || "Auto top"),
        openRTL.status(),
        "Open RTL editor",
      ],
    };
    $("workspace").innerHTML = `<div id="projects">
 <div class="between"><div><h1>Projects</h1><p>Save a snapshot in this browser. Your files stay on this device.</p></div><div class="row"><button id="copyProject">Save a copy</button><button id="newProject" class="dark">+ New project</button></div></div>
 <section class="hero26"><div><div class="kicker">DESIGN INTELLIGENCE &nbsp; / &nbsp; 3.9</div><h2>From brief to board</h2><p>Describe a sensor alarm. Review the wiring, simulate its behavior and export a routed KiCad interface.</p><div class="row"><button id="openBench">Design a PCB →</button><button id="openSources">Repair RTL</button></div></div>
 <svg viewBox="0 0 370 164" aria-hidden="true"><g stroke="#76dfc0" stroke-width="1.3" fill="none">${Array.from({length:9},(_,i)=>`<path d="M0 ${18+i*16}h${30+i*5}L112 ${48+i*8}H258L310 ${18+i*16}h60" opacity="${0.25+i*.075}"/><circle cx="310" cy="${18+i*16}" r="2.5"/>`).join("")}</g><g transform="translate(184 82) rotate(45)" fill="#162e3d"><rect x="-56" y="-56" width="112" height="112" rx="15" stroke="#679b9f"/><rect x="-46" y="-46" width="92" height="92" rx="12" stroke="#9ae9bd"/><rect x="-36" y="-36" width="72" height="72" rx="10" fill="#c1f986"/></g><path d="M156 82h13V69h14v26h14V82h14" fill="none" stroke="#17333b" stroke-width="4"/></svg></section>
 <div role="status" id="projectError"></div>
 <div class="projectGrid"><div class="projectMain">
 <section class="card pad"><input id="projectName" maxlength="70" aria-label="Project name" placeholder="Project name">
 <form id="guide"><label for="projectTask">Design assistant</label><div class="row"><input id="projectTask" maxlength="300" placeholder="Build a water filter alarm at 650 L with Pico"><button class="dark">Plan →</button></div></form>
 <div class="row prompts"></div><div id="guidance" role="status"></div></section>
 <section class="card pad"><div class="between"><h2>System canvas</h2><span>Studio handoffs</span></div>
 <div id="systemMap"><svg aria-hidden="true" viewBox="0 0 600 240" preserveAspectRatio="none"><path d="M150 60V180H450V60M150 60L450 180" fill="none" stroke="#9882dc" stroke-dasharray="5 4" stroke-width="2"/></svg></div>
 <div id="nodeDetail"></div></section></div>
 <div class="projectSide"><details class="card pad"><summary>Learning preferences</summary><div id="learning"></div></details><section class="card pad"><h2>Saved projects</h2><div id="savedList"></div></section>
 <section class="card pad"><label for="projectNotes">Engineering notes</label><textarea id="projectNotes" rows="5" maxlength="5000" placeholder="Record decisions, constraints or next steps…"></textarea>
 <details><summary>What gets saved?</summary><p>Save project keeps the Design IDE brief and working files, the scan editor, both RTL comparison revisions, Verify settings, optional repair preferences, your notes, RTL sources, board configuration, model and validation data, design briefs and firmware edits. Run results and live instrument readings are temporary. Save before switching or refreshing. Clearing this site's data removes local projects.</p></details></section></div></div></div>`;
    $("projectError").textContent = problem;
    $("openBench").onclick=()=>{route("pcb");PCBDesigner.open()};
    $("openSources").onclick=()=>{ValidationUI.select(0);route("validate")};
    learningPanel();
    for (const [id, key] of [
      ["projectName", "name"],
      ["projectNotes", "notes"],
      ["projectTask", "task"],
    ]) {
      const input = $(id);
      input.value = current[key];
      input.oninput = () => {
        current[key] = input.value;
        status("Unsaved edits");
        if (key === "task") $("guidance").replaceChildren();
      };
    }
    $("newProject").onclick = () => switchProject(null);
    $("copyProject").onclick = () => save(true);
    const list = $("savedList");
    if (!recent.length) list.textContent = "Your first save will appear here.";
    for (const m of recent) {
      const b = document.createElement("button");
      b.innerHTML =
        "<strong>" +
        esc(m.name) +
        "</strong><small>" +
        (m.id === current.id ? "Current · " : "") +
        new Date(m.time).toLocaleString() +
        "</small>";
      b.onclick = () => switchProject(m.id);
      const line = document.createElement("div");
      line.className = "savedRow";
      line.append(b);
      const del = action(line, "×", () => remove(m));
      del.setAttribute("aria-label", "Delete " + m.name);
      del.title = "Delete saved project";
      list.append(line);
    }
    function action(parent, label, handler) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.onclick = handler;
      parent.append(b);
      return b;
    }
    function select(k) {
      selected = k;
      for (const el of $("systemMap").querySelectorAll("button"))
        el.setAttribute("aria-pressed", String(el.dataset.stage === k));
      const [, info, , label, extra, more] = stages[k],
        box = $("nodeDetail");
      box.replaceChildren();
      const p = document.createElement("p");
      p.textContent = info;
      box.append(p);
      action(box, label, () => execute(k)).className = "dark";
      if (extra) action(box, more, () => execute(extra));
      if (k === "pcb" && board.type !== "soil")
        action(box, "Compare threshold on FPGA", () => execute("fromBoard"));
    }
    for (const k of ["pcb", "ml", "rtl", "soc"]) {
      const [title, detail, metric] = stages[k];
      const b = action($("systemMap"), title, () => select(k));
      b.dataset.stage = k;
      b.innerHTML =
        icon(k) +
        "<strong>" +
        title +
        "</strong><span>" +
        esc(detail) +
        "</span><small>" +
        esc(metric) +
        "</small>";
    }
    select(selected);
    function advise() {
      const box = $("guidance");
      box.replaceChildren();
      try {
        const a = plan(current.task, board, rtl, ml.model);
        const p = document.createElement("p");
        p.textContent = a.message;
        box.append(p);
        action(box, a.action, () => execute(a.kind, a)).className = "dark";
        if (a.extra)
          action(
            box,
            {
              classifier: "Compare classifier",
              firmware: "Open firmware",
              boardRTL: "Generate board RTL",
            }[a.extra],
            () => execute(a.extra, a),
          );
      } catch (e) {
        box.textContent = e.message;
      }
    }
    $("guide").onsubmit = (e) => {
      e.preventDefault();
      advise();
    };
    for (const label of [
      "Check board",
      "Analyze model",
      "Compare FPGA",
      "Debug RTL",
      "Generate UART",
    ])
      action(document.querySelector("#projects .prompts"), label, () => {
        $("projectTask").value = current.task = label;
        advise();
      });
    if (current.task) advise();
  }
  return { start, home, plan };
})();
if (typeof module !== "undefined") module.exports = Projects;

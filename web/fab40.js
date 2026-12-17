const Fab40 = (() => {
  const node = typeof module !== "undefined",
    E = node ? require("./engineer40") : Engineer40,
    sch = node ? require("./schematic") : schematic;
  const names = (n) =>
    n === 2 ? ["F.Cu", "B.Cu"] : ["F.Cu", "In1.Cu", "In2.Cu", "B.Cu"];
  function inspect(d, sim) {
    const b = d.layouts,
      errors = new Set();
    const gap = (x, y, z, w) =>
      Math.max(
        0,
        Math.min(x, y) - Math.max(z, w),
        Math.min(z, w) - Math.max(x, y),
      );
    if (
      b.pins.length !== d.list.length * 2 ||
      b.tracks.some(
        (t) =>
          !Number.isInteger(t.layer) ||
          t.layer < 0 ||
          t.layer >= b.layers ||
          !b.nets.includes(t.net),
      )
    )
      errors.add("Unexpected pad or layer");
    for (const f of d.list)
      for (const [i, net] of f.nets.entries()) {
        const pad = b.pins.find((p) => p.ref === f.ref && p.pad === i + 1);
        const part = b.fs.find((p) => p.ref === f.ref);
        if (
          !part ||
          !pad ||
          part.value !== f.value ||
          part.nets[i] !== net ||
          pad.net !== net ||
          pad.x !== part.x ||
          pad.y !== part.y + part.pitch * i
        )
          errors.add("Schematic mismatch");
      }
    const all = [
      ...b.pins.map((p) => ({ ...p, u: p.x, v: p.y, r: 1 })),
      ...b.tracks.map((t) => ({ ...t, r: 0.175 })),
    ];
    for (const [i, t] of all.entries()) {
      if (
        ![t.x, t.y, t.u, t.v].every(Number.isFinite) ||
        Math.min(
          t.x,
          t.y,
          t.u,
          t.v,
          b.width - t.x,
          b.width - t.u,
          b.height - t.y,
          b.height - t.v,
        ) <
          t.r + 0.5
      )
        errors.add("Board edge clearance");
      if (t.x !== t.u && t.y !== t.v) errors.add("Non-orthogonal trace");
      for (const a of all.slice(i + 1)) {
        if (
          t.net === a.net ||
          (a.layer != null && t.layer != null && a.layer !== t.layer)
        )
          continue;
        if (
          Math.hypot(gap(t.x, t.u, a.x, a.u), gap(t.y, t.v, a.y, a.v)) <
          a.r + t.r + 0.25
        )
          errors.add("Copper clearance below 0.25 mm");
      }
    }
    for (const n of b.nets) {
      const pins = b.pins.filter((p) => p.net === n),
        tracks = b.tracks.filter((t) => t.net === n);
      const group = new Set(pins.slice(0, 1));
      const touches = (t, p) =>
        Math.min(
          Math.hypot(t.x - p.x, t.y - p.y),
          Math.hypot(t.u - p.x, t.v - p.y),
        ) < 0.1;
      for (const x of group) {
        if (x.pad) {
          for (const t of tracks) if (touches(t, x)) group.add(t);
        } else {
          for (const p of pins) if (touches(x, p)) group.add(p);
          for (const t of tracks)
            if (
              t.layer === x.layer &&
              (touches(t, x) || touches(t, { x: x.u, y: x.v }))
            )
              group.add(t);
        }
      }
      if (pins.length < 2 || group.size !== pins.length + tracks.length)
        errors.add(n + " has open connections");
    }
    if (
      d.loads.some((x) => x.watts > 0.3 || x.temp > 85) ||
      d.drop > 0.01 * d.spec.input
    )
      errors.add("Power screen failed");
    if (!sim?.pass || sim.netlist !== E.deck(d) || !E.matches(d, sim))
      errors.add("ngspice comparison required");
    return [...errors];
  }
  function unit(f) {
    return f.ref[0] === "J"
      ? f.value
      : f.ref[0] === "C"
        ? Math.round(f.value * 1e9) + "nF"
        : f.value + "R";
  }
  const labels = (b) => b.fs.map((f) => [f.x, f.y - 3, f.ref]);
  function kicad(d) {
    const b = d.layouts,
      layer = names(b.layers);
    const libs = {
      "interface.kicad_pro": "{}",
      "sym-lib-table":
        '(sym_lib_table (version 7)(lib (name "Silicon")(type "KiCad")(uri "${KIPRJMOD}/Silicon.kicad_sym")(options "")(descr "")))',
      "fp-lib-table":
        '(fp_lib_table (version 7)(lib (name "Silicon")(type "KiCad")(uri "${KIPRJMOD}/Silicon.pretty")(options "")(descr "")))',
    };
    const fs = b.fs.map((f, i) => ({
      ...f,
      value: f.ref[0] + "_" + unit(f),
      uuid: "f0d0bfa2-afbc-4105-88ef-" + String(i + 1).padStart(12, "0"),
    }));
    const s = sch(null, null, {
      footprints: fs,
      libraries: libs,
      title: "Passive signal conditioning",
    });
    const pos = (x, y) => `${+(x + 65).toFixed(3)} ${+(y + 48).toFixed(3)}`,
      font = "(effects (font (size 0.9 0.9) (thickness 0.14)))",
      net = (n) => `(net ${b.nets.indexOf(n) + 1} "/${n}")`;
    function body(f, board) {
      return `(attr through_hole)
(fp_rect (start -${f.radius} -1.7)(end ${f.radius} ${f.pitch + 1.7})(layer "F.CrtYd")(width 0.05)(fill none))
(fp_text reference "${board ? f.ref : "REF**"}" (at 0 -3) (layer "F.SilkS") ${font})
(fp_text value "${f.value}" (at 0 0) (layer "F.Fab") hide ${font})
${f.nets.map((n, i) => `(pad "${i + 1}" thru_hole circle (at 0 ${i * f.pitch}) (size 2 2) (drill ${f.ref[0] === "J" ? 1.02 : 0.9}) (layers "*.Cu" "*.Mask") ${board ? net(n) : ""})`).join("\n")}`;
    }
    for (const f of fs)
      libs["Silicon.pretty/" + f.value + ".kicad_mod"] =
        `(footprint "${f.value}" (version 20211014) (generator silicon_ai)(layer "F.Cu") ${body(f, false)})`;
    const pcb = `(kicad_pcb (version 20211014) (generator silicon_ai)
(general (thickness 1.6))(paper "A4")
(layers ${layer.map((l, i) => `(${i === layer.length - 1 ? 31 : i} "${l}" signal)`).join(" ")} (37 "F.SilkS" user "F.Silkscreen") (38 "B.Mask" user) (39 "F.Mask" user) (44 "Edge.Cuts" user))
(setup (pad_to_mask_clearance 0.05))
${b.nets.map(net).join("\n")}
(gr_rect (start ${pos(0, 0)}) (end ${pos(b.width, b.height)}) (layer "Edge.Cuts") (width 0.05) (fill none))
${fs.map((f) => `(footprint "Silicon:${f.value}" (layer "F.Cu") (at ${pos(f.x, f.y)}) (path "/${f.uuid}") ${body(f, true)})`).join("\n")}
${b.tracks.map((t) => `(segment (start ${pos(t.x, t.y)}) (end ${pos(t.u, t.v)}) (width 0.35) (layer "${layer[t.layer]}") (net ${b.nets.indexOf(t.net) + 1}))`).join("\n")})`;
    return { ...libs, "interface.kicad_pcb": pcb, "interface.kicad_sch": s };
  }
  function plots(b) {
    const result = {},
      num = (x) => String(Math.round(x * 1e6)).padStart(9, "0"),
      xy = (x, y) => "X" + num(x) + "Y" + num(b.height - y);
    const format = (name, commands) => {
      result["fab/" + name + ".gbr"] =
        [
          "G04 Silicon AI metric*",
          "%FSLAX36Y36*%",
          "%MOMM*%",
          "%LPD*%",
          "%ADD10C,2.000*%",
          "%ADD11C,0.350*%",
          "%ADD12C,2.100*%",
          "%ADD13C,0.050*%",
          "%ADD14C,0.140*%",
          "G01*",
          ...commands,
          "M02*",
        ].join("\n") + "\n";
    };
    const flashes = b.pins.map((p) => xy(p.x, p.y) + "D03*");
    for (const [i, l] of names(b.layers).entries())
      format(l, [
        "D10*",
        ...flashes,
        "D11*",
        ...b.tracks
          .filter((t) => t.layer === i)
          .flatMap((t) => [xy(t.x, t.y) + "D02*", xy(t.u, t.v) + "D01*"]),
      ]);
    for (const l of ["F.Mask", "B.Mask"]) format(l, ["D12*", ...flashes]);
    format("Edge.Cuts", [
      "D13*",
      ...[
        [0, 0],
        [b.width, 0],
        [b.width, b.height],
        [0, b.height],
        [0, 0],
      ].map(([x, y], i) => xy(x, y) + (i ? "D01*" : "D02*")),
    ]);
    const glyph = {
      J: "02042420",
      C: "20000424",
      R: "0400202202,1224",
      1: "011014,0424",
      2: "002022020424",
    };
    const silk = ["D14*"];
    for (const [x, y, label] of labels(b))
      for (let j = 0; j < label.length; j++)
        for (const stroke of glyph[label[j]].split(",")) {
          for (let k = 0; k < stroke.length; k += 2)
            silk.push(
              xy(
                x - 0.65 + j * 0.8 + Number(stroke[k]) * 0.25,
                y - 0.5 + Number(stroke[k + 1]) * 0.25,
              ) + (k ? "D01*" : "D02*"),
            );
        }
    format("F.Silkscreen", silk);
    const drill = [
      "M48",
      "METRIC",
      "T01C1.020",
      "T02C0.900",
      "G90",
      "%",
      "G05",
    ];
    for (const [i, size] of [1.02, 0.9].entries()) {
      drill.push("T0" + (i + 1));
      for (const p of b.pins.filter((p) => p.drill === size))
        drill.push("X" + p.x.toFixed(4) + "Y" + (b.height - p.y).toFixed(4));
    }
    result["fab/PTH.drl"] = drill.join("\n") + "\nM30\n";
    return result;
  }
  function bundle(d, sim, fab = false) {
    const issues = inspect(d, sim);
    if (fab && issues.length) throw Error(issues.join("; "));
    return {
      ...kicad(d),
      ...(fab ? plots(d.layouts) : {}),
      "design.json": JSON.stringify(
        { spec: d.spec, screen: issues, sim, model: "4.0", layout: d.layouts },
        null,
        2,
      ),
      "signal.cir": E.deck(d).replaceAll(" /", " "),
      "bom.csv":
        "Ref,Value,Family,Pitch_mm,Datasheet\n" +
        d.list
          .map((f) =>
            [
              f.ref,
              unit(f),
              E.parts[f.ref[0]].name,
              E.parts[f.ref[0]].pitch,
              E.parts[f.ref[0]].url,
            ].join(","),
          )
          .join("\n"),
      "README.txt": `Review prototype only. J1 pin 1 input, J2 pin 1 output, pin 2 common ground. Pin 1 is nearest each label. No regulator, protection or load included.
Assumed 35 um copper, 1.6 mm board. Stack top to bottom ${names(d.layouts.layers).join(", ")}. All holes plated. Mask files show openings. Through-hole design, no paste.
Check impedance, loading, tolerance, drill, stackup, procurement, orientation and fabricator rules. Silk lettering may differ between Gerber and CAD. Regenerate plots after editing.
Checks: ${issues.join(", ") || "Local geometry and nominal ngspice passed. Desktop DRC and physical tests still required."}`,
    };
  }
  return { inspect, kicad, plots, bundle, names, unit };
})();
if (typeof module !== "undefined") module.exports = Fab40;

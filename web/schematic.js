// Standalone KiCad block schematic with embedded symbols and named nets.
function schematic(c, E, adapter) {
  const errors = adapter ? [] : E.checks(c);
  if (errors.length) throw Error(errors.join(" "));
  const m = adapter ? null : E.boards[c.chip],
    loads = adapter ? [] : E.parts(c);
  let id = 0;
  const uuid = () =>
    "9244ee87-b597-4db1-9c3e-" + String(++id).padStart(12, "0");
  const root = uuid(),
    n = (x) => Number(x.toFixed(3));
  const effects = "(effects (font (size 1.27 1.27)))";
  const lib = [],
    sheet = [];
  function block(ref, name, x, y, pins, side) {
    const key = "Block" + ref,
      typ = "Silicon:" + key,
      height = (pins.length + 1) * 2.54;
    const attrs = (a, b) =>
      '(property "Reference" "' +
      ref +
      '" (at ' +
      a +
      " " +
      n(b - (a ? 1 : -1) * (height + 5.08)) +
      " 0) " +
      effects +
      ')(property "Value" "' +
      name +
      '" (at ' +
      a +
      " " +
      n(b - (a ? 1 : -1) * (height + 2.54)) +
      " 0) " +
      effects +
      ")" +
      (adapter
        ? '(property "Footprint" "Silicon:' +
          name +
          '" (at ' +
          a +
          " " +
          b +
          " 0) (effects (font (size 1.27 1.27)) hide))"
        : "");
    let symbols = "",
      instances = "";
    pins.forEach(([pin, net], i) => {
      const off = (pins.length - 1 - 2 * i) * 2.54;
      symbols +=
        "(pin passive line (at " +
        20.32 * side +
        " " +
        n(off) +
        " " +
        (side > 0 ? 180 : 0) +
        ') (length 5.08) (name "' +
        pin +
        '" ' +
        effects +
        ') (number "' +
        (i + 1) +
        '" ' +
        effects +
        "))";
      instances += '(pin "' + (i + 1) + '" (uuid ' + uuid() + "))";
      const a = n(x + side * 20.32),
        b = n(y - off),
        end = n(a + side * 10.16);
      if (!net) {
        sheet.push(
          "(no_connect (at " + a + " " + b + ") (uuid " + uuid() + "))",
        );
        return;
      }
      sheet.push(
        "(wire (pts (xy " +
          a +
          " " +
          b +
          ")(xy " +
          end +
          " " +
          b +
          "))(stroke (width 0)(type default))(uuid " +
          uuid() +
          "))",
        '(label "' +
          net +
          '" (at ' +
          end +
          " " +
          b +
          " " +
          (side > 0 ? 0 : 180) +
          ")(effects (font (size 1.27 1.27))(justify left bottom))(uuid " +
          uuid() +
          "))",
      );
    });
    lib.push(
      '(symbol "' +
        typ +
        '" (pin_names (offset 1.27))(in_bom yes)(on_board yes)' +
        attrs(0, 0) +
        '(symbol "' +
        key +
        '_0_1" (rectangle (start -15.24 ' +
        n(height) +
        ")(end 15.24 " +
        n(-height) +
        ')(stroke(width 0.254)(type default))(fill(type background))))(symbol "' +
        key +
        '_1_1" ' +
        symbols +
        "))",
    );
    sheet.push(
      '(symbol (lib_id "' +
        typ +
        '")(at ' +
        x +
        " " +
        y +
        " 0)(unit 1)(in_bom yes)(on_board yes)(uuid " +
        (adapter
          ? adapter.footprints.find((f) => f.ref === ref).uuid
          : uuid()) +
        ")" +
        attrs(x, y) +
        instances +
        '(instances(project "' +
        (adapter ? "interface" : "alarm") +
        '"(path "/' +
        root +
        '"(reference "' +
        ref +
        '")(unit 1)))))',
    );
  }
  if (adapter) {
    adapter.footprints.forEach((f, i) => {
      const x = [43.18, 236.22, 121.92][i % 3];
      block(
        f.ref,
        f.value,
        x,
        35.56 + Math.floor(i / 3) * 40.64,
        f.nets.map((net, k) => [
          f.nets.length === 2 ? String(k + 1) : ["VCC", "SIGNAL", "GND"][k],
          net,
        ]),
        i % 3 === 1 ? -1 : 1,
      );
    });
  } else {
    const rail = m.v === 5 ? "VCC_5V" : "VCC_3V3";
    block(
      "U1",
      c.chip,
      50.8,
      76.2,
      [
        ["VCC", rail],
        ...m.pins.map((pin) => [pin, loads.find((a) => a.pin === pin)?.signal]),
        ["GND", "GND"],
      ],
      1,
    );
    loads.forEach((a, i) =>
      block(
        "J" + (i + 1),
        a.name,
        165.1,
        n(30.48 + i * 35.56),
        [
          ["VCC", rail],
          [a.i < 2 ? "OUT" : "IN", a.signal],
          ["GND", "GND"],
        ],
        -1,
      ),
    );
  }
  if (adapter?.libraries)
    adapter.libraries["Silicon.kicad_sym"] =
      '(kicad_symbol_lib (version 20231120)(generator "silicon_ai")\n' +
      lib.join("\n").replaceAll('symbol "Silicon:', 'symbol "') +
      ")";
  const title = adapter
    ? adapter.title || "Passive interface - external modules"
    : "Alarm module interfaces - logical only";
  return (
    '(kicad_sch (version 20231120)(generator "silicon_ai")(uuid ' +
    root +
    ')(paper "A4")(title_block(title "' +
    title +
    '" ))(lib_symbols ' +
    lib.join("\n") +
    ")\n" +
    sheet.join("\n") +
    '\n(sheet_instances(path "/" (page "1"))))\n'
  );
}
if (typeof module !== "undefined") module.exports = schematic;

const Crossing = (() => {
  const R = typeof module === "undefined" ? RTL : require("./rtl-core");
  const sample = `module crossing(input fast, slow, pulse, request, input [7:0] data,
  output reg event_out, ack, output reg [7:0] data_out);
  reg event_src, req_src, sync1;
  reg [7:0] bus;
  always @(posedge fast) begin
    event_src <= pulse;
    req_src <= request;
    bus <= data;
  end
  always @(posedge slow) begin
    event_out <= event_src;
    sync1 <= req_src;
    ack <= sync1;
    data_out <= bus;
  end
endmodule`;
  function analyze(m) {
    const names = new Map(),
      drivers = new Map(),
      loads = new Map(),
      regs = [],
      warnings = new Set();
    for (const [name, n] of Object.entries({ ...m.netnames, ...m.ports })) {
      if (name.startsWith("$")) continue;
      for (const bit of n.bits) names.set(bit, name);
    }
    const named = (bits) => names.get(bits[0]) || "net " + bits[0];
    const add = (map, k, v) => {
      if (typeof k === "number") {
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(v);
      }
    };
    for (const [id, c] of Object.entries(m.cells)) {
      const ff = /^\$(?:a|s)?dff(?:e|ce)?$/.test(c.type);
      const cell = { ...c, id, ff, inputs: [] };
      if (ff) {
        cell.q = c.connections.Q;
        cell.clock = c.connections.CLK[0];
        cell.rising = parseInt(c.parameters.CLK_POLARITY, 2) === 1;
        regs.push(cell);
      } else if (!c.type.startsWith("$") || /mem|latch|ff|ram/i.test(c.type)) {
        warnings.add("Unsupported storage or black box " + c.type);
        continue;
      }
      for (const [pin, bits] of Object.entries(c.connections)) {
        if (c.port_directions[pin] === "output")
          bits.forEach((b) => add(drivers, b, cell));
        else if (c.port_directions[pin] === "input") {
          cell.inputs.push(...bits);
          bits.forEach((b) => add(loads, b, { cell, pin }));
        }
      }
    }
    for (const p of Object.values(m.ports))
      if (p.direction === "output") for (const b of p.bits) add(loads, b, {});
    const pairs = new Set(),
      results = [],
      domains = new Set(),
      clock = (r) => (r.rising ? "↑ " : "↓ ") + named([r.clock]);
    scan: for (const dst of regs) {
      domains.add(clock(dst));
      if (drivers.has(dst.clock))
        warnings.add(
          "Derived clock " + clock(dst) + " needs timing constraints",
        );
      const seen = new Set(),
        expanded = new Set(),
        todo = dst.connections.D.map((bit) => [bit, 0]);
      for (const [bit, depth] of todo) {
        if (seen.has(bit)) continue;
        seen.add(bit);
        if (seen.size > 8192 || depth > 128) {
          warnings.add("Traversal limit reached");
          break;
        }
        for (const src of drivers.get(bit) || []) {
          if (!src.ff) {
            if (expanded.has(src.id)) continue;
            expanded.add(src.id);
            for (const b of src.inputs) {
              if (todo.length >= 32768) {
                warnings.add("Fan-in limit reached. Results are partial.");
                break;
              }
              if (!seen.has(b)) todo.push([b, depth + 1]);
            }
            continue;
          }
          if (src.clock === dst.clock && src.rising === dst.rising) continue;
          const width = Math.max(src.q.length, dst.q.length),
            users = loads.get(dst.q[0]) || [],
            next = users[0]?.cell;
          let status =
            width > 1
              ? "Bus coherence"
              : depth
                ? "Combinational path"
                : "Direct crossing";
          if (
            width === 1 &&
            !depth &&
            users.length === 1 &&
            users[0].pin === "D" &&
            next?.ff &&
            next.id !== dst.id &&
            next.q.length === 1 &&
            next.clock === dst.clock &&
            next.rising === dst.rising
          )
            status = "Two-stage candidate";
          const key = src.id + "|" + dst.id;
          if (pairs.has(key)) continue;
          if (pairs.size >= 2000) {
            warnings.add("Showing the first 2000 paths. Results are partial.");
            break scan;
          }
          pairs.add(key);
          results.push({
            key,
            status,
            source: named(src.q),
            target: named(dst.q),
            from: clock(src),
            to: clock(dst),
            width,
            depth,
            location: dst.attributes.src,
            second: status === "Two-stage candidate" ? named(next.q) : null,
          });
        }
      }
    }
    if (!regs.length) warnings.add("No supported flip-flops found");
    return {
      regs: regs.length,
      domains: [...domains],
      warnings: [...warnings],
      results,
    };
  }
  async function run(yosys, files, top) {
    R.validate(files);
    if (!/^[a-zA-Z_]\w*$/.test(top)) throw Error("Enter a simple design top.");
    const units = Object.keys(files).filter((k) => /\.s?v$/.test(k));
    if (!units.length)
      throw Error("Add Verilog or SystemVerilog design files.");
    let log = "";
    const receive = (s) => {
      if (s) log = (log + new TextDecoder().decode(s)).slice(-500);
    };
    let out;
    try {
      out = await yosys(
        [
          "-Q",
          "-p",
          "read_verilog -sv " +
            units.join(" ") +
            "; hierarchy -check -top " +
            top +
            "; proc; flatten; opt_clean; check -assert; write_json net.json",
        ],
        files,
        { stdout: receive, stderr: receive, fetchProgress: () => {} },
      );
    } catch {
      throw Error(log || "Could not elaborate design");
    }
    return analyze(
      JSON.parse(
        typeof out["net.json"] === "string"
          ? out["net.json"]
          : new TextDecoder().decode(out["net.json"]),
      ).modules[top],
    );
  }
  return { analyze, run, sample };
})();
if (typeof module !== "undefined") module.exports = Crossing;

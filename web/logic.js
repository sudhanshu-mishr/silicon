// Restricted unsigned data path. The AST also generates the exported HDL.
(function (root) {
  const ops = ["+", "-", "^", "&"];
  const priority = { "|": 1, "^": 2, "&": 3, "+": 4, "-": 4 };
  function parse(text) {
    if (typeof text !== "string" || text.length > 96)
      throw Error("Limit each expression to 96 characters.");
    const tokens = text.match(/\S/g) || [];
    let index = 0;
    function term(min = 0) {
      const t = tokens[index++];
      let left;
      if (t === "(") {
        left = term();
        if (tokens[index++] !== ")")
          throw Error("Missing closing parenthesis.");
      } else if (t === "~") left = { op: "~", right: term(5) };
      else if (t === "a" || t === "b") left = { op: t };
      else throw Error("Expected a, b, ~ or parentheses.");
      while (priority[tokens[index]] >= min) {
        const op = tokens[index++];
        left = { op, left, right: term(priority[op] + 1) };
      }
      return left;
    }
    const tree = term();
    if (index !== tokens.length)
      throw Error("Use only a, b, +, -, &, ^, |, ~ and parentheses.");
    return tree;
  }
  function compile(node) {
    if (node.op === "a") return (a, b) => a;
    if (node.op === "b") return (a, b) => b;
    const r = compile(node.right);
    if (node.op === "~") return (a, b) => ~r(a, b);
    const l = compile(node.left);
    switch (node.op) {
      case "+":
        return (a, b) => l(a, b) + r(a, b);
      case "-":
        return (a, b) => l(a, b) - r(a, b);
      case "^":
        return (a, b) => l(a, b) ^ r(a, b);
      case "|":
        return (a, b) => l(a, b) | r(a, b);
      case "&":
        return (a, b) => l(a, b) & r(a, b);
    }
  }
  function reference(i, a, b) {
    return [a + b, a - b, a ^ b, a & b][i];
  }
  function sweep({ width, expressions }) {
    if (![4, 6, 8].includes(width) || expressions.length !== 4)
      throw Error("Invalid ALU configuration.");
    const n = 1 << width,
      mask = n - 1;
    const rows = expressions.map((expr, i) => {
      let fn;
      try {
        fn = compile(parse(expr));
      } catch (e) {
        throw Error("Opcode " + i + " · " + e.message);
      }
      const bins = Array(256).fill(0),
        samples = [];
      let failed = 0,
        bitErrors = Array(width).fill(0);
      for (let a = 0; a < n; a++)
        for (let b = 0; b < n; b++) {
          const actual = fn(a, b) & mask,
            expected = reference(i, a, b) & mask;
          if (actual !== expected) {
            failed++;
            bins[Math.floor((a * 16) / n) * 16 + Math.floor((b * 16) / n)]++;
            for (let j = 0; j < width; j++)
              bitErrors[j] += ((actual ^ expected) >> j) & 1;
            if (samples.length < 32) samples.push({ a, b, actual, expected });
          }
        }
      return { failed, bins, samples, bitErrors };
    });
    return {
      rows,
      total: 4 * n * n,
      failed: rows.reduce((v, r) => v + r.failed, 0),
      width,
      expressions,
    };
  }
  function emit({ width, expressions }) {
    expressions.forEach(parse);
    const w = width - 1,
      n = 1 << width;
    return [
      "module alu(input logic [" +
        w +
        ":0] a,b, input logic [1:0] op, output logic [" +
        w +
        ":0] result);",
      "    always_comb case(op)",
      ...expressions.map(
        (s, i) => "        " + i + ": result = " + s.replace(/\s/g, "") + ";",
      ),
      "    endcase",
      "endmodule",
      "",
      "`ifdef TEST",
      "module tb;",
      "    logic [" + w + ":0] a,b,expected; wire [" + w + ":0] result;",
      "    logic [1:0] op; integer failures=0;",
      "    alu dut(.*);",
      "    initial begin",
      "        for(integer i=0;i<4;i++) for(integer j=0;j<" +
        n +
        ";j++) for(integer k=0;k<" +
        n +
        ";k++) begin",
      "            a=j; b=k; op=i; #1;",
      "            case(op)",
      ...ops.map(
        (op, i) => "                " + i + ": expected = a " + op + " b;",
      ),
      "            endcase",
      "            if(result !== expected) failures++;",
      "        end",
      '        $display("Failures %0d", failures);',
      "        if(failures) $fatal(1);",
      "        $finish;",
      "    end",
      "endmodule",
      "`endif",
      "",
    ].join("\n");
  }
  root.Logic = { parse, compile, reference, sweep, emit, ops };
  if (typeof document === "undefined" && typeof postMessage === "function")
    root.onmessage = (e) => {
      try {
        root.postMessage(sweep(e.data));
      } catch (err) {
        root.postMessage({ error: err.message });
      }
    };
})(globalThis);

const Accelerator = (() => {
  const ML = typeof module !== "undefined" ? require("./ml-core") : MLCore;
  function tile(m, index, n, bits) {
    const layer = m.layers[index],
      mat = layer?.matrix;
    if (!mat || ![2, 4, 8].includes(n) || ![4, 8].includes(bits))
      throw Error("Choose a supported layer, tile and integer precision.");
    const t = m.tensors.get(mat.weight);
    const packed = ML.quant(t, bits);
    if (!packed)
      throw Error("Requires a local FP32 weight matrix up to 2M elements.");
    const k = Math.min(mat.k, 16),
      cols = Math.min(n, mat.n),
      range = 2 ** bits - 1;
    const matrix = (rows, cols, f) =>
      Array.from({ length: rows }, (_, i) =>
        Array.from({ length: cols }, (_, j) => f(i, j)),
      );
    const a = matrix(
      n,
      k,
      (i, j) =>
        (((i + 1) * 17 + (j + 1) * 13 + i * j * 7) % range) -
        Math.floor(range / 2),
    );
    const b = matrix(k, n, (i, j) =>
      j >= cols ? 0 : packed.q[mat.trans ? j * mat.k + i : i * mat.n + j],
    );
    const reference = matrix(n, n, (i, j) =>
      a[i].reduce((s, v, p) => s + v * b[p][j], 0),
    );
    const sum = matrix(n, n, () => 0),
      frames = [];
    for (let cycle = 0; cycle < k + 2 * n - 2; cycle++) {
      const busy = matrix(n, n, (i, j) => {
        const p = cycle - i - j;
        if (p < 0 || p >= k) return false;
        sum[i][j] += a[i][p] * b[p][j];
        return j < cols;
      });
      frames.push({ busy, sum: sum.map((row) => row.slice()) });
    }
    return {
      n,
      bits,
      k,
      cols,
      a,
      b,
      reference,
      frames,
      scale: packed.scale,
      cycles: frames.length,
      useful: k * n * cols,
      match: sum.every((row, i) => row.every((v, j) => v === reference[i][j])),
    };
  }
  function rtl(t) {
    const { n, bits, a, b, k, reference, cycles } = t;
    const dut = [
      "// Signed output-stationary array. A moves right, B moves down.",
      "module silicon_tile(input clk, input reset,",
      "  input [" +
        (n * bits - 1) +
        ":0] west, north, output [" +
        (32 * n * n - 1) +
        ":0] result);",
    ];
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const id = i + "_" + j;
        const left = j
          ? "a" + i + "_" + (j - 1)
          : "$signed(west[" + i * bits + " +: " + bits + "])";
        const up = i
          ? "b" + (i - 1) + "_" + j
          : "$signed(north[" + j * bits + " +: " + bits + "])";
        dut.push(
          "  reg signed [" + (bits - 1) + ":0] a" + id + ", b" + id + ";",
          "  reg signed [31:0] sum" + id + ";",
          "  wire signed [" +
            (2 * bits - 1) +
            ":0] product" +
            id +
            " = " +
            left +
            " * " +
            up +
            ";",
          "  always @(posedge clk) begin",
          "    if (reset) begin a" +
            id +
            " <= 0; b" +
            id +
            " <= 0; sum" +
            id +
            " <= 0; end",
          "    else begin a" +
            id +
            " <= " +
            left +
            "; b" +
            id +
            " <= " +
            up +
            "; sum" +
            id +
            " <= sum" +
            id +
            " + product" +
            id +
            "; end",
          "  end",
          "  assign result[" + (i * n + j) * 32 + " +: 32] = sum" + id + ";",
        );
      }
    dut.push("endmodule", "");
    const tb = [
      "module tb;",
      "  reg clk=0, reset=1;",
      "  reg [" + (bits * n - 1) + ":0] west=0, north=0;",
      "  wire [" + (32 * n * n - 1) + ":0] result;",
      "  silicon_tile dut(.*);",
      "  initial begin",
      "    #1 clk=1; #1 clk=0; reset=0;",
    ];
    const pack = (values) =>
      bits * n +
      "'h" +
      values
        .slice()
        .reverse()
        .map((x) =>
          (x & ((1 << bits) - 1)).toString(16).padStart(bits / 4, "0"),
        )
        .join("");
    for (let p = 0; p < cycles; p++) {
      const west = a.map((row, i) => row[p - i] || 0),
        north = a.map((_, j) => b[p - j]?.[j] || 0);
      tb.push(
        "    west=" +
          pack(west) +
          "; north=" +
          pack(north) +
          "; #1 clk=1; #1 clk=0;",
      );
    }
    reference.forEach((row, i) =>
      row.forEach((v, j) =>
        tb.push(
          '    $display("CHECK ' +
            cycles +
            " %0d c_" +
            i +
            "_" +
            j +
            " " +
            v +
            ' %0d", $time, $signed(result[' +
            (i * n + j) * 32 +
            " +: 32]));",
        ),
      ),
    );
    tb.push("    $finish;", "  end", "endmodule", "");
    return { "silicon_tile.sv": dut.join("\n"), "tb.sv": tb.join("\n") };
  }
  // Generate a standalone reference inference function with packed signed weights.
  function header(m, bits) {
    if (!ML.classifier(m) || m.params > 50000)
      throw Error(
        "C export requires a supported dense classifier with ≤50k parameters.",
      );
    const code = [
      "#pragma once",
      "#include <stdint.h>",
      "#include <stddef.h>",
      "// Input features must use the training preprocessing. Returns zero-based class.",
    ];
    const body = [
      "static inline int silicon_predict(const float *input) {",
      "  const float *x=input;",
    ];
    const width = Math.max(...m.layers.map((l) => l.y[1]));
    body.push("  float scratch[2][" + width + "];");
    let buffer = 0;
    m.layers.forEach((layer, i) => {
      if (layer.matrix) {
        const { n, k, trans, weight } = layer.matrix;
        const { q, scale } = ML.quant(m.tensors.get(weight), bits);
        const name = "ml_w" + i;
        const values =
          bits === 4
            ? Array.from(
                { length: Math.ceil(q.length / 2) },
                (_, i) => (q[2 * i] & 15) | ((q[2 * i + 1] & 15) << 4),
              )
            : Array.from(q);
        code.push(
          "static const " +
            { 4: "uint8_t", 8: "int8_t", 32: "float" }[bits] +
            " " +
            name +
            "[]={" +
            values.join(",") +
            "};",
        );
        const bias = m.tensors.get(layer.ins[2]);
        if (bias)
          code.push(
            "static const float bias" +
              i +
              "[]={" +
              Array.from(bias.data).join(",") +
              "};",
          );
        body.push(
          "  for(size_t j=0;j<" + n + ";j++){",
          "    float sum=" + (bias ? "bias" + i + "[j]" : "0") + ";",
          "    for(size_t p=0;p<" + k + ";p++){",
          "      size_t idx=" +
            (trans ? "j*" + k + "+p" : "p*" + n + "+j") +
            ";",
        );
        if (bits === 4)
          body.push(
            "      int v=(" +
              name +
              "[idx/2] >> ((idx%2)*4)) & 15; if(v>=8) v-=16;",
          );
        else body.push("      float v=" + name + "[idx];");
        body.push(
          "      sum+=x[p]*v*" + Number(scale).toExponential(9) + "f;",
          "    }",
          "    scratch[" + buffer + "][j]=sum;",
          "  }",
          "  x=scratch[" + buffer + "];",
        );
        buffer = 1 - buffer;
      } else if (layer.op === "Relu") {
        body.push(
          "  for(size_t j=0;j<" +
            layer.y[1] +
            ";j++) scratch[" +
            buffer +
            "][j]=x[j]>0?x[j]:0;",
          "  x=scratch[" + buffer + "];",
        );
        buffer = 1 - buffer;
      }
    });
    body.push(
      "  int best=0; for(int j=1;j<" +
        m.layers.at(-1).y[1] +
        ";j++) if(x[j]>x[best]) best=j;",
      "  return best;",
      "}",
      "",
    );
    return code.concat(body).join("\n");
  }
  // Serialized tile schedule with no reuse between tiles. Each K slice writes
  // a full result tile to a separate accumulator outside the generated array.
  function sweep(matrix, results, limits, lookup = () => null) {
    const { rows: m, k, n: cols } = matrix;
    const rows = [];
    for (const n of [2, 4, 8])
      for (const bits of [4, 8])
        for (const mhz of [50, 100, 200]) {
          const groups = Math.ceil(m / n) * Math.ceil(cols / n),
            slices = Math.ceil(k / 16);
          const tiles = groups * slices,
            pe = n * n;
          const cycles = groups * (k + slices * (2 * n - 2 + 1)); // 1 reset clock per slice
          const bytes = (groups * 2 * n * k * bits) / 8 + tiles * pe * 4;
          if (![cycles, bytes, cycles * pe].every(Number.isSafeInteger))
            throw Error("Layer exceeds scheduling range.");
          const buffer = (2 * n * Math.min(16, k) * bits) / 8 + pe * 4;
          const compute = cycles / mhz,
            transfer = bytes / limits.bw;
          const us = Math.max(compute, transfer);
          const accuracy =
            results.find((r) => r.bits === bits)?.accuracy ?? null;
          const gaps = [];
          const synthesis = lookup(n, bits);
          if (limits.cellCap > 0) {
            if (!synthesis) gaps.push("Needs synthesis");
            else if (synthesis.cells > limits.cellCap) gaps.push("Cells");
          }
          if (pe > limits.pe) gaps.push("PEs");
          if (buffer > limits.buffer) gaps.push("Buffer");
          if (mhz > limits.clock) gaps.push("Clock");
          if (us > limits.deadline) gaps.push("Deadline");
          if (limits.floor > 0 && (accuracy == null || accuracy < limits.floor))
            gaps.push("Weight accuracy");
          rows.push({
            synthesis,
            n,
            bits,
            mhz,
            pe,
            buffer,
            bytes,
            tiles,
            cycles,
            us,
            accuracy,
            gaps,
            utilization: (100 * m * k * cols) / (cycles * pe),
            bound: compute > transfer ? "Compute" : "I/O",
          });
        }
    const valid = rows.filter((r) => !r.gaps.length);
    const keys = ["us", "buffer", "pe", "bytes", "mhz"];
    for (const r of valid)
      r.pareto = !valid.some(
        (o) => keys.every((k) => o[k] <= r[k]) && keys.some((k) => o[k] < r[k]),
      );
    const order = [limits.goal, ...keys.filter((k) => k !== limits.goal)];
    return rows.sort((a, b) => {
      const diff = Number(!!a.gaps.length) - Number(!!b.gaps.length);
      if (diff) return diff;
      for (const k of order) if (a[k] !== b[k]) return a[k] - b[k];
      return b.bits - a.bits;
    });
  }

  return { tile, rtl, header, sweep };
})();
if (typeof module !== "undefined") module.exports = Accelerator;

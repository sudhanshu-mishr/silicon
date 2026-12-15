const Dense = (() => {
  const M = typeof module !== "undefined" ? require("./ml-core") : MLCore;
  function network(m) {
    if (!M.classifier(m))
      throw Error(
        "Open a batch-one FP32 dense classifier with embedded weights. Try Load demo.",
      );
    const layers = [];
    for (const l of m.layers) {
      if (l.matrix) {
        const { k, n, weight, trans } = l.matrix;
        const data = m.tensors.get(weight).data,
          b = m.tensors.get(l.ins[2])?.data;
        if (k > 128 || n > 128 || layers.length >= 12 || m.macs > 16384)
          throw Error(
            "Preview capacity is 12 dense layers, 128 inputs or outputs per layer and 16,384 weights.",
          );
        layers.push({
          k,
          n,
          name: l.name,
          weights: Array.from(
            { length: k * n },
            (_, i) => data[trans ? i : (i % k) * n + Math.floor(i / k)],
          ),
          bias: Array.from(b || Array(n).fill(0)),
          relu: false,
        });
      } else if (l.op === "Relu") {
        if (!layers.length) throw Error("ReLU must follow a dense layer.");
        layers.at(-1).relu = true;
      }
    }
    if (!layers.length) throw Error("No dense layers found.");
    return layers;
  }
  const capacity = (n) => 2 ** Math.ceil(Math.log2(n));
  function plans(layers, bits) {
    return [1, 2, 4, 8].flatMap((lanes) =>
      [false, true].map((pipe) => {
        const groups = layers.reduce(
          (s, l) => s + l.n * Math.ceil(l.k / lanes),
          0,
        );
        const neurons = layers.reduce((s, l) => s + l.n, 0);
        const cycles = groups + neurons * (1 + Number(pipe));
        return {
          lanes,
          pipe,
          cycles,
          rom:
            Math.ceil((capacity(groups) * lanes * bits) / 8) +
            capacity(neurons) * 6,
          util:
            (100 * layers.reduce((s, l) => s + l.k * l.n, 0)) /
            (cycles * lanes),
        };
      }),
    );
  }
  function choose(rows, budget, deadline, goal, pipe) {
    const valid = rows.filter(
      (r) => r.lanes <= budget && r.cycles <= deadline && r.pipe === pipe,
    );
    return valid.sort(
      (a, b) =>
        (goal === "small" ? a.lanes - b.lanes : a.cycles - b.cycles) ||
        a.lanes - b.lanes,
    )[0];
  }
  const argmax = (x) => x.reduce((best, v, i) => (v > x[best] ? i : best), 0);
  const pack = (a, b) =>
    a
      .slice()
      .reverse()
      .map((v) => (v < 0 ? 2 ** b + v : v).toString(16).padStart(b / 4, "0"))
      .join("");
  function build(layers, bits, frac, plan, samples = [], trace = null) {
    if (
      ![8, 12, 16].includes(bits) ||
      !Number.isInteger(frac) ||
      frac < 0 ||
      frac >= bits ||
      ![1, 2, 4, 8].includes(plan.lanes)
    )
      throw Error("Invalid fixed-point configuration.");
    const { lanes, pipe, cycles } = plan;
    // Single-stage window reductions can divide by a power of two before saturation.
    const shift = layers.length === 1 ? (layers[0].outputShift ?? 0) : 0;
    if (!Number.isInteger(shift) || shift < 0 || shift > 6)
      throw Error("Invalid output shift.");
    const scale = 2 ** frac,
      hi = 2 ** (bits - 1) - 1,
      lo = -hi - 1;
    const input = layers[0].k,
      output = layers.at(-1).n,
      width = capacity(Math.max(input, ...layers.map((l) => l.n)));
    const weights = [],
      biases = [];
    let clipped = 0,
      saturations = 0;
    const quant = (v) => {
      const q = Math.round(v * scale);
      if (q > hi || q < lo) clipped++;
      return Math.max(lo, Math.min(hi, q));
    };
    const mapped = layers.map((l) => {
      const w = l.weights.map(quant),
        bias = l.bias.map((x) => Math.round(x * scale * scale));
      if (bias.some((x) => Math.abs(x) >= 2 ** 46))
        throw Error(
          "Bias exceeds accumulator headroom. Reduce fractional bits.",
        );
      for (let j = 0; j < l.n; j++) {
        biases.push(pack([bias[j]], 48));
        for (let p = 0; p < l.k; p += lanes)
          weights.push(
            pack(
              Array.from({ length: lanes }, (_, i) =>
                p + i < l.k ? w[j * l.k + p + i] : 0,
              ),
              bits,
            ),
          );
      }
      return { ...l, w, biasQ: bias };
    });
    while (weights.length < capacity(weights.length))
      weights.push("0".repeat((lanes * bits) / 4));
    while (biases.length < capacity(biases.length)) biases.push("000000000000");
    const parameterClips = clipped;
    const rows = samples.length
      ? samples.slice(0, Math.min(100, Math.floor(1000 / output)))
      : Array.from({ length: 6 }, (_, i) => ({
          x: Array.from({ length: input }, (_, j) =>
            i === 0 ? 0 : (((i * 17 + j * 23) % 31) - 15) / 8,
          ),
        }));
    let correct = 0,
      floatCorrect = 0,
      agree = 0,
      sq = 0;
    const vectors = rows.map(({ x, label }) => {
      if (x.length !== input || x.some((v) => !Number.isFinite(v)))
        throw Error("Input feature count or value is invalid.");
      const features = x.map(quant);
      let a = features,
        f = x;
      for (const l of mapped) {
        trace?.layer(a, l);
        const q = [],
          ref = [];
        for (let j = 0; j < l.n; j++) {
          let sum = l.biasQ[j],
            real = l.bias[j];
          for (let k = 0; k < l.k; k++) {
            const index = j * l.k + k;
            sum += a[k] * l.w[index];
            real += f[k] * l.weights[index];
          }
          if (!Number.isFinite(real)) throw Error("Floating output overflow.");
          const raw = Math.floor(sum / (scale * 2 ** shift)),
            z = l.relu ? Math.max(0, raw) : raw;
          if (z > hi || z < lo) saturations++;
          q.push(Math.min(hi, Math.max(lo, z)));
          real /= 2 ** shift;
          ref.push(l.relu ? Math.max(0, real) : real);
        }
        a = q;
        f = ref;
      }
      const prediction = argmax(a),
        float = argmax(f);
      trace?.result(float, prediction);
      if (prediction === float) agree++;
      if (prediction === label) correct++;
      if (float === label) floatCorrect++;
      for (let j = 0; j < output; j++) sq += (f[j] - a[j] / scale) ** 2;
      return { features, scores: a, prediction };
    });
    const count = rows.length;
    const scalar = layers.length === 1 && layers[0].scalar === true;
    const report = {
      bits,
      frac,
      scale,
      outputShift: shift,
      input,
      output,
      width,
      lanes,
      pipe,
      cycles,
      rom: plan.rom,
      sync: !!plan.sync,
      activationBytes: Math.ceil((width * 2 * bits) / 8),
      count,
      parameterClips,
      inputClips: clipped - parameterClips,
      saturations,
      agreement: scalar ? null : (agree / count) * 100,
      accuracy: !scalar && samples.length ? (correct / count) * 100 : null,
      floatAccuracy:
        !scalar && samples.length ? (floatCorrect / count) * 100 : null,
      rmse: Math.sqrt(sq / (count * output)),
      layers: layers.map(({ k, n, relu }) => ({ k, n, relu })),
    };
    const files = {
      "network.sv": rtl(report, weights.length, biases.length, plan.resetAll),
      "weights.hex": weights.join("\n") + "\n",
      "bias.hex": biases.join("\n") + "\n",
      "vectors.hex":
        vectors.map((v) => pack(v.features, bits)).join("\n") + "\n",
      "expected.hex":
        vectors.map((v) => pack(v.scores, bits)).join("\n") + "\n",
      "classes.hex":
        vectors.map((v) => pack([v.prediction], 8)).join("\n") + "\n",
      "tb.sv": bench(report),
    };
    return { files, report };
  }
  function rtl(c, words, neurons, resetAll) {
    const { bits: b, input, output, width, lanes: L, pipe, layers, frac } = c;
    const w = (n) => Math.max(1, Math.ceil(Math.log2(n)));
    return `// Silicon AI dense classifier. Pulse start for one idle clock.
// Signed fixed point with ${frac} fractional bits. Low slice is feature zero.
module silicon_dense(input wire clk,reset,start,
 input wire [${input * b - 1}:0] features,
 output reg busy,done,output reg [7:0] prediction,
 output reg [${output * b - 1}:0] scores);
 localparam B=${b}, LANES=${L}, WIDTH=${width};
 localparam MAC=0, DRAIN=1, WRITE=2;
 reg [1:0] state;
 reg [3:0] layer;
 reg [7:0] col,base;
 reg [11:0] score_offset;
 reg [${w(words) - 1}:0] addr;
 reg [${w(neurons) - 1}:0] bias_addr;
 reg [7:0] inputs_n,outputs_n;
 reg relu;
 always @* begin
   inputs_n=0; outputs_n=0; relu=0;
   case(layer)
${layers.map((l, i) => `     ${i}: begin inputs_n=${l.k}; outputs_n=${l.n}; relu=${+l.relu}; end`).join("\n")}
     default: begin end
   endcase
 end
 reg [LANES*B-1:0] rom[0:${words - 1}];
 reg signed [47:0] bias[0:${neurons - 1}];
 initial begin
   $readmemh("weights.hex",rom);
   $readmemh("bias.hex",bias);
 end
 reg signed [B-1:0] bank0[0:WIDTH-1],bank1[0:WIDTH-1];
 reg signed [47:0] acc;
 reg signed [B-1:0] best;
${
  c.sync
    ? ` // Prime on start, then prefetch the next group during each MAC.
 reg [LANES*B-1:0] weights;
 wire [${w(words) - 1}:0] next_word = addr < ${words - 1} ? addr+1'b1 : addr;
 always @(posedge clk) begin
   ${resetAll?"if(reset) weights<=0; else ":""}if(!busy && start) weights<=rom[0];
   else if(busy && state==MAC) weights<=rom[next_word];
 end`
    : " wire [LANES*B-1:0] weights=rom[addr];"
}
${Array.from(
  { length: L },
  (
    _,
    i,
  ) => ` wire signed [B-1:0] x${i}=base+${i}<inputs_n ? (layer[0]?bank1[base+${i}]:bank0[base+${i}]) : 0;
 wire signed [B-1:0] w${i}=weights[${i * b} +: B];
 wire signed [2*B-1:0] product${i}=x${i}*w${i};
${pipe ? ` reg signed [2*B-1:0] stage${i};` : ""}`,
).join("\n")}
 wire signed [47:0] partial=48'sd0 + ${Array.from({ length: L }, (_, i) => (pipe ? "stage" : "product") + i).join(" + ")};
 wire signed [47:0] raw=(acc+bias[bias_addr]) >>> ${frac + c.outputShift};
 wire signed [B-1:0] value=(relu && raw<0)?0:
   raw>48'sd${2 ** (b - 1) - 1} ? ${b}'h${(2 ** (b - 1) - 1).toString(16)} :
   raw< -48'sd${2 ** (b - 1)} ? ${b}'h${(2 ** (b - 1)).toString(16)} : raw[B-1:0];
 integer i;
 always @(posedge clk) begin
   if(reset) begin busy<=0; done<=0; prediction<=0; scores<=0; state<=MAC;${resetAll?`
     layer<=0; col<=0; base<=0; addr<=0; bias_addr<=0; score_offset<=0; acc<=0; best<=0;
     for(i=0;i<WIDTH;i=i+1) begin bank0[i]<=0; bank1[i]<=0; end
     ${pipe?Array.from({length:L},(_,i)=>"stage"+i+"<=0;").join(" "):""}
   `:""} end
   else begin
     done<=0;
     if(!busy) begin
       if(start) begin
         busy<=1; score_offset<=0; layer<=0; col<=0; base<=0; addr<=0; bias_addr<=0; acc<=0; state<=MAC;
         for(i=0;i<${input};i=i+1) bank0[i]<=features[i*B +: B];
       end
     end else case(state)
       MAC: begin
${pipe ? Array.from({ length: L }, (_, i) => `         stage${i}<=product${i};`).join("\n") + "\n         if(base!=0) acc<=acc+partial;" : "         acc<=acc+partial;"}
         if(addr<${words - 1}) addr<=addr+1;
         if(base+LANES>=inputs_n) state<=${pipe ? "DRAIN" : "WRITE"};
         else base<=base+LANES;
       end
${pipe ? "       DRAIN: begin acc<=acc+partial; state<=WRITE; end" : ""}
       WRITE: begin
         if(layer[0]) bank0[col]<=value; else bank1[col]<=value;
         if(layer==${layers.length - 1}) begin
           scores[score_offset +: B]<=value; score_offset<=score_offset+B;
           if(col==0 || value>best) begin best<=value; prediction<=col; end
         end
         acc<=0; base<=0; state<=MAC;
         if(bias_addr<${neurons - 1}) bias_addr<=bias_addr+1;
         if(col+1==outputs_n) begin
           col<=0;
           if(layer==${layers.length - 1}) begin busy<=0; done<=1; end
           else layer<=layer+1;
         end else col<=col+1;
       end
       default: busy<=0;
     endcase
   end
 end
endmodule
`;
  }
  function bench({ input, output, bits, cycles, count }) {
    return `module tb;
 reg clk=0,reset=1,start=0;
 reg [${input * bits - 1}:0] features;
 wire [${output * bits - 1}:0] scores;
 wire [7:0] prediction;
 wire busy,done;
 silicon_dense dut(.*);
 reg [${input * bits - 1}:0] vectors[0:${count - 1}];
 reg [${output * bits - 1}:0] expected[0:${count - 1}];
 reg [7:0] classes[0:${count - 1}];
 integer v,j,t,errors;
 task tick; begin #1 clk=1; #1 clk=0; end endtask
 initial begin
   $readmemh("vectors.hex",vectors);
   $readmemh("expected.hex",expected);
   $readmemh("classes.hex",classes);
   errors=0; tick; reset=0;
   for(v=0;v<${count};v=v+1) begin
     features=vectors[v]; start=1; tick; start=0; t=0;
     while(done!==1 && t<=${cycles}) begin tick; t=t+1; end
     $display("CHECK %0d %0d cycles ${cycles} %0d",v,$time,t);
     $display("CHECK %0d %0d class %0d %0d",v,$time,classes[v],prediction);
     if(t!=${cycles} || done!==1 || busy!==0 || prediction!==classes[v]) errors=errors+1;
     for(j=0;j<${output};j=j+1) begin
       $display("CHECK %0d %0d score_%0d %0d %0d",v,$time,j,$signed(expected[v][j*${bits} +: ${bits}]),$signed(scores[j*${bits} +: ${bits}]));
       if(scores[j*${bits} +: ${bits}]!==expected[v][j*${bits} +: ${bits}]) errors=errors+1;
     end
   end
   if(errors) $fatal(1,"Mismatch");
   $display("PASS"); $finish;
 end
endmodule
`;
  }
  function verdict(r, out) {
    const total = r.count * (r.output + 2);
    const ok =
      out.status === "Passed" &&
      out.checks.length === total &&
      /^PASS\s*$/m.test(out.log);
    const first = out.bad[0];
    return {
      ok,
      total,
      observed: out.checks.length,
      message: ok
        ? "Passed · " + total + " checks · " + r.count + " complete inferences"
        : first
          ? "Mismatch at input " +
            first.cycle +
            " · " +
            first.signal +
            " expected " +
            first.expected +
            ", saw " +
            first.actual
          : "Incomplete · " + out.status + " · " + out.log.slice(-320),
    };
  }
  function archive(zip, files, state) {
    const instructions = `Silicon AI dense project
Run from the extracted directory with Icarus Verilog.
iverilog -g2012 -s tb -o sim network.sv tb.sv
vvp sim

Top module silicon_dense. For synthesis supply network.sv, weights.hex and bias.hex.
The memory initialization method requires target support or an equivalent ROM.
Assert synchronous reset for one clock. Pulse start while idle with all features valid.
The low slice is feature 0. Scores and prediction are valid on done.
Each signed ${state.bits}-bit feature and score represents integer / ${state.scale}.
Inputs must use the model's training preprocessing. Round to nearest with ties toward
positive infinity and saturate. Bias is scaled by ${state.scale ** 2}. Activations shift
right arithmetically, apply optional ReLU and saturate. Ties select the first class.
No Softmax probabilities are generated. The classifier outputs logits and class.
Expected latency from acceptance to done is ${state.cycles} clocks.
ROM words pack consecutive input weights, lowest lane first, in output order.
Vectors may contain private feature data. Keep this project local unless shareable.
The report describes the generated project before any manual edits.
`;
    return zip.zipSync(
      Object.fromEntries(
        Object.entries({
          ...files,
          "README.txt": instructions,
          "report.json": JSON.stringify(state, null, 2),
        }).map(([name, s]) => [name, zip.strToU8(s)]),
      ),
    );
  }

  return { network, plans, choose, build, archive, verdict };
})();
if (typeof module !== "undefined") module.exports = Dense;

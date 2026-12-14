// Fixed-throughput unsigned sum modulo 2^bits. One vector per clock.
const Reduction = (() => {
  const widths = [4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32],
    sizes = [4, 6, 8, 12, 16];
  function make({ bits, n, tree, pipe }) {
    if (
      !widths.includes(bits) ||
      !sizes.includes(n) ||
      ![true, false].includes(tree) ||
      ![true, false].includes(pipe)
    )
      throw Error("Unsupported reduction configuration");
    const range = "[" + (bits - 1) + ":0]",
      lines = [
        "module reduction(input clk,input [" +
          (n * bits - 1) +
          ":0] x,output reg " +
          range +
          " y);",
      ],
      nodes = [];
    function sum(values) {
      while (values.length > 1) {
        const next = [];
        for (let i = 0; i < values.length; i += 2) {
          if (i + 1 === values.length) {
            next.push(values[i]);
            break;
          }
          const label = "s" + nodes.length;
          nodes.push(label);
          lines.push(
            " wire " +
              range +
              " " +
              label +
              " = " +
              values[i] +
              " + " +
              values[i + 1] +
              ";",
          );
          next.push(label);
          if (!tree) {
            next.push(...values.slice(i + 2));
            break;
          }
        }
        values = next;
      }
      return values[0];
    }
    const ports = Array.from(
      { length: n },
      (_, i) => "x[" + i * bits + " +: " + bits + "]",
    );
    let halves = [sum(ports.slice(0, n / 2)), sum(ports.slice(n / 2))];
    if (pipe)
      halves = halves.map((v, i) => {
        const name = "q" + i;
        nodes.push(name);
        lines.push(
          " reg " +
            range +
            " " +
            name +
            "; always @(posedge clk) " +
            name +
            " <= " +
            v +
            ";",
        );
        return name;
      });
    lines.push(
      " always @(posedge clk) y <= " + halves.join(" + ") + ";",
      "endmodule",
      "",
    );
    nodes.push("y");
    const size = nodes.length * bits,
      depth = pipe ? 2 : 1;
    const tb = `module tb;
 reg clk=0; reg [${n * bits - 1}:0] x;
 wire ${range} y;
 reduction dut(clk,x,y);
 reg ${range} expected [0:64];
 integer i,j,changes=0,errors=0;
 reg [31:0] seed=32'h31415926;
 wire [${size - 1}:0] obs={${nodes.map((k) => "dut." + k).join(",")}};
 reg [${size - 1}:0] prior;
 initial begin
 for(i=0;i<${63 + depth};i=i+1)begin
 expected[i]=0;
 for(j=0;j<${n};j=j+1) begin
 seed=seed^(seed<<13);seed=seed^(seed>>17);seed=seed^(seed<<5);
 x[j*${bits} +: ${bits}]=seed;
 expected[i]=expected[i]+seed;
 end
 #1 clk=1; #1 clk=0;
 if(i>=${depth - 1})begin
 $display("CHECK %0d %0d sum %0d %0d",i,$time,expected[i-${depth - 1}],y);
 if(y!==expected[i-${depth - 1}])errors=errors+1;
 if(i>=${depth})for(j=0;j<${size};j=j+1) if(prior[j]^obs[j])changes=changes+1;
 prior=obs;
 end
 end
 $display("SWITCH %0d",changes);
 if(errors)$fatal(1,"Mismatch");
 $display("PASS");$finish;
 end
endmodule`;
    return { "reduction.sv": lines.join("\n"), "tb.sv": tb };
  }
  const configs = (bits, n) =>
    [true, false].flatMap((tree) =>
      [false, true].map((pipe) => ({ bits, n, tree, pipe })),
    );
  return { make, configs, widths, sizes };
})();
if (typeof module !== "undefined") module.exports = Reduction;

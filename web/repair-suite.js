// Keep evaluation specs outside the training and proposal modules.
const RepairSuite = (() => {
  const specs = [
    ["Request gate", "a & ready", "a", 2],
    ["Idle override", "a | ready", "a", 0],
    ["Active-low inhibit", "a & !ready", "a", 1],
    ["Parity", "a ^ ready", "a", 0],
    ["Select", "ready ? a : spare", "a", 2],
    ["Qualified parity", "(a ^ b) & ready", "a ^ b", 2],
  ];
  function synthetic([title, gold, fault, offset], i) {
    const file = "unit.v",
      top = "unit";
    const src = `module unit(input a, input b, input spare, input ready, output y);
 wire other = b & spare;
 assign y = ${fault};
endmodule`;
    function bundle(n) {
      return {
        [file]: src,
        "tb.sv": `module tb;
 reg a,b,spare,ready;
 wire y;
 integer i;
 unit dut(a,b,spare,ready,y);
 initial begin
 for(i=0;i<${n};i=i+1) begin
 {b,spare,a,ready}=(i+${offset})%16; #1;
 $display("CHECK %0d %0t y %b %b",i,$time,${gold},y);
 end
 $display("COMPLETE ${n}");$finish;end
endmodule`,
      };
    }
    return {
      key: "test" + i,
      title,
      file,
      top,
      small: bundle(4),
      full: bundle(16),
    };
  }
  function demo() {
    const job = synthetic(["Correlated inputs", "a & ready", "a", 0], 0);
    job.key = "demo";
    job.small["tb.sv"] = job.small["tb.sv"].replace("#1;", "b=ready; #1;");
    return job;
  }
  function jobs(db, V) {
    return [
      ...db.map((d) => ({
        file: d.file,
        top: d.top,
        key: d.key,
        title: d.title,
        small: V.files(d, false, false),
        full: V.files(d, false, true),
        license: d.license,
      })),
      ...specs.map(synthetic),
    ];
  }
  return { jobs, demo };
})();
if (typeof module !== "undefined") module.exports = RepairSuite;

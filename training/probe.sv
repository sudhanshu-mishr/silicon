`timescale 1ns/1ps
module silicon_probe;
reg clk=0, rst_n=0;
reg [31:0] x=32'h51c034ab;
wire [7:0] y,z,oe;
wire [23:0] obs={oe,z & oe,y};
TOP dut(.clk(clk),.rst_n(rst_n),.ena(1'b1),.ui_in(x[7:0]),.uio_in(x[15:8]),.uo_out(y),.uio_out(z),.uio_oe(oe));
integer i;
`ifdef REPLAY
reg [23:0] expected[0:383];
`endif
initial begin
`ifdef REPLAY
 $readmemh("expected.hex",expected);
`endif
 repeat(5) begin #4; clk=1; #4; clk=0; end
 for(i=0;i<384;i=i+1) begin
   rst_n=(i%96)!=95;
   x=x^(x<<13); x=x^(x>>17); x=x^(x<<5);
   #4; clk=1; #4; clk=0; #1;
`ifdef REPLAY
   if (obs!==expected[i]) $fatal(1,"Divergence at %0d",i);
`endif
   $display("OBS %0d %06h",i,obs);
 end
 $display("COMPLETE 384");
 $finish;
end
endmodule

`timescale 1ns/1ps
module tb;
    bit clk, reset;
    wire [31:0] pc, wb;
    wire [4:0] dest;
    logic [31:0] insn;
    rv32 dut(.*);
    always #5 clk = ~clk;
    always_comb case(pc)
        0: insn=32'h00900093; // addi x1,x0,9
        4: insn=32'h00400113; // addi x2,x0,4
        8: insn=32'h402081b3; // sub x3,x1,x2
        12: insn=32'h00218233; // add x4,x3,x2
        16: insn=32'h00120463; // beq x4,x1,+8
        20: insn=32'h00100013; // skipped
        24: insn=32'h0020c2b3; // xor x5,x1,x2
        28: insn=32'hfff00013; // addi x0,x0,-1
        32: insn=32'hfff00313; // addi x6,x0,-1
        default: insn=32'h00000013;
    endcase
    task automatic step(input integer i, input integer next_pc, input integer rd, input bit [31:0] expected);
        $display("RETIRE %0d %08h %08h",i,pc,insn);
        @(posedge clk);
        #1;
        $display("CHECK %0d %0d pc %0d %0d",i,$time,next_pc,pc);
        $display("CHECK %0d %0d dest %0d %0d",i,$time,rd,dest);
        $display("CHECK %0d %0d wb %0d %0d",i,$time,expected,wb);
        @(negedge clk);
    endtask
    initial begin
        $dumpfile("trace.vcd");
        $dumpvars(0,tb);
        reset=1;
        @(negedge clk);
        reset=0;
        step(0,4,1,9);
        step(1,8,2,4);
        step(2,12,3,5);
        step(3,16,4,9);
        step(4,24,0,0);
        step(5,28,5,13);
        step(6,32,0,0);
        step(7,36,6,32'hffffffff);
        $finish;
    end
endmodule

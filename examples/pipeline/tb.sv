`timescale 1ns/1ps
module tb;
    bit clk, reset, stall;
    bit [7:0] data_in, expected, prior;
    wire [7:0] stage, result;
    core dut(.*);
    always #5 clk = ~clk;
    initial begin
        $dumpfile("trace.vcd");
        $dumpvars(0, tb);
        for (int i=0; i<20; i++) begin
            reset = (i==0 || i==12);
            stall = (i%4==2 || i==7);
            data_in = i*17;
            @(posedge clk);
            if (reset) begin
                prior = 0;
                expected = 0;
            end else if (!stall) begin
                expected = prior + 1;
                prior = data_in;
            end
            #1;
            $display("CHECK %0d %0d stage %0d %0d",i,$time,prior,stage);
            $display("CHECK %0d %0d result %0d %0d",i,$time,expected,result);
            @(negedge clk);
        end
        $finish;
    end
endmodule

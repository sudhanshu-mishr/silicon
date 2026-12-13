`timescale 1ns/1ps
module tb;
    bit clk, reset, enable;
    wire [7:0] count;
    bit [7:0] expected;
    counter dut(.*);
    always #5 clk = ~clk;

    initial begin
        $dumpfile("trace.vcd");
        $dumpvars(0, tb);
        for (int i=0; i<16; i++) begin
            reset = i < 2 || i == 12;
            enable = i % 4 != 0;
            @(posedge clk);
            if (reset) expected = 0;
            else if (enable) expected++;
            #1;
            $display("CHECK %0d %0d count %0d %0d", i, $time, expected, count);
            @(negedge clk);
        end
        $finish;
    end
endmodule

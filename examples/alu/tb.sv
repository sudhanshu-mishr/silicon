`timescale 1ns/1ps
module tb;
    bit [7:0] a, b, expected;
    bit [1:0] op;
    wire [7:0] result;
    alu dut(.*);
    initial begin
        $dumpfile("trace.vcd");
        $dumpvars(0, tb);
        for (int i=0; i<20; i++) begin
            a = 3*i + 7;
            b = i + 9;
            op = i;
            case (op)
                0: expected = a+b;
                1: expected = a-b;
                2: expected = a^b;
                3: expected = a&b;
            endcase
            #5;
            $display("CHECK %0d %0d result %0d %0d", i, $time, expected, result);
            #5;
        end
        $finish;
    end
endmodule

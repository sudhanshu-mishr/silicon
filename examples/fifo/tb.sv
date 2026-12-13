`timescale 1ns/1ps
module tb;
    bit clk, reset, push, pop;
    bit [7:0] data_in, expected;
    wire [7:0] data_out;
    wire [2:0] level;
    bit [7:0] model [0:31];
    int head, tail;
    fifo dut(.*);
    always #5 clk = ~clk;
    initial begin
        $dumpfile("trace.vcd");
        $dumpvars(0, tb);
        for (int i=0; i<24; i++) begin
            reset = i == 0;
            push = i > 0 && (i < 7 || i >= 12 && i < 19);
            pop = i >= 6 && (i < 12 || i >= 15);
            data_in = i * 3;
            @(posedge clk);
            if (push && tail-head < 4) begin
                model[tail] = data_in;
                tail++;
            end
            if (pop && tail > head) begin
                expected = model[head];
                head++;
            end
            #1;
            $display("CHECK %0d %0d level %0d %0d", i, $time, tail-head, level);
            $display("CHECK %0d %0d data_out %0d %0d", i, $time, expected, data_out);
            @(negedge clk);
        end
        $finish;
    end
endmodule

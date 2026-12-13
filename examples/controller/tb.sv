`timescale 1ns/1ps
module tb;
    bit clk, reset, request, grant, done;
    bit [1:0] expected;
    wire [1:0] state;
    controller dut(.*);
    always #5 clk = ~clk;
    initial begin
        $dumpfile("trace.vcd");
        $dumpvars(0,tb);
        for (int i=0; i<24; i++) begin
            reset = i==0;
            request = i%6==1;
            grant = i%6==3;
            done = i%6==4;
            @(posedge clk);
            if(reset) expected=0;
            else case(expected)
                0: if(request) expected=1;
                1: if(grant) expected=2;
                2: if(done) expected=3;
                3: expected=0;
            endcase
            #1;
            $display("CHECK %0d %0d state %0d %0d",i,$time,expected,state);
            @(negedge clk);
        end
        $finish;
    end
endmodule

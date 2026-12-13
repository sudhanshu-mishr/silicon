`timescale 1ns/1ps
module pipeline(input logic clk, reset, stall, input logic [7:0] operand,
                output logic [7:0] value);
    always_ff @(posedge clk) begin
        if (reset)
            value <= 0;
        else if (stall)
            value <= operand + 1'b1;
    end
endmodule

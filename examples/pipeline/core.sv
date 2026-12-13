`timescale 1ns/1ps
// Two pipeline stages share a stall. Both must freeze together.
module core(input logic clk, reset, stall, input logic [7:0] data_in,
            output wire [7:0] stage, result);
    first_stage decode(clk, reset, stall, data_in, stage);
    pipeline execute(clk, reset, stall, stage, result);
endmodule

module first_stage(input logic clk, reset, stall, input logic [7:0] data_in,
                   output logic [7:0] stage);
    always_ff @(posedge clk) begin
        if (reset)
            stage <= 0;
        else if (!stall)
            stage <= data_in;
    end
endmodule

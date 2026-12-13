`timescale 1ns/1ps
// A request waits for a grant before transfer.
module controller(input logic clk, reset, request, grant, done,
                  output logic [1:0] state);
    localparam IDLE=0, WAITING=1, SEND=2, FINISH=3;
    always_ff @(posedge clk) begin
        if (reset) state <= IDLE;
        else case (state)
            IDLE: if (request) state <= WAITING;
            WAITING: if (!grant) state <= SEND;
            SEND: if (done) state <= FINISH;
            FINISH: state <= IDLE;
        endcase
    end
endmodule

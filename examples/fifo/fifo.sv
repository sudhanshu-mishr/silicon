// Four entries. Ignore writes when full and reads when empty.
module fifo (
    input logic clk, reset, push, pop,
    input logic [7:0] data_in,
    output logic [7:0] data_out,
    output logic [2:0] level
);
    logic [7:0] mem [0:3];
    logic [1:0] wr, rd;
    wire write_ok = push && level < 3;
    wire read_ok = pop && level != 0;

    always_ff @(posedge clk) begin
        if (reset) begin
            level <= 0;
            wr <= 0;
            rd <= 0;
            data_out <= 0;
        end else begin
            if (write_ok) begin
                mem[wr] <= data_in;
                wr <= wr + 1;
            end
            if (read_ok) begin
                data_out <= mem[rd];
                rd <= rd + 1;
            end
            level <= level + write_ok - read_ok;
        end
    end
endmodule

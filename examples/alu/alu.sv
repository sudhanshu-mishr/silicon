// 0 ADD, 1 SUB, 2 XOR, 3 AND
module alu (
    input logic [7:0] a, b,
    input logic [1:0] op,
    output logic [7:0] result
);
    always_comb begin
        case (op)
            0: result = a + b;
            1: result = a - b;
            2: result = a | b;
            3: result = a & b;
        endcase
    end
endmodule

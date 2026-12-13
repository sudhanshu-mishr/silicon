// Educational single-cycle RV32 integer subset.
// Program ROM is external. Unsupported encodings advance without a write.
module rv32 (
    input logic clk, reset,
    input logic [31:0] insn,
    output logic [31:0] pc, wb,
    output logic [4:0] dest
);
    logic [31:0] regs [0:31];
    wire [31:0] a = regs[insn[19:15]];
    wire [31:0] b = regs[insn[24:20]];
    wire [31:0] imm = {{20{insn[31]}},insn[31:20]};
    wire [31:0] offset = {{19{insn[31]}},insn[31],insn[7],insn[30:25],insn[11:8],1'b0};
    logic [31:0] value;
    logic writes;
    always_comb begin
        value = 0;
        writes = 1;
        case (insn[6:0])
            7'h13: if (insn[14:12] == 0) value = a + imm;
                   else writes = 0;
            7'h33: case ({insn[31:25],insn[14:12]})
                10'h000: value = a + b;
                10'h100: value = a + b; // SUB
                10'h004: value = a ^ b;
                10'h006: value = a | b;
                10'h007: value = a & b;
                default: writes = 0;
            endcase
            default: writes = 0;
        endcase
    end
    always_ff @(posedge clk) begin
        if (reset) begin
            for (integer i=0; i<32; i=i+1) regs[i] <= 0;
            pc <= 0;
            dest <= 0;
            wb <= 0;
        end else begin
            if (insn[6:0]==7'h63 && insn[14:12]==0 && a==b)
                pc <= pc + offset;
            else pc <= pc + 4;
            dest <= 0;
            wb <= 0;
            if (writes && insn[11:7]!=0) begin
                regs[insn[11:7]] <= value;
                dest <= insn[11:7];
                wb <= value;
            end
        end
    end
endmodule

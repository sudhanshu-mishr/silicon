"""Generate self-checking SystemVerilog from unsigned combinational vectors."""

import json
import re
import sys
from pathlib import Path


def generate(spec):
    module, inputs, outputs = spec["module"], spec["inputs"], spec["outputs"]
    ports = {**inputs, **outputs}
    if (
        not inputs
        or not outputs
        or inputs.keys() & outputs.keys()
        or not spec["vectors"]
    ):
        raise ValueError("Need distinct inputs, outputs and test vectors")
    for name in [module, *ports]:
        if not re.fullmatch("[A-Za-z_][A-Za-z0-9_]*", name):
            raise ValueError("Invalid identifier")
    lines = ["`timescale 1ns/1ps", "module tb;"]
    for name, width in ports.items():
        if type(width) != int or not 1 <= width <= 64:
            raise ValueError("Use widths from 1 to 64")
        kind = "reg" if name in inputs else "wire"
        lines.append(f"    {kind} [{width - 1}:0] {name};")
    lines.extend(
        [
            f"    {module} dut(.*);",
            "    initial begin",
            '        $dumpfile("trace.vcd");',
            "        $dumpvars(0, tb);",
        ]
    )
    for i, row in enumerate(spec["vectors"]):
        if row.keys() != ports.keys() or any(
            type(v) != int or not 0 <= v < 2 ** ports[k] for k, v in row.items()
        ):
            raise ValueError(f"Invalid ports or out-of-range data in row {i}")
        for k in inputs:
            lines.append(f"        {k} = {inputs[k]}'d{row[k]};")
        lines.append("        #5;")
        for k in outputs:
            lines.append(
                f'        $display("CHECK {i} %0d {k} {row[k]} %0d", $time, {k});'
            )
        lines.append("        #5;")
    return "\n".join(lines + ["        $finish;", "    end", "endmodule"])


if __name__ == "__main__":
    print(generate(json.loads(Path(sys.argv[1]).read_text())))

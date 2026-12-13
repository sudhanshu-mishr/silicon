"""Compile small integer reference specifications into independent stimuli and checks."""

import ast
import json
import operator
import random
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import engine
from vectors import generate

OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.BitAnd: operator.and_,
    ast.BitOr: operator.or_,
    ast.BitXor: operator.xor,
    ast.Eq: operator.eq,
    ast.Lt: operator.lt,
    ast.Gt: operator.gt,
    ast.NotEq: operator.ne,
    ast.LtE: operator.le,
    ast.GtE: operator.ge,
}


def evaluate(node, values):
    if isinstance(node, ast.Name) and node.id in values:
        return values[node.id]
    if (
        isinstance(node, ast.Constant)
        and type(node.value) == int
        and node.value.bit_length() <= 64
    ):
        return node.value
    if isinstance(node, ast.IfExp):
        return evaluate(
            node.body if evaluate(node.test, values) else node.orelse, values
        )
    if isinstance(node, ast.BinOp) and type(node.op) in OPS:
        return OPS[type(node.op)](
            evaluate(node.left, values), evaluate(node.right, values)
        )
    if (
        isinstance(node, ast.Compare)
        and len(node.ops) == 1
        and type(node.ops[0]) in OPS
    ):
        return OPS[type(node.ops[0])](
            evaluate(node.left, values), evaluate(node.comparators[0], values)
        )
    raise ValueError("Unsupported reference expression or unknown name")


def compile_spec(spec):
    inputs, outputs = spec["inputs"], spec["outputs"]
    if len(inputs) + len(outputs) > 32 or not 1 <= spec.get("cycles", 32) <= 256:
        raise ValueError("Limit is 32 ports and 256 samples.")
    clock = spec.get("clock")
    if clock and (
        not re.fullmatch(r"[a-zA-Z_]\w*", clock) or clock in inputs or clock in outputs
    ):
        raise ValueError("Declare clock separately.")
    state = dict.fromkeys(outputs, 0)
    generate(
        dict(
            module=spec["module"],
            inputs=inputs,
            outputs=outputs,
            vectors=[{**dict.fromkeys(inputs, 0), **state}],
        )
    )
    refs = {}
    for k in outputs:
        expr = spec["reference"][k]
        if len(expr) > 300:
            raise ValueError("Reference too long")
        refs[k] = ast.parse(expr, mode="eval").body
    rng = random.Random(spec.get("seed", 42))
    rows = []
    for i in range(spec.get("cycles", 32)):
        given = spec.get("stimulus", [])
        row = {
            k: (0 if i == 0 else (1 << width) - 1 if i == 1 else rng.getrandbits(width))
            for k, width in inputs.items()
        }
        if i < len(given):
            if not given[i].keys() <= inputs.keys():
                raise ValueError("Unknown stimulus input")
            row.update(given[i])
        values = {**(state if clock else {}), **row}
        state = {
            k: int(evaluate(refs[k], values)) & ((1 << outputs[k]) - 1) for k in outputs
        }
        rows.append({**row, **state})
    generate(dict(module=spec["module"], inputs=inputs, outputs=outputs, vectors=rows))
    lines = ["`timescale 1ns/1ps", "module tb;", "    bit sample_now;"]
    if clock:
        lines.append(f"    bit {clock};")
    for k, w in {**inputs, **outputs}.items():
        lines.append(f"    {'reg' if k in inputs else 'wire'} [{w - 1}:0] {k};")
    for k, w in outputs.items():
        lines += [
            f"    reg [{w - 1}:0] ref_{k};",
            "`ifdef VERILATOR",
            f"    check_{k}: assert property (@(posedge sample_now) {k} == ref_{k});",
            "`endif",
        ]
    lines += [
        f"    {spec['module']} dut(.*);",
        "    initial begin",
        '        $dumpfile("trace.vcd");',
        "        $dumpvars(0,tb);",
    ]
    for i, row in enumerate(rows):
        for k, v in row.items():
            lines.append(
                f"        {k if k in inputs else 'ref_' + k} = {inputs.get(k, outputs.get(k))}'d{v};"
            )
        if clock:
            lines.append(f"        #4; {clock}=1; #1;")
        else:
            lines.append("        #5;")
        lines.append("        sample_now=1;")
        for k in outputs:
            lines += [
                f'        $display("CHECK {i} %0d {k} %0d %0d", $time, ref_{k}, {k});',
                "`ifndef VERILATOR",
                f'        assert ({k} === ref_{k}) else $display("MISMATCH {k} at {i}");',
                "`endif",
            ]
        lines.append("        #5; sample_now=0;" + (f" {clock}=0;" if clock else ""))
    return dict(
        source="\n".join(lines + ["        $finish;", "    end", "endmodule"]),
        rows=rows,
    )


def tools(files, top, mode, spec=None):
    if (
        not files
        or not all(engine.NAME.fullmatch(n) for n in files)
        or not re.fullmatch(r"[a-zA-Z_]\w*", top)
    ):
        raise ValueError("Check filenames and top module")
    with tempfile.TemporaryDirectory() as folder:
        d = Path(folder)
        for n, s in files.items():
            (d / n).write_text(s)
        if mode == "cocotb":
            data = compile_spec(spec)
            (d / "case.json").write_text(
                json.dumps(dict(spec=spec, rows=data["rows"], files=list(files)))
            )
            shutil.copy(engine.ROOT / "coco_runner.py", d)
            cmds = [[sys.executable, "coco_runner.py"]]
        else:
            if not shutil.which("verilator"):
                raise ValueError("Install Verilator 5 or newer.")
            cmds = [
                [
                    "verilator",
                    "--lint-only" if mode == "lint" else "--binary",
                    "--timing",
                    "--assert",
                    "-Wno-fatal",
                    "--top-module",
                    top,
                    *files,
                ]
            ]
            if mode == "assert":
                cmds.append(["obj_dir/V" + top])
        log = ""
        for cmd in cmds:
            try:
                with (d / "tool.log").open("w") as f:
                    p = subprocess.run(
                        cmd, cwd=d, stdout=f, stderr=subprocess.STDOUT, timeout=100
                    )
            except subprocess.TimeoutExpired:
                raise ValueError("Tool timed out")
            log += (d / "tool.log").read_text(errors="replace")[-20000:]
            if p.returncode:
                return dict(ok=False, log=log)
        return dict(ok=True, log=log)

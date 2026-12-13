"""Executed in a temporary directory by the verification endpoint."""

import json
from pathlib import Path

import cocotb
from cocotb.triggers import Timer

case = json.loads(Path("case.json").read_text())
spec = case["spec"]


@cocotb.test()
async def reference(dut):
    clock = spec.get("clock")
    if clock:
        getattr(dut, clock).value = 0
    for i, row in enumerate(case["rows"]):
        for k in spec["inputs"]:
            getattr(dut, k).value = row[k]
        await Timer(4, units="ns")
        if clock:
            getattr(dut, clock).value = 1
        await Timer(1, units="ns")
        for k in spec["outputs"]:
            actual = int(getattr(dut, k).value)
            assert actual == row[k], f"Sample {i}: {k} expected {row[k]}, got {actual}"
        await Timer(5, units="ns")
        if clock:
            getattr(dut, clock).value = 0


if __name__ == "__main__":
    from cocotb.runner import get_results, get_runner

    r = get_runner("icarus")
    r.build(
        verilog_sources=[Path(n).resolve() for n in case["files"]],
        hdl_toplevel=spec["module"],
        timescale=("1ns", "1ps"),
    )
    report = r.test(
        hdl_toplevel=spec["module"], test_module="coco_runner", test_dir=Path.cwd()
    )
    tests, fails = get_results(report)
    if not tests or fails:
        raise SystemExit(1)

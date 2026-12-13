"""Rebuild a small, synthetic operator-fault training corpus with Icarus."""

import json
import random
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from engine import signature, simulate


def case(seed, good, bad):
    rng = random.Random(seed)
    vectors = [(rng.randrange(256), rng.randrange(256)) for _ in range(20)]
    rtl = (
        "module dut(input [7:0] a,b, output [7:0] y);\n    assign y = a "
        + good
        + " b;\nendmodule\n"
    )
    tb = "module tb; reg [7:0] a,b,expected; wire [7:0] y; dut d(.*); initial begin\n"
    for i, (a, b) in enumerate(vectors):
        tb += f'a={a}; b={b}; expected=a {good} b; #1; $display("CHECK {i} %0d y %0d %0d",$time,expected,y);\n'
    tb += "end endmodule"
    broken = rtl.replace(" " + good + " ", " " + bad + " ")

    def run(code):
        return simulate({"dut.sv": code, "tb.sv": tb}, waves=False)

    ref, trial = run(rtl), run(broken)
    if (
        ref["status"] != "pass"
        or trial["status"] != "fail"
        or signature(ref) != signature(trial)
    ):
        raise RuntimeError((seed, good, bad))
    return dict(
        seed=seed,
        bad=bad,
        good=good,
        observations=[[int(c["expected"]), int(c["actual"])] for c in trial["checks"]],
    )


def generate(args):
    return case(*args)


if __name__ == "__main__":
    jobs = [
        (i, good, bad)
        for i in range(13)
        for group in ["+-", "^|&"]
        for good in group
        for bad in group
        if bad != good
    ]
    with ProcessPoolExecutor(3) as pool:
        rows = list(pool.map(generate, jobs))
    Path(__file__).with_name("operator_faults.jsonl").write_text(
        "".join(json.dumps(row) + "\n" for row in rows)
    )
    print(len(rows), "verified synthetic examples")

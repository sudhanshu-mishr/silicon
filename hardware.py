"""Technology-independent Yosys analysis and bounded equivalence."""

import json
import re
import shutil
import subprocess
import tempfile
from collections import Counter
from functools import lru_cache
from pathlib import Path

import engine


# Generic area in NAND2 equivalents, nominal combinational delay in ps.
def costs(cell):
    if "DFF" in cell:
        return (8 if "E" in cell else 6, 0)
    if "LATCH" in cell:
        raise ValueError("Latch timing requires a technology library.")
    if "MUX" in cell or "XOR" in cell or "XNOR" in cell:
        return (3, 90)
    if cell in ("NOT", "BUF"):
        return (0.5, 20)
    if cell in ("NAND", "NOR"):
        return (1, 30)
    if cell in ("AND", "OR", "ANDNOT", "ORNOT"):
        return (1.5, 50)
    raise ValueError("Unmodeled cell: " + cell)


def metrics(net):
    gates = Counter()
    drivers = {}
    sinks = []
    for cell in net["cells"].values():
        typ = cell["type"].strip("$_")
        if typ == "scopeinfo":
            continue
        area, delay = costs(typ)
        gates[typ] += 1
        ins = [
            bit
            for pin, bits in cell["connections"].items()
            if cell["port_directions"][pin] == "input"
            for bit in bits
        ]
        if delay == 0:
            sinks.extend(ins)
        else:
            for pin, bits in cell["connections"].items():
                if cell["port_directions"][pin] == "output":
                    for bit in bits:
                        drivers[bit] = (typ, ins)
    for port in net["ports"].values():
        if port["direction"] == "output":
            sinks.extend(port["bits"])

    @lru_cache(None)
    def path(bit):
        if bit not in drivers:
            return 0, ()
        typ, ins = drivers[bit]
        delay, chain = max((path(i) for i in ins), default=(0, ()))
        return delay + costs(typ)[1], chain + (typ,)

    delay, chain = max((path(bit) for bit in sinks), default=(0, ()))
    return dict(
        cells=sum(gates.values()),
        registers=sum(n for g, n in gates.items() if "DFF" in g),
        area=sum(costs(g)[0] * n for g, n in gates.items()),
        delay=delay,
        path=chain,
        gates=dict(gates.most_common()),
    )


def execute(d, script):
    if not shutil.which("yosys"):
        raise ValueError("Install yosys and yosys-abc locally.")
    (d / "flow.ys").write_text(script)
    try:
        r = subprocess.run(
            ["yosys", "-s", "flow.ys"],
            cwd=d,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            timeout=35,
        )
    except subprocess.TimeoutExpired:
        raise ValueError("Yosys exceeded the 35 second time limit.")
    if r.returncode:
        raise ValueError(r.stdout[-750:])
    return r.stdout


def stage(d, files, top, prefix):
    if not re.fullmatch(r"[A-Za-z_]\w*", top) or not files or len(files) > 32:
        raise ValueError("Select a valid design top and sources.")
    names = []
    for i, (n, text) in enumerate(files.items()):
        if not engine.NAME.fullmatch(n):
            raise ValueError("Expected .sv or .v files.")
        dest = prefix + str(i) + ".sv"
        (d / dest).write_text(text)
        names.append(dest)
    return (
        "read_verilog -sv " + " ".join(names) + "\nhierarchy -check -top " + top + "\n"
    )


def synth(files, top):
    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)
        start = stage(d, files, top, "src")
        execute(
            d,
            start
            + f"""synth -flatten -noabc -top {top}
design -save generic
abc -fast
clean
write_json fast.json
design -load generic
abc
clean
write_json full.json
""",
        )
        return {
            name: metrics(
                json.loads((d / (name + ".json")).read_text())["modules"][top]
            )
            for name in ["fast", "full"]
        }


def prove(files, golden, top, depth=6):
    if type(depth) != int or not 1 <= depth <= 12:
        raise ValueError("Depth must be 1–12.")
    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)

        def prepare(src, label):
            return (
                stage(d, src, top, label)
                + f"""proc
flatten
memory_map
opt
rename {top} {label}
design -stash {label}
"""
            )

        log = execute(
            d,
            prepare(files, "dut")
            + prepare(golden, "gold")
            + f"""design -copy-from gold gold
design -copy-from dut dut
miter -equiv -flatten gold dut comparison
hierarchy -top comparison
opt_merge -share_all
opt_clean
sat -seq {depth} -set-init-zero -prove trigger 0 -show-inputs -show-outputs -timeout 15
""",
        )
        verdict = (
            "bounded pass"
            if "no model found: SUCCESS" in log
            else "counterexample"
            if "model found: FAIL" in log
            else "inconclusive"
        )
        return dict(status=verdict, depth=depth, log=log[-3500:])

"""Rebuild the simulator-labelled operator corpus from a stable seed."""

import gzip
import json
import random
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent
OPS = "+-^|&"
PAIRS = [(a, b) for group in ("+-", "^|&") for a in group for b in group if a != b]


def operands(seed, width):
    rng = random.Random(seed)
    mask = (1 << width) - 1
    for _ in range(16):
        a, b = rng.getrandbits(width), rng.getrandbits(width)
        yield a, b


def main():
    with TemporaryDirectory() as d:
        path = Path(d)
        jobs = [(i, 8 + i // 8 % 9, *PAIRS[i % 8]) for i in range(10000)]
        with (path / "inputs.txt").open("w") as out:
            for i, width, *_ in jobs:
                for a, b in operands(i, width):
                    print(a, b, file=out)
        subprocess.run(
            ["iverilog", "-g2012", "-o", "sim", ROOT / "bench.sv"], cwd=d, check=True
        )
        lines = iter(
            subprocess.check_output(["vvp", "sim"], cwd=d, text=True).splitlines()
        )
        rows = []
        for i, width, bad, good in jobs:
            mask = (1 << width) - 1
            observations = []
            for a, b in operands(i, width):
                values = list(map(int, next(lines).split()))
                assert values == [
                    x & 65535 for x in (a + b, a - b, a ^ b, a | b, a & b)
                ]
                observations.append(
                    [values[OPS.index(good)] & mask, values[OPS.index(bad)] & mask]
                )
            assert any(a != b for a, b in observations)
            rows.append(
                json.dumps(
                    dict(
                        seed=i,
                        width=width,
                        bad=bad,
                        good=good,
                        observations=observations,
                    ),
                    separators=(",", ":"),
                )
            )
        (ROOT / "faults.jsonl.gz").write_bytes(
            gzip.compress(("\n".join(rows) + "\n").encode(), mtime=0)
        )
        print(len(rows), "operator faults verified")


if __name__ == "__main__":
    main()

"""Pretrain and fine-tune per-operator linear classifiers. Run locally or on Kaggle."""

import gzip
import json
import os
from pathlib import Path

import numpy as np


def fit(rows, base, features, xp=np):
    models = {}
    total = correct = 0
    for op in "^|&":
        labels = sorted(set("^|&") - {op})

        def matrix(data):
            part = [r for r in data if r["bad"] == op]
            x = xp.asarray([[*features(r["observations"]), 1.0] for r in part])
            y = xp.asarray([labels.index(r["good"]) for r in part])
            return x, y

        w = xp.zeros(6)
        for data, steps in [(base, 100), ([r for r in rows if r["width"] < 15], 300)]:
            x, y = matrix(data)
            for _ in range(steps):
                p = 1 / (1 + xp.exp(-(x @ w)))
                w -= 0.7 * (x.T @ (p - y)) / len(y)
        x, y = matrix([r for r in rows if r["width"] >= 15])
        correct += int(((x @ w >= 0) == y).sum())
        total += len(y)
        models[op] = dict(labels=labels, weights=w.tolist())
    print(f"Bitwise substitutions, held-out widths 15 and 16: {correct}/{total}")
    return dict(models=models, correct=correct, total=total)


def main():
    import sys

    if Path("/kaggle/input").is_dir():
        root = next(Path("/kaggle/input").rglob("faults.jsonl.gz")).parent.parent
        output = Path("/kaggle/working/ranker.json")
    else:
        root = Path(__file__).resolve().parent.parent
        output = root / "training/ranker.json"
    sys.path.insert(0, str(root))
    from ranker import features

    xp = np
    if os.getenv("SILICON_GPU") == "1":
        import cupy as xp
    with gzip.open(root / "training/faults.jsonl.gz", "rt") as f:
        rows = list(map(json.loads, f))
    base = list(
        map(json.loads, (root / "operator_faults.jsonl").read_text().splitlines())
    )
    output.write_text(json.dumps(fit(rows, base, features, xp), indent=2) + "\n")
    print(output)


if __name__ == "__main__":
    main()

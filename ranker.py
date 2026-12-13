"""Small nearest-neighbor model for prioritizing arithmetic and bitwise edits."""

import json
import math
from collections import Counter
from functools import lru_cache
from pathlib import Path


def features(rows):
    errors = [(a, b) for a, b in rows if a != b]
    n = max(1, len(errors))
    return (
        sum(a > b for a, b in errors) / n,
        sum(a & b == a for a, b in errors) / n,
        sum(a & b == b for a, b in errors) / n,
        sum(a & b == 0 for a, b in errors) / n,
        sum((a - b) % 2 == 0 for a, b in errors) / n,
    )


@lru_cache(maxsize=1)
def training():
    data = Path(__file__).with_name("operator_faults.jsonl")
    if not data.exists():
        return []
    return [
        (row["bad"], row["good"], features(row["observations"]))
        for row in map(json.loads, data.read_text().splitlines())
    ]


def votes(checks):
    name = next(c["name"] for c in checks if not c["ok"])
    rows = [
        (int(c["expected"]), int(c["actual"]))
        for c in checks
        if c["name"] == name
        and all(x.isdigit() and len(x) <= 20 for x in [c["expected"], c["actual"]])
    ]
    if not rows:
        return {}
    point = features(rows)
    counts = Counter()
    for op in "+-^|&":
        neighbors = sorted(
            (math.dist(point, f), good) for bad, good, f in training() if bad == op
        )
        for distance, good in neighbors[:5]:
            counts[f"Change {op} to {good}"] += 1 / (1 + distance)
    for op, model in trained().items():
        score = sum(a * b for a, b in zip((*point, 1), model["weights"]))
        preferred = model["labels"][int(score >= 0)]
        counts[f"Change {op} to {preferred}"] += 10
    return counts


@lru_cache(maxsize=1)
def trained():
    path = Path(__file__).parent / "training/ranker.json"
    return json.loads(path.read_text())["models"] if path.exists() else {}

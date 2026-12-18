"""Offline candidate placement training. Never replaces the deployed model."""
import hashlib
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np


def examples(raw):
    if b'<!ENTITY' in raw.upper():
        raise ValueError("Unexpected XML entity declaration")
    board = ET.fromstring(raw).find("drawing/board")
    edges = board.findall("plain/wire[@layer='20']")
    bounds = []
    for axis in "xy":
        pts = [float(e.get(axis + end)) for e in edges for end in "12"]
        bounds.append((min(pts), max(pts) - min(pts)))
    pts = []
    for elem in board.findall("elements/element"):
        kind = re.match(r"^([RCJ])\d+", elem.get("name", ""))
        if not kind:
            continue
        x, y = [(float(elem.get(a)) - low) / size for a, (low, size) in zip("xy", bounds)]
        if 0 <= x <= 1 and 0 <= y <= 1:
            pts.append((kind[1], round(x, 6), round(y, 6)))
    if not pts:
        raise ValueError("No usable R/C/J origins")
    return sorted(pts)


def features(k, x, y):
    a, b = 2 * min(x, 1-x), 2 * min(y, 1-y)
    return [k == t for t in "RCJ"] + [a, b, min(a, b), 1.0]


def train(manifest, destination):
    rng = np.random.default_rng(41)
    seen, groups, boards = set(), {}, []
    rows = {False: [], True: []}
    for src in json.loads(manifest.read_text()):
        if (src["license"] != "CC-BY-SA-3.0" or src["reviewed"] is not True
                or not all(src[k].strip() for k in ("author", "url", "revision", "family"))
                or src["split"] not in ("train", "test")):
            raise ValueError("Missing reviewed provenance or unsupported grant")
        path = (manifest.parent / src["file"]).resolve()
        if not path.is_relative_to(manifest.parent.resolve()) or path.stat().st_size > 32_000_000:
            raise ValueError("Invalid board path or size")
        raw = path.read_bytes()
        if hashlib.sha256(raw).hexdigest() != src["sha256"]:
            raise ValueError("Content differs from reviewed source")
        pts = examples(raw)
        fingerprint = hashlib.sha256(json.dumps(pts).encode()).hexdigest()
        held = src["split"] == "test"
        if fingerprint in seen or groups.setdefault(src["family"], held) != held:
            raise ValueError("Duplicate geometry or family crosses the split")
        seen.add(fingerprint)
        boards.append(dict(src, positions=len(pts), held=held))
        for k, x, y in pts:
            rows[held].extend([features(k, x, y), features(k, *rng.random(2))])
    if not all(rows.values()):
        raise ValueError("Separate training and held-out families required")
    x, test = (np.array(rows[k], dtype=float) for k in (False, True))
    w, v = rng.normal(0, .35, (7, 10)), rng.normal(0, .35, 10)
    for _ in range(2200):
        idx = rng.integers(0, len(x), size=min(len(x), 512))
        batch = x[idx]
        hidden = np.tanh(batch @ w)
        delta = (1 - idx % 2 - 1 / (1 + np.exp(-hidden @ v))) / len(idx)
        w += .5 * (batch.T @ (delta[:, None] * v * (1 - hidden**2)) - .0003 * w)
        v += .5 * (hidden.T @ delta - .0003 * v)
    scores = np.tanh(test @ w) @ v
    model = dict(boards=boards, w=w.tolist(), v=v.tolist(), train=len(x)//2,
                 held=len(test)//2, wins=int(sum(scores[::2] > scores[1::2])),
                 license="CC-BY-SA-3.0", change="Learned normalized component positions")
    with destination.open("x") as output:
        json.dump(model, output, allow_nan=False)
    print(len(boards), "boards;", model["wins"], "of", model["held"], "held-out pairs")


if __name__ == "__main__":
    train(*map(Path, sys.argv[1:]))

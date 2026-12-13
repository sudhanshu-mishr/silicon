"""Compare a trusted local project and an optional proposed edit on fresh stimuli."""

import hashlib
import os
from concurrent.futures import ProcessPoolExecutor
import json
from collections import defaultdict

import engine
from verification import compile_spec


def _simulate(job):
    return engine.simulate(job, "tb", False)


def _batch(jobs):
    workers = min(
        len(jobs),
        os.cpu_count() or 1,
        4,
        max(1, int(os.getenv("SILICON_WORKERS", "3"))),
    )
    if workers == 1:
        yield from map(_simulate, jobs)
        return
    with ProcessPoolExecutor(max_workers=workers) as pool:
        yield from pool.map(_simulate, jobs)


def run(files, bench, spec, seeds, patch=None):
    if bench not in files:
        raise ValueError("Select a testbench")
    if (
        not isinstance(seeds, list)
        or not 1 <= len(seeds) <= 12
        or any(type(n) != int or not 0 <= n < 2**32 for n in seeds)
        or len(set(seeds)) != len(seeds)
    ):
        raise ValueError("Use 1–12 distinct unsigned 32-bit seeds.")
    if len(files) > 32:
        raise ValueError("Project exceeds 32 files")
    variants = {"current": files}
    if patch:
        name = patch["file"]
        if name == bench or name not in files:
            raise ValueError("Patch must target a design file")
        lines = files[name].split("\n")
        i = patch["line"] - 1
        if not 0 <= i < len(lines) or lines[i] != patch["before"]:
            raise ValueError("Patch no longer matches this source")
        lines[i] = patch["after"]
        variants["candidate"] = {**files, name: "\n".join(lines)}
    groups = defaultdict(list)
    values = defaultdict(set)
    results = []
    unique = set()
    cases = []
    jobs = []
    for seed in seeds:
        case = compile_spec({**spec, "seed": seed})
        if len(case["source"]) > 1000000:
            raise ValueError("Reduce cycles or port count.")
        cases.append(case)
        jobs.extend({**design, bench: case["source"]} for design in variants.values())
    simulations = _batch(jobs)
    for seed, case in zip(seeds, cases):
        signature = []
        for i, row in enumerate(case["rows"]):
            for k in spec["outputs"]:
                signature.append((i, i * 10 + 5, k, str(row[k])))
        for variant in variants:
            sim = next(simulations)
            status = sim["status"]
            complete = engine.signature(sim) == signature
            if not complete:
                status = "error"
            if variant == "current" and complete:
                unique.add(hashlib.sha256(case["source"].encode()).hexdigest())
                for row in case["rows"]:
                    for k in spec["inputs"]:
                        values[k].add(row[k])
            first = next((c for c in sim["checks"] if not c["ok"]), None)
            detail = ""
            if status == "error":
                detail = sim["log"][-800:] or "Missing or unexpected checks"
            if status != "pass":
                label = (
                    "Incomplete run"
                    if status == "error"
                    else first["name"] + " mismatch"
                )
                groups[(variant, label)].append(seed)
            results.append(
                dict(
                    seed=seed,
                    variant=variant,
                    status=status,
                    first=first,
                    checks=len(sim["checks"]),
                    detail=detail,
                )
            )
    simulations.close()
    coverage = []
    for k, width in spec["inputs"].items():
        seen = values[k]
        missing = [i for i in range(width) if len({(v >> i) & 1 for v in seen}) < 2]
        coverage.append(dict(name=k, width=width, missing=missing, distinct=len(seen)))
    return dict(
        runs=results,
        groups=[dict(variant=v, label=l, seeds=s) for (v, l), s in groups.items()],
        coverage=coverage,
        unique=len(unique),
        spec=spec,
        patch=patch,
        sourceHash=hashlib.sha256(
            json.dumps(files, sort_keys=True).encode()
        ).hexdigest(),
    )


if __name__ == "__main__":
    import argparse
    from pathlib import Path

    parser = argparse.ArgumentParser(
        description="Regression checks on trusted flat RTL directories"
    )
    parser.add_argument("directory", type=Path)
    parser.add_argument("--bench", default="tb.sv")
    parser.add_argument("--top", default="tb")
    parser.add_argument("--seeds", type=int, nargs="+", default=[1, 7, 42, 99])
    parser.add_argument(
        "--compare",
        action="store_true",
        help="Diagnose the original bench and evaluate a proposed repair without writing it",
    )
    args = parser.parse_args()
    files = {
        p.name: p.read_text()
        for p in sorted(args.directory.iterdir())
        if p.suffix in (".sv", ".v")
    }
    spec = json.loads((args.directory / "spec.json").read_text())
    patch = None
    if args.compare:
        patch = engine.diagnose(files, args.top, args.bench).get("patch")
        if not patch:
            parser.error(
                "No proposed patch. Run without --compare to test current RTL."
            )
    report = run(files, args.bench, spec, args.seeds, patch)
    print(json.dumps(report, indent=2))
    target = "candidate" if patch else "current"
    raise SystemExit(
        int(
            any(
                row["status"] != "pass"
                for row in report["runs"]
                if row["variant"] == target
            )
        )
    )

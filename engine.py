"""Local verification of trusted HDL. Never run this service on a public network."""

import re
import resource
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

from ranker import votes
from rvtrace import retire

ROOT = Path(__file__).parent
NAME = re.compile(
    r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}\.sv$|[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}\.v$"
)


def examples():
    return {
        d.name: {p.name: p.read_text() for p in sorted(d.glob("*.sv"))}
        for d in sorted((ROOT / "examples").iterdir())
        if d.is_dir() and any(d.glob("*.sv"))
    }


def limits():
    for kind, n in [
        (resource.RLIMIT_CPU, 4),
        (resource.RLIMIT_FSIZE, 8 << 20),
        (resource.RLIMIT_AS, 768 << 20),
        (resource.RLIMIT_CORE, 0),
    ]:
        resource.setrlimit(kind, (n, n))


def trace(path):
    if not path.exists():
        return {}
    signals = {}
    depth = t = events = 0
    scale = 1
    with path.open(errors="replace") as stream:
        for line in stream:
            s = line.strip()
            if s.startswith("$scope "):
                depth += 1
            elif s.startswith("$upscope"):
                depth -= 1
            elif s.startswith("$timescale"):
                m = re.search(
                    r"(\d+)\s*([munpf]?s)", s if "$end" in s else next(stream, "")
                )
                if m:
                    scale = (
                        int(m[1])
                        * dict(s=1e9, ms=1e6, us=1e3, ns=1, ps=0.001, fs=0.000001)[m[2]]
                    )
            elif s.startswith("$var ") and depth == 1 and len(signals) < 40:
                _, _, width, key, name, *_ = s.split()
                signals[key] = dict(name=name, width=int(width), values=[])
            elif s.startswith("#"):
                t = round(int(s[1:]) * scale, 6)
            elif s and s[0] in "01xz bB":
                if s[0] in "bB":
                    value, key = s[1:].split()
                else:
                    value, key = s[0], s[1:]
                if key in signals:
                    if len(value) <= 64 and value.strip("01") == "":
                        value = str(int(value, 2))
                    signals[key]["values"].append([t, value])
                    events += 1
                    if events >= 20000:
                        break
    return dict(
        end=t,
        signals=list(signals.values()),
        limited=events >= 20000 or len(signals) >= 40,
    )


def simulate(files, top="tb", waves=True):
    if (
        not isinstance(files, dict)
        or not 1 <= len(files) <= 32
        or not all(NAME.fullmatch(k) and isinstance(v, str) for k, v in files.items())
        or not re.fullmatch(r"[a-zA-Z_]\w*", top)
    ):
        raise ValueError("Use flat .v or .sv filenames and a valid top module.")
    with tempfile.TemporaryDirectory() as temp:
        d = Path(temp)
        for k, v in files.items():
            (d / k).write_text(v)
        log = ""
        for args in [
            ["iverilog", "-g2012", "-Wall", "-s", top, "-o", "sim", *files],
            ["vvp", "sim"],
        ]:
            if not shutil.which(args[0]):
                raise ValueError("Install iverilog and vvp first.")
            with (d / "output").open("wb") as out:
                try:
                    proc = subprocess.run(
                        args,
                        cwd=d,
                        stdout=out,
                        stderr=subprocess.STDOUT,
                        timeout=6,
                        preexec_fn=limits,
                        env={"PATH": "/usr/local/bin:/usr/bin:/bin", "TMPDIR": temp}
                        if shutil.which(args[0]).startswith("/usr/bin/")
                        else None,
                    )
                except subprocess.TimeoutExpired:
                    return dict(
                        status="error",
                        log="Simulation or compilation timed out.",
                        checks=[],
                    )
            if (d / "output").stat().st_size > 500000:
                return dict(
                    status="error",
                    log="Log exceeded 500 KB. Reduce the number of checks.",
                    checks=[],
                )
            log += (d / "output").read_text(errors="replace")
            if proc.returncode or re.search(r"^(ERROR|FATAL):", log, re.M):
                return dict(
                    status="error",
                    log=log or "Tool stopped at resource limit",
                    checks=[],
                )
        checks = []
        for line in log.splitlines():
            if not line.startswith("CHECK "):
                continue
            parts = line.split()
            if len(parts) != 6 or not parts[1].isdigit() or not parts[2].isdigit():
                return dict(status="error", log="Invalid CHECK row: " + line, checks=[])
            _, cycle, t, name, expected, actual = parts
            ok = expected == actual and bool(re.fullmatch(r"-?\d+", actual))
            checks.append(
                dict(
                    cycle=int(cycle),
                    time=int(t),
                    name=name,
                    expected=expected,
                    actual=actual,
                    ok=ok,
                )
            )
        status = (
            "unchecked"
            if not checks
            else "pass"
            if all(c["ok"] for c in checks)
            else "fail"
        )
        return dict(
            status=status,
            log=log,
            checks=checks,
            retired=retire(log),
            wave=trace(d / "trace.vcd") if waves else {},
        )


def mutations(line):
    code = line.split("//")[0]
    if re.search(r"\b(module|input|output|logic|reg|parameter|always_ff)\b", code):
        return
    for m in re.finditer(r"\bif\s*\(\s*(!?)(?=\w+\s*\))", code):
        yield (
            line[: m.start(1)] + ("" if m[1] else "!") + line[m.end(1) :],
            "Reverse the condition polarity",
        )
    code = re.sub(
        r"\[[^\]]+\]|\b\d+'[bhdoBHDO][a-fA-F0-9_]+", lambda m: " " * len(m[0]), code
    )
    for m in re.finditer(r"(?<![\w\x27])([1-9]\d{0,3})(?![\w\x27])", code):
        for delta in (1, -1):
            yield (
                line[: m.start()] + str(int(m[0]) + delta) + line[m.end() :],
                "Adjust a boundary by one",
            )
    options = {
        "+": "-",
        "-": "+",
        "|": "^&",
        "&": "^|",
        "^": "&|",
        "==": ["!="],
        "!=": ["=="],
        "&&": ["||"],
        "||": ["&&"],
        "<": ["<=", ">"],
        ">": [">=", "<"],
    }
    for m in re.finditer(r"==|!=|&&|\|\||(?<![<>])[-+|&^<>](?![=<>])", code):
        for op in options[m[0]]:
            yield line[: m.start()] + op + line[m.end() :], f"Change {m[0]} to {op}"


def signature(result):
    return [(c["cycle"], c["time"], c["name"], c["expected"]) for c in result["checks"]]


def diagnose(files, top, bench):
    if bench not in files:
        raise ValueError("Select a testbench.")
    result = simulate(files, top)
    result["attempts"] = 0
    if result["status"] != "fail":
        return result
    priorities = votes(result["checks"])
    import analysis_rtl

    design = {k: v for k, v in files.items() if k != bench}
    signal = next(c["name"] for c in result["checks"] if not c["ok"])
    try:
        ranked = analysis_rtl.upstream(design, signal)
    except (ValueError, RuntimeError, AttributeError, TypeError):
        ranked = {}
    result["rankedLines"] = len(ranked)
    started = time.monotonic()
    sources = {n: s.split("\n") for n, s in design.items()}
    order = dict.fromkeys(
        [
            *ranked,
            *((n, i + 1) for n, lines in sources.items() for i in range(len(lines))),
        ]
    )
    for name, number in order:
        lines = sources[name]
        i = number - 1
        if i < 0 or i >= len(lines):
            continue
        line = lines[i]
        for replacement, reason in sorted(
            mutations(line), key=lambda edit: -priorities.get(edit[1], 0)
        ):
            if result["attempts"] >= 64 or time.monotonic() - started > 12:
                return result
            result["attempts"] += 1
            edited = "\n".join(lines[:i] + [replacement] + lines[i + 1 :])
            trial = simulate({**files, name: edited}, top, False)
            if trial["status"] == "pass" and signature(trial) == signature(result):
                result["patch"] = dict(
                    path=ranked.get((name, number), []),
                    file=name,
                    line=i + 1,
                    before=line,
                    after=replacement,
                    reason=reason,
                )
                return result
    return result

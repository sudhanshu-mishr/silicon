"""Serve the pinned YoWASP runtime with deterministic compression."""
import gzip
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parent
GEN = ROOT / "node_modules/@yowasp/yosys/gen"


def names():
    return ["NOTICE.txt", "bundle.js", "yosys-resources.tar.bin",
            *(p.name + ".bin" for p in sorted(GEN.glob("*.wasm")))]


@lru_cache(maxsize=10)
def asset(name):
    if name not in names():
        raise FileNotFoundError(name)
    if name == "NOTICE.txt":
        return (ROOT / "web/yosys-notice.txt").read_bytes()
    if name.endswith(".bin"):
        return gzip.compress((GEN / name[:-4]).read_bytes(), 6, mtime=0)
    return (GEN / name).read_bytes()


def package(dest):
    if not (GEN / "yosys.core.wasm").exists():
        raise SystemExit("Run npm ci to install YoWASP Yosys.")
    dest.mkdir(parents=True, exist_ok=True)
    for name in names():
        (dest / name).write_bytes(asset(name))

"""Package per-device chip databases so each build loads only its target."""
from functools import lru_cache
import gzip
import io
from pathlib import Path
import shutil
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parent
GEN = ROOT / "node_modules/@yowasp/nextpnr-ice40/gen"


def names():
    return ["bundle.js", "NOTICE.txt", "5k.0.bin", "5k.1.bin","8k.0.bin","8k.1.bin",
            *(p.name+".bin" for p in GEN.glob("*.wasm")
              if p.is_file())]


@lru_cache(maxsize=14)
def asset(name):
    if name not in names():
        raise FileNotFoundError(name)
    if name == "NOTICE.txt":
        return (ROOT / "web/pnr-notice.txt").read_bytes()
    if name == "bundle.js":
        return (GEN / name).read_bytes()
    if name.endswith(".wasm.bin"):
        return gzip.compress((GEN / name[:-4]).read_bytes(), 6, mtime=0)
    db, part, _ = name.split(".")
    payload = database(db)
    cut = len(payload)//2
    return payload[:cut] if part=="0" else payload[cut:]


@lru_cache(maxsize=2)
def database(db):
    data = io.BytesIO()
    with tempfile.TemporaryFile() as raw:
        for part in sorted(GEN.glob("nextpnr-ice40-resources.*.tar")):
            with part.open("rb") as f:
                shutil.copyfileobj(f, raw)
        raw.seek(0)
        with tarfile.open(fileobj=raw) as src, gzip.GzipFile(fileobj=data, mode="wb", mtime=0, compresslevel=5) as gz:
            item = src.getmember("ice40/chipdb-" + db + ".bin")
            # YoWASP expects "ice40" without the slash added by tarfile.
            raw.seek(0)
            gz.write(raw.read(512))
            raw.seek(item.offset)
            left = 512 + ((item.size + 511) // 512) * 512
            while left:
                chunk = raw.read(min(left, 1024**2))
                if not chunk:
                    raise ValueError("Truncated database")
                gz.write(chunk)
                left -= len(chunk)
            gz.write(bytes(1024))
    return data.getvalue()


def package(dest):
    dest.mkdir(parents=True, exist_ok=True)
    for name in names():
        (dest / name).write_bytes(asset(name))

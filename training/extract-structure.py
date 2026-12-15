"""Extract standalone flattened designs from local, pinned source checkouts."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

root = Path(sys.argv[1]).resolve()
dest = Path(sys.argv[2]).resolve()
dest.mkdir(exist_ok=True)
for repo in sorted(root.iterdir()):
    if not (repo / ".git").exists():
        continue
    def git(*args):
        return subprocess.check_output(["git", "-C", repo, *args], text=True).strip()
    sha = git("rev-parse", "HEAD")
    url = git("remote", "get-url", "origin").split("github.com/")[-1].removesuffix(".git")
    folder = repo / {"yosys":"tests", "hdmi":"src"}.get(repo.name, "rtl")
    for i, path in enumerate(sorted(folder.rglob("*"))):
        if path.suffix not in (".v",".sv") or path.stat().st_size > 150000:
            continue
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp,"design.sv").write_bytes(path.read_bytes())
            try:
                subprocess.run(["yosys","-q","-p","read_verilog -sv design.sv; hierarchy -check -auto-top; proc; flatten; opt_clean; write_json out.json"],cwd=tmp,timeout=4,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
                out = Path(tmp,"out.json")
                if out.stat().st_size > 6_000_000:
                    continue
                mods = json.loads(out.read_text())["modules"]
                tops = [m for m in mods.values() if int(m["attributes"].get("top","0"),2)]
                if len(tops)==1 and 3<=len(tops[0]["cells"])<=1000:
                    (dest/f"{repo.name}-{i}.json").write_text(json.dumps([url,sha,str(path.relative_to(repo)),tops[0]]))
            except (subprocess.SubprocessError, OSError, ValueError):
                continue

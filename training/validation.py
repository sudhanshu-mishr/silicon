"""Package exact source pairs from local Git clones with retained licenses."""
import json
from pathlib import Path
import subprocess
import sys

serv, uart = sys.argv[1:]
cases = []


def git(*args):
    return subprocess.check_output(["git", "-C", repo, *args]).decode()


for key, repo, rev, top, title in [
    ("imm", serv, "b10a87149963090e365e349d8ffa7a7af3fa2d56", "serv_immdec", "Immediate sign after CSR"),
    ("rf", serv, "0c601f0872e24b263b1a84df3b8d39ac0134d6c7", "serv_rf_if", "Register write gating"),
    ("tx", uart, "db0017a22c57731d69a4a2844bc1e4f3f36abd10", "uart_tx", "Transmit bit order"),
    ("rx", uart, "db0017a22c57731d69a4a2844bc1e4f3f36abd10", "uart_rx", "Receive bit order"),
]:
    parent = git("rev-parse", rev + "^").strip()
    file = top + ".v"
    path = "rtl/" + file
    before, after = [git("show", sha + ":" + path) for sha in (parent, rev)]
    import difflib
    sites = [i+1 for op, a, b, _, _ in difflib.SequenceMatcher(None, before.splitlines(), after.splitlines(), autojunk=False).get_opcodes() if op in ("delete", "replace") for i in range(a,b) if before.splitlines()[i].strip()]
    shared = {}
    if key == "rf":
        shared["serv_params.vh"] = git("show", rev + ":rtl/serv_params.vh")
        assert shared["serv_params.vh"] == git("show", parent + ":rtl/serv_params.vh")
    cases.append(dict(key=key, title=title, top=top, file=file, parent=parent, commit=rev,
                      repo="olofk/serv" if repo == serv else "alexforencich/verilog-uart",
                      license=git("show", rev + ":LICENSE") if repo == serv else before.split("*/")[0][2:],
                      before=before, after=after, sites=sites, shared=shared))
Path(__file__).resolve().parents[1].joinpath("web/validation.json").write_text(json.dumps(cases, indent=2)+"\n")

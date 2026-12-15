"""Extract minimal token changes from fix-labelled RTL commits, with provenance."""

import difflib, json, re, subprocess, sys
from pathlib import Path


def git(path, *args):
    return subprocess.check_output(
        ["git", "-C", path, *args], text=True, errors="replace"
    )


token = re.compile(r"\d+'[sS]?[bBdDhHoO][\w?]+|\w+|==|!=|<=|>=|&&|\|\||>>|<<|[^\s]")


def norm(t):
    if re.fullmatch(r"[a-zA-Z_]\w*", t) and t not in (
        "if",
        "else",
        "assign",
        "case",
        "wire",
    ):
        return "id"
    return t if not t.isnumeric() else "num"


records = []
sources = []
for repo, path in zip(
    [
        "alexforencich/verilog-axis",
        "alexforencich/verilog-ethernet",
        "alexforencich/verilog-pcie",
        "YosysHQ/picorv32",
        "openhwgroup/cv32e40p",
        "lowRISC/ibex",
    ],
    sys.argv[1:],
    strict=True,
):
    head = git(path, "rev-parse", "HEAD").strip()
    units = ["picorv32.v"] if repo.endswith("picorv32") else ["rtl/*.v", "rtl/*.sv"]
    sources.append(dict(repo=repo, head=head))
    for sha in git(
        path,
        "log",
        "--no-merges",
        "-i",
        "--grep=fix\\|correct\\|bug",
        "--format=%H",
        head,
        "--",
        *units
    ).splitlines():
        subject = git(path, "show", "-s", "--format=%s", sha).lower()
        if subject.startswith("revert") or not re.search(
            r"\b(fix(?:es|ed)?|bug|correction)\b", subject
        ):
            continue
        patch = git(path, "show", "--format=", "--no-renames", "-U0", sha, "--", *units)
        for section in patch.split("diff --git ")[1:]:
            file = section.split()[0][2:]
            for h in re.split(r"^@@ .*?@@.*?\n", section, flags=re.M)[1:]:
                old = [x[1:] for x in h.splitlines() if x.startswith("-")]
                new = [x[1:] for x in h.splitlines() if x.startswith("+")]
                if len(old) != len(new) or len(old) > 30:
                    continue
                for a, b in zip(old, new):
                    if len(a + b) > 1000 or any(s in a + b for s in ("/*", "*/", '"')):
                        continue
                    x, y = [token.findall(t.split("//")[0]) for t in (a, b)]
                    for op, i, j, k, l in difflib.SequenceMatcher(
                        None, x, y, autojunk=False
                    ).get_opcodes():
                        if op == "equal" or max(j - i, l - k) > 2:
                            continue
                        before, after = "".join(x[i:j]), "".join(y[k:l])
                        allowed = set("+*-&|^<>!~") | {
                            "==",
                            "!=",
                            "<=",
                            ">=",
                            "&&",
                            "||",
                            "<<",
                            ">>",
                            "+1",
                            "-1",
                            "1'b0",
                            "1'b1",
                        }
                        if before == after or not (
                            {before, after} <= allowed
                            or (not before and after in ("!", "~"))
                            or (not after and before in ("!", "~"))
                        ):
                            continue
                        records.append(
                            [
                                repo,
                                sha,
                                file,
                                before,
                                after,
                                list(map(norm, x[max(i - 3, 0) : i])),
                                list(map(norm, x[j : j + 3])),
                            ]
                        )
data = {"sources": sources, "rows": records}
Path("web/history.json").write_text(json.dumps(data, separators=(",", ":")) + "\n")
print(
    len(records),
    len(set(r[1] for r in records)),
    len(set((r[0], r[2]) for r in records)),
)

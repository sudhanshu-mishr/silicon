"""Generate only from pinned Apache-2.0 TT HDL, with native Icarus on PATH."""
import concurrent.futures
import json
from pathlib import Path
import random
import re
import subprocess
import sys
import tempfile
import yaml

N = 384
OPS = ["~({})", "(({}) ^ 1'b1)", "(({}) << 1)", "(({}) & 1'b0)"]
TB = Path(__file__).with_name("probe.sv").read_text()
def sources(folder, meta):
    def git(*a):
        return subprocess.check_output(["git", "-C", folder, *a], stderr=subprocess.DEVNULL,timeout=6).decode()
    def get(file):
        return git("show",meta["commit"]+":"+file)
    license_text = get("LICENSE")
    assert license_text.strip().startswith("Apache License") and "Version 2.0" in license_text
    info = yaml.safe_load(get("info.yaml"))["project"]
    names = info["source_files"]
    assert 0 < len(names) <= 15 and re.fullmatch("tt_um_\\w+",meta["macro"])
    files={}
    for name in names:
        assert re.fullmatch(r"[\w.-]+\.(sv|v|vh|svh)",name) and name!="probe.sv"
        s=get("src/"+name)
        assert not re.search(r"`include|`pragma|\\\r?\n|\\[xX]|\$(?!(?:clog2|bits|signed|unsigned|size|rtoi|itor|ceil|floor|pow|log2)\b)|\b(?:DPI|import|export)\b",s)
        assert not re.search("GPL|all rights reserved|not for redistribution",s,re.I)
        files[name]=s
    assert sum(map(len,files.values()))<60000
    notices={k:get(k) for k in git("ls-tree","--name-only",meta["commit"]).splitlines() if k.lower().startswith("notice")}
    return files,license_text,notices


def sites(files,top):
    # Work on single-line assignment RHSs. Retain byte-exact originals for replay.
    choices=[]
    pattern=r"(?:^|\s)(?:assign\s+)?(\w+(?:\[[^\]]+\])?)\s*(?:<=|=(?!=))\s*([^;]+);"
    for name,src in files.items():
        clean=re.sub(r"/\*.*?\*/|//[^\n]*",lambda m:re.sub("[^\n]"," ",m[0]),src,flags=re.S)
        module=None
        for i,line in enumerate(clean.split("\n")):
            start=re.search(r"\bmodule\s+(\w+)",line)
            if start:module=start[1]
            if "endmodule" in line:module=None
            if not module or re.search(r"\b(?:parameter|localparam|integer|for|genvar|function)\b|`",line):continue
            for match in re.finditer(pattern,line):
                lhs,rhs=match.groups()
                if not re.search(r"[a-zA-Z_]",re.sub(r"\d+'[sS]?[hHbBdDoO][\w_]+","",rhs)) or lhs in ("if","else","assign") or rhs.count("(")!=rhs.count(")") or len(rhs)>140:continue
                choices.append(dict(file=name,line=i+1,column=match.start(2),module=module,lhs=lhs,rhs=rhs))
    random.Random(34).shuffle(choices)
    choices.sort(key=lambda m:(m["module"]==top,not re.search("uo_out|uio_out",m["lhs"]),m["rhs"].strip() in ["0","1'b0","8'b0"]))
    return choices


def mutate(files,edit):
    k=edit["file"]
    lines=files[k].split("\n")
    i=edit["line"]-1
    s=lines[i]
    j=edit["column"]
    assert s[j:j+len(edit["rhs"])]==edit["rhs"]
    lines[i]=s[:j]+edit["replacement"]+s[j+len(edit["rhs"]):]
    return {**files,k:"\n".join(lines)}


def simulate(folder, files, top, expected=None):
    def call(args):
        out=subprocess.run(["bash","-c",'ulimit -v 400000; ulimit -f 8000; exec "$@"',"_",*args],cwd=folder,timeout=3,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,check=True)
        return out.stdout.decode()
    for k,s in files.items():(folder/k).write_text(s)
    (folder/"probe.sv").write_text(TB.replace("TOP",top))
    flags=[]
    if expected:
        flags=["-DREPLAY"]
        (folder/"expected.hex").write_text("\n".join(expected)+"\n")
    call(["iverilog","-g2012","-s","silicon_probe","-o","out",*flags,*[k for k in files if k.endswith(".v") or k.endswith(".sv")],"probe.sv"])
    # Icarus elaboration identifies the actual instance hierarchy, including generates.
    paths={}
    for line in (folder/"out").read_text(errors="replace").splitlines():
        m=re.match(r'(\S+) \.scope (?:module|generate),? "([^"]+)" "([^"]+)" (.*)',line)
        if m:
            idx,inst,mod,tail=m.groups()
            parent=re.search(r', (S_\w+);',tail)
            path=paths.get(parent[1],[]) if parent else []
            paths[idx]=path+[[inst,mod]]
    log=call(["vvp","out"])
    pairs=re.findall(r"^OBS (\d+) ([0-9a-f]{6})$",log,re.M)
    assert len(pairs)==N and all(int(n)==i for i,(n,v) in enumerate(pairs)) and "COMPLETE 384" in log
    return [v for n,v in pairs],list(paths.values())


def build(folder):
    meta=json.loads((folder/"ready").read_text())
    top=meta["macro"]
    files,license_text,notices=sources(folder,meta)
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp)
        ref,paths=simulate(tmp,files,top)
        assert simulate(tmp,files,top,ref)[0]==ref
        mutants=[]
        seen=set()
        for j,item in enumerate(sites(files,top)[:14]):
            if len(mutants)>=12:break
            hier=[p for p in paths if p[-1][1]==item["module"]]
            if not hier:continue
            for kind in [(j+t)%4 for t in range(4)]:
                if len(mutants)>=12:break
                if sum(m["kind"]==kind for m in mutants)>=4:continue
                edit={**item,"kind":kind,"replacement":OPS[kind].format(item["rhs"])}
                try:
                    alt=mutate(files,edit)
                    out,_=simulate(tmp,alt,top)
                    mismatch=sum(x!=y for x,y in zip(ref,out))
                    if mismatch<2 or tuple(out) in seen:continue
                    assert simulate(tmp,alt,top,out)[0]==out
                    seen.add(tuple(out))
                    mutants.append({**edit,"path":hier[0],"instances":len(hier),"trace":"".join(out),"count":mismatch})
                except subprocess.TimeoutExpired:break
                except (ValueError,AssertionError,subprocess.CalledProcessError):continue
        assert mutants
        return dict(**meta,files=files,license=license_text,notices=notices,reference="".join(ref),mutants=mutants)


def one(folder):
    dest=outdir/(folder.name+".json")
    if dest.exists():return
    try:
        result=build(folder)
        dest.write_text(json.dumps(result))
        print(folder.name,len(result["mutants"]),sum(m["count"] for m in result["mutants"]),flush=True)
    except Exception as e:
        print("skip",folder.name,type(e).__name__,str(e)[:120],flush=True)


if __name__=="__main__":
    outdir=Path(sys.argv[2])
    outdir.mkdir(exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        list(pool.map(one,[p.parent for p in Path(sys.argv[1]).glob("*/ready")]))

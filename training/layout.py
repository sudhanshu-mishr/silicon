"""Train a placement prior from real EAGLE origins and deterministic negative positions."""
from pathlib import Path
import json, sys, subprocess, re
import xml.etree.ElementTree as ET
import numpy as np

root = Path(__file__).resolve().parents[1]
sources = json.loads((root / "training/layout-sources.json").read_text())
base = Path(sys.argv[1])
rng = np.random.default_rng(40)
train, test, boards = [], [], []
notices = ["Silicon AI placement weights. Aggregate geometry learned from Adafruit board designs. Modified work under CC BY-SA 3.0. No source boards included."]
for slug, rev in sources.items():
    url = "https://github.com/adafruit/Adafruit-" + slug + "-PCB"
    repo = base / slug
    if not repo.exists():
        subprocess.run(["git","clone",url+".git",str(repo)],check=True)
    def git(*args):
        return subprocess.check_output(["git","-C",str(repo),*args])
    def read(name):
        return git("show",rev+":"+name)
    license_text = read("license.txt").decode()
    assert "Attribution-ShareAlike 3.0" in license_text
    notices.extend([url+"/tree/"+rev, read("README.md").decode()])
    for name in git("ls-tree","--name-only",rev).decode().splitlines():
        if not name.endswith(".brd"):
            continue
        b = ET.fromstring(read(name)).find("drawing/board")
        edges = [w for w in b.findall("plain/wire") if w.get("layer")=="20"]
        def norm(axis, value):
            pts=[float(w.get(axis+k)) for w in edges for k in ("1","2")]
            return (float(value)-min(pts))/(max(pts)-min(pts))
        held = slug=="Metro-M0-Express"
        rows = test if held else train
        count=0
        for e in b.findall("elements/element"):
            kind="J" if re.search(r"^1X|^USB|^JST|^QWIIC",e.get("package")) else e.get("name")[0]
            if kind not in "RCJ" or kind!="J" and not re.match(r"^[RC]\d+",e.get("name")):
                continue
            x,y=(norm(k,e.get(k)) for k in ("x","y"))
            if not(0<=x<=1 and 0<=y<=1):
                continue
            count+=1
            def features(a,b):
                return [float(kind==k) for k in "RCJ"]+[min(a,1-a)*2,min(b,1-b)*2,min(a,b,1-a,1-b)*2,1]
            rows.append((features(x,y),1))
            rows.append((features(*rng.random(2)),0))
        boards.append(dict(name=name,repo=slug,revision=rev,held=held,positions=count))
X=np.array([x for x,y in train])
Y=np.array([y for x,y in train])
W=rng.normal(0,.35,(7,10))
v=rng.normal(0,.35,10)
for i in range(2200):
    h=np.tanh(X@W)
    p=1/(1+np.exp(-h@v))
    delta=(Y-p)/len(Y)
    W+=.5*(X.T@((delta[:,None]*v)*(1-h*h))-.0003*W)
    v+=.5*(h.T@delta-.0003*v)
scores=[np.tanh(x@W)@v for x,y in test]
model=dict(boards=boards,w=W.tolist(),v=v.tolist(),train=len(train)//2,held=len(test)//2,
           wins=sum(int(a>b) for a,b in zip(scores[::2],scores[1::2])))
out=root/"web"
(out/"placement.js").write_text("const PlacementWeights="+json.dumps(model)+";\nif(typeof module!=='undefined')module.exports=PlacementWeights;\n")
credits = "\n\n".join(notices+[license_text]).replace("\r","").replace("\t","  ")
(out/"placement-notices.txt").write_text("\n".join(line.rstrip() for line in credits.splitlines()).rstrip()+"\n")
print(model["train"],model["wins"],model["held"],[r["positions"] for r in boards])

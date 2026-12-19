"""Train the local peripheral-language model using pinned SDK documentation."""
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sources = [
    ("raspberrypi/pico-sdk", "079c6f39023649b154152db30f1d781e884879bc", "LICENSE.TXT"),
    ("espressif/esp-idf", "d56cde364e78001559e8c413416f38018627432e", "LICENSE")
]
topics = ["i2c", "uart", "spi", "gpio"]
model = dict(sources=[], counts={}, next={}, documents=0)
terms = Counter()
following = defaultdict(Counter)
for repo, rev, license_file in sources:
    name = repo.split("/")[1]
    def read(file):
        return subprocess.check_output(["git", "-C", str(Path(sys.argv[1])/name), "show", rev+":"+file]).decode()
    origin = "https://github.com/" + repo + "/blob/" + rev + "/"
    (ROOT / "web" / ("reference42-"+name+".txt")).write_text(
        f"Derived counts and continuations from {origin}. Original material modified for on-device classification.\n"+read(license_file))
    for topic in topics:
        if name == "pico-sdk":
            path = f"src/rp2_common/hardware_{topic}/include/hardware/{topic}.h"
            source = read(path)
            if "SPDX-License-Identifier: BSD-3-Clause" not in source:
                raise ValueError(path)
            text = "\n".join(re.findall(r"/\*(.*?)\*/", source, re.S))
        else:
            path = "docs/en/api-reference/peripherals/"+("spi_master" if topic=="spi" else topic)+".rst"
            text = read(path)
        model["sources"].append(origin+path)
        counts = model["counts"].setdefault(topic, Counter())
        for line in text.splitlines():
            words = re.findall(r"[a-z][a-z0-9]{1,23}", line.lower())
            if len(words)<3:
                continue
            model["documents"] += 1
            terms.update(words)
            counts.update(words)
            for a,b in zip(words,words[1:]):
                following[a][b]+=1
for k,v in model["counts"].items():
    model["counts"][k] = {w:n for w,n in v.items() if terms[w]>=3}
model["next"] = {w:c.most_common(3) for w,c in following.items() if terms[w]>=8}
print(model["documents"],len(terms),sum(terms.values()))
(ROOT/"web/language42.js").write_text("const Language42="+json.dumps(model,separators=(',',':'))+";\nif(typeof module!=='undefined')module.exports=Language42;\n")

"""Rebuild offline reference packs from pinned, local repositories with KiCad 10."""
from pathlib import Path
import base64
import gzip
import json
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

import pcbnew

ROOT = Path(__file__).resolve().parents[1]
SOURCES = {
    "rp": ("tommy-gilligan/RP2040-minimal-design", "7a3e5234447a9e01624c6a8de12d510f9e0161a7",
           "RP2040_minimal", "LICENSE.txt"),
    "esp": ("sergiomd4/wemos-c3mini-clone", "3aa66e0b4eefc892f6133e6fcac6fc3487a1c703",
            "Hardware/C3_mini", "LICENSE")
}


def repair_rp(board):
    # USB mounting pads need more edge room. Extend the top edge by 0.2 mm.
    for x in [77, 123]:
        board = board.replace(f" {x} 70)", f" {x} 69.8)")
    board = board.replace("70.87868)", "70.67868)")
    board = board.replace("(priority 1)", "(priority 3)")
    board = board.replace("00005f0deb0e) (hatch edge 0.508)",
                          "00005f0deb0e) (hatch edge 0.508) (priority 1)")
    for ref in ["C5", "C17"]:
        board = re.sub(r'(\(fp_text reference "'+ref+r'" .*?)"F.SilkS"', r'\1"F.Fab"', board)
    for name in ["USB_Micro-B", "RP2040-QFN-56"]:
        i = board.index('(footprint "RP2040_minimal:' + name)
        board = board[:i] + board[i:].replace("(attr smd)", "(attr through_hole)", 1)
    return board


def pack(key, directory, dest):
    repo, commit, base, license_file = SOURCES[key]
    src = directory / repo.split("/")[1]
    def read(file):
        return subprocess.check_output(["git", "-C", str(src), "show", commit + ":" + file]).decode()
    name = Path(base).name
    for ext in ("pcb", "sch", "pro"):
        body = read(base + ".kicad_" + ext)
        if key == "rp" and ext == "pcb":
            body = repair_rp(body)
        if ext == "pcb":
            if key == "esp":
                body = body.replace('(fp_text value "P_01x08-0.9"', '(fp_text value "Conn_01x08_Male"')
            direct = {"C6"} if key == "rp" else {"PS1","C15","Y1","C13"}
            groups = body.split("  (footprint ")
            for i, group in enumerate(groups):
                match = re.search(r'fp_text reference "([^"]+)"', group)
                if match and match[1] in direct:
                    group = re.sub(r'(\(net [0-9]+ "GND"\))', r'\1 (zone_connect 2)', group)
                if match and key=="esp" and match[1]=="J1":
                    group = group.replace("(attr smd)", "(attr through_hole)")
                groups[i] = group
            body = "  (footprint ".join(groups)
        (dest / (name + ".kicad_" + ext)).write_text(body)
    url = "https://github.com/" + repo + "/tree/" + commit
    (dest / "LICENSE.txt").write_text(url + "\n\n" + read(license_file))
    # Extract the embedded footprint snapshots so desktop users can inspect them.
    board = pcbnew.LoadBoard(str(dest / (name + ".kicad_pcb")))
    table = set()
    for fp in board.GetFootprints():
        lib = str(fp.GetFPID().GetLibNickname())
        if not lib or not re.fullmatch(r"[\w.-]+", lib):
            continue
        folder = dest / (lib + ".pretty")
        folder.mkdir(exist_ok=True)
        pcbnew.PCB_IO_MGR.FindPlugin(pcbnew.PCB_IO_MGR.KICAD_SEXP).FootprintSave(str(folder), fp)
        table.add(f'(lib (name "{lib}")(type "KiCad")(uri "${{KIPRJMOD}}/{lib}.pretty")(options "")(descr ""))')
    (dest / "fp-lib-table").write_text("(fp_lib_table\n" + "\n".join(sorted(table)) + ")")
    def cli(*args):
        subprocess.run(["kicad-cli", *args], cwd=dest, check=True)
    sch, pcb = name+".kicad_sch", name+".kicad_pcb"
    cli("sch", "erc", "--severity-error", "-o", "baseline.erc", sch)
    cli("pcb", "drc", "--refill-zones", "--schematic-parity", "--severity-error", "-o", "baseline.drc", pcb)
    cli("sch", "export", "netlist", "--format", "kicadxml", "-o", "graph.xml", sch)
    xml = ET.parse(dest / "graph.xml")
    graph = {n.get("name"): sorted(set(t.get("ref")+"."+t.get("pin") for t in n))
             for n in xml.findall(".//nets/net")}
    files = {p.relative_to(dest).as_posix(): p.read_text() for p in sorted(dest.rglob("*"))
             if p.is_file() and p.suffix in {".kicad_sch", ".kicad_pcb", ".kicad_pro", ".kicad_mod", ".erc", ".drc", ".txt", ""}}
    return dict(name=name, files=files, graph=graph, url=url)


if __name__ == "__main__":
    data = {}
    for key in SOURCES:
        with tempfile.TemporaryDirectory() as tmp:
            pack_data = pack(key, Path(sys.argv[1]), Path(tmp))
            print(key, len(pack_data["files"]), re.findall(r"^\[(.*?)\]", pack_data["files"]["baseline.drc"], re.M)[:12])
            data[key] = base64.b64encode(gzip.compress(json.dumps(pack_data).encode(), mtime=0)).decode()
    (ROOT / "web/packs42.js").write_text("const Packs42="+json.dumps(data)+";\nif(typeof module!=='undefined')module.exports=Packs42;\n")

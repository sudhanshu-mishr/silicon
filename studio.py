"""Produce reproducible snapshots for the no-install demo."""

import json
import shutil
import sys
from pathlib import Path

import engine
import hardware
import avr_bundle
import yosys_bundle
import pnr_bundle

# Reviewed reference edits, independent of the search engine.
REFERENCES = {
    "alu": ("a | b", "a ^ b"),
    "pipeline": ("else if (stall)", "else if (!stall)"),
    "counter": ("if (!enable)", "if (enable)"),
    "controller": ("if (!grant)", "if (grant)"),
    "fifo": ("level < 3", "level < 4"),
    "rv32": ("10'h100: value = a + b;", "10'h100: value = a - b;"),
}


def reference(k, sources):
    a, b = REFERENCES[k]
    name = k + ".sv"
    if sources[name].count(a) != 1:
        raise ValueError("Reference drift: " + k)
    return {**sources, name: sources[name].replace(a, b)}


def snapshot(k):
    raw = engine.examples()[k]
    top = "core" if k == "pipeline" else k
    golden = reference(k, raw)
    data = []
    for files in [raw, golden]:
        design = {n: s for n, s in files.items() if n != "tb.sv"}
        r = engine.diagnose(files, "tb", "tb.sv")
        if r["status"] != ("pass" if data else "fail"):
            raise ValueError(r["log"])
        if not data:
            p = r["patch"]
            if files[p["file"]].replace(p["before"], p["after"]) != golden[p["file"]]:
                raise ValueError("Unexpected repair")
        proof = hardware.prove(
            design,
            {n: s for n, s in golden.items() if n != "tb.sv"},
            top,
            3 if k == "rv32" else 6,
        )
        data.append(
            dict(
                files=files, sim=r, synthesis=hardware.synth(design, top), formal=proof
            )
        )
    return data


if __name__ == "__main__":
    dest = Path(sys.argv[1])
    dest.mkdir(parents=True, exist_ok=True)
    if (engine.ROOT / "node_modules/avr8js").exists():
        (dest / "avr.js").write_text(avr_bundle.bundle())
    elif "--recorded" in sys.argv:
        sys.exit("Run npm ci to install AVR8js.")
    yosys_bundle.package(dest / "yosys")
    shutil.copy(engine.ROOT / "node_modules/fflate/umd/index.js",dest / "fflate.js")
    shutil.copy(engine.ROOT / "node_modules/fflate/LICENSE",dest / "fflate-license.txt")
    pnr_bundle.package(dest / "pnr")
    ng = engine.ROOT / "node_modules/@o.z/ngspice-wasm"
    for src, target in [("ngspice.js","ngspice.js"),("COPYING","ngspice-COPYING.txt"),("LICENSE","ngspice-LICENSE.txt")]:
        shutil.copy(ng / src, dest / target)
    pdf = engine.ROOT / 'node_modules/pdfjs-dist'
    for name in ('pdf.min.mjs','pdf.worker.min.mjs'):
        shutil.copy(pdf / 'legacy/build' / name, dest / name)
    shutil.copy(pdf / 'LICENSE', dest / 'pdfjs-LICENSE.txt')
    for asset in ['language42.js','benchmark42.js','packs42.js','reference42.js','reference-ui42.js','reference42-esp-idf.txt','reference42-pico-sdk.txt','carrier41.js','agent41.js','bus41.js','placement.js','pcb-route.js','engineer40.js','fab40.js','pcb-studio.js','pcb-worker.js','placement-notices.txt','pcb-intent.js','pcb-weights.js','pcb-ai.js','pcb-designer.js','repair-graph.js','repair-graph.json','structural.js','repair-suite.js','review-ui.js','minimal.css','validation.js','validation.json','validation-ui.js','validation.css','validation-worker.js','pipeline.js','crossing.js','temporal.js','wave-rank.js','wave-model.json','diagnosis.js', 'diagnosis-ui.js', 'diagnosis-worker.js', 'diagnosis.css', 'diagnosis-model.json', 'operator-cases.json', 'repair-loop.js', 'failure.js', 'failure-ui.js', 'failure-worker.js', 'failure-model.js', 'failure.css', 'failure-data.json', 'synthetic-proof.json', 'failure-0.txt', 'failure-1.txt', 'failure-2.txt', 'failure-3.txt', 'failure-4.txt', 'failure-5.txt', 'failure-6.txt', 'failure-7.txt', 'benchmark.js', 'benchmark-worker.js', 'benchmark-ui.js', 'benchmark.css', 'benchmarks.json', 'explore.js', 'explore-worker.js', 'explore-ui.js', 'explore.css', 'sky-cells.json', 'sky-LICENSE.txt', 'evidence.js', 'evidence-ui.js', 'field.json', 'clocked.js', 'experience.js', 'knowledge.js', 'clocked-ui.js', 'experience.json', 'challenge.js', 'design.js', 'probe.js', 'design-ui.js', 'challenge.json', 'design-worker.js', 'design.css', 'scout.js', 'scout-ui.js', 'scout-worker.js', 'scout.css', 'equivalence.js', 'compare-ui.js', 'equivalence-worker.js', 'compare.css', 'structure.js', 'sequence.js', 'bench.js', 'sequence-worker.js', 'structure.json', 'studio26.css', 'engine-ui.js', 'engine-worker.js', 'forge.js', 'attention.js', 'attention.json', 'traces-ALU.json', 'traces-Encoder.json', 'traces-FIFO.json', 'traces-FSM.json', 'traces-Multiplier.json', 'traces-RV32I.json','history.json','graph.js', 'circuits.js', 'graph-worker.js', 'graphs.json', 'ice.json',"research.js","research-ui.js","research-worker.js","reduction.js","reductions.json","intelligence.js","projects.js","explorer.js","soc.js","soc-ui.js","architect.js","architect-ui.js","repair.js","repair-ui.js","advisor.js","advisor-ui.js","advisor-worker.js","fpga-ui.js","fpga-rtl.js","fpga.js","fpga-worker.js","dense.js","synthesis-core.js","synthesis-worker.js","synthesis.js","model-reader.js", "ml-core.js", "accelerator.js", "ml-demo.js", "ml.js", "ml-worker.js", "ml.css", "electronics.js", "instruments.js", "avr-image.js", "schematic.js", "board-core.js", "board.js", "inspect.js", "rtl.js", "rtl-core.js", "studio.js", "logic.js", "lab.js", "studio.css", "studio.html"]:
        shutil.copy(
            engine.ROOT / "web" / asset,
            dest / ("index.html" if asset.endswith("html") else asset),
        )
    shutil.copy(engine.ROOT / "training/ranker.json", dest)
    runtime = engine.ROOT / "node_modules/iverilog-wasm"
    if runtime.exists():
        shutil.copytree(runtime, dest / "icarus", dirs_exist_ok=True)
    elif "--recorded" in sys.argv:
        sys.exit("Run npm ci to install the browser simulator before packaging.")
    for k in REFERENCES:
        if "--recorded" in sys.argv:
            shutil.copy(engine.ROOT / "samples" / (k + ".json"), dest)
            continue
        data = snapshot(k)
        (dest / (k + ".json")).write_text(json.dumps(data, separators=(",", ":")))
        print(k, [r["formal"]["status"] for r in data], flush=True)

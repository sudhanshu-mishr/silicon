import gzip
import importlib.util
import json
import os
import shutil
import unittest

import analysis_rtl
import engine
import ranker
import rvtrace
import verification


def example(k):
    spec = json.loads((engine.ROOT / "examples" / k / "spec.json").read_text())
    design = engine.examples()[k]
    design["tb.sv"] = verification.compile_spec(spec)["source"]
    return spec, design


class Lab(unittest.TestCase):
    def test_retire(self):
        r = engine.diagnose(engine.examples()["rv32"], "tb", "tb.sv")
        self.assertEqual(r["retired"][2]["assembly"], "sub x3, x1, x2")
        self.assertEqual(r["retired"][4]["assembly"], "beq x4, x1, 8")
        self.assertEqual(rvtrace.decode(0xFFF00313), "addi x6, x0, -1")
        c = next(x for x in r["checks"] if not x["ok"])
        self.assertEqual(
            (c["cycle"], c["name"], c["expected"], c["actual"]), (2, "wb", "5", "13")
        )

    def test_generate(self):
        for k in ["alu", "counter"]:
            spec, files = example(k)
            self.assertIn("assert property", files["tb.sv"])
            r = engine.diagnose(files, "tb", "tb.sv")
            self.assertEqual(r["status"], "fail")
            self.assertEqual(len(r["checks"]), spec["cycles"])
            self.assertIn("patch", r)
            spec["reference"][next(iter(spec["outputs"]))] = "abs(1)"
            with self.assertRaises(ValueError):
                verification.compile_spec(spec)

    @unittest.skipUnless(importlib.util.find_spec("pyslang"), "install pyslang")
    def test_graph(self):
        edges = analysis_rtl.dependencies(
            {
                "d.sv": "module leaf(input x,output y); assign y=x; endmodule module top(input a, output b); leaf u(a,b); endmodule"
            }
        )["edges"]
        self.assertIn(("top.a", "top.u.x", "input"), edges)
        self.assertIn(("top.u.y", "top.b", "output"), edges)
        edges = analysis_rtl.dependencies(
            {"fifo.sv": engine.examples()["fifo"]["fifo.sv"]}
        )["edges"]
        self.assertIn(("fifo.wr", "fifo.mem", "index"), edges)
        self.assertNotIn(("fifo.data_in", "fifo.wr", "register"), edges)

    def test_dataset(self):
        with gzip.open(engine.ROOT / "training/faults.jsonl.gz", "rt") as f:
            rows = list(map(json.loads, f))
        self.assertEqual(len({r["seed"] for r in rows}), 10000)
        self.assertTrue(all(any(a != b for a, b in r["observations"]) for r in rows))
        self.assertEqual(set(ranker.trained()), set("|^&"))

    @unittest.skipUnless(shutil.which("verilator"), "install verilator")
    def test_lint(self):
        self.assertTrue(
            verification.tools(engine.examples()["rv32"], "tb", "lint")["ok"]
        )

    @unittest.skipUnless(importlib.util.find_spec("cocotb"), "install cocotb")
    def test_cocotb(self):
        self.run_tool("cocotb")

    @unittest.skipUnless(
        os.getenv("FULL_TESTS") == "1", "set FULL_TESTS=1 for C++ builds"
    )
    def test_assertions(self):
        self.run_tool("assert")

    def run_tool(self, mode):
        spec, files = example("alu")
        if mode == "cocotb":
            del files["tb.sv"]
        r = verification.tools(files, "tb", mode, spec)
        self.assertFalse(r["ok"])
        self.assertIn("Assertion", r["log"])
        files["alu.sv"] = files["alu.sv"].replace("a | b", "a ^ b")
        r = verification.tools(files, "tb", mode, spec)
        self.assertTrue(r["ok"], r["log"])

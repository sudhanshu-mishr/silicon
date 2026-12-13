import importlib.util
import json
import unittest

import engine
import regression


class RegressionTests(unittest.TestCase):
    def setUp(self):
        self.files = engine.examples()["pipeline"]
        self.spec = json.loads(
            (engine.ROOT / "examples/pipeline/spec.json").read_text()
        )
        self.patch = engine.diagnose(self.files, "tb", "tb.sv")["patch"]

    @unittest.skipUnless(importlib.util.find_spec("pyslang"), "install pyslang")
    def test_nested_path(self):
        self.assertEqual(self.patch["path"], ["core.result", "core.execute.value"])
        self.assertEqual(self.patch["line"], 7)

    def test_comparison(self):
        before = self.files.copy()
        r = regression.run(self.files, "tb.sv", self.spec, [3, 9], self.patch)
        self.assertEqual([x["status"] for x in r["runs"]], ["fail", "pass"] * 2)
        self.assertEqual(
            r["groups"],
            [dict(variant="current", label="result mismatch", seeds=[3, 9])],
        )
        self.assertEqual(r["unique"], 2)
        self.assertEqual(self.files, before)

    def test_unstimulated(self):
        self.spec["cycles"] = 1
        r = regression.run(self.files, "tb.sv", self.spec, [1, 2])
        self.assertEqual(r["unique"], 1)
        self.assertEqual(r["coverage"][0]["missing"], [0])

    def test_invalid(self):
        for seeds in [[], [0, 0], [-1], list(range(13))]:
            with self.assertRaises(ValueError):
                regression.run(self.files, "tb.sv", self.spec, seeds)
        self.patch["before"] = "stale"
        with self.assertRaises(ValueError):
            regression.run(self.files, "tb.sv", self.spec, [1], self.patch)

    def test_incomplete(self):
        self.files["pipeline.sv"] = self.files["pipeline.sv"].replace(
            "endmodule", "initial #8 $finish; endmodule"
        )
        r = regression.run(self.files, "tb.sv", self.spec, [1])
        self.assertEqual(r["runs"][0]["status"], "error")
        self.assertEqual(r["unique"], 0)

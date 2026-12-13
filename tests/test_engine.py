import unittest

import engine
import ranker


class Verification(unittest.TestCase):
    def test_repairs(self):
        for name, files in engine.examples().items():
            with self.subTest(name=name):
                r = engine.diagnose(files, "tb", "tb.sv")
                self.assertEqual(r["status"], "fail")
                self.assertGreater(r["wave"]["end"], 0)
                patch = r["patch"]
                self.assertEqual(patch["file"], name + ".sv")
                if name == "counter":
                    self.assertEqual(
                        next(c["time"] for c in r["checks"] if not c["ok"]), 26
                    )
                    self.assertEqual(r["wave"]["end"], 160)
                lines = files[patch["file"]].split("\n")
                self.assertEqual(lines[patch["line"] - 1], patch["before"])
                lines[patch["line"] - 1] = patch["after"]
                files[patch["file"]] = "\n".join(lines)
                fixed = engine.simulate(files)
                self.assertEqual(fixed["status"], "pass")
                self.assertEqual(engine.signature(r), engine.signature(fixed))

    def test_invalid_input(self):
        for filename in ("../tb.v", "-o.sv", "tb.v;"):
            with self.assertRaises(ValueError):
                engine.simulate({filename: ""})

    def test_fail_closed(self):
        for text, status in [
            ("", "unchecked"),
            ("CHECK 0 0 y x x", "fail"),
            ("CHECK invalid", "error"),
        ]:
            self.assertEqual(
                engine.simulate(
                    {"tb.v": f'module tb; initial $display("{text}"); endmodule'}
                )["status"],
                status,
            )
        self.assertEqual(engine.simulate({"tb.v": "broken code"})["status"], "error")

    def test_training(self):
        self.assertEqual(len(ranker.training()), 104)
        self.assertEqual(ranker.features([(1, 3)])[1], 1)

    def test_no_testbench_edits(self):
        files = {"tb.sv": 'module tb; initial $display("CHECK 0 1 y 1 0"); endmodule'}
        self.assertNotIn("patch", engine.diagnose(files, "tb", "tb.sv"))

    def test_generated_bench(self):
        import json
        from vectors import generate

        design = engine.examples()["alu"]
        spec = json.loads((engine.ROOT / "examples/alu/vectors.json").read_text())
        design["tb.sv"] = generate(spec)
        result = engine.diagnose(design, "tb", "tb.sv")
        self.assertEqual(result["patch"]["after"].strip(), "2: result = a ^ b;")
        spec["vectors"][0]["a"] = 256
        with self.assertRaises(ValueError):
            generate(spec)

import json
import shutil
import unittest

import engine
import hardware
import studio


class HardwareTests(unittest.TestCase):
    def test_snapshots(self):
        for key in studio.REFERENCES:
            original, repaired = json.loads(
                (engine.ROOT / "samples" / (key + ".json")).read_text()
            )
            files = engine.examples()[key]
            self.assertEqual(original["files"], files)
            self.assertEqual(repaired["files"], studio.reference(key, files))
            self.assertEqual(original["formal"]["status"], "counterexample")
            self.assertEqual(repaired["sim"]["status"], "pass")
            self.assertEqual(
                repaired["synthesis"]["full"]["delay"],
                sum(
                    hardware.costs(g)[1] for g in repaired["synthesis"]["full"]["path"]
                ),
            )

    @unittest.skipUnless(shutil.which("yosys"), "Install Yosys")
    def test_proof(self):
        design = engine.examples()["counter"]
        del design["tb.sv"]
        good = studio.reference("counter", design)
        self.assertEqual(
            hardware.prove(design, good, "counter")["status"], "counterexample"
        )
        self.assertEqual(
            hardware.prove(good, good, "counter")["status"], "bounded pass"
        )
        with self.assertRaises(ValueError):
            hardware.prove(design, good, "counter", 0)

    @unittest.skipUnless(shutil.which("yosys"), "Install Yosys")
    def test_synthesis(self):
        design = engine.examples()["pipeline"]
        del design["tb.sv"]
        for mapping in hardware.synth(design, "core").values():
            self.assertEqual(mapping["registers"], 16)
            self.assertGreater(mapping["area"], 0)
            self.assertGreater(mapping["delay"], 0)
        with self.assertRaises(ValueError):
            hardware.synth(design, "bad top")

import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from training.carrier41 import train


class CorpusTest(unittest.TestCase):
    def test_review_and_separation(self):
        with tempfile.TemporaryDirectory() as root:
            root = Path(root)
            sources = []
            for i, split in enumerate(("train", "test")):
                f = root / f"{i}.brd"
                f.write_text(f"""<eagle><drawing><board>
                  <plain><wire layer="20" x1="0" y1="0" x2="9" y2="9"/></plain>
                  <elements><element name="R1" x="{i}" y="2"/></elements>
                  </board></drawing></eagle>""")
                sources.append(dict(file=f.name, split=split, family=str(i),
                    license="CC-BY-SA-3.0", author="test", url="fixture",
                    reviewed=True, revision="test", sha256=hashlib.sha256(f.read_bytes()).hexdigest()))
            manifest = root / "sources.json"
            def run(dest):
                manifest.write_text(json.dumps(sources))
                train(manifest, root / dest)
            run("candidate.json")
            self.assertEqual(json.loads((root / "candidate.json").read_text())["held"], 1)
            for key, value in (("family", "0"), ("reviewed", False), ("sha256", "wrong")):
                original = sources[1][key]
                sources[1][key] = value
                with self.assertRaises(ValueError):
                    run("invalid.json")
                sources[1][key] = original
            sources[1] = dict(sources[0], family="other", split="test")
            with self.assertRaises(ValueError):
                run("duplicate.json")

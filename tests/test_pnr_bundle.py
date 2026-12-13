import gzip
import unittest

import pnr_bundle as pnr


@unittest.skipUnless(pnr.GEN.exists(), "npm ci required for FPGA assets")
class BrowserAssets(unittest.TestCase):
    def test_device_tar(self):
        for device in ("5k", "8k"):
            payload = b"".join(pnr.asset(f"{device}.{part}.bin") for part in range(2))
            header = gzip.decompress(payload)[:1024]
            # YoWASP traverses each path component, including empty strings.
            self.assertEqual(header[:100].rstrip(b"\0"), b"ice40")
            self.assertEqual(header[512:612].rstrip(b"\0"),
                             f"ice40/chipdb-{device}.bin".encode())

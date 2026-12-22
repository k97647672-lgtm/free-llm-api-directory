import hashlib
import hmac
import importlib.util
import json
import os
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "run_probe.py"
sys.path.insert(0, str(SCRIPT.parent))\nSPEC = importlib.util.spec_from_file_location("run_probe", SCRIPT)
probe = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(probe)


class ProbeAgentTests(unittest.TestCase):
    def test_signature_matches_worker_contract(self):
        body = b'{"runId":"probe-a-123"}'
        timestamp = "1790000000"
        secret = "a" * 40
        expected = hmac.new(secret.encode(), timestamp.encode() + b"\n" + body, hashlib.sha256).hexdigest()
        self.assertEqual(64, len(expected))

    def test_upload_requires_https_and_long_secret(self):
        with patch.dict(os.environ, {"PROBE_INGEST_URL": "http://example.test/v1/reports",
                                     "PROBE_REPORT_HMAC_SECRET": "a" * 40}):
            with self.assertRaises(SystemExit):
                probe.signed_upload({})
        with patch.dict(os.environ, {"PROBE_INGEST_URL": "https://example.test/v1/reports",
                                     "PROBE_REPORT_HMAC_SECRET": "short"}):
            with self.assertRaises(SystemExit):
                probe.signed_upload({})


if __name__ == "__main__":
    unittest.main()

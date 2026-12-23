import hashlib
import importlib.util
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "run_probe.py"
sys.path.insert(0, str(SCRIPT.parent))
SPEC = importlib.util.spec_from_file_location("run_probe", SCRIPT)
probe = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(probe)


class ProbeAgentTests(unittest.TestCase):
    def test_signature_matches_worker_contract(self):
        body = b"probe-report"
        timestamp = "1790000000"
        secret = "a" * 40
        import hmac
        expected = hmac.new(secret.encode(), timestamp.encode() + b"\n" + body, hashlib.sha256).hexdigest()
        self.assertEqual(expected, probe.make_signature(secret, timestamp, body))

    def test_upload_requires_https_and_long_secret(self):
        with patch.dict(os.environ, {"PROBE_INGEST_URL": "http://example.test/v1/reports",
                                     "PROBE_REPORT_HMAC_SECRET": "a" * 40}):
            with self.assertRaises(SystemExit):
                probe.signed_upload({})
        with patch.dict(os.environ, {"PROBE_INGEST_URL": "https://example.test/v1/reports",
                                     "PROBE_REPORT_HMAC_SECRET": "short"}):
            with self.assertRaises(SystemExit):
                probe.signed_upload({})

    def test_upload_rejects_noncanonical_endpoints(self):
        for endpoint in ["https://example.test:8443/v1/reports", "https://example.test/v1/reports?x=1", "https://example.test/other"]:
            with self.subTest(endpoint=endpoint), patch.dict(os.environ, {
                "PROBE_INGEST_URL": endpoint, "PROBE_REPORT_HMAC_SECRET": "a" * 40
            }):
                with self.assertRaises(SystemExit):
                    probe.signed_upload({})

    def test_upload_requires_a_valid_ingestion_acknowledgement(self):
        import json
        from unittest.mock import patch

        class FakeResponse:
            status = 201
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def read(self, limit): return json.dumps({"accepted": True, "status": "stored"}).encode()

        class FakeOpener:
            def open(self, request, timeout):
                self.request = request
                self.timeout = timeout
                return FakeResponse()

        opener = FakeOpener()
        with patch.dict(os.environ, {
            "PROBE_INGEST_URL": "https://example.test/v1/reports",
            "PROBE_REPORT_HMAC_SECRET": "a" * 40
        }), patch.object(probe.urllib.request, "build_opener", return_value=opener):
            result = probe.signed_upload({"schemaVersion": 2})
        self.assertTrue(result["accepted"])
        self.assertEqual(opener.timeout, 20)


if __name__ == "__main__":
    unittest.main()

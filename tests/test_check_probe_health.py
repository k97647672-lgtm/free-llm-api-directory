import importlib.util
import unittest
from datetime import datetime, timezone
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "check_probe_health.py"
SPEC = importlib.util.spec_from_file_location("check_probe_health", SCRIPT)
health = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(health)


def report(probe_id, generated_at, region="region-x"):
    return {"runId": "run-" + probe_id, "generatedAt": generated_at,
            "method": {"probe": {"id": probe_id, "region": region}},
            "results": [{"modelId": "model-a"}]}


class ProbeHealthTests(unittest.TestCase):
    def test_discovers_probe_ids_without_a_configured_allowlist(self):
        now = datetime(2026, 12, 22, 12, tzinfo=timezone.utc)
        reports = [report("agent-west", "2026-12-22T11:30:00+00:00"),
                   report("agent-east", "2026-12-22T11:00:00+00:00", "region-east")]
        result = health.build_health(reports, 36, now)
        self.assertEqual(2, result["observedProbeCount"])
        self.assertEqual(2, result["healthyProbeCount"])

    def test_marks_previously_seen_probe_stale(self):
        now = datetime(2026, 12, 22, 12, tzinfo=timezone.utc)
        result = health.build_health([report("agent-west", "2026-12-20T00:00:00+00:00")], 24, now)
        self.assertEqual(1, result["staleProbeCount"])
        self.assertEqual("stale", result["probes"][0]["status"])

    def test_rejects_non_positive_stale_threshold(self):\n        with self.assertRaises(ValueError):\n            health.build_health([], 0)\n\n    def test_reports_unknown_when_no_probe_has_ever_reported(self):
        result = health.build_health([], 36, datetime(2026, 12, 22, tzinfo=timezone.utc))
        self.assertEqual(0, result["observedProbeCount"])
        self.assertEqual(0, result["staleProbeCount"])


if __name__ == "__main__":
    unittest.main()

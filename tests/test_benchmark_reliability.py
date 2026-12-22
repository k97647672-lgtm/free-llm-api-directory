import importlib.util
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "benchmark_reliability.py"
SPEC = importlib.util.spec_from_file_location("benchmark_reliability", SCRIPT)
bench = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bench)


class ReliabilityBenchmarkTests(unittest.TestCase):
    def test_only_recurring_free_models_with_credentials_are_selected(self):
        catalogue = {"providers": [
            {"id": "p", "name": "Provider", "apiKeyRequired": True, "models": [
                {"id": "free", "free": True, "accessType": "free_tier", "apiStyle": "openai"},
                {"id": "trial", "free": False, "accessType": "trial", "apiStyle": "openai"},
                {"id": "legacy", "free": False, "accessType": "legacy_restricted", "apiStyle": "openai"}
            ]}
        ]}
        self.assertEqual([], bench.eligible_models(catalogue, {}))
        selected = bench.eligible_models(catalogue, {"p": {"api_key": "not-a-real-key"}})
        self.assertEqual(["free"], [x["model"]["id"] for x in selected])

    def test_score_rewards_success_and_integrity(self):
        item = {"provider": {"id": "p", "name": "Provider"},
                "model": {"id": "m", "name": "Model", "model": "m", "accessType": "free_tier"}}
        samples = [{"ok": True, "latency_ms": 100, "integrity": True, "error_class": None} for _ in range(5)]
        result = bench.summarize(item, samples)
        self.assertEqual(100.0, result["availabilityPct"])
        self.assertEqual(100.0, result["integrityPct"])
        self.assertEqual("moderate", result["confidence"])
        self.assertGreaterEqual(result["score"], 90)

    def test_single_sample_does_not_claim_repeatability(self):
        item = {"provider": {"id": "p", "name": "Provider"},
                "model": {"id": "m", "name": "Model", "model": "m", "accessType": "free_tier"}}
        result = bench.summarize(item, [{"ok": True, "latency_ms": 100, "integrity": True, "error_class": None}])
        self.assertEqual(0, result["scoreBreakdown"]["stability"])
        self.assertEqual("low", result["confidence"])

    def test_failures_reduce_availability(self):
        item = {"provider": {"id": "p", "name": "Provider"},
                "model": {"id": "m", "name": "Model", "model": "m", "accessType": "free_tier"}}
        samples = [{"ok": False, "latency_ms": 100, "integrity": False, "error_class": "timeout"},
                   {"ok": True, "latency_ms": 100, "integrity": True, "error_class": None}]
        result = bench.summarize(item, samples)
        self.assertEqual(50.0, result["availabilityPct"])
        self.assertIn("timeout", result["errorClasses"])


if __name__ == "__main__":
    unittest.main()

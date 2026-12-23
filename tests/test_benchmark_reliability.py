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

    def test_model_selection_can_be_narrowed_without_allowlist(self):
        catalogue = {"providers": [{"id": "p", "name": "P", "apiKeyRequired": True, "models": [
            {"id": "m1", "model": "model-one", "free": True, "accessType": "free_tier", "apiStyle": "openai"},
            {"id": "m2", "model": "model-two", "free": True, "accessType": "free_tier", "apiStyle": "openai"}
        ]}]}
        import os
        old = os.environ.get("BENCHMARK_MODEL_IDS")
        os.environ["BENCHMARK_MODEL_IDS"] = "m2"
        try:
            selected = bench.eligible_models(catalogue, {"p": {"api_key": "test"}})
            self.assertEqual(["m2"], [x["model"]["id"] for x in selected])
        finally:
            if old is None:
                os.environ.pop("BENCHMARK_MODEL_IDS", None)
            else:
                os.environ["BENCHMARK_MODEL_IDS"] = old

    def test_call_budget_is_divided_fairly_across_selected_models(self):
        self.assertEqual(1, bench.fair_repeats(5, 30, 3))
        self.assertEqual(1, bench.fair_repeats(1, 9, 5))
        self.assertEqual(0, bench.fair_repeats(5, 10, 3))
        self.assertEqual(0, bench.fair_repeats(0, 100, 3))

    def test_provider_endpoint_requires_https_and_resolves_account_id(self):
        provider = {"id": "groq", "baseUrl": "https://api.groq.com/openai/v1", "accountIdRequired": False}
        self.assertEqual("https://api.groq.com/openai/v1", bench.provider_base_url(provider, {}, {}))
        with self.assertRaises(ValueError):
            bench.provider_base_url({"id": "groq", "baseUrl": "http://api.groq.com/v1"}, {}, {})
        cloudflare = {"id": "cloudflare-workers-ai",
                      "baseUrl": "https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1",
                      "accountIdRequired": True}
        with self.assertRaises(ValueError):
            bench.provider_base_url(cloudflare, {}, {})
        resolved = bench.provider_base_url(cloudflare, {}, {"account_id": "acct-123"})
        self.assertEqual("https://api.cloudflare.com/client/v4/accounts/acct-123/ai/v1", resolved)

    def test_deterministic_task_evaluators(self):
        self.assertTrue(bench.evaluate_task(bench.TASKS[0], "BENCHMARK_OK"))
        self.assertFalse(bench.evaluate_task(bench.TASKS[0], "BENCHMARK_NOT_OK"))
        self.assertTrue(bench.evaluate_task(bench.TASKS[1], "437"))
        self.assertFalse(bench.evaluate_task(bench.TASKS[1], "438"))
        self.assertTrue(bench.evaluate_task(bench.TASKS[2], '{"status":"ok","count":3}'))
        self.assertFalse(bench.evaluate_task(bench.TASKS[2], 'Here is JSON: {"status":"ok","count":3}'))

    def test_score_includes_task_quality_and_protocol_integrity(self):
        item = {"provider": {"id": "p", "name": "Provider"},
                "model": {"id": "m", "name": "Model", "model": "m", "accessType": "free_tier"}}
        samples = []
        for task in bench.TASKS:
            for latency in (100, 110, 105, 102, 108):
                samples.append({"task_id": task["id"], "ok": True, "protocol_ok": True,
                                "task_pass": True, "latency_ms": latency, "error_class": None})
        result = bench.summarize(item, samples)
        self.assertEqual(100.0, result["availabilityPct"])
        self.assertEqual(100.0, result["protocolIntegrityPct"])
        self.assertEqual(100.0, result["taskPassPct"])
        self.assertEqual("higher", result["confidence"])
        self.assertEqual(100, sum(bench.SCORE_WEIGHTS.values()))
        self.assertGreaterEqual(result["score"], 95)

    def test_single_sample_does_not_claim_repeatability(self):
        item = {"provider": {"id": "p", "name": "Provider"},
                "model": {"id": "m", "name": "Model", "model": "m", "accessType": "free_tier"}}
        sample = {"task_id": bench.TASKS[0]["id"], "ok": True, "protocol_ok": True,
                  "task_pass": True, "latency_ms": 100, "error_class": None}
        result = bench.summarize(item, [sample])
        self.assertEqual(0, result["scoreBreakdown"]["stability"])
        self.assertEqual("low", result["confidence"])

    def test_failures_reduce_availability_and_are_classified(self):
        item = {"provider": {"id": "p", "name": "Provider"},
                "model": {"id": "m", "name": "Model", "model": "m", "accessType": "free_tier"}}
        samples = [
            {"task_id": bench.TASKS[0]["id"], "ok": False, "protocol_ok": False,
             "task_pass": False, "latency_ms": 100, "error_class": "timeout"},
            {"task_id": bench.TASKS[0]["id"], "ok": True, "protocol_ok": True,
             "task_pass": True, "latency_ms": 100, "error_class": None}
        ]
        result = bench.summarize(item, samples)
        self.assertEqual(50.0, result["availabilityPct"])
        self.assertIn("timeout", result["errorClasses"])

    def test_http_success_with_invalid_json_counts_as_available_not_protocol_valid(self):
        from unittest.mock import patch

        class FakeResponse:
            status = 200
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False
            def read(self, limit):
                return b"not-json"

        class FakeOpener:
            def open(self, request, timeout):
                return FakeResponse()

        item = {"provider": {"id": "groq", "name": "Provider", "baseUrl": "https://api.groq.com/openai/v1"},
                "model": {"id": "m", "name": "Model", "model": "m", "apiStyle": "openai"},
                "auth": {}}
        with patch.object(bench.urllib.request, "build_opener", return_value=FakeOpener()):
            result = bench.request_once(item, bench.TASKS[0], 5)
        self.assertTrue(result["ok"])
        self.assertFalse(result["protocol_ok"])
        self.assertEqual("invalid_json", result["error_class"])

    def test_redirect_handler_never_forwards_credentials(self):
        handler = bench.NoRedirectHandler()
        self.assertIsNone(handler.redirect_request(None, None, 302, "Found", {}, "https://other.test"))

    def test_history_entry_never_contains_response_text_or_credentials(self):
        report = {"runId": "test", "generatedAt": "2026-01-01T00:00:00+00:00",
                  "runMode": "test", "method": {"suiteVersion": 1}, "results": [{"providerId": "p", "modelId": "m",
                  "score": 90, "response": "private response", "api_key": "secret"}]}
        entry = bench.build_history_entry(report)
        self.assertNotIn("response", str(entry))
        self.assertNotIn("secret", str(entry))

    def test_task_suite_is_loaded_from_versioned_data_file(self):
        suite = bench.load_task_suite()
        self.assertEqual(2, suite["suiteVersion"])
        self.assertGreaterEqual(len(suite["tasks"]), 5)
        self.assertEqual(len(suite["tasks"]), len({task["id"] for task in suite["tasks"]}))
        self.assertEqual(100, sum(suite["scoreWeights"].values()))

    def test_task_suite_rejects_duplicate_ids_and_invalid_weights(self):
        import json
        import tempfile
        from pathlib import Path
        suite = {"suiteVersion": 1, "latencyReferenceMs": 1000,
                 "scoreWeights": {"quality": 100},
                 "tasks": [{"id": "same", "prompt": "x", "kind": "exact", "expected": "x"},
                           {"id": "same", "prompt": "y", "kind": "exact", "expected": "y"}]}
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "suite.json"
            path.write_text(json.dumps(suite), encoding="utf-8")
            with self.assertRaises(ValueError):
                bench.load_task_suite(path)
            suite["tasks"].pop()
            suite["scoreWeights"] = {"quality": 99}
            path.write_text(json.dumps(suite), encoding="utf-8")
            with self.assertRaises(ValueError):
                bench.load_task_suite(path)

    def test_json_evaluator_accepts_arrays_and_objects(self):
        self.assertTrue(bench.evaluate_task({"kind": "json", "expected": ["a", "b"]}, '["a","b"]'))
        self.assertFalse(bench.evaluate_task({"kind": "json", "expected": ["a", "b"]}, '["a"]'))


if __name__ == "__main__":
    unittest.main()

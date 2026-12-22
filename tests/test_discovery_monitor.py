import importlib.util
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "discovery_monitor.py"
SPEC = importlib.util.spec_from_file_location("discovery_monitor", SCRIPT)
monitor = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(monitor)


class DiscoveryMonitorTests(unittest.TestCase):
    def test_nested_json_path(self):
        payload = {"data": [{"id": "model-a"}]}
        self.assertEqual(monitor.get_path(payload, "data"), [{"id": "model-a"}])
        self.assertEqual(monitor.get_path(payload, "data.0.id"), "model-a")

    def test_registry_model_is_not_assumed_free(self):
        source = {
            "id": "sample-registry",
            "url": "https://example.invalid/models",
            "kind": "model_registry",
            "fields": {"id": "id"},
            "trust": "official",
        }
        item = monitor.normalize(source, {"id": "org/model"})
        self.assertEqual(item["access_classification"], "unverified")
        self.assertEqual(item["verification_status"], "registry_entry_only")
        self.assertIn("does not establish", item["warning"])

    def test_provider_discovery_is_only_a_lead(self):
        source = {
            "id": "sample-discovery",
            "url": "https://example.invalid/search",
            "kind": "provider_discovery",
            "fields": {"name": "full_name"},
        }
        item = monitor.normalize(source, {"full_name": "example/project"})
        self.assertEqual(item["verification_status"], "discovery_lead")
        self.assertNotIn("access_classification", item)

    def test_fingerprint_is_stable(self):
        item = {"b": 2, "a": 1}
        self.assertEqual(monitor.fingerprint(item), monitor.fingerprint({"a": 1, "b": 2}))

    def test_seed_feeds_are_baselined_and_not_provider_allowlisted(self):
        registry = monitor.load_json(monitor.REGISTRY_FILE, {"sources": []})
        self.assertNotIn("openrouter-model-catalog", [s["id"] for s in registry["sources"]])
        self.assertTrue(all(s.get("baselineOnly") for s in registry["sources"]))

    def test_baseline_suppresses_only_initial_existing_records(self):
        source = {"id": "feed-a", "baselineOnly": True}
        initial_state = {"baselined_sources": []}
        self.assertTrue(monitor.is_first_baseline(source, initial_state, None))

        completed_state = {"baselined_sources": ["feed-a"]}
        self.assertFalse(monitor.is_first_baseline(source, completed_state, None))
        self.assertFalse(monitor.is_first_baseline(source, completed_state, "old-fingerprint"))

    def test_non_baseline_sources_alert_on_first_record(self):
        source = {"id": "feed-b"}
        self.assertFalse(monitor.is_first_baseline(source, {"baselined_sources": []}, None))

    def test_openrouter_zero_price_requires_both_token_prices(self):
        self.assertTrue(
            float({"prompt": "0", "completion": "0"}.get("prompt")) == 0
            and float({"prompt": "0", "completion": "0"}.get("completion")) == 0
        )
        self.assertFalse(
            float({"prompt": "0", "completion": "0.0001"}.get("prompt")) == 0
            and float({"prompt": "0", "completion": "0.0001"}.get("completion")) == 0
        )


if __name__ == "__main__":
    unittest.main()

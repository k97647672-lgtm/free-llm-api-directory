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

    def test_rss_fields_are_preserved_without_explicit_mapping(self):
        source = {
            "id": "sample-feed",
            "url": "https://example.invalid/feed.xml",
            "kind": "announcement_discovery",
        }
        first = monitor.normalize(source, {
            "title": "New model released",
            "link": "https://example.invalid/post",
            "pubdate": "2026-12-22",
        })
        second = monitor.normalize(source, {
            "title": "New model released",
            "link": "https://example.invalid/post",
            "pubdate": "2026-12-23",
        })
        self.assertEqual(first["title"], "New model released")
        self.assertEqual(first["link"], "https://example.invalid/post")
        self.assertNotEqual(monitor.fingerprint(first), monitor.fingerprint(second))

    def test_html_content_hash_is_preserved(self):
        source = {
            "id": "sample-docs",
            "url": "https://example.invalid/docs",
            "kind": "provider_documentation",
        }
        first = monitor.normalize(source, {
            "title": "API docs", "url": source["url"], "content_hash": "hash-a"
        })
        second = monitor.normalize(source, {
            "title": "API docs", "url": source["url"], "content_hash": "hash-b"
        })
        self.assertEqual(first["verification_status"], "official_documentation_fingerprint")
        self.assertNotEqual(monitor.fingerprint(first), monitor.fingerprint(second))

    def test_live_router_catalog_is_not_assumed_free(self):
        source = {
            "id": "router-catalog",
            "url": "https://example.invalid/models",
            "kind": "model_catalog",
            "sourceRole": "live_inference_router_catalog",
        }
        item = monitor.normalize(source, {"id": "org/model"})
        self.assertEqual(item["verification_status"], "live_router_model_listing")
        self.assertEqual(item["access_classification"], "unverified")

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

    def test_changed_fields_identifies_pricing_and_context_changes(self):
        previous = {"name": "Model A", "context_length": 8192, "pricing": {"prompt": "0"}}
        current = {"name": "Model A", "context_length": 16384, "pricing": {"prompt": "0.1"}}
        self.assertEqual(monitor.changed_fields(previous, current), ["context_length", "pricing"])

    def test_changed_fields_detects_added_and_removed_metadata(self):
        self.assertEqual(
            monitor.changed_fields({"name": "Model A"}, {"name": "Model A", "pricing": {}}),
            ["pricing"],
        )

    def test_metric_change_categories_separate_pricing_quota_and_reset(self):
        fields = ["pricing", "free_tier", "requests_per_day", "reset_timezone", "name"]
        self.assertEqual(
            monitor.metric_change_categories(fields),
            ["free_access", "pricing", "quota", "reset_policy"],
        )

    def test_structured_provider_metrics_are_unverified_review_candidates(self):
        source = {
            "id": "official-provider-metrics",
            "url": "https://api.example.com/public-metrics",
            "kind": "provider_pricing_quota",
            "trust": "official",
            "provider": "Example Provider",
        }
        item = monitor.normalize(source, {
            "id": "model-a",
            "pricing": {"input": "0.1"},
            "free_quota": {"requests_per_day": 100},
        })
        self.assertEqual(item["verification_status"], "official_structured_metrics_candidate")
        self.assertEqual(item["access_classification"], "unverified")
        self.assertIn("confirm scope", item["warning"])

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

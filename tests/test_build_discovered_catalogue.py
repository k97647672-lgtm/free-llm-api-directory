import unittest

from scripts.build_discovered_catalogue import build_catalogue


class BuildDiscoveredCatalogueTests(unittest.TestCase):
    def test_zero_price_is_candidate_not_free_entitlement(self):
        result = build_catalogue({"model_snapshots": {
            "publisher/model-free": {
                "name": "Model Free",
                "context_length": 32000,
                "pricing": {"prompt": "0", "completion": "0"},
                "architecture": {"input_modalities": ["text", "image"], "output_modalities": ["text"]}
            }
        }}, generated_at="2026-12-23T00:00:00Z")
        model = result["models"][0]
        self.assertEqual(model["pricing"]["status"], "zero_price_candidate")
        self.assertEqual(model["accessClassification"], "unverified")
        self.assertEqual(model["contextLength"], 32000)
        self.assertEqual(model["modalities"], ["image", "text"])
        self.assertIn("does not establish", result["notice"])

    def test_paid_prices_are_preserved(self):
        result = build_catalogue({"model_snapshots": {
            "publisher/paid": {"pricing": {"prompt": "0.000001", "completion": "0.000002"}}
        }})
        model = result["models"][0]
        self.assertEqual(model["pricing"]["status"], "priced")
        self.assertEqual(model["pricing"]["promptPerTokenUsd"], 0.000001)

    def test_unknown_and_invalid_prices_do_not_become_free(self):
        result = build_catalogue({"model_snapshots": {
            "publisher/unknown": {"pricing": {"prompt": "not-a-number", "completion": None}},
            "publisher/partial": {"pricing": {"prompt": "0", "completion": "unknown"}}
        }})
        self.assertTrue(all(m["pricing"]["status"] == "pricing_unknown" for m in result["models"]))

    def test_models_are_sorted_and_bad_records_skipped(self):
        result = build_catalogue({"model_snapshots": {
            "z/model": {"name": "Zulu"},
            "a/model": {"name": "Alpha"},
            "invalid": None
        }})
        self.assertEqual([m["name"] for m in result["models"]], ["Alpha", "Zulu"])

    def test_empty_snapshot_is_rejected(self):
        with self.assertRaises(ValueError):
            build_catalogue({"model_snapshots": {}})


if __name__ == "__main__":
    unittest.main()

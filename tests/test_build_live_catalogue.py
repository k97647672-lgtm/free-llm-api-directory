import unittest

from scripts.build_live_catalogue import build_catalogue, classify_pricing, normalize_model


class LiveCatalogueTests(unittest.TestCase):
    def test_pricing_classification_is_not_free_claim(self):
        self.assertEqual(classify_pricing({"prompt": "0", "completion": "0"}),
                         "zero_token_price_candidate")
        self.assertEqual(classify_pricing({"prompt": "0", "completion": "0", "request": "0.1"}),
                         "zero_token_price_candidate")
        self.assertEqual(classify_pricing({"prompt": "0.000001", "completion": "0"}),
                         "priced")
        self.assertEqual(classify_pricing({"prompt": "0"}), "pricing_unknown")
        self.assertEqual(classify_pricing(None), "pricing_unknown")

    def test_normalizes_and_preserves_other_metered_features(self):
        model = normalize_model({
            "id": "vendor/model:free", "name": "Vendor Model",
            "context_length": 32768, "created": 1700000000,
            "pricing": {"prompt": "0", "completion": "0", "request": "0.05"},
            "architecture": {"input_modalities": ["text", "image", "text"],
                             "output_modalities": ["text"]},
            "supported_parameters": ["tools", "json"],
        })
        self.assertEqual(model["pricingClass"], "zero_token_price_candidate")
        self.assertEqual(model["otherMeteredFeatures"], ["request"])
        self.assertEqual(model["inputModalities"], ["image", "text"])
        self.assertEqual(model["accessVerification"], "not_verified")
        self.assertNotIn("free", model)

    def test_catalogue_is_sorted_and_counted(self):
        result = build_catalogue({"data": [
            {"id": "z/model", "pricing": {"prompt": "0.1", "completion": "0.2"}},
            {"id": "a/model", "pricing": {"prompt": "0", "completion": "0"}},
            {"id": "m/model", "pricing": {}},
        ]}, generated_at="2026-12-23T00:00:00+00:00")
        self.assertEqual([m["id"] for m in result["models"]],
                         ["a/model", "m/model", "z/model"])
        self.assertEqual(result["totalModels"], 3)
        self.assertEqual(result["pricingClassCounts"], {
            "priced": 1, "zero_token_price_candidate": 1, "pricing_unknown": 1
        })
        self.assertEqual(result["generatedAt"], "2026-12-23T00:00:00+00:00")
        self.assertIn("No model is classified", result["notice"])

    def test_rejects_invalid_or_duplicate_catalogues(self):
        with self.assertRaises(ValueError):
            build_catalogue({"data": []})
        with self.assertRaises(ValueError):
            build_catalogue({"data": [{"id": "same"}, {"id": "same"}]})
        with self.assertRaises(ValueError):
            build_catalogue([])

    def test_skips_invalid_model_rows_but_requires_one_valid_model(self):
        result = build_catalogue({"data": [None, {}, {"id": "ok"}]})
        self.assertEqual(result["totalModels"], 1)
        self.assertEqual(result["models"][0]["id"], "ok")


if __name__ == "__main__":
    unittest.main()

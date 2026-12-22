"""Tests for the provider catalogue quality gate."""

import importlib.util
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "validate_providers.py"
SPEC = importlib.util.spec_from_file_location("validate_providers", SCRIPT)
validator = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(validator)


class ProviderCatalogueValidationTests(unittest.TestCase):
    def test_current_catalogue_is_valid(self):
        import json

        catalogue = json.loads((SCRIPT.parents[1] / "providers.json").read_text(encoding="utf-8"))
        self.assertEqual([], validator.validate(catalogue))

    def test_rejects_free_flag_on_temporary_trial(self):
        catalogue = {
            "lastRefreshed": "2026-12-22",
            "providers": [{
                "id": "example", "name": "Example", "status": "trial",
                "freeLabel": "Trial", "signup": "Account", "card": "Card required",
                "baseUrl": "https://api.example.com", "keyUrl": "https://example.com/key",
                "docsUrl": "https://example.com/docs", "sources": ["https://example.com/pricing"],
                "models": [{
                    "id": "example-model", "name": "Example Model", "context": "Unknown",
                    "limits": "Trial only", "modalities": ["text"],
                    "baseUrl": "https://api.example.com", "model": "example-model",
                    "apiStyle": "openai", "free": True, "accessType": "trial",
                    "accessLabel": "Temporary trial"
                }]
            }]
        }
        errors = validator.validate(catalogue)
        self.assertTrue(any("free must be false" in error for error in errors))

    def test_rejects_non_https_source(self):
        catalogue = {
            "lastRefreshed": "2026-12-22",
            "providers": [{
                "id": "example", "name": "Example", "status": "free_tier",
                "freeLabel": "Free tier", "signup": "Account", "card": "No card",
                "baseUrl": "https://api.example.com", "keyUrl": "https://example.com/key",
                "docsUrl": "https://example.com/docs", "sources": ["http://example.com/pricing"],
                "models": [{
                    "id": "example-model", "name": "Example Model", "context": "Unknown",
                    "limits": "Rate limited", "modalities": ["text"],
                    "baseUrl": "https://api.example.com", "model": "example-model",
                    "apiStyle": "openai", "free": True, "accessType": "free_tier",
                    "accessLabel": "Recurring free tier"
                }]
            }]
        }
        errors = validator.validate(catalogue)
        self.assertTrue(any("sources[0] must be an HTTPS URL" in error for error in errors))


if __name__ == "__main__":
    unittest.main()

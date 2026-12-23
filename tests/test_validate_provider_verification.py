import copy
import unittest

from scripts.validate_provider_verification import validate


PROVIDERS = {"providers": [{"id": "alpha"}, {"id": "beta"}]}
BASE = {
    "schemaVersion": 1,
    "policy": {"expiryDays": 30},
    "providers": [
        {"providerId": pid, "documentationStatus": "listed_not_reviewed",
         "endpointStatus": "not_tested", "freeAccessStatus": "not_tested",
         "verification": {"lastReviewedAt": None, "lastEndpointTestAt": None,
                          "lastFreeAccessReviewAt": None, "testedModelIds": [],
                          "protocol": None, "region": None,
                          "evidenceUrls": ["https://example.com/docs"], "reviewerNotes": ""}}
        for pid in ("alpha", "beta")
    ],
}


class ProviderVerificationTests(unittest.TestCase):
    def test_initial_unverified_registry_is_valid(self):
        self.assertEqual(validate(copy.deepcopy(BASE), PROVIDERS), [])

    def test_missing_provider_record_is_rejected(self):
        data = copy.deepcopy(BASE)
        data["providers"].pop()
        self.assertTrue(any("missing provider" in e for e in validate(data, PROVIDERS)))

    def test_non_https_evidence_is_rejected(self):
        data = copy.deepcopy(BASE)
        data["providers"][0]["verification"]["evidenceUrls"] = ["http://example.com/docs"]
        self.assertTrue(any("HTTPS" in e for e in validate(data, PROVIDERS)))

    def test_passed_endpoint_requires_auditable_test_metadata(self):
        data = copy.deepcopy(BASE)
        data["providers"][0]["endpointStatus"] = "passed"
        self.assertTrue(any("passed endpoint requires" in e for e in validate(data, PROVIDERS)))

    def test_verified_free_access_requires_review_date(self):
        data = copy.deepcopy(BASE)
        data["providers"][0]["freeAccessStatus"] = "verified"
        self.assertTrue(any("verified free access requires" in e for e in validate(data, PROVIDERS)))

    def test_unknown_provider_is_rejected(self):
        data = copy.deepcopy(BASE)
        data["providers"][0]["providerId"] = "not-in-catalogue"
        self.assertTrue(any("not present" in e for e in validate(data, PROVIDERS)))


if __name__ == "__main__":
    unittest.main()

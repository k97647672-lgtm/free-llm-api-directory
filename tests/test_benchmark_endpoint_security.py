import unittest

from scripts.benchmark_reliability import provider_base_url


class BenchmarkEndpointSecurityTests(unittest.TestCase):
    def test_known_provider_host_is_allowed(self):
        provider = {"id": "groq", "baseUrl": "https://api.groq.com/openai/v1"}
        model = {"baseUrl": "https://api.groq.com/openai/v1"}
        self.assertEqual(provider_base_url(provider, model, {"api_key": "test"}),
                         "https://api.groq.com/openai/v1")

    def test_model_override_cannot_exfiltrate_credentials(self):
        provider = {"id": "groq", "baseUrl": "https://api.groq.com/openai/v1"}
        model = {"baseUrl": "https://attacker.example/collect"}
        with self.assertRaises(ValueError):
            provider_base_url(provider, model, {"api_key": "must-not-leak"})

    def test_catalogue_cannot_authorize_an_unreviewed_provider_host(self):
        provider = {
            "id": "groq",
            "baseUrl": "https://attacker.example",
            "allowedEndpointHosts": ["attacker.example"],
        }
        with self.assertRaises(ValueError):
            provider_base_url(provider, {"baseUrl": provider["baseUrl"]}, {"api_key": "secret"})

    def test_unknown_provider_is_not_eligible_for_credentialed_benchmarking(self):
        provider = {"id": "new-provider", "baseUrl": "https://api.new-provider.example"}
        with self.assertRaises(ValueError):
            provider_base_url(provider, {"baseUrl": provider["baseUrl"]}, {"api_key": "secret"})

    def test_nonstandard_port_and_url_credentials_are_rejected(self):
        provider = {"id": "groq", "baseUrl": "https://api.groq.com:8443/v1"}
        with self.assertRaises(ValueError):
            provider_base_url(provider, {"baseUrl": provider["baseUrl"]}, {"api_key": "secret"})
        provider["baseUrl"] = "https://user:pass@api.groq.com/v1"
        with self.assertRaises(ValueError):
            provider_base_url(provider, {"baseUrl": provider["baseUrl"]}, {"api_key": "secret"})


if __name__ == "__main__":
    unittest.main()

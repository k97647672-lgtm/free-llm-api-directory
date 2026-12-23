import copy
import json
import unittest
from urllib.parse import urlparse

from scripts.test_provider_endpoint import (
    ALLOWED_HOSTS,
    apply_test_result,
    build_request,
    resolve_model,
    run_endpoint_test,
)


CATALOGUE = {
    "providers": [
        {
            "id": "alpha",
            "name": "Alpha",
            "baseUrl": "https://api.example.com/v1",
            "apiKeyRequired": True,
            "models": [
                {"id": "alpha-model", "model": "alpha-model", "apiStyle": "openai",
                 "baseUrl": "https://api.example.com/v1"}
            ],
        },
        {
            "id": "google-ai-studio",
            "name": "Google",
            "baseUrl": "https://generativelanguage.googleapis.com/v1beta",
            "models": [
                {"id": "gemini-test", "model": "gemini-test", "apiStyle": "google",
                 "baseUrl": "https://generativelanguage.googleapis.com/v1beta"}
            ],
        },
    ]
}
REGISTRY = {
    "providers": [
        {"providerId": "alpha", "documentationStatus": "reviewed",
         "endpointStatus": "not_tested", "freeAccessStatus": "not_tested",
         "verification": {"lastEndpointTestAt": None, "testedModelIds": [],
                          "protocol": None, "region": None}},
    ]
}


class ProviderEndpointTesterTests(unittest.TestCase):
    def test_resolves_only_exact_catalogue_model_id(self):
        provider, model = resolve_model(CATALOGUE, "alpha", "alpha-model")
        self.assertEqual(provider["id"], "alpha")
        self.assertEqual(model["model"], "alpha-model")

    def test_rejects_unknown_provider_or_model(self):
        with self.assertRaises(ValueError):
            resolve_model(CATALOGUE, "missing", "alpha-model")
        with self.assertRaises(ValueError):
            resolve_model(CATALOGUE, "alpha", "not-a-model")

    def test_openai_request_has_single_small_non_streaming_payload(self):
        provider, model = resolve_model(CATALOGUE, "alpha", "alpha-model")
        ALLOWED_HOSTS["alpha"] = {"api.example.com"}
        try:
            request = build_request(provider, model, {"api_key": "secret-value"})
        finally:
            ALLOWED_HOSTS.pop("alpha", None)
        payload = json.loads(request.data)
        self.assertEqual(request.method, "POST")
        self.assertEqual(payload["max_tokens"], 32)
        self.assertFalse(payload["stream"])
        self.assertEqual(len(payload["messages"]), 1)
        self.assertNotIn("secret-value", request.full_url)
        self.assertEqual(urlparse(request.full_url).scheme, "https")

    def test_google_key_is_sent_in_header_not_url(self):
        provider, model = resolve_model(CATALOGUE, "google-ai-studio", "gemini-test")
        request = build_request(provider, model, {"api_key": "secret-value"})
        self.assertEqual(request.get_header("X-goog-api-key"), "secret-value")
        self.assertNotIn("secret-value", request.full_url)
        payload = json.loads(request.data)
        self.assertEqual(payload["generationConfig"]["maxOutputTokens"], 32)

    def test_rejects_http_and_unapproved_hosts(self):
        provider, model = resolve_model(CATALOGUE, "alpha", "alpha-model")
        ALLOWED_HOSTS["alpha"] = {"api.example.com"}
        try:
            model["baseUrl"] = "http://api.example.com/v1"
            with self.assertRaises(ValueError):
                build_request(provider, model, {"api_key": "secret-value"})
            model["baseUrl"] = "https://attacker.example/v1"
            with self.assertRaises(ValueError):
                build_request(provider, model, {"api_key": "secret-value"})
        finally:
            ALLOWED_HOSTS.pop("alpha", None)

    def test_unapproved_run_never_calls_transport(self):
        calls = []
        with self.assertRaises(PermissionError):
            run_endpoint_test(CATALOGUE, "alpha", "alpha-model", {}, approved=False,
                              transport=lambda request: calls.append(request))
        self.assertEqual(calls, [])

    def test_result_updates_endpoint_only_and_never_free_access(self):
        registry = copy.deepcopy(REGISTRY)
        apply_test_result(
            registry, "alpha", "alpha-model",
            {"status": "passed", "httpStatus": 200, "latencyMs": 123,
             "protocol": "openai", "errorClass": None},
            tested_at="2026-12-23T00:00:00Z",
        )
        record = registry["providers"][0]
        self.assertEqual(record["endpointStatus"], "passed")
        self.assertEqual(record["freeAccessStatus"], "not_tested")
        self.assertEqual(record["verification"]["testedModelIds"], ["alpha-model"])
        self.assertEqual(record["verification"]["lastEndpointTestResult"]["requestCount"], 1)
        self.assertNotIn("response", json.dumps(registry).lower())
        self.assertNotIn("secret-value", json.dumps(registry))


    def test_rejects_nonstandard_https_ports(self):
        provider, model = resolve_model(CATALOGUE, "alpha", "alpha-model")
        ALLOWED_HOSTS["alpha"] = {"api.example.com"}
        try:
            model["baseUrl"] = "https://api.example.com:8443/v1"
            with self.assertRaises(ValueError):
                build_request(provider, model, {"api_key": "secret-value"})
        finally:
            ALLOWED_HOSTS.pop("alpha", None)

    def test_approved_run_sends_exactly_one_request_and_does_not_return_sensitive_content(self):
        calls = []
        api_key = "secret-provider-key"
        response_text = "private model response must not be retained"

        def transport(request):
            calls.append(request)
            self.assertEqual(request.get_header("Authorization"), f"Bearer {api_key}")
            body = json.dumps({"choices": [{"message": {"content": response_text}}]}).encode()
            return 200, body, 87

        ALLOWED_HOSTS["alpha"] = {"api.example.com"}
        try:
            result = run_endpoint_test(
                CATALOGUE, "alpha", "alpha-model",
                {"alpha": {"api_key": api_key}}, approved=True, transport=transport,
            )
        finally:
            ALLOWED_HOSTS.pop("alpha", None)

        self.assertEqual(len(calls), 1)
        self.assertEqual(result["requestCount"], 1)
        self.assertEqual(result["status"], "passed")
        serialized = json.dumps(result)
        self.assertNotIn(api_key, serialized)
        self.assertNotIn(response_text, serialized)


if __name__ == "__main__":
    unittest.main()

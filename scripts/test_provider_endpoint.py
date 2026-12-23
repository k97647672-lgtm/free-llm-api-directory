#!/usr/bin/env python3
"""Run one manually approved, quota-bounded provider endpoint check."""

from __future__ import annotations

import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener

ROOT = Path(__file__).resolve().parents[1]
CATALOGUE_PATH = ROOT / "providers.json"
REGISTRY_PATH = ROOT / "provider-verification.json"
TIMEOUT_SECONDS = 15
MAX_OUTPUT_TOKENS = 32
MAX_RESPONSE_BYTES = 65536
TEST_PROMPT = "Reply with exactly: DIRECTORY_ENDPOINT_TEST_OK"

# Provider IDs and hostnames are an SSRF guard. Never accept an arbitrary URL
# from workflow inputs or credentials; endpoint URLs come only from providers.json.
ALLOWED_HOSTS = {
    "google-ai-studio": {"generativelanguage.googleapis.com"},
    "openrouter": {"openrouter.ai"},
    "groq": {"api.groq.com"},
    "cerebras": {"api.cerebras.ai"},
    "nvidia": {"integrate.api.nvidia.com"},
    "cloudflare-workers-ai": {"api.cloudflare.com"},
    "cohere": {"api.cohere.ai"},
    "kilo-ai-gateway": {"ai-gateway.kilo.ai"},
    "alibaba-model-studio": {"dashscope-intl.aliyuncs.com"},
}


class NoRedirectHandler(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def resolve_model(catalogue: dict, provider_id: str, model_id: str) -> tuple[dict, dict]:
    providers = catalogue.get("providers")
    if not isinstance(providers, list):
        raise ValueError("Provider catalogue is malformed.")
    provider = next((item for item in providers if item.get("id") == provider_id), None)
    if provider is None:
        raise ValueError("Unknown provider ID.")
    models = provider.get("models")
    if not isinstance(models, list):
        raise ValueError("Provider has no model catalogue.")
    model = next((item for item in models if item.get("id") == model_id), None)
    if model is None:
        raise ValueError("Model ID must exactly match a model in providers.json.")
    if model.get("apiStyle") not in {"openai", "google"}:
        raise ValueError("This provider protocol is not supported by the bounded tester.")
    return provider, model


def build_request(provider: dict, model: dict, credential: dict) -> Request:
    provider_id = provider.get("id")
    base_url = model.get("baseUrl") or provider.get("baseUrl")
    if not isinstance(base_url, str) or not base_url.startswith("https://"):
        raise ValueError("Provider endpoint must use HTTPS.")
    parsed = urlparse(base_url)
    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError("Provider endpoint URL has an invalid port.") from exc
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or port not in (None, 443)
        or parsed.username is not None
        or parsed.password is not None
        or parsed.query
        or parsed.fragment
        or parsed.hostname not in ALLOWED_HOSTS.get(provider_id, set())
    ):
        raise ValueError("Provider endpoint must use HTTPS port 443 on the tester allowlist.")

    if "{account_id}" in base_url:
        account_id = credential.get("account_id")
        if provider_id != "cloudflare-workers-ai" or not isinstance(account_id, str) or not re.fullmatch(r"[A-Fa-f0-9]{32}", account_id):
            raise ValueError("A valid Cloudflare account_id is required in the secure credential entry.")
        base_url = base_url.replace("{account_id}", account_id)

    api_key = credential.get("api_key")
    if provider.get("apiKeyRequired", True) and (not isinstance(api_key, str) or not api_key.strip()):
        raise ValueError("Provider API key is missing from PROVIDER_TEST_CREDENTIALS.")
    if api_key is not None and not isinstance(api_key, str):
        raise ValueError("Credential entry is malformed.")

    style = model["apiStyle"]
    if style == "google":
        url = base_url.rstrip("/") + "/models/" + quote(model["model"], safe="") + ":generateContent"
        payload = {
            "contents": [{"parts": [{"text": TEST_PROMPT}]}],
            "generationConfig": {"temperature": 0, "maxOutputTokens": MAX_OUTPUT_TOKENS},
        }
    else:
        url = base_url.rstrip("/") + "/chat/completions"
        payload = {
            "model": model["model"],
            "messages": [{"role": "user", "content": TEST_PROMPT}],
            "temperature": 0,
            "max_tokens": MAX_OUTPUT_TOKENS,
            "stream": False,
        }

    headers = {"Content-Type": "application/json", "Accept": "application/json",
               "User-Agent": "free-llm-api-directory-endpoint-check/1.0"}
    if api_key:
        headers["X-goog-api-key" if style == "google" else "Authorization"] = (
            api_key if style == "google" else "Bearer " + api_key
        )
    return Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")


def _transport(request: Request) -> tuple[int, bytes, int]:
    opener = build_opener(NoRedirectHandler)
    started = time.monotonic()
    try:
        with opener.open(request, timeout=TIMEOUT_SECONDS) as response:
            body = response.read(MAX_RESPONSE_BYTES + 1)
            return response.status, body, round((time.monotonic() - started) * 1000)
    except HTTPError as exc:
        # Do not read or print provider error bodies; redirects are deliberately blocked.
        return exc.code, b"", round((time.monotonic() - started) * 1000)
    except (TimeoutError, URLError, OSError):
        raise


def _has_response_content(style: str, body: bytes) -> bool:
    if len(body) > MAX_RESPONSE_BYTES:
        return False
    try:
        payload = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return False
    if style == "google":
        candidates = payload.get("candidates") or []
        parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
        return any(isinstance(part.get("text"), str) and part["text"].strip() for part in parts)
    choices = payload.get("choices") or []
    if not choices:
        return False
    message = choices[0].get("message") or {}
    content = message.get("content")
    if isinstance(content, str):
        return bool(content.strip())
    if isinstance(content, list):
        return any(isinstance(part, dict) and isinstance(part.get("text"), str) and part["text"].strip()
                   for part in content)
    return False


def run_endpoint_test(
    catalogue: dict,
    provider_id: str,
    model_id: str,
    credentials: dict,
    *,
    approved: bool,
    transport=None,
) -> dict:
    if approved is not True:
        raise PermissionError("Explicit approval is required; no provider request was sent.")
    provider, model = resolve_model(catalogue, provider_id, model_id)
    credential = credentials.get(provider_id, {}) if isinstance(credentials, dict) else {}
    if not isinstance(credential, dict):
        raise ValueError("Credential entry must be an object.")
    request = build_request(provider, model, credential)
    sender = transport or _transport
    started = time.monotonic()
    try:
        http_status, body, latency_ms = sender(request)
        passed = 200 <= http_status < 300 and _has_response_content(model["apiStyle"], body)
        error_class = None if passed else ("http_error" if not 200 <= http_status < 300 else "invalid_or_empty_response")
    except TimeoutError:
        http_status, latency_ms, passed, error_class = None, round((time.monotonic() - started) * 1000), False, "timeout"
    except (URLError, OSError):
        http_status, latency_ms, passed, error_class = None, round((time.monotonic() - started) * 1000), False, "network_error"
    return {
        "status": "passed" if passed else "failed",
        "httpStatus": http_status,
        "latencyMs": latency_ms,
        "protocol": model["apiStyle"],
        "errorClass": error_class,
        "requestCount": 1,
        "timeoutSeconds": TIMEOUT_SECONDS,
        "maxOutputTokens": MAX_OUTPUT_TOKENS,
        "runId": os.environ.get("GITHUB_RUN_ID") or "local-manual-run",
    }


def apply_test_result(registry: dict, provider_id: str, model_id: str, result: dict, tested_at: str) -> None:
    records = registry.get("providers", [])
    record = next((item for item in records if item.get("providerId") == provider_id), None)
    if record is None:
        raise ValueError("Provider is missing from provider-verification.json.")
    verification = record.setdefault("verification", {})
    record["endpointStatus"] = result["status"]
    verification["lastEndpointTestAt"] = tested_at
    verification["testedModelIds"] = list(dict.fromkeys(
        (verification.get("testedModelIds") or []) + [model_id]
    ))[-50:]
    verification["protocol"] = result["protocol"]
    verification["region"] = "unknown"
    verification["lastEndpointTestResult"] = {
        "status": result["status"],
        "httpStatus": result["httpStatus"],
        "latencyMs": result["latencyMs"],
        "errorClass": result["errorClass"],
        "requestCount": 1,
        "timeoutSeconds": TIMEOUT_SECONDS,
        "maxOutputTokens": MAX_OUTPUT_TOKENS,
        "regionSource": "github_hosted_runner_unverified",
        "runId": result.get("runId", "unknown"),
    }


def main() -> int:
    if os.environ.get("ENDPOINT_TEST_APPROVED", "").lower() != "true":
        raise SystemExit("Explicit approval is required. No provider request was sent.")
    provider_id = os.environ.get("ENDPOINT_TEST_PROVIDER_ID", "")
    model_id = os.environ.get("ENDPOINT_TEST_MODEL_ID", "")
    try:
        credentials = json.loads(os.environ.get("PROVIDER_TEST_CREDENTIALS", "{}"))
        catalogue = json.loads(CATALOGUE_PATH.read_text(encoding="utf-8"))
        registry = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        raise SystemExit("Required catalogue, verification registry, or credential JSON is unavailable.")
    if not isinstance(credentials, dict):
        raise SystemExit("PROVIDER_TEST_CREDENTIALS must be a JSON object keyed by provider ID.")
    result = run_endpoint_test(catalogue, provider_id, model_id, credentials, approved=True)
    apply_test_result(registry, provider_id, model_id, result,
                      datetime.now(timezone.utc).date().isoformat())
    REGISTRY_PATH.write_text(json.dumps(registry, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({
        "providerId": provider_id, "modelId": model_id, "status": result["status"],
        "httpStatus": result["httpStatus"], "latencyMs": result["latencyMs"],
        "errorClass": result["errorClass"], "requestCount": 1,
        "note": "No API key, prompt, response text, or raw provider error body was stored.",
    }, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

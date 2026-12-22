#!/usr/bin/env python3
"""Opt-in, bounded reliability benchmarks for eligible hosted API models.

No credentials or response text are written to results. Only models classified
as recurring/free model access are eligible. The runner is disabled unless
BENCHMARK_ENABLED=true and credentials are supplied through an environment
variable (never a repository file).
"""
from __future__ import annotations

import json
import os
import statistics
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
CATALOGUE = ROOT / "providers.json"
OUTPUT = ROOT / "benchmarks" / "latest.json"
SYNTHETIC_PROMPT = 'Reply with exactly this text and nothing else: BENCHMARK_OK'
MARKER = "BENCHMARK_OK"
ELIGIBLE_ACCESS = {"free_model", "free_tier"}


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def load_credentials() -> dict[str, dict[str, str]]:
    raw = os.environ.get("BENCHMARK_CREDENTIALS", "")
    if not raw:
        return {}
    value = json.loads(raw)
    if not isinstance(value, dict):
        raise ValueError("BENCHMARK_CREDENTIALS must be a JSON object keyed by provider ID")
    clean: dict[str, dict[str, str]] = {}
    for provider_id, fields in value.items():
        if isinstance(fields, dict):
            clean[str(provider_id)] = {
                str(k): str(v) for k, v in fields.items()
                if k in {"api_key", "account_id"} and isinstance(v, (str, int))
            }
    return clean


def eligible_models(catalogue: dict[str, Any], credentials: dict[str, dict[str, str]]) -> list[dict[str, Any]]:
    selected = {x.strip() for x in os.environ.get("BENCHMARK_PROVIDER_IDS", "").split(",") if x.strip()}
    models = []
    for provider in catalogue.get("providers", []):
        if selected and provider.get("id") not in selected:
            continue
        auth = credentials.get(provider.get("id", ""), {})
        for model in provider.get("models", []):
            if model.get("free") is not True or model.get("accessType") not in ELIGIBLE_ACCESS:
                continue
            if model.get("apiStyle") not in {"openai", "google"}:
                continue
            if provider.get("apiKeyRequired") is not False and not auth.get("api_key"):
                continue
            if provider.get("accountIdRequired") and not auth.get("account_id"):
                continue
            models.append({"provider": provider, "model": model, "auth": auth})
    return models


def request_once(item: dict[str, Any], timeout: float) -> dict[str, Any]:
    provider, model, auth = item["provider"], item["model"], item["auth"]
    base = str(model.get("baseUrl") or provider.get("baseUrl") or "").rstrip("/")
    if provider.get("accountIdRequired"):
        base = base.replace("{account_id}", auth["account_id"])
    api_key = auth.get("api_key", "")
    style = model.get("apiStyle")
    if style == "google":
        url = f"{base}/models/{model['model']}:generateContent"
        payload = {"contents": [{"parts": [{"text": SYNTHETIC_PROMPT}]}],
                   "generationConfig": {"temperature": 0, "maxOutputTokens": 32}}
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["x-goog-api-key"] = api_key
    else:
        url = base + "/chat/completions"
        payload = {"model": model["model"],
                   "messages": [{"role": "user", "content": SYNTHETIC_PROMPT}],
                   "temperature": 0, "max_tokens": 32}
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = "Bearer " + api_key
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            raw = response.read(1_000_000)
            elapsed = (time.perf_counter() - started) * 1000
            parsed = json.loads(raw.decode("utf-8"))
            if style == "google":
                parts = parsed.get("candidates", [{}])[0].get("content", {}).get("parts", [])
                text = " ".join(str(p.get("text", "")) for p in parts)
            else:
                text = parsed.get("choices", [{}])[0].get("message", {}).get("content", "")
                if isinstance(text, list):
                    text = " ".join(str(p.get("text", "")) for p in text if isinstance(p, dict))
            return {"ok": 200 <= response.status < 300, "latency_ms": round(elapsed, 2),
                    "integrity": MARKER in str(text), "http_status": response.status,
                    "error_class": None, "response_chars": len(str(text))}
    except urllib.error.HTTPError as exc:
        elapsed = (time.perf_counter() - started) * 1000
        # Never persist response bodies: provider errors can echo sensitive metadata.
        return {"ok": False, "latency_ms": round(elapsed, 2), "integrity": False,
                "http_status": exc.code, "error_class": "http_error", "response_chars": 0}
    except (TimeoutError, urllib.error.URLError) as exc:
        elapsed = (time.perf_counter() - started) * 1000
        reason = getattr(exc, "reason", exc)
        kind = "timeout" if isinstance(reason, TimeoutError) or "timed out" in str(reason).lower() else "network_error"
        return {"ok": False, "latency_ms": round(elapsed, 2), "integrity": False,
                "http_status": None, "error_class": kind, "response_chars": 0}
    except (json.JSONDecodeError, UnicodeDecodeError):
        elapsed = (time.perf_counter() - started) * 1000
        return {"ok": False, "latency_ms": round(elapsed, 2), "integrity": False,
                "http_status": None, "error_class": "invalid_json", "response_chars": 0}


def percentile(values: list[float], pct: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    index = max(0, min(len(ordered) - 1, round((len(ordered) - 1) * pct)))
    return round(ordered[index], 2)


def summarize(item: dict[str, Any], samples: list[dict[str, Any]]) -> dict[str, Any]:
    successes = [s for s in samples if s["ok"]]
    latencies = [s["latency_ms"] for s in successes]
    integrity_rate = sum(s["integrity"] for s in successes) / len(successes) if successes else 0
    availability = len(successes) / len(samples) if samples else 0
    median = statistics.median(latencies) if latencies else None
    p95 = percentile(latencies, .95)
    # Transparent 100-point score: availability 40, latency 25, stability 20, integrity 15.
    availability_points = 40 * availability
    latency_points = 25 * (max(0, min(1, 1 - (median or 30000) / 10000)) if median is not None else 0)
    spread = (statistics.pstdev(latencies) / median) if len(latencies) > 1 and median else (0 if len(latencies) == 1 else 1)
    # A single successful sample cannot establish repeatability; do not award stability points.
    stability_points = 20 * max(0, min(1, 1 - spread)) if len(latencies) >= 2 else 0
    integrity_points = 15 * integrity_rate
    score = round(availability_points + latency_points + stability_points + integrity_points, 1)
    count = len(samples)
    confidence = "low" if count < 5 else "moderate" if count < 20 else "higher"
    return {
        "providerId": item["provider"]["id"], "providerName": item["provider"]["name"],
        "modelId": item["model"]["id"], "modelName": item["model"]["name"],
        "model": item["model"]["model"], "accessType": item["model"]["accessType"],
        "sampleCount": count, "successCount": len(successes),
        "availabilityPct": round(availability * 100, 1),
        "medianLatencyMs": round(median, 2) if median is not None else None,
        "p95LatencyMs": p95, "integrityPct": round(integrity_rate * 100, 1),
        "score": score, "confidence": confidence,
        "errorClasses": sorted({s["error_class"] for s in samples if s["error_class"]}),
        "lastTestedAt": utc_now(),
        "scoreBreakdown": {"availability": round(availability_points, 1),
                           "latency": round(latency_points, 1),
                           "stability": round(stability_points, 1),
                           "responseIntegrity": round(integrity_points, 1)}
    }


def run() -> dict[str, Any]:
    if os.environ.get("BENCHMARK_ENABLED", "").lower() != "true":
        raise SystemExit("Benchmark disabled. Set BENCHMARK_ENABLED=true only for an explicitly approved run.")
    credentials = load_credentials()
    catalogue = json.loads(CATALOGUE.read_text(encoding="utf-8"))
    candidates = eligible_models(catalogue, credentials)
    if not candidates:
        raise SystemExit("No eligible models have credentials configured. Add BENCHMARK_CREDENTIALS for at least one recurring-free provider.")
    repeats = max(1, min(int(os.environ.get("BENCHMARK_REPEATS", "1")), 10))
    max_calls = max(1, min(int(os.environ.get("BENCHMARK_MAX_CALLS", "10")), 100))
    repeats = min(repeats, max_calls)
    timeout = max(3.0, min(float(os.environ.get("BENCHMARK_TIMEOUT_SECONDS", "20")), 60.0))
    pause = max(0.0, min(float(os.environ.get("BENCHMARK_PAUSE_SECONDS", "2")), 30.0))
    results = []
    calls = 0
    for item in candidates:
        if calls + repeats > max_calls:
            break
        samples = []
        for index in range(repeats):
            samples.append(request_once(item, timeout))
            calls += 1
            if index + 1 < repeats and pause:
                time.sleep(pause)
        results.append(summarize(item, samples))
    results.sort(key=lambda x: (-x["score"], -x["availabilityPct"], x["medianLatencyMs"] or 10**9))
    successful = sum(r["successCount"] > 0 for r in results)
    return {
        "schemaVersion": 1, "generatedAt": utc_now(), "runMode": "authenticated_synthetic_canary",
        "method": {"prompt": "Fixed synthetic marker prompt; no user content",
                   "scoreWeights": {"availability": 40, "latency": 25, "stability": 20, "responseIntegrity": 15},
                   "latencyReferenceMs": 10000, "timeoutSeconds": timeout,
                   "repeatsPerModel": repeats, "maxCalls": max_calls,
                   "note": "Scores are small-sample canary evidence, not an SLA or universal model-quality benchmark."},
        "summary": {"callsMade": calls, "testedModels": len(results),
                    "successfulModels": successful, "failedModels": len(results) - successful},
        "results": results,
        "notice": "Only explicitly eligible recurring-free models with configured credentials are tested. Provider quotas may be consumed. No response text or credentials are stored."
    }


if __name__ == "__main__":
    data = run()
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(data["summary"], indent=2))

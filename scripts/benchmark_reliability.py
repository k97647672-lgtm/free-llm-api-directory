#!/usr/bin/env python3
"""Opt-in, bounded synthetic reliability and task-quality benchmarks.

Credentials and response text stay in memory and are never written to reports.
Only recurring-free models with explicit credentials are eligible. No live calls
are made unless BENCHMARK_ENABLED=true is set by the manually approved workflow.
"""
from __future__ import annotations

import json
import os
import re
import statistics
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlparse

ROOT = Path(__file__).resolve().parents[1]
CATALOGUE = ROOT / "providers.json"
OUTPUT = ROOT / "benchmarks" / "latest.json"
HISTORY = ROOT / "benchmarks" / "history.json"
ARCHIVE = ROOT / "benchmarks" / "history"
SUITE_FILE = ROOT / "benchmarks" / "task_suites" / "default.json"
SUPPORTED_EVALUATORS = {"exact", "number", "json"}
# Code-reviewed host allowlist: never derive credential destinations from the catalogue.
TRUSTED_BENCHMARK_HOSTS = {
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


def load_task_suite(path: Path = SUITE_FILE) -> dict[str, Any]:
    """Load a versioned, data-driven task suite; no provider/model list lives here."""
    suite = json.loads(path.read_text(encoding="utf-8"))
    tasks = suite.get("tasks")
    weights = suite.get("scoreWeights")
    if not isinstance(tasks, list) or not tasks:
        raise ValueError("Benchmark suite must define a non-empty tasks array")
    ids = [task.get("id") for task in tasks if isinstance(task, dict)]
    if len(ids) != len(tasks) or any(not isinstance(task_id, str) or not task_id for task_id in ids):
        raise ValueError("Every benchmark task must have a non-empty string ID")
    if len(set(ids)) != len(ids):
        raise ValueError("Benchmark task IDs must be unique")
    for task in tasks:
        if task.get("kind") not in SUPPORTED_EVALUATORS or not isinstance(task.get("prompt"), str) or not task["prompt"]:
            raise ValueError("Each task needs a prompt and a supported evaluator")
        if "expected" not in task:
            raise ValueError("Each task needs an expected value")
    if not isinstance(weights, dict) or not weights or any(
        not isinstance(value, (int, float)) or value < 0 for value in weights.values()
    ) or round(sum(weights.values()), 6) != 100:
        raise ValueError("Benchmark score weights must be non-negative and sum to 100")
    eligibility = suite.get("eligibility", {})
    for field in ("accessTypes", "apiStyles"):
        values = eligibility.get(field)
        if not isinstance(values, list) or not values or any(not isinstance(value, str) or not value for value in values):
            raise ValueError("eligibility." + field + " must be a non-empty string array")
    latency_reference = suite.get("latencyReferenceMs")
    if not isinstance(latency_reference, (int, float)) or latency_reference <= 0:
        raise ValueError("latencyReferenceMs must be a positive number")
    if not isinstance(suite.get("suiteVersion"), int) or suite["suiteVersion"] < 1:
        raise ValueError("suiteVersion must be a positive integer")
    return suite


SUITE = load_task_suite()
ELIGIBLE_ACCESS = set(SUITE["eligibility"]["accessTypes"])
SUPPORTED_API_STYLES = set(SUITE["eligibility"]["apiStyles"])
TASKS = SUITE["tasks"]
SCORE_WEIGHTS = SUITE["scoreWeights"]
SUITE_VERSION = SUITE["suiteVersion"]
LATENCY_REFERENCE_MS = SUITE["latencyReferenceMs"]


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def run_id() -> str:
    workflow_run = os.environ.get("GITHUB_RUN_ID")
    return workflow_run or datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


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
    selected_providers = {x.strip() for x in os.environ.get("BENCHMARK_PROVIDER_IDS", "").split(",") if x.strip()}
    selected_models = {x.strip() for x in os.environ.get("BENCHMARK_MODEL_IDS", "").split(",") if x.strip()}
    models = []
    for provider in catalogue.get("providers", []):
        if selected_providers and provider.get("id") not in selected_providers:
            continue
        auth = credentials.get(provider.get("id", ""), {})
        for model in provider.get("models", []):
            if selected_models and model.get("id") not in selected_models and model.get("model") not in selected_models:
                continue
            if model.get("free") is not True or model.get("accessType") not in ELIGIBLE_ACCESS:
                continue
            if model.get("apiStyle") not in SUPPORTED_API_STYLES:
                continue
            if provider.get("apiKeyRequired") is not False and not auth.get("api_key"):
                continue
            if provider.get("accountIdRequired") and not auth.get("account_id"):
                continue
            models.append({"provider": provider, "model": model, "auth": auth})
    return models


def provider_base_url(provider: dict[str, Any], model: dict[str, Any], auth: dict[str, str]) -> str:
    """Resolve a catalogue endpoint only on a code-reviewed provider hostname."""
    allowed_hosts = TRUSTED_BENCHMARK_HOSTS.get(provider.get("id"))
    if not allowed_hosts:
        raise ValueError("provider is not approved for credentialed benchmarking")
    provider_base = str(provider.get("baseUrl") or "").rstrip("/")
    model_base = str(model.get("baseUrl") or provider_base).rstrip("/")
    trusted = urlparse(provider_base)
    parsed = urlparse(model_base)
    if (trusted.scheme != "https" or not trusted.hostname or trusted.username or trusted.password
            or trusted.port not in (None, 443) or trusted.query or trusted.fragment
            or trusted.hostname.lower() not in allowed_hosts):
        raise ValueError("provider baseUrl is not approved")
    trusted_path = trusted.path.rstrip("/")
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
            or parsed.port not in (None, 443) or parsed.query or parsed.fragment
            or parsed.hostname.lower() not in allowed_hosts
            or "." not in parsed.hostname or parsed.hostname.lower() in {"localhost", "localhost.localdomain"}
            or (trusted_path and parsed.path.rstrip("/") != trusted_path
                and not parsed.path.startswith(trusted_path + "/"))):
        raise ValueError("model endpoint host or path is not approved for this provider")
    if provider.get("accountIdRequired"):
        if not auth.get("account_id"):
            raise ValueError("missing account identifier")
        model_base = model_base.replace("{account_id}", quote(auth["account_id"], safe=""))
    if "{account_id}" in model_base:
        raise ValueError("provider endpoint contains an unresolved account identifier")
    return model_base


class NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Never forward provider credentials to a redirected host.
        return None


def extract_text(parsed: dict[str, Any], style: str) -> str:
    if style == "google":
        candidates = parsed.get("candidates") or []
        parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
        return " ".join(str(part.get("text", "")) for part in parts if isinstance(part, dict))
    choices = parsed.get("choices") or []
    message = choices[0].get("message", {}) if choices else {}
    value = message.get("content", "")
    if isinstance(value, list):
        return " ".join(str(part.get("text", "")) for part in value if isinstance(part, dict))
    return str(value or "")


def evaluate_task(task: dict[str, Any], answer: str) -> bool:
    value = answer.strip()
    if task["kind"] == "exact":
        return value.strip("`").strip() == task["expected"]
    if task["kind"] == "number":
        match = re.search(r"(?<![\w.])-?\d+(?:\.\d+)?", value.replace(",", ""))
        if not match:
            return False
        try:
            return float(match.group()) == float(task["expected"])
        except ValueError:
            return False
    if task["kind"] == "json":
        # Accept a plain JSON object only; no code fences or surrounding prose.
        try:
            parsed = json.loads(value)
        except json.JSONDecodeError:
            return False
        return isinstance(parsed, (dict, list)) and parsed == task["expected"]
    return False


def request_once(item: dict[str, Any], task: dict[str, Any], timeout: float) -> dict[str, Any]:
    provider, model, auth = item["provider"], item["model"], item["auth"]
    try:
        base = provider_base_url(provider, model, auth)
    except ValueError:
        return {"task_id": task["id"], "ok": False, "protocol_ok": False, "task_pass": False,
                "latency_ms": 0, "http_status": None, "error_class": "invalid_endpoint"}
    api_key = auth.get("api_key", "")
    style = model.get("apiStyle")
    if style == "google":
        url = f"{base}/models/{model['model']}:generateContent"
        payload = {"contents": [{"parts": [{"text": task["prompt"]}]}],
                   "generationConfig": {"temperature": 0, "maxOutputTokens": 96}}
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["x-goog-api-key"] = api_key
    else:
        url = base + "/chat/completions"
        payload = {"model": model["model"],
                   "messages": [{"role": "user", "content": task["prompt"]}],
                   "temperature": 0, "max_tokens": 96}
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = "Bearer " + api_key
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"),
                                 headers=headers, method="POST")
    started = time.perf_counter()
    try:
        with urllib.request.build_opener(NoRedirectHandler).open(req, timeout=timeout) as response:
            raw = response.read(1_000_000)
            elapsed = (time.perf_counter() - started) * 1000
            status = response.status
            try:
                parsed = json.loads(raw.decode("utf-8"))
                answer = extract_text(parsed, style)
            except (json.JSONDecodeError, UnicodeDecodeError):
                return {"task_id": task["id"], "ok": 200 <= status < 300,
                        "protocol_ok": False, "task_pass": False,
                        "latency_ms": round(elapsed, 2), "http_status": status,
                        "error_class": "invalid_json"}
            protocol_ok = bool(answer.strip())
            return {"task_id": task["id"], "ok": 200 <= status < 300,
                    "protocol_ok": protocol_ok,
                    "task_pass": evaluate_task(task, answer) if protocol_ok else False,
                    "latency_ms": round(elapsed, 2), "http_status": status,
                    "error_class": None if protocol_ok else "empty_or_malformed_response"}
    except urllib.error.HTTPError as exc:
        elapsed = (time.perf_counter() - started) * 1000
        return {"task_id": task["id"], "ok": False, "protocol_ok": False, "task_pass": False,
                "latency_ms": round(elapsed, 2), "http_status": exc.code, "error_class": "http_error"}
    except (TimeoutError, urllib.error.URLError) as exc:
        elapsed = (time.perf_counter() - started) * 1000
        reason = getattr(exc, "reason", exc)
        kind = "timeout" if isinstance(reason, TimeoutError) or "timed out" in str(reason).lower() else "network_error"
        return {"task_id": task["id"], "ok": False, "protocol_ok": False, "task_pass": False,
                "latency_ms": round(elapsed, 2), "http_status": None, "error_class": kind}
    except (json.JSONDecodeError, UnicodeDecodeError):
        elapsed = (time.perf_counter() - started) * 1000
        return {"task_id": task["id"], "ok": False, "protocol_ok": False, "task_pass": False,
                "latency_ms": round(elapsed, 2), "http_status": None, "error_class": "invalid_json"}


def percentile(values: list[float], pct: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    index = max(0, min(len(ordered) - 1, round((len(ordered) - 1) * pct)))
    return round(ordered[index], 2)


def summarize(item: dict[str, Any], samples: list[dict[str, Any]]) -> dict[str, Any]:
    successes = [sample for sample in samples if sample["ok"]]
    protocol_successes = [sample for sample in successes if sample["protocol_ok"]]
    latencies = [sample["latency_ms"] for sample in successes]
    availability = len(successes) / len(samples) if samples else 0
    protocol_rate = len(protocol_successes) / len(successes) if successes else 0
    task_rate = (sum(sample["task_pass"] for sample in protocol_successes) / len(protocol_successes)
                 if protocol_successes else 0)
    median = statistics.median(latencies) if latencies else None
    p95 = percentile(latencies, .95)
    # Compare repeatability within each task, not across different prompts.
    task_stability = []
    for task in TASKS:
        task_latencies = [sample["latency_ms"] for sample in successes
                          if sample["task_id"] == task["id"]]
        if len(task_latencies) >= 2:
            task_median = statistics.median(task_latencies)
            coefficient = statistics.pstdev(task_latencies) / task_median if task_median else 1
            task_stability.append(max(0, min(1, 1 - coefficient)))
    # A single sample per task cannot establish repeatability.
    stability_rate = statistics.mean(task_stability) if task_stability else 0
    availability_points = SCORE_WEIGHTS["availability"] * availability
    latency_points = SCORE_WEIGHTS["latency"] * (
        max(0, min(1, 1 - (median or LATENCY_REFERENCE_MS * 3) / LATENCY_REFERENCE_MS)) if median is not None else 0)
    stability_points = SCORE_WEIGHTS["stability"] * stability_rate
    protocol_points = SCORE_WEIGHTS["protocolIntegrity"] * protocol_rate
    task_points = SCORE_WEIGHTS["taskQuality"] * task_rate
    score = round(availability_points + latency_points + stability_points + protocol_points + task_points, 1)
    count = len(samples)
    confidence = "low" if count < 15 else "moderate" if count < 30 else "higher"
    task_results = {}
    for task in TASKS:
        task_samples = [sample for sample in samples if sample["task_id"] == task["id"]]
        valid = [sample for sample in task_samples if sample["protocol_ok"]]
        task_results[task["id"]] = {
            "attempts": len(task_samples),
            "passed": sum(sample["task_pass"] for sample in valid),
            "passPct": round(100 * sum(sample["task_pass"] for sample in valid) / len(valid), 1) if valid else None
        }
    return {
        "providerId": item["provider"]["id"], "providerName": item["provider"]["name"],
        "modelId": item["model"]["id"], "modelName": item["model"]["name"],
        "model": item["model"]["model"], "accessType": item["model"]["accessType"],
        "sampleCount": count, "successCount": len(successes),
        "availabilityPct": round(availability * 100, 1),
        "medianLatencyMs": round(median, 2) if median is not None else None,
        "p95LatencyMs": p95, "protocolIntegrityPct": round(protocol_rate * 100, 1),
        "taskPassPct": round(task_rate * 100, 1), "taskResults": task_results,
        "score": score, "confidence": confidence,
        "errorClasses": sorted({sample["error_class"] for sample in samples if sample["error_class"]}),
        "lastTestedAt": utc_now(),
        "scoreBreakdown": {
            "availability": round(availability_points, 1), "latency": round(latency_points, 1),
            "stability": round(stability_points, 1), "protocolIntegrity": round(protocol_points, 1),
            "taskQuality": round(task_points, 1)
        }
    }


def build_history_entry(data: dict[str, Any]) -> dict[str, Any]:
    return {
        "runId": data["runId"], "generatedAt": data["generatedAt"],
        "runMode": data["runMode"], "suiteVersion": data["method"]["suiteVersion"],
        "results": [{key: result.get(key) for key in (
            "providerId", "providerName", "modelId", "modelName", "score",
            "availabilityPct", "medianLatencyMs", "taskPassPct", "confidence", "sampleCount"
        )} for result in data["results"]]
    }


def persist_results(data: dict[str, Any]) -> None:
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    ARCHIVE.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    archive_file = ARCHIVE / f"{data['runId']}.json"
    archive_file.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    previous = json.loads(HISTORY.read_text(encoding="utf-8")) if HISTORY.exists() else {"schemaVersion": 1, "runs": []}
    previous.setdefault("runs", []).append(build_history_entry(data))
    previous["runs"] = previous["runs"][-50:]
    HISTORY.write_text(json.dumps(previous, indent=2) + "\n", encoding="utf-8")


def fair_repeats(candidate_count: int, max_calls: int, requested_repeats: int) -> int:
    if candidate_count < 1:
        return 0
    per_model_budget = max_calls // candidate_count
    return min(requested_repeats, per_model_budget // len(TASKS))


def run() -> dict[str, Any]:
    if os.environ.get("BENCHMARK_ENABLED", "").lower() != "true":
        raise SystemExit("Benchmark disabled. Explicit approval is required.")
    credentials = load_credentials()
    catalogue = json.loads(CATALOGUE.read_text(encoding="utf-8"))
    candidates = eligible_models(catalogue, credentials)
    if not candidates:
        raise SystemExit("No eligible recurring-free models have credentials configured.")
    repeats = max(1, min(int(os.environ.get("BENCHMARK_REPEATS", "3")), 10))
    max_calls = max(1, min(int(os.environ.get("BENCHMARK_MAX_CALLS", "100")), 300))
    timeout = max(3.0, min(float(os.environ.get("BENCHMARK_TIMEOUT_SECONDS", "20")), 60.0))
    pause = max(0.0, min(float(os.environ.get("BENCHMARK_PAUSE_SECONDS", "2")), 30.0))
    actual_repeats = fair_repeats(len(candidates), max_calls, repeats)
    if actual_repeats < 1:
        raise SystemExit(
            f"Budget of {max_calls} calls is too small to test {len(candidates)} models fairly. "
            "Select fewer providers/models or raise the approved call cap."
        )
    results = []
    calls = 0
    for item in candidates:
        samples = []
        for task in TASKS:
            for index in range(actual_repeats):
                samples.append(request_once(item, task, timeout))
                calls += 1
                if pause and (calls < len(candidates) * len(TASKS) * actual_repeats):
                    time.sleep(pause)
        results.append(summarize(item, samples))
    results.sort(key=lambda result: (-result["score"], -result["availabilityPct"],
                                     result["medianLatencyMs"] or 10**9))
    successful = sum(result["successCount"] > 0 for result in results)
    return {
        "schemaVersion": 2, "runId": run_id(), "generatedAt": utc_now(),
        "runMode": "authenticated_synthetic_canary",
        "method": {
            "suiteVersion": SUITE_VERSION, "taskIds": [task["id"] for task in TASKS],
            "scoreWeights": SCORE_WEIGHTS, "latencyReferenceMs": LATENCY_REFERENCE_MS,
            "timeoutSeconds": timeout, "repeatsPerTask": actual_repeats,
            "maxCalls": max_calls, "probe": {"id": os.environ.get("BENCHMARK_PROBE_ID", "github-hosted-default"), "region": os.environ.get("BENCHMARK_PROBE_REGION") or "unknown", "regionSource": "operator_declared_unverified"},
            "note": "Canary evidence only. Task suite is deterministic but not a comprehensive model-quality evaluation."
        },
        "summary": {"callsMade": calls, "testedModels": len(results),
                    "successfulModels": successful, "failedModels": len(results) - successful},
        "results": results,
        "notice": "Recurring-free catalogue entries only. API quotas may be consumed. No response text, prompts beyond the fixed suite, or credentials are stored."
    }


if __name__ == "__main__":
    report = run()
    persist_results(report)
    print(json.dumps(report["summary"], indent=2))

#!/usr/bin/env python3
"""Validate provider verification metadata without performing network requests."""

from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
PROVIDERS_PATH = ROOT / "providers.json"
VERIFICATION_PATH = ROOT / "provider-verification.json"
DOC_STATUSES = {"listed_not_reviewed", "reviewed", "stale"}
ENDPOINT_STATUSES = {"not_tested", "passed", "failed", "stale"}
FREE_STATUSES = {"not_tested", "verified", "not_eligible", "stale"}
DATE_FIELDS = ("lastReviewedAt", "lastEndpointTestAt", "lastFreeAccessReviewAt")
TEST_RESULT_FIELDS = {
    "status", "httpStatus", "latencyMs", "errorClass", "requestCount",
    "timeoutSeconds", "maxOutputTokens", "regionSource", "runId",
}


def valid_date(value: object) -> bool:
    if not isinstance(value, str):
        return False
    try:
        date.fromisoformat(value)
        return True
    except ValueError:
        return False


def https_url(value: object) -> bool:
    if not isinstance(value, str):
        return False
    parsed = urlparse(value)
    return parsed.scheme == "https" and bool(parsed.netloc)


def validate(data: object, provider_data: object) -> list[str]:
    errors: list[str] = []
    if not isinstance(data, dict):
        return ["verification root must be an object"]
    if data.get("schemaVersion") != 1:
        errors.append("schemaVersion must be 1")
    policy = data.get("policy")
    if not isinstance(policy, dict) or not isinstance(policy.get("expiryDays"), int) or policy["expiryDays"] < 1:
        errors.append("policy.expiryDays must be a positive integer")

    source_providers = provider_data.get("providers") if isinstance(provider_data, dict) else None
    if not isinstance(source_providers, list):
        return errors + ["providers.json must contain a providers array"]
    expected = {p.get("id") for p in source_providers if isinstance(p, dict)}
    records = data.get("providers")
    if not isinstance(records, list):
        return errors + ["providers must be an array"]
    seen: set[str] = set()
    for index, record in enumerate(records):
        label = f"providers[{index}]"
        if not isinstance(record, dict):
            errors.append(f"{label} must be an object")
            continue
        provider_id = record.get("providerId")
        if not isinstance(provider_id, str) or not provider_id:
            errors.append(f"{label}.providerId must be a non-empty string")
            continue
        if provider_id in seen:
            errors.append(f"{label}.providerId duplicates {provider_id!r}")
        seen.add(provider_id)
        if provider_id not in expected:
            errors.append(f"{label}.providerId {provider_id!r} is not present in providers.json")
        if record.get("documentationStatus") not in DOC_STATUSES:
            errors.append(f"{label}.documentationStatus is invalid")
        if record.get("endpointStatus") not in ENDPOINT_STATUSES:
            errors.append(f"{label}.endpointStatus is invalid")
        if record.get("freeAccessStatus") not in FREE_STATUSES:
            errors.append(f"{label}.freeAccessStatus is invalid")
        verification = record.get("verification")
        if not isinstance(verification, dict):
            errors.append(f"{label}.verification must be an object")
            continue
        for field in DATE_FIELDS:
            value = verification.get(field)
            if value is not None and not valid_date(value):
                errors.append(f"{label}.verification.{field} must be YYYY-MM-DD or null")
        evidence = verification.get("evidenceUrls")
        if not isinstance(evidence, list) or not evidence:
            errors.append(f"{label}.verification.evidenceUrls must be a non-empty array")
        elif not all(https_url(url) for url in evidence):
            errors.append(f"{label}.verification.evidenceUrls must contain only HTTPS URLs")
        models = verification.get("testedModelIds")
        if not isinstance(models, list) or not all(isinstance(x, str) and x.strip() for x in models):
            errors.append(f"{label}.verification.testedModelIds must be an array of non-empty strings")
        if record.get("endpointStatus") in {"passed", "failed"}:
            if not verification.get("lastEndpointTestAt") or not verification.get("protocol") or not models:
                errors.append(f"{label}: {record.get('endpointStatus')} endpoint requires test date, protocol and tested model IDs")
            result = verification.get("lastEndpointTestResult")
            if not isinstance(result, dict) or set(result) != TEST_RESULT_FIELDS:
                errors.append(f"{label}.verification.lastEndpointTestResult must contain only the approved sanitized audit fields")
            else:
                if result.get("status") != record.get("endpointStatus"):
                    errors.append(f"{label}.verification.lastEndpointTestResult.status must match endpointStatus")
                if result.get("requestCount") != 1 or result.get("timeoutSeconds") != 15 or result.get("maxOutputTokens") != 32:
                    errors.append(f"{label}.verification.lastEndpointTestResult must enforce one request, 15 seconds and 32 output tokens")
                http_status = result.get("httpStatus")
                if http_status is not None and (not isinstance(http_status, int) or not 100 <= http_status <= 599):
                    errors.append(f"{label}.verification.lastEndpointTestResult.httpStatus is invalid")
                latency = result.get("latencyMs")
                if not isinstance(latency, int) or latency < 0:
                    errors.append(f"{label}.verification.lastEndpointTestResult.latencyMs must be a non-negative integer")
                if not isinstance(result.get("regionSource"), str) or not result.get("regionSource"):
                    errors.append(f"{label}.verification.lastEndpointTestResult.regionSource is required")
                if not isinstance(result.get("runId"), str) or not result.get("runId"):
                    errors.append(f"{label}.verification.lastEndpointTestResult.runId is required")
                if result.get("errorClass") is not None and not isinstance(result.get("errorClass"), str):
                    errors.append(f"{label}.verification.lastEndpointTestResult.errorClass must be a string or null")
        if record.get("freeAccessStatus") == "verified":
            if not verification.get("lastFreeAccessReviewAt") or not evidence:
                errors.append(f"{label}: verified free access requires review date and evidence URLs")
    missing = expected - seen
    extra = seen - expected
    if missing:
        errors.append("missing provider verification records: " + ", ".join(sorted(missing)))
    if extra:
        errors.append("unknown provider verification records: " + ", ".join(sorted(extra)))
    return errors


def main() -> int:
    try:
        data = json.loads(VERIFICATION_PATH.read_text(encoding="utf-8"))
        provider_data = json.loads(PROVIDERS_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"ERROR: cannot read provider verification data: {exc}", file=sys.stderr)
        return 2
    errors = validate(data, provider_data)
    if errors:
        for error in errors:
            print("ERROR:", error)
        print(f"Provider verification validation failed with {len(errors)} error(s).")
        return 1
    print(f"Provider verification metadata valid: {len(data['providers'])} providers; no live API requests made.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

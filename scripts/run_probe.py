#!/usr/bin/env python3
"""Run one bounded benchmark on an independent host and submit a signed report."""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from urllib.parse import urlparse

from benchmark_reliability import persist_results, run


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def make_signature(secret: str, timestamp: str, body: bytes) -> str:
    return hmac.new(secret.encode("utf-8"), timestamp.encode("ascii") + b"\n" + body, hashlib.sha256).hexdigest()

def signed_upload(report: dict) -> dict:
    endpoint = os.environ.get("PROBE_INGEST_URL", "").strip()
    secret = os.environ.get("PROBE_REPORT_HMAC_SECRET", "")
    parsed = urlparse(endpoint)
    try:
        port = parsed.port
    except ValueError:
        raise SystemExit("PROBE_INGEST_URL contains an invalid port.") from None
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
            or port not in (None, 443) or parsed.path != "/v1/reports"
            or parsed.query or parsed.fragment):
        raise SystemExit("PROBE_INGEST_URL must be the exact HTTPS /v1/reports endpoint without query or fragment.")
    if not secret or len(secret) < 32:
        raise SystemExit("PROBE_REPORT_HMAC_SECRET must contain at least 32 characters.")
    body = json.dumps(report, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    timestamp = str(int(time.time()))
    signature = make_signature(secret, timestamp, body)
    request = urllib.request.Request(
        endpoint,
        data=body,
        headers={
            "Content-Type": "application/json",
            "X-Probe-Timestamp": timestamp,
            "X-Probe-Signature": signature,
        },
        method="POST",
    )
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=20) as response:
            if not 200 <= response.status < 300:
                raise SystemExit("Probe ingestion returned HTTP " + str(response.status))
            result = json.loads(response.read(16384).decode("utf-8"))
            if not isinstance(result, dict) or result.get("accepted") is not True:
                raise SystemExit("Probe ingestion returned an invalid acknowledgement.")
            return result
    except urllib.error.HTTPError as error:
        raise SystemExit("Probe ingestion returned HTTP " + str(error.code)) from None
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
        raise SystemExit("Probe upload failed. The sanitized local report was retained for retry.") from None


def main() -> None:
    probe_id = os.environ.get("BENCHMARK_PROBE_ID", "").strip()
    region = os.environ.get("BENCHMARK_PROBE_REGION", "").strip()
    if not re.fullmatch(r"[A-Za-z0-9._-]{1,80}", probe_id):
        raise SystemExit("Set BENCHMARK_PROBE_ID to a stable unique ID (letters, digits, dot, underscore, hyphen).")
    if not re.fullmatch(r"[A-Za-z0-9._-]{1,80}", region):
        raise SystemExit("Set BENCHMARK_PROBE_REGION to a descriptive region label.")
    if os.environ.get("BENCHMARK_ENABLED", "").lower() != "true":
        raise SystemExit("Set BENCHMARK_ENABLED=true only after approving bounded provider API calls.")
    report = run()
    report["runId"] = uuid.uuid4().hex
    report["method"]["probe"] = {
        "id": probe_id,
        "region": region,
        "regionSource": "operator_declared_unverified",
    }
    persist_results(report)
    result = signed_upload(report)
    print(json.dumps({"accepted": result.get("accepted"), "status": result.get("status"),
                      "probeId": probe_id, "runId": report["runId"]}, indent=2))


if __name__ == "__main__":
    main()

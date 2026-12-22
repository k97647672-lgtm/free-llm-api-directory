#!/usr/bin/env python3
"""Detect stale independent probes from observed report history; no probe allowlist."""
from __future__ import annotations

import argparse
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_INPUT = ROOT / "benchmarks" / "probes" / "inbox"
DEFAULT_OUTPUT = ROOT / "benchmarks" / "probes" / "health.json"


def parse_time(value: str) -> datetime:
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("Probe report timestamp must include a timezone")
    return parsed.astimezone(timezone.utc)


def build_health(reports: list[dict[str, Any]], stale_after_hours: float, now: datetime | None = None) -> dict[str, Any]:
    if stale_after_hours <= 0:\n        raise ValueError("stale_after_hours must be positive")\n    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    latest: dict[str, dict[str, Any]] = {}
    malformed = 0
    for report in reports:
        try:
            probe = report["method"]["probe"]
            probe_id = str(probe["id"])
            region = str(probe["region"])
            timestamp = parse_time(str(report["generatedAt"]))
            run_id = str(report["runId"])
            if not probe_id or not region or not run_id:
                raise ValueError("Missing probe identity")
        except (KeyError, TypeError, ValueError):
            malformed += 1
            continue
        previous = latest.get(probe_id)
        if previous is None or timestamp > previous["_timestamp"]:
            latest[probe_id] = {"probeId": probe_id, "region": region, "lastSeenAt": timestamp.isoformat(),
                                "lastRunId": run_id, "modelsReported": len(report.get("results", [])),
                                "_timestamp": timestamp}
    threshold = timedelta(hours=max(0.1, stale_after_hours))
    probes = []
    for probe in latest.values():
        age = max(timedelta(0), current - probe.pop("_timestamp"))
        probe["ageHours"] = round(age.total_seconds() / 3600, 2)
        probe["status"] = "stale" if age > threshold else "healthy"
        probes.append(probe)
    probes.sort(key=lambda item: (item["status"] != "stale", item["probeId"]))
    healthy = sum(item["status"] == "healthy" for item in probes)
    stale = len(probes) - healthy
    return {"schemaVersion": 1, "generatedAt": current.replace(microsecond=0).isoformat(),
            "staleAfterHours": stale_after_hours, "observedProbeCount": len(probes),
            "healthyProbeCount": healthy, "staleProbeCount": stale, "malformedReportCount": malformed,
            "probes": probes,
            "notice": "Health is based only on previously observed reports. A probe that has never reported cannot be detected. Region labels are operator-declared and unverified."}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", type=Path, default=DEFAULT_INPUT)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--stale-after-hours", type=float, default=36)
    args = parser.parse_args()
    paths = sorted(args.input_dir.rglob("*.json"))
    reports = [json.loads(path.read_text(encoding="utf-8")) for path in paths]
    result = build_health(reports, args.stale_after_hours)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"observedProbeCount": result["observedProbeCount"],
                      "healthyProbeCount": result["healthyProbeCount"],
                      "staleProbeCount": result["staleProbeCount"],
                      "output": str(args.output)}, indent=2))


if __name__ == "__main__":
    main()

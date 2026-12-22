#!/usr/bin/env python3
"""Aggregate sanitized benchmark snapshots from independently operated probes.

Probe identities and region labels are operator-declared. This tool deliberately
does not claim geographic verification or turn a label into proof of location.
"""
from __future__ import annotations

import argparse
import json
import math
import statistics
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_INPUT = ROOT / "benchmarks" / "probes" / "inbox"
DEFAULT_OUTPUT = ROOT / "benchmarks" / "probes" / "aggregate.json"


def validate_report(report: dict[str, Any]) -> None:
    method = report.get("method") or {}
    probe = method.get("probe") or {}
    if report.get("schemaVersion") != 2 or not report.get("runId") or not isinstance(method.get("suiteVersion"), int):
        raise ValueError("Probe report needs runId and integer method.suiteVersion")
    if not probe.get("id") or not probe.get("region"):
        raise ValueError("Probe report needs an operator-declared probe ID and region")
    if probe.get("regionSource") != "operator_declared_unverified":
        raise ValueError("Probe region must retain the unverified provenance marker")
    if not isinstance(report.get("results"), list):
        raise ValueError("Probe report results must be an array")
    for result in report["results"]:
        if not result.get("providerId") or not result.get("modelId"):
            raise ValueError("Every model result needs providerId and modelId")
        if not isinstance(result.get("score"), (int, float)) or not math.isfinite(result["score"]) or not 0 <= result["score"] <= 100:
            raise ValueError("Every model result needs a numeric score")


def aggregate_documents(reports: list[dict[str, Any]]) -> dict[str, Any]:
    groups: dict[tuple[int, str, str, str], list[tuple[str, dict[str, Any]]]] = defaultdict(list)
    seen_runs: set[tuple[str, str]] = set()
    for report in reports:
        validate_report(report)
        probe = report["method"]["probe"]
        run_key = (str(probe["id"]), str(report["runId"]))
        if run_key in seen_runs:
            continue
        seen_runs.add(run_key)
        suite_version = report["method"]["suiteVersion"]
        for result in report["results"]:
            key = (suite_version, str(result["providerId"]), str(result["modelId"]), str(probe["region"]))
            groups[key].append((str(probe["id"]), result))

    models: dict[tuple[int, str, str], list[dict[str, Any]]] = defaultdict(list)
    for (suite_version, provider_id, model_id, region), samples in groups.items():
        probe_ids = sorted({probe_id for probe_id, _ in samples})
        scores = [float(result["score"]) for _, result in samples]
        availability = [float(result["availabilityPct"]) for _, result in samples
                        if isinstance(result.get("availabilityPct"), (int, float))]
        latencies = [float(result["medianLatencyMs"]) for _, result in samples
                     if isinstance(result.get("medianLatencyMs"), (int, float))]
        models[(suite_version, provider_id, model_id)].append({
            "region": region,
            "probeCount": len(probe_ids),
            "probeIds": probe_ids,
            "scoreMedian": round(statistics.median(scores), 1),
            "availabilityMeanPct": round(statistics.mean(availability), 1) if availability else None,
            "medianLatencyMedianMs": round(statistics.median(latencies), 2) if latencies else None,
            "sampleCount": sum(int(result.get("sampleCount") or 0) for _, result in samples),
            "runsIncluded": len(samples),
        })

    output = []
    for (suite_version, provider_id, model_id), regions in sorted(models.items()):
        region_names = sorted({region["region"] for region in regions})
        probe_ids = sorted({probe_id for region in regions for probe_id in region["probeIds"]})
        multi_region = len(region_names) >= 2 and len(probe_ids) >= 2
        output.append({
            "suiteVersion": suite_version,
            "providerId": provider_id,
            "modelId": model_id,
            "regionCount": len(region_names),
            "probeCount": len(probe_ids),
            "multiRegionSamplesPresent": multi_region,
            "geographicVerification": "unverified_operator_declared",
            "regions": sorted(regions, key=lambda item: item["region"]),
        })

    return {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "inputReportCount": len(reports),
        "models": output,
        "notice": "Aggregated snapshots are descriptive only. Region labels are operator-declared and not geographically verified. Compare only matching suite versions.",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", type=Path, default=DEFAULT_INPUT)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    paths = sorted(args.input_dir.rglob("*.json"))
    if not paths:
        raise SystemExit("No probe snapshots found; nothing was aggregated.")
    reports = [json.loads(path.read_text(encoding="utf-8")) for path in paths]
    result = aggregate_documents(reports)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"inputReportCount": result["inputReportCount"],
                      "aggregatedModels": len(result["models"]),
                      "output": str(args.output)}, indent=2))


if __name__ == "__main__":
    main()

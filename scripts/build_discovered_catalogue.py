#!/usr/bin/env python3
"""Build a searchable discovery catalogue from the latest OpenRouter snapshot.

This file is deliberately separate from providers.json: router listings and
zero token prices are discovery evidence, not proof of recurring free access.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = ROOT / "monitor/state/openrouter.json"
DEFAULT_OUTPUT = ROOT / "discovered-models.json"
SOURCE_URL = "https://openrouter.ai/api/v1/models"
EVIDENCE_URL = "https://openrouter.ai/docs"


def _number(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) and number >= 0 else None


def build_catalogue(state: Any, generated_at: str | None = None) -> dict[str, Any]:
    if not isinstance(state, dict):
        raise ValueError("OpenRouter state must be a JSON object")
    snapshots = state.get("model_snapshots")
    if not isinstance(snapshots, dict) or not snapshots:
        raise ValueError("OpenRouter state contains no model snapshots")

    models: list[dict[str, Any]] = []
    for model_id, item in snapshots.items():
        if not isinstance(model_id, str) or not model_id.strip() or not isinstance(item, dict):
            continue
        pricing = item.get("pricing") if isinstance(item.get("pricing"), dict) else {}
        prompt = _number(pricing.get("prompt"))
        completion = _number(pricing.get("completion"))
        if prompt == 0 and completion == 0:
            pricing_status = "zero_price_candidate"
        elif prompt is not None and completion is not None:
            pricing_status = "priced"
        else:
            pricing_status = "pricing_unknown"

        architecture = item.get("architecture") if isinstance(item.get("architecture"), dict) else {}
        input_modalities = architecture.get("input_modalities")
        output_modalities = architecture.get("output_modalities")
        modalities = sorted({
            value.strip().lower()
            for values in (input_modalities, output_modalities)
            if isinstance(values, list)
            for value in values
            if isinstance(value, str) and value.strip()
        })
        context = item.get("context_length")
        if not isinstance(context, int) or isinstance(context, bool) or context < 0:
            context = None

        models.append({
            "id": model_id,
            "name": item.get("name") if isinstance(item.get("name"), str) and item.get("name").strip() else model_id,
            "publisher": model_id.split("/", 1)[0] if "/" in model_id else "Unspecified",
            "contextLength": context,
            "modalities": modalities,
            "pricing": {
                "promptPerTokenUsd": prompt,
                "completionPerTokenUsd": completion,
                "status": pricing_status
            },
            "accessClassification": "unverified",
            "verificationStatus": "openrouter_live_listing",
            "source": SOURCE_URL,
            "evidence": EVIDENCE_URL,
            "warning": (
                "Zero prompt/completion token prices are a candidate signal only. "
                "Check request limits, account requirements, routing availability, tools, and other charges."
                if pricing_status == "zero_price_candidate"
                else "This is a router catalogue listing, not proof of direct publisher access or free API eligibility."
            )
        })

    if not models:
        raise ValueError("No valid model records were found; refusing to publish an empty catalogue")
    models.sort(key=lambda model: (model["name"].casefold(), model["id"].casefold()))
    return {
        "schemaVersion": 1,
        "generatedAt": generated_at or datetime.now(timezone.utc).isoformat(),
        "source": "OpenRouter public model catalogue snapshot",
        "sourceUrl": SOURCE_URL,
        "modelCount": len(models),
        "classification": "discovery_only",
        "notice": (
            "Discovered listings are not part of the verified free directory. "
            "A zero prompt/completion price does not establish that all API usage is free."
        ),
        "models": models
    }


def write_atomic(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=path.name + ".", dir=path.parent, text=True)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        os.replace(temporary, path)
    except Exception:
        try:
            os.unlink(temporary)
        except OSError:
            pass
        raise


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    state = json.loads(args.source.read_text(encoding="utf-8"))
    catalogue = build_catalogue(state)
    write_atomic(args.output, catalogue)
    print(f"Built discovery-only catalogue: {catalogue['modelCount']} models -> {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

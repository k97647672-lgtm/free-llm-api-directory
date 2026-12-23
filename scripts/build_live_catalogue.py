#!/usr/bin/env python3
"""Build a separate, machine-generated snapshot of OpenRouter's live model catalogue.

This dataset is descriptive only. Zero prompt/completion prices are not proof of
free access, quota eligibility, or absence of separately billed features.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT / "catalogue/live/openrouter.json"
SOURCE_URL = "https://openrouter.ai/api/v1/models"
MAX_BYTES = 20_000_000
MAX_MODELS = 20_000
PRICE_KEYS = ("prompt", "completion")


def _price(value: Any) -> str | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number) or number < 0:
        return None
    return str(value)


def classify_pricing(pricing: Any) -> str:
    """Classify token-price metadata without asserting free API eligibility."""
    if not isinstance(pricing, dict):
        return "pricing_unknown"
    prompt = _price(pricing.get("prompt"))
    completion = _price(pricing.get("completion"))
    if prompt is None or completion is None:
        return "pricing_unknown"
    if float(prompt) == 0 and float(completion) == 0:
        return "zero_token_price_candidate"
    return "priced"


def _clean_modalities(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return sorted({item.strip().lower() for item in value
                   if isinstance(item, str) and item.strip()})


def normalize_model(model: Any) -> dict[str, Any] | None:
    if not isinstance(model, dict):
        return None
    model_id = model.get("id")
    if not isinstance(model_id, str) or not model_id.strip():
        return None
    architecture = model.get("architecture") or {}
    if not isinstance(architecture, dict):
        architecture = {}
    raw_pricing = model.get("pricing") or {}
    pricing = {}
    if isinstance(raw_pricing, dict):
        for key, value in sorted(raw_pricing.items()):
            normalized = _price(value)
            if normalized is not None:
                pricing[str(key)] = normalized
    prompt = _price(raw_pricing.get("prompt")) if isinstance(raw_pricing, dict) else None
    completion = _price(raw_pricing.get("completion")) if isinstance(raw_pricing, dict) else None
    other_cost_keys = sorted(key for key, value in pricing.items()
                             if key not in PRICE_KEYS and float(value) > 0)
    context = model.get("context_length")
    if isinstance(context, bool) or not isinstance(context, int) or context < 0:
        context = None
    created = model.get("created")
    if isinstance(created, bool) or not isinstance(created, int) or created < 0:
        created = None
    name = model.get("name")
    description = model.get("description")
    return {
        "id": model_id.strip(),
        "name": name.strip()[:300] if isinstance(name, str) and name.strip() else model_id.strip(),
        "description": description.strip()[:500] if isinstance(description, str) else "",
        "contextLength": context,
        "created": created,
        "pricing": pricing,
        "pricingClass": classify_pricing(raw_pricing),
        "otherMeteredFeatures": other_cost_keys,
        "inputModalities": _clean_modalities(architecture.get("input_modalities")),
        "outputModalities": _clean_modalities(architecture.get("output_modalities")),
        "supportedParameters": sorted({item for item in model.get("supported_parameters", [])
                                       if isinstance(item, str) and item.strip()})
                               if isinstance(model.get("supported_parameters"), list) else [],
        "accessVerification": "not_verified",
    }


def build_catalogue(payload: Any, generated_at: str | None = None) -> dict[str, Any]:
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), list):
        raise ValueError("Expected OpenRouter response object with a data array")
    raw_models = payload["data"]
    if not raw_models or len(raw_models) > MAX_MODELS:
        raise ValueError(f"Model count must be between 1 and {MAX_MODELS}")
    models = []
    seen = set()
    for raw in raw_models:
        item = normalize_model(raw)
        if item is None:
            continue
        if item["id"] in seen:
            raise ValueError(f"Duplicate model ID: {item['id']}")
        seen.add(item["id"])
        models.append(item)
    if not models:
        raise ValueError("No valid model records found")
    models.sort(key=lambda item: item["id"].casefold())
    counts = {key: sum(item["pricingClass"] == key for item in models)
              for key in ("priced", "zero_token_price_candidate", "pricing_unknown")}
    return {
        "schemaVersion": 1,
        "source": "OpenRouter public model catalogue",
        "sourceUrl": SOURCE_URL,
        "generatedAt": generated_at or datetime.now(timezone.utc).isoformat(),
        "totalModels": len(models),
        "pricingClassCounts": counts,
        "notice": (
            "Catalogue listing is not a guarantee of route availability. "
            "Zero prompt/completion prices are candidates only; separately metered "
            "features, provider conditions, account limits and eligibility may apply. "
            "No model is classified here as verified free API access."
        ),
        "models": models,
    }


def fetch_payload() -> dict[str, Any]:
    request = urllib.request.Request(
        SOURCE_URL,
        headers={"User-Agent": "FreeLLMApiDirectory-LiveCatalogue/1.0",
                 "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=35) as response:
        raw = response.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("OpenRouter response exceeded the 20 MB safety limit")
    payload = json.loads(raw.decode("utf-8"))
    if not isinstance(payload, dict):
        raise ValueError("OpenRouter returned a non-object response")
    return payload


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--input", type=Path, help="Use a saved API response instead of making a request")
    args = parser.parse_args()
    try:
        payload = json.loads(args.input.read_text(encoding="utf-8")) if args.input else fetch_payload()
        catalogue = build_catalogue(payload)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        temporary = args.output.with_suffix(args.output.suffix + ".tmp")
        temporary.write_text(json.dumps(catalogue, indent=2, ensure_ascii=False) + "\\n",
                             encoding="utf-8")
        os.replace(temporary, args.output)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        print(f"ERROR: could not build live catalogue: {exc}", file=sys.stderr)
        return 1
    print("Live catalogue built: "
          f"{catalogue['totalModels']} models; "
          f"{catalogue['pricingClassCounts']['zero_token_price_candidate']} zero-token-price candidates; "
          f"{catalogue['pricingClassCounts']['priced']} priced; "
          f"{catalogue['pricingClassCounts']['pricing_unknown']} unknown.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

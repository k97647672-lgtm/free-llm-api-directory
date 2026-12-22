#!/usr/bin/env python3
"""Validate the public provider catalogue without changing its contents."""

from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CATALOGUE = ROOT / "providers.json"
ACCESS_TYPES = {"free_model", "free_tier", "trial", "developer_access", "legacy_restricted"}


def is_https_url(value: object) -> bool:
    if not isinstance(value, str):
        return False
    parsed = urlparse(value)
    return parsed.scheme == "https" and bool(parsed.netloc)


def validate(data: object) -> list[str]:
    errors: list[str] = []
    if not isinstance(data, dict):
        return ["catalogue root must be a JSON object"]

    refreshed = data.get("lastRefreshed")
    if not isinstance(refreshed, str):
        errors.append("lastRefreshed must be a YYYY-MM-DD string")
    else:
        try:
            date.fromisoformat(refreshed)
        except ValueError:
            errors.append("lastRefreshed must be a valid YYYY-MM-DD date")

    providers = data.get("providers")
    if not isinstance(providers, list) or not providers:
        return errors + ["providers must be a non-empty array"]

    provider_ids: set[str] = set()
    for p_index, provider in enumerate(providers):
        label = f"providers[{p_index}]"
        if not isinstance(provider, dict):
            errors.append(f"{label} must be an object")
            continue

        provider_id = provider.get("id")
        if not isinstance(provider_id, str) or not provider_id.strip():
            errors.append(f"{label}.id must be a non-empty string")
        elif provider_id in provider_ids:
            errors.append(f"{label}.id duplicates {provider_id!r}")
        else:
            provider_ids.add(provider_id)

        for field in ("name", "status", "freeLabel", "signup", "card", "baseUrl", "keyUrl", "docsUrl"):
            if not isinstance(provider.get(field), str) or not provider[field].strip():
                errors.append(f"{label}.{field} must be a non-empty string")

        for field in ("baseUrl", "keyUrl", "docsUrl"):
            if field in provider and not is_https_url(provider[field]):
                errors.append(f"{label}.{field} must be an HTTPS URL")

        sources = provider.get("sources")
        if not isinstance(sources, list) or not sources:
            errors.append(f"{label}.sources must be a non-empty array of official/evidence URLs")
        else:
            for s_index, source in enumerate(sources):
                if not is_https_url(source):
                    errors.append(f"{label}.sources[{s_index}] must be an HTTPS URL")

        models = provider.get("models")
        if not isinstance(models, list) or not models:
            errors.append(f"{label}.models must be a non-empty array")
            continue

        model_ids: set[str] = set()
        for m_index, model in enumerate(models):
            m_label = f"{label}.models[{m_index}]"
            if not isinstance(model, dict):
                errors.append(f"{m_label} must be an object")
                continue

            for field in ("id", "name", "context", "limits", "baseUrl", "model", "apiStyle", "accessType", "accessLabel"):
                if not isinstance(model.get(field), str) or not model[field].strip():
                    errors.append(f"{m_label}.{field} must be a non-empty string")

            model_id = model.get("id")
            if isinstance(model_id, str):
                if model_id in model_ids:
                    errors.append(f"{m_label}.id duplicates {model_id!r} within its provider")
                model_ids.add(model_id)

            if model.get("accessType") not in ACCESS_TYPES:
                errors.append(f"{m_label}.accessType must be one of {', '.join(sorted(ACCESS_TYPES))}")

            if not isinstance(model.get("free"), bool):
                errors.append(f"{m_label}.free must be a boolean")
            elif model.get("accessType") in {"free_model", "free_tier"} and model["free"] is not True:
                errors.append(f"{m_label}.free must be true for recurring free access")
            elif model.get("accessType") in {"trial", "developer_access", "legacy_restricted"} and model["free"] is not False:
                errors.append(f"{m_label}.free must be false for trial, evaluation, or restricted access")

            if not is_https_url(model.get("baseUrl")):
                errors.append(f"{m_label}.baseUrl must be an HTTPS URL")

            modalities = model.get("modalities")
            if not isinstance(modalities, list) or not modalities or not all(
                isinstance(item, str) and item.strip() for item in modalities
            ):
                errors.append(f"{m_label}.modalities must be a non-empty array of strings")

    return errors


def main() -> int:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_CATALOGUE
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"ERROR: cannot read {path}: {exc}", file=sys.stderr)
        return 2

    errors = validate(data)
    if errors:
        for error in errors:
            print(f"ERROR: {error}")
        print(f"Provider catalogue validation failed with {len(errors)} error(s).")
        return 1

    providers = data["providers"]
    model_count = sum(len(provider["models"]) for provider in providers)
    print(f"Provider catalogue valid: {len(providers)} providers, {model_count} models.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

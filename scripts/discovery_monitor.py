#!/usr/bin/env python3
"""Data-driven multi-source LLM API, hosted inference and model discovery."""
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROVIDERS_FILE = ROOT / "providers.json"
REGISTRY_FILE = ROOT / "monitor/sources/registry.json"
STATE_FILE = ROOT / "monitor/state/discovery_state.json"
OPENROUTER_STATE_FILE = ROOT / "monitor/state/openrouter.json"
UA = "FreeLLMApiDirectory-DiscoveryMonitor/3.0"
MAX_BYTES = 8_000_000


def load_json(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def request_bytes(url):
    req = urllib.request.Request(url, headers={
        "User-Agent": UA,
        "Accept": "application/json, application/rss+xml, application/atom+xml, text/xml, text/html",
    })
    with urllib.request.urlopen(req, timeout=35) as response:
        data = response.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("Response exceeded safety size limit")
    return data


def get_path(value, path):
    if path in (None, "", "$"):
        return value
    current = value
    for part in path.split("."):
        if isinstance(current, list):
            try:
                current = current[int(part)]
            except (ValueError, IndexError):
                return None
        elif isinstance(current, dict):
            current = current.get(part)
        else:
            return None
    return current


def parse_source(source):
    raw = request_bytes(source["url"])
    fmt = source.get("format", "json").lower()
    if fmt == "json":
        payload = json.loads(raw.decode("utf-8"))
        records = get_path(payload, source.get("recordsPath", "$"))
        if not isinstance(records, list):
            raise ValueError("recordsPath did not resolve to a list")
        return records
    if fmt in ("rss", "atom", "xml"):
        root = ET.fromstring(raw)
        records = []
        for node in root.iter():
            if node.tag.rsplit("}", 1)[-1].lower() in ("item", "entry"):
                record = {}
                for child in list(node):
                    key = child.tag.rsplit("}", 1)[-1].lower()
                    record[key] = (child.text or child.attrib.get("href", "")).strip()
                records.append(record)
        return records
    if fmt == "html":
        text = raw.decode("utf-8", errors="replace")
        title = re.findall(r"<title[^>]*>(.*?)</title>", text, re.I | re.S)
        return [{"title": re.sub(r"\s+", " ", title[0]).strip() if title else source["url"],
                 "url": source["url"], "content_hash": hashlib.sha256(raw).hexdigest()}]
    raise ValueError("Unsupported source format: " + fmt)


def mapped(record, fields):
    result = {}
    for target, path in (fields or {}).items():
        value = get_path(record, path)
        if value is not None:
            result[target] = value
    return result


def normalize(source, record):
    item = mapped(record, source.get("fields", {}))
    # Preserve useful feed/page fields when a source has no explicit mapping.
    # Without this, RSS entries and HTML content hashes collapse to one
    # unchanged source-level fingerprint and announcements are silently missed.
    if not source.get("fields"):
        for key in ("title", "link", "description", "pubdate", "updated",
                    "id", "url", "content_hash"):
            if record.get(key) is not None:
                item[key] = record[key]
    item.update({
        "source_id": source["id"],
        "source_url": source["url"],
        "evidence_url": source.get("evidenceUrl", source["url"]),
        "source_trust": source.get("trust", "unrated"),
        "discovery_kind": source.get("kind", "unknown"),
    })
    if source.get("sourceRole"):
        item["source_role"] = source["sourceRole"]
    if source.get("requiresApiKey") is not None:
        item["requires_api_key"] = source["requiresApiKey"]
    for key in ("provider", "providerId", "providerCategory"):
        if source.get(key):
            item[{"providerId": "provider_id", "providerCategory": "provider_category"}.get(key, key)] = source[key]
    kind = source.get("kind")
    if kind == "model_registry":
        item.update(access_classification="unverified", verification_status="registry_entry_only",
                    warning="Registry presence does not establish hosted inference or free API access.")
    elif kind == "model_catalog" and source.get("sourceRole") == "live_inference_router_catalog":
        item.update(access_classification="unverified",
                    verification_status="live_router_model_listing",
                    warning="The router lists this model for hosted inference; this does not establish a free tier or direct access from the underlying provider.")
    elif kind == "provider_pricing_quota":
        item.update(access_classification="unverified",
                    verification_status="official_structured_metrics_candidate",
                    warning="Structured provider metrics changed; confirm scope, eligibility, units, billing conditions, and effective dates before updating the directory.")
    elif kind == "model_catalog":
        item.update(access_classification="unverified", verification_status="catalogue_candidate",
                    warning="Catalogue pricing requires complete pricing and eligibility review.")
    elif kind == "provider_discovery":
        item.update(verification_status="discovery_lead",
                    warning="Repository metadata is not proof of a provider-operated API.")
    elif kind == "provider_documentation":
        item.update(verification_status="official_documentation_fingerprint",
                    warning="A documentation-page change is a review signal, not proof of a model, API, or pricing change.")
    else:
        item["verification_status"] = "announcement_lead"
    return item


def fingerprint(item):
    return hashlib.sha256(json.dumps(item, sort_keys=True, default=str).encode()).hexdigest()


def is_first_baseline(source, state, previous):
    return (
        source.get("baselineOnly", False)
        and source["id"] not in state.get("baselined_sources", [])
        and previous is None
    )


def openrouter_snapshot(model):
    arch = model.get("architecture") or {}
    return {
        "name": model.get("name"),
        "context_length": model.get("context_length"),
        "pricing": model.get("pricing") or {},
        "architecture": {
            "input_modalities": arch.get("input_modalities"),
            "output_modalities": arch.get("output_modalities"),
        },
    }


def fetch_openrouter():
    payload = json.loads(request_bytes("https://openrouter.ai/api/v1/models").decode())
    if not isinstance(payload.get("data"), list):
        raise ValueError("Unexpected OpenRouter catalogue response")
    return payload["data"]

def changed_fields(previous, current):
    """Return field names whose values differ between two structured snapshots."""
    keys = sorted(set(previous or {}) | set(current or {}))
    return [key for key in keys if (previous or {}).get(key) != (current or {}).get(key)]


def metric_change_categories(fields):
    """Group structured changes without guessing their commercial meaning."""
    categories = {
        "pricing": {"pricing", "price", "input_price", "output_price", "prompt_price",
                    "completion_price", "input_cost", "output_cost"},
        "free_access": {"free", "is_free", "free_tier", "free_access", "access_type",
                        "access_classification", "eligibility"},
        "quota": {"quota", "free_quota", "limits", "rate_limit", "rate_limits",
                  "requests_per_minute", "requests_per_day", "tokens_per_minute",
                  "tokens_per_day", "daily_limit", "monthly_limit"},
        "reset_policy": {"reset", "reset_period", "quota_reset", "reset_time",
                         "reset_timezone", "expires_at", "trial_expiry"},
    }
    changed = set(fields)
    return sorted(name for name, keys in categories.items() if changed & keys)


def create_issue(token, repository, title, body):
    data = json.dumps({"title": title, "body": body}).encode()
    req = urllib.request.Request(
        "https://api.github.com/repos/" + repository + "/issues",
        data=data, method="POST",
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json",
                 "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"},
    )
    with urllib.request.urlopen(req, timeout=35) as response:
        return json.loads(response.read().decode())


def main():
    registry = load_json(REGISTRY_FILE, {"sources": []})
    state = load_json(STATE_FILE, {"records": {}, "source_errors": {}})
    if not isinstance(registry.get("sources"), list):
        raise ValueError("Source registry must contain a sources array")
    findings, errors = [], {}
    for source in registry["sources"]:
        if not source.get("enabled", True):
            continue
        try:
            records = parse_source(source)
            for raw in records:
                item = normalize(source, raw)
                identity = item.get("id") or item.get("url") or item.get("title") or item.get("name")
                key = source["id"] + ":" + str(identity or fingerprint(item))
                current = fingerprint(item)
                previous = state.setdefault("records", {}).get(key)
                previous_snapshot = state.setdefault("snapshots", {}).get(key)
                current_snapshot = dict(item)
                if previous != current:
                    if not is_first_baseline(source, state, previous):
                        item["change_type"] = "new" if previous is None else "changed"
                        if previous_snapshot is not None and source.get("kind") in (
                            "model_catalog", "provider_pricing_quota"
                        ):
                            fields = changed_fields(previous_snapshot, item)
                            categories = metric_change_categories(fields)
                            item["previous"] = previous_snapshot
                            item["current"] = dict(item)
                            item["changed_fields"] = fields
                            item["changed_categories"] = categories
                            item["verification_status"] = "structured_metrics_changed"
                            item["warning"] = (
                                "A structured source changed. This is a review signal only; "
                                "confirm price units, billing scope, free eligibility, quota "
                                "period, reset timezone, and effective date with official terms."
                            )
                        findings.append(item)
                state["records"][key] = current
                state.setdefault("snapshots", {})[key] = current_snapshot
            state.setdefault("baselined_sources", [])
            state["baselined_sources"] = sorted(
                set(state["baselined_sources"]) | {source["id"]}
            )
            print("OK " + source["id"] + ": " + str(len(records)) + " records")
        except Exception as exc:
            errors[source.get("id", "unknown")] = str(exc)
            print("WARN " + source.get("id", "unknown") + ": " + str(exc), file=sys.stderr)

    # Retain the original OpenRouter model-level pricing and metadata monitor.
    open_state = load_json(OPENROUTER_STATE_FILE, {"model_snapshots": {}, "alerted_ids": [], "alerted_changes": []})
    try:
        catalog = fetch_openrouter()
        known = {m.get("id") for p in load_json(PROVIDERS_FILE, {}).get("providers", [])
                 if p.get("id") == "openrouter" for m in p.get("models", [])}
        old = open_state.get("model_snapshots", {})
        alerted = set(open_state.get("alerted_ids", []))
        for model in catalog:
            mid = model.get("id")
            if not mid:
                continue
            current = openrouter_snapshot(model)
            pricing = model.get("pricing") or {}
            try:
                zero = float(pricing.get("prompt", -1)) == 0 and float(pricing.get("completion", -1)) == 0
            except (TypeError, ValueError):
                zero = False
            if zero and mid not in known and mid not in alerted:
                findings.append({
                    "source_id": "openrouter-model-catalog", "source_url": "https://openrouter.ai/api/v1/models",
                    "evidence_url": "https://openrouter.ai/collections/free-models", "discovery_kind": "model_catalog",
                    "change_type": "new", "provider": "OpenRouter", "provider_id": "openrouter",
                    "id": mid, "name": model.get("name") or mid, "pricing": pricing,
                    "context_length": model.get("context_length"), "description": (model.get("description") or "")[:500],
                    "access_classification": "unverified", "verification_status": "zero_price_candidate",
                    "warning": "Zero prompt/completion prices do not prove all API usage is free.",
                })
            if mid in known and mid in old and current != old[mid]:
                change = {
                    "id": mid, "name": model.get("name") or mid,
                    "previous": old[mid], "current": current,
                    "changed_fields": changed_fields(old[mid], current),
                }
                findings.append({
                    "source_id": "openrouter-model-catalog", "source_url": "https://openrouter.ai/api/v1/models",
                    "evidence_url": "https://openrouter.ai/docs/api-reference/limits", "discovery_kind": "model_change",
                    "change_type": "changed", "provider": "OpenRouter", "provider_id": "openrouter",
                    **change, "verification_status": "catalogue_change",
                    "warning": "A live catalogue change is a review signal; it does not by itself establish a change in free-tier eligibility.",
                })
        current_ids = {m.get("id") for m in catalog if m.get("id")}
        for mid in sorted(set(old) - current_ids):
            if mid in known:
                findings.append({
                    "source_id": "openrouter-model-catalog",
                    "source_url": "https://openrouter.ai/api/v1/models",
                    "evidence_url": "https://openrouter.ai/collections/free-models",
                    "discovery_kind": "model_removal",
                    "change_type": "removed",
                    "provider": "OpenRouter",
                    "provider_id": "openrouter",
                    "id": mid,
                    "name": mid,
                    "previous": old[mid],
                    "verification_status": "missing_from_live_catalogue",
                    "warning": "This model was present in the previous live snapshot but is absent now. Confirm whether the route was retired, renamed, or temporarily unavailable before changing the directory.",
                })
        open_state["_pending_model_snapshots"] = {m["id"]: openrouter_snapshot(m) for m in catalog if m.get("id")}
        open_state["_pending_catalogue_model_count"] = len(catalog)
    except Exception as exc:
        errors["openrouter-model-catalog"] = str(exc)
        print("WARN OpenRouter: " + str(exc), file=sys.stderr)

    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    state["last_checked"] = now
    state["source_errors"] = errors
    if not findings:
        state["last_checked"] = now
        state["source_errors"] = errors
        STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
        STATE_FILE.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
        if "_pending_model_snapshots" in open_state:
            open_state["model_snapshots"] = open_state.pop("_pending_model_snapshots")
            open_state["catalogue_model_count"] = open_state.pop("_pending_catalogue_model_count")
            open_state["last_checked"] = datetime.now(timezone.utc).isoformat()
            OPENROUTER_STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
            OPENROUTER_STATE_FILE.write_text(json.dumps(open_state, indent=2) + "\n", encoding="utf-8")
        print("No new or changed discovery records.")
        return

    lines = [
        "## Multi-source LLM discovery report", "", "**Detected:** " + now,
        "**New or changed records:** " + str(len(findings)),
        "**Source errors:** " + str(len(errors)), "",
        "> Findings are discovery leads, not verified access claims. Nothing is automatically published to providers.json.", "",
    ]
    for item in findings:
        marker = "llm-discovery-" + fingerprint(item)[:20]
        lines.extend([
            "<!-- " + marker + " -->",
            "### " + str(item.get("change_type", "updated")).title() + ": " +
            str(item.get("name") or item.get("title") or item.get("id") or item.get("url") or "Unlabelled record"),
            "- **Discovery type:** " + str(item.get("discovery_kind")),
            "- **Provider:** " + str(item.get("provider", "Not established")),
            "- **Provider category:** " + str(item.get("provider_category", "unclassified")),
            "- **Access classification:** " + str(item.get("access_classification", "unverified")),
            "- **Verification:** " + str(item.get("verification_status", "unverified")),
            "- **Source:** " + str(item.get("source_url")),
            "- **Evidence:** " + str(item.get("evidence_url")),
            "- **Record:** " + json.dumps(item, sort_keys=True, default=str)[:2200], "",
        ])
    lines.extend([
        "## Human verification checklist",
        "- [ ] Confirm the organization and provider-operated service.",
        "- [ ] Confirm whether it exposes a callable hosted inference API.",
        "- [ ] Verify official API documentation, endpoint, authentication and compatibility.",
        "- [ ] Verify full pricing, quotas, eligibility, card requirements and trial expiry.",
        "- [ ] For structured metric changes, compare previous/current values and confirm units, currency, billing scope, reset period/timezone, and effective date.",
        "- [ ] Treat missing fields or absent models as unconfirmed until retirement, rename, or temporary outage is ruled out.",
        "- [ ] Distinguish open weights and registry listings from hosted inference.",
        "- [ ] Update providers.json only after evidence review.",
    ])
    if errors:
        lines.extend(["", "## Sources requiring attention"] +
                     ["- " + key + ": " + value for key, value in errors.items()])
    token, repository = os.environ.get("GITHUB_TOKEN"), os.environ.get("GITHUB_REPOSITORY")
    if not token or not repository:
        print("Local dry run; no GitHub Issue created.")
        print("\n".join(lines))
        return
    issue = create_issue(token, repository,
                         "LLM discovery review — " + str(len(findings)) + " new or changed record(s)",
                         "\n".join(lines))
    print("GitHub Issue created: " + str(issue.get("html_url", "(URL unavailable)")))
    state["last_checked"] = now
    state["source_errors"] = errors
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
    if "_pending_model_snapshots" in open_state:
        open_state["model_snapshots"] = open_state.pop("_pending_model_snapshots")
        open_state["catalogue_model_count"] = open_state.pop("_pending_catalogue_model_count")
        open_state["last_checked"] = datetime.now(timezone.utc).isoformat()
        open_state.setdefault("alerted_ids", [])
        open_state["alerted_ids"] = sorted(set(open_state["alerted_ids"]) | {
            item["id"] for item in findings
            if item.get("source_id") == "openrouter-model-catalog"
            and item.get("verification_status") == "zero_price_candidate"
        })
        OPENROUTER_STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
        OPENROUTER_STATE_FILE.write_text(json.dumps(open_state, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    try:
        main()
    except (Exception, urllib.error.URLError) as error:
        print("DISCOVERY MONITOR ERROR: " + str(error), file=sys.stderr)
        sys.exit(1)

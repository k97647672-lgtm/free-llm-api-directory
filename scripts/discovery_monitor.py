#!/usr/bin/env python3
"""Discover OpenRouter candidates and monitor changes to listed models."""

import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROVIDERS_FILE = ROOT / "providers.json"
STATE_FILE = ROOT / "monitor/state/openrouter.json"

CATALOG_URL = "https://openrouter.ai/api/v1/models"
SOURCE_URL = "https://openrouter.ai/models"
USER_AGENT = "FreeLLMApiDirectory-DiscoveryMonitor/2.0"


def load_json(path, default):
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return default


def api_request(url, token=None, payload=None):
    headers = {
        "Accept": "application/json",
        "User-Agent": USER_AGENT,
    }
    data = None
    method = "GET"

    if token:
        headers["Authorization"] = f"Bearer {token}"

    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
        headers["X-GitHub-Api-Version"] = "2022-11-28"
        method = "POST"

    request = urllib.request.Request(
        url, data=data, headers=headers, method=method
    )

    with urllib.request.urlopen(request, timeout=40) as response:
        body = response.read().decode("utf-8")
        return json.loads(body) if body else {}


def fetch_catalog():
    payload = api_request(CATALOG_URL)
    if not isinstance(payload.get("data"), list):
        raise ValueError("Unexpected OpenRouter catalogue response.")
    return payload["data"]


def zero_price_candidate(model):
    pricing = model.get("pricing") or {}
    values = [
        value for value in pricing.values()
        if value is not None
    ]

    if not values:
        return False

    try:
        return (
            float(pricing.get("prompt", -1)) == 0
            and float(pricing.get("completion", -1)) == 0
        )
    except (TypeError, ValueError):
        return False


def snapshot(model):
    architecture = model.get("architecture") or {}
    return {
        "name": model.get("name"),
        "context_length": model.get("context_length"),
        "pricing": model.get("pricing") or {},
        "architecture": {
            "input_modalities": architecture.get("input_modalities"),
            "output_modalities": architecture.get("output_modalities"),
        },
    }


def main():
    providers = load_json(PROVIDERS_FILE, {})
    state = load_json(STATE_FILE, {
        "alerted_ids": [],
        "alerted_changes": [],
        "model_snapshots": {},
    })

    known_ids = {
        model["id"]
        for provider in providers.get("providers", [])
        if provider.get("id") == "openrouter"
        for model in provider.get("models", [])
        if model.get("id")
    }

    catalog = fetch_catalog()
    old_snapshots = state.get("model_snapshots", {})
    alerted_ids = set(state.get("alerted_ids", []))
    alerted_changes = set(state.get("alerted_changes", []))

    candidates = []
    changes = []

    for model in catalog:
        model_id = model.get("id")
        if not model_id:
            continue

        current = snapshot(model)

        if zero_price_candidate(model) and model_id not in known_ids:
            if model_id not in alerted_ids:
                candidates.append({
                    "id": model_id,
                    "name": model.get("name") or model_id,
                    "context_length": model.get("context_length"),
                    "pricing": model.get("pricing") or {},
                    "description": (model.get("description") or "")[:500],
                })

        if model_id in known_ids and model_id in old_snapshots:
            previous = old_snapshots[model_id]
            if current != previous:
                fingerprint = json.dumps(
                    [model_id, current],
                    sort_keys=True,
                    separators=(",", ":"),
                )
                import hashlib
                change_id = hashlib.sha256(
                    fingerprint.encode("utf-8")
                ).hexdigest()

                if change_id not in alerted_changes:
                    changes.append({
                        "id": model_id,
                        "name": model.get("name") or model_id,
                        "previous": previous,
                        "current": current,
                        "change_id": change_id,
                    })

    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)

    new_snapshots = {
        model["id"]: snapshot(model)
        for model in catalog
        if model.get("id")
    }

    if not candidates and not changes:
        state["model_snapshots"] = new_snapshots
        state["last_checked"] = now
        state["catalogue_model_count"] = len(catalog)
        STATE_FILE.write_text(
            json.dumps(state, indent=2) + "\n",
            encoding="utf-8",
        )
        print("No new candidates or tracked model changes found.")
        return

    lines = [
        "## LLM discovery and change report",
        "",
        f"**Detected:** {now}",
        "**Provider:** OpenRouter",
        f"**Catalogue:** {SOURCE_URL}",
        f"**API source:** {CATALOG_URL}",
        "",
        "> Automated findings require human verification. "
        "Nothing in this report is automatically added to the directory.",
        "",
    ]

    for item in candidates:
        lines.extend([
            f"<!-- llm-discovery-id:{item['id']} -->",
            f"### New candidate: {item['name']}",
            f"- **Model ID:** `{item['id']}`",
            "- **Classification:** Zero-priced candidate; free API access not confirmed.",
            f"- **Context length:** {item['context_length'] or 'Not supplied'}",
            f"- **Pricing data:** `{json.dumps(item['pricing'], sort_keys=True)}`",
            f"- **Catalogue:** {SOURCE_URL}",
            "",
        ])
        if item["description"]:
            lines.extend([item["description"], ""])

    for item in changes:
        lines.extend([
            f"<!-- llm-change-id:{item['change_id']} -->",
            f"### Existing model changed: {item['name']}",
            f"- **Model ID:** `{item['id']}`",
            f"- **Previous data:** `{json.dumps(item['previous'], sort_keys=True)}`",
            f"- **Current data:** `{json.dumps(item['current'], sort_keys=True)}`",
            "",
        ])

    lines.extend([
        "## Human review checklist",
        "- [ ] Verify the model or change against official provider documentation.",
        "- [ ] Check the complete pricing schedule, including non-token charges.",
        "- [ ] Confirm free-tier quotas, eligibility, and payment requirements.",
        "- [ ] Confirm model availability and API compatibility.",
        "- [ ] Update `providers.json` only after verification.",
        "",
        "**Important:** Zero prompt and completion prices do not prove that "
        "all API usage is free.",
    ])

    issue_body = "\n".join(lines)
    token = os.environ.get("GITHUB_TOKEN")
    repository = os.environ.get("GITHUB_REPOSITORY")

    if not token or not repository:
        print("Local review only: no GitHub Issue was created.")
        print(issue_body)
        print("Pending notifications have not been marked as sent.")
        return

    issues_url = (
        f"https://api.github.com/repos/{repository}/issues"
        "?state=open&per_page=100"
    )
    open_issues = api_request(issues_url, token)
    existing_bodies = [
        issue.get("body") or ""
        for issue in open_issues
        if "pull_request" not in issue
    ]

    existing_markers = "\n".join(existing_bodies)

    candidates = [
        item for item in candidates
        if f"<!-- llm-discovery-id:{item['id']} -->"
        not in existing_markers
    ]

    changes = [
        item for item in changes
        if f"<!-- llm-change-id:{item['change_id']} -->"
        not in existing_markers
    ]

    if not candidates and not changes:
        print("All findings are already covered by open GitHub Issues.")
        return

    lines = [
        line for line in lines
        if not any(
            marker in line
            for marker in (
                "<!-- llm-discovery-id:",
                "<!-- llm-change-id:",
            )
        )
    ]
    # Rebuild the report using only findings not already reported.
    report = [
        "## LLM discovery and change report",
        "",
        f"**Detected:** {now}",
        "**Provider:** OpenRouter",
        f"**Catalogue:** {SOURCE_URL}",
        f"**API source:** {CATALOG_URL}",
        "",
        "> Findings require human verification. Nothing is automatically published.",
        "",
    ]

    for item in candidates:
        report.extend([
            f"<!-- llm-discovery-id:{item['id']} -->",
            f"### New candidate: {item['name']}",
            f"- **Model ID:** `{item['id']}`",
            "- **Classification:** Zero-priced candidate; free API access not confirmed.",
            f"- **Context length:** {item['context_length'] or 'Not supplied'}",
            f"- **Pricing data:** `{json.dumps(item['pricing'], sort_keys=True)}`",
            f"- **Catalogue:** {SOURCE_URL}",
            "",
            item["description"],
            "",
        ])

    for item in changes:
        report.extend([
            f"<!-- llm-change-id:{item['change_id']} -->",
            f"### Existing model changed: {item['name']}",
            f"- **Model ID:** `{item['id']}`",
            f"- **Previous:** `{json.dumps(item['previous'], sort_keys=True)}`",
            f"- **Current:** `{json.dumps(item['current'], sort_keys=True)}`",
            "",
        ])

    report.extend([
        "## Human review checklist",
        "- [ ] Verify official provider documentation.",
        "- [ ] Check complete pricing, including non-token charges.",
        "- [ ] Confirm free-tier quotas and payment requirements.",
        "- [ ] Confirm API availability and compatibility.",
        "- [ ] Update `providers.json` only after verification.",
        "",
        "> Zero prompt and completion prices do not prove all API usage is free.",
    ])

    title = (
        f"LLM discovery review — {len(candidates)} new candidate(s), "
        f"{len(changes)} change(s)"
    )

    issue = api_request(
        f"https://api.github.com/repos/{repository}/issues",
        token,
        {"title": title, "body": "\n".join(report)},
    )

    print(f"GitHub Issue created: {issue.get('html_url')}")

    alerted_ids.update(item["id"] for item in candidates)
    alerted_changes.update(item["change_id"] for item in changes)

    state["alerted_ids"] = sorted(alerted_ids)
    state["alerted_changes"] = sorted(alerted_changes)
    state["model_snapshots"] = new_snapshots
    state["last_checked"] = now
    state["catalogue_model_count"] = len(catalog)

    STATE_FILE.write_text(
        json.dumps(state, indent=2) + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    try:
        main()
    except (Exception, urllib.error.URLError) as error:
        print(f"DISCOVERY MONITOR ERROR: {error}", file=sys.stderr)
        sys.exit(1)

# Provider management and access verification

This layer is deliberately separate from `providers.json`. The existing public catalogue remains the provider/model description used by the directory; `provider-verification.json` records the evidence state for each provider without silently changing public access claims.

## Verification stages

- **Documentation:** `listed_not_reviewed` means source URLs are recorded but have not been independently reviewed in this workflow. `reviewed` means an operator checked the official documentation and recorded a review date. `stale` means the review needs repeating.
- **Endpoint:** `not_tested`, `passed`, `failed`, or `stale`. A pass must identify the tested model, API protocol and test date. It proves only that the tested request worked under the recorded conditions; it is not an uptime guarantee.
- **Free access:** `not_tested`, `verified`, `not_eligible`, or `stale`. A verified claim must be backed by current evidence for the exact model and account tier, region, quota window, payment requirements and relevant terms.

## Safety and evidence rules

- No API keys, account IDs, prompt text, model responses, or raw provider error bodies belong in this file or Git.
- Do not infer direct publisher access from a router listing, or free access from a zero-price field.
- Do not mark an endpoint passed based on a docs page, a model appearing in a catalogue, or an unauthenticated HTTP response.
- Keep evidence links HTTPS and prefer official provider documentation, pricing, rate-limit and model pages.
- Verification metadata is operator-reviewed. The validator makes no network calls and does not test providers.
- The current initial records are intentionally unverified. This PR does not make provider API calls, consume quotas, or require secrets.

## Updating a provider

Edit only the matching record in `provider-verification.json`, preserve all provider IDs, add the exact evidence URLs and dates, and run:

```bash
python scripts/validate_providers.py
python scripts/validate_provider_verification.py
python -m unittest discover -s tests -v
```

The next stage can add a separately approved, quota-bounded endpoint test runner. It must use secrets supplied at runtime, never store them, and require explicit approval before sending authenticated requests.

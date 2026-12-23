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

## Provider management screen

The public directory includes a read-only provider management view backed by `providers.json` and `provider-verification.json`. It shows documentation review, endpoint test and free-access status separately; displays the last sanitized test summary and evidence links; and lets an operator copy the exact provider/model workflow inputs. It never asks for or receives API credentials.

## Manually approved endpoint test

The workflow `.github/workflows/manual-provider-endpoint-test.yml` performs one authenticated model-specific request only when its required `approve_endpoint_test` boolean is checked. It accepts exact provider and model catalogue IDs; arbitrary URLs, prompts, protocols and budgets are not workflow inputs.

Hard limits are fixed in code:
- Exactly one request, no retries or streaming.
- Maximum 32 output tokens and a 15-second timeout.
- HTTPS only, provider-specific hostname allowlist, redirects blocked.
- Response body is read only for protocol validation and is never written to logs or the registry.
- The fixed synthetic prompt is not configurable; no prompt, response text, API key, account ID or raw provider error body is persisted.
- The runner records only status, HTTP status, latency, protocol, model ID, timestamp, one-request budget, timeout, output cap, unverified runner-region label and workflow run ID.
- A successful endpoint test does not update `freeAccessStatus`; free eligibility requires a separate evidence review.

### Secure credentials setup

Create a GitHub Actions repository secret named `PROVIDER_TEST_CREDENTIALS` containing a JSON object keyed by provider ID. Example shape only—replace placeholders inside GitHub Settings, never in this repository or a chat:

```json
{
  "groq": {"api_key": "YOUR_GROQ_KEY"},
  "google-ai-studio": {"api_key": "YOUR_GEMINI_KEY"},
  "cloudflare-workers-ai": {
    "api_key": "YOUR_CLOUDFLARE_TOKEN",
    "account_id": "YOUR_32_CHARACTER_ACCOUNT_ID"
  }
}
```

Only the selected provider's credential entry is used. Kilo's documented anonymous endpoint can be tested without an API key. Do not put secrets in workflow inputs, files, issues, pull requests or browser code.

The workflow targets the GitHub Environment named `provider-verification`. Configure required reviewers for that environment in **Repository Settings → Environments** if you want GitHub to enforce a second approval before the job can access credentials. The workflow also requires the explicit checkbox for every run.

To let the workflow open the sanitized result PR automatically, enable **Allow GitHub Actions to create and approve pull requests** under **Repository Settings → Actions → General**. The workflow uses the narrowly scoped run token with only contents and pull-request write permissions.

### Running and recording a test

1. After this workflow is merged to the default branch, open **Actions → Manually approved provider endpoint test → Run workflow**.
2. Select the provider and exact model ID shown in the provider management screen. Check the approval box only after reviewing that provider's current quota and account terms.
3. The runner sends one small request. Even a failed request may consume quota.
4. The workflow creates a pull request containing the sanitized result in `provider-verification.json`. Review the result and merge that PR to update the management screen. No test result is silently published or merged.

The manual workflow is not run by CI, the daily discovery job, the public website or page visits. Ordinary validation and unit tests remain offline and make no provider API calls.

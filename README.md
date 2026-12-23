# Free LLM API Directory

A static, responsive directory built with HTML, CSS and vanilla JavaScript.

## Run locally
Because the site fetches `providers.json`, serve this folder over HTTP:

```bash
cd free-llm-api-directory
python3 -m http.server 8000
```

Open http://localhost:8000

## Update provider data
Edit `providers.json`. Each provider has:
- `id`, `name`, `status`, `freeLabel`
- `signup`, `card`, `phone`
- `baseUrl`, `keyUrl`, `docsUrl`
- `models[]` with `id`, `name`, `context`, `limits`, `modalities`, `baseUrl`, `model`, `apiStyle`, `free`
- `sources[]` for audit links

Update `lastRefreshed` (YYYY-MM-DD) whenever data is reviewed. Keep uncertain verification requirements explicit rather than guessing.

## Security
The playground sends requests directly from the user's browser to the selected provider. Keys are not stored in localStorage, cookies, or sent to this site's server. The provider receives the key and prompt. Browser CORS policies may block requests; use the provider's official SDK or a local backend proxy for a reliable developer workflow. Never expose a production API key in a public frontend.

## Config generator caveat
Generated snippets are starting templates. Tool configuration formats change, and provider protocol compatibility differs. In particular, Claude Code expects Anthropic Messages API semantics; a generic OpenAI-compatible base URL is not a drop-in replacement.

## Data quality
This is a starter dataset, not a live quota monitor. Some context lengths and signup requirements are marked as variable or uncertain. Verify provider docs and account console before use. Trial credits are not classified as permanently free.

## Multi-source discovery monitor

The daily GitHub Actions workflow runs a data-driven discovery monitor. Its source registry is
`monitor/sources/registry.json`; add or disable sources there rather than adding provider-specific
branches to the Python engine.

Supported source formats currently include:
- JSON catalogues and registries, with configurable record paths and field mappings
- RSS, Atom and XML feeds
- HTML page fingerprints
- Public GitHub repository search results

The seed registry now combines:
- Hugging Face's public model registry and its OpenAI-compatible Inference Providers model listing
- Official documentation/catalogue page fingerprints for Google Gemini, Groq, Cerebras, NVIDIA NIM,
  Cloudflare AI Gateway, Hugging Face Inference Providers, Together AI, Fireworks AI and Replicate
- Hugging Face announcements
- Multiple GitHub repository searches for emerging inference APIs and model-serving platforms

The OpenRouter model API remains monitored by its dedicated model-level pricing and metadata scanner.
These are configurable seed sources, not a provider allowlist. The engine reads source definitions
from JSON; new compatible sources can be added without provider-specific code branches.

JSON model catalogues can reveal models currently listed by a hosted inference router. Official
documentation page fingerprints provide a change signal when a provider updates its API or catalogue
documentation; they do not extract a structured model list from the page. Authentication-required
catalogues are not probed with guessed credentials. Sources requiring provider-specific credentials
must be explicitly configured with a secure secret-backed adapter before they can be monitored.

Discovery categories and access claims are deliberately separate. A model registry entry is not
proof of hosted inference; a router listing is not proof of direct access from the underlying model
publisher; open weights are not proof of a free hosted API; zero-priced token fields are not proof
that all usage is free. Every new finding is reported for human review and is never automatically
published to `providers.json`.

The monitor stores source fingerprints in `monitor/state/discovery_state.json` and retains
OpenRouter model snapshots in `monitor/state/openrouter.json`. GitHub Actions runs unit tests
before the daily scan and commits state only after a successful scan/report cycle.

### Discovery expansion and baseline behavior

The source registry can contain multiple independent search feeds for serverless inference,
model-serving platforms, and OpenAI-compatible inference APIs. These are discovery signals:
GitHub repository metadata is never treated as proof that a project operates a production API.

Sources marked `baselineOnly` suppress alerts only during their first successful scan.
After that baseline is recorded, newly appearing records and changed records are eligible
for GitHub Issue review. This avoids both first-run alert floods and permanently suppressing
future discoveries.

## Cloudflare Workers AI setup

The catalogue includes Cloudflare Workers AI as a recurring, usage-limited free tier. Cloudflare documents a shared allocation of 10,000 Neurons per day, resetting at 00:00 UTC. Neurons measure model compute, so the number of requests varies by model and prompt size; this is not an unlimited or fixed-request allowance.

The OpenAI-compatible API base URL contains an `{account_id}` placeholder. Replace it with your Cloudflare Account ID and use an API token with the required Workers AI permissions. The browser playground asks for the Account ID when Cloudflare is selected. Only models documented as eligible for the Workers Free plan are listed; some other Workers AI models require a paid plan or prepaid AI Gateway credits. Check the official pricing and model pages before use.

## Google Gemini API free-tier setup

Google AI Studio offers a recurring free tier for selected Gemini Developer API models without linking a Cloud Billing account or providing a payment method. This catalogue lists Gemini 3.8 Flash and Gemini 3.5 Flash-Lite as free-tier models. Their RPM, TPM and daily request quotas vary by project and are shown in the active project's Google AI Studio limits page; there is no single universal quota to promise. Free-tier prompts and responses may be used by Google to improve its products. The older Gemini 2.5 Flash model remains listed separately as legacy / eligibility restricted. Search grounding and other separately priced tools are not included merely because model tokens are free. Check the official pricing, rate-limit and terms pages before use.

## Cohere trial API

Cohere provides a free, rate-limited trial API key on account signup for testing and proof-of-concept work. It is not a recurring production-free entitlement. The catalogue includes Command A+ through Cohere's documented OpenAI-compatible endpoint. Cohere's trial limits include 20 Chat requests per minute and 1,000 API calls per month; endpoint-specific limits can differ. The public documentation does not state a universal payment-method requirement, so check the current signup flow rather than assuming one. Review Cohere's current trial and rate-limit documentation before use.


## Kilo AI Gateway free models

Kilo AI Gateway provides selected free model variants through an OpenAI-compatible API. Its official authentication documentation confirms that model IDs ending in `:free` can be called anonymously without an API key; a signed-in account and key are optional. The free-model allowance is shared and rate-limited per account for signed-in requests or per IP for anonymous requests. Kilo does not publish a fixed request quota in the current documentation, so the directory does not claim one. Only explicitly documented free variants are listed; other gateway models require Kilo credits or a provider key. The playground omits the Authorization header when the API key field is left blank for this provider.


## Alibaba Cloud Model Studio new-user trial

The catalogue lists Qwen 3.8 Flash as a temporary new-user trial option in the Singapore region only. The official pricing table lists a 1,000,000-token free quota for this model, valid for 90 days from the applicable activation, model release, or approval date. This is not recurring free access. Important: after the quota is exhausted or expires, usage can switch automatically to pay-as-you-go. Enable **Free Quota Only** in the Model Studio console before making calls if you want the service to stop at the quota boundary instead of incurring overage charges. API keys and endpoints are region-specific; use a Singapore-region key with the Singapore endpoint. Check the current quota in the console before use.


### OpenRouter live model verification

OpenRouter's free-model catalogue is dynamic. The directory uses `openrouter/free` for automatic selection and records the standard free-variant limits as 20 requests/minute and 50 requests/day; the daily limit rises to 1,000 after purchasing $10 in credits, and failed requests count toward the daily cap. The model list can change, so verify current pricing and availability in OpenRouter's [free-model collection](https://openrouter.ai/collections/free-models/) and [live model API](https://openrouter.ai/api/v1/models) before relying on a specific model. The current live API lists `prime-intellect/intellect-4:free` with zero input/output pricing, so it is included. The old `meta-llama/llama-3.3-70b-instruct:free` ID is retained as a legacy reference but no longer classified as free because the live API lists only the paid base model.

## Workload-adaptive model recommendations

The site includes a client-side recommendation panel that re-ranks the current catalogue for general assistance, coding, reasoning, long-context work, or multimodal tasks. Users can also prefer recurring-free access or providers that do not require a payment method. The workload-fit score is calculated from the catalogue's access classification, published signup/payment requirements, review freshness, documented limit information, listed modalities, context length, and generic model-name capability signals. It does not use a hardcoded provider allowlist, collect personal prompts, or send user profile selections to a server.

The displayed fit score remains a catalogue-fit heuristic, not a measured reliability score. When a recent benchmark exists with at least 15 samples, the measured reliability score is shown separately and used only as a tie-breaker between equal workload-fit scores. It is never fabricated for unmeasured models. The current profile selection is local to the page session; it is not a global user-base analytics system. Future population-level adaptation should use explicit opt-in, aggregated and privacy-preserving feedback, with review before changing default rankings.


## Measured reliability and task-quality benchmark engine

The benchmark engine is a separate measurement component integrated into the directory's existing discovery and maintenance workflow. Its reports feed the public reliability panel and can inform recommendation tie-breaks, but it never silently rewrites provider data or claims a universal model-quality score.

### What it measures

The current versioned default suite contains six deterministic tasks covering exact instruction following, arithmetic multiplication and percentages, and exact JSON object/array output. Task definitions and expected answers are loaded from `benchmarks/task_suites/default.json`; add tasks there using a supported evaluator instead of editing provider/model logic.

The report records HTTP availability, median and p95 latency, protocol integrity, task pass rate, per-task outcomes, repeatability, error classes, sample count, and a transparent 100-point score:
- Availability: 35 points
- Latency: 20 points
- Repeatability: 15 points
- Protocol integrity: 10 points
- Deterministic task quality: 20 points

Repeatability is calculated within each task, rather than comparing latency across different prompts. A single sample per task earns no repeatability points. Confidence bands are based on sample count (low below 15 requests, moderate from 15, higher from 30); these are descriptive sample bands, not formal statistical confidence intervals.

### Integrated, quota-bounded operation

The daily discovery workflow also owns the reliability benchmark schedule, so the public directory and measured results are maintained in one automation path. Discovery, catalogue validation, and offline tests run without provider API credentials. Reliability API calls are a separate opt-in step and are skipped by default.

- Daily discovery runs at 13:17 UTC. A bounded reliability run is scheduled weekly at 14:37 UTC on Mondays, but only when the repository Actions variable `ENABLE_SCHEDULED_BENCHMARKS` is explicitly set to `true`.
- A manual run can execute one benchmark only when the dispatch input `confirm_authenticated_tests` is checked. Leaving it unchecked performs discovery and validation without provider API calls.
- Live benchmarks require the GitHub Actions secret `BENCHMARK_CREDENTIALS` as JSON keyed by provider ID, for example:
  `{"groq":{"api_key":"YOUR_KEY"},"cloudflare-workers-ai":{"api_key":"YOUR_TOKEN","account_id":"YOUR_ACCOUNT_ID"}}`.
  Never put credentials in repository files, issues, workflow inputs, or browser code.
- The runner discovers eligible models dynamically from `providers.json` and the credentials supplied. Only models marked `free: true` with `free_tier` or `free_model` access are eligible; trial, paid, developer-evaluation, and legacy entries are excluded.
- Each run is capped at 120 API calls, uses up to three repetitions per task, and divides the budget fairly across all eligible configured models. It refuses to run if the budget cannot cover one complete task-suite pass for every selected model.
- Free-tier calls can still consume quota. Enable scheduled testing only after reviewing provider account limits and the configured credential set.
- Fixed synthetic prompts are used. Response text, API keys, and raw provider error bodies are never written to reports.
- Results update `benchmarks/latest.json`, a rolling 50-run `benchmarks/history.json`, and an individual archive under `benchmarks/history/`. The same workflow commits discovery state and benchmark reports together, allowing the public site and workload recommendations to consume the same measured data.
- Models without recent measurements remain unmeasured and are not assigned guessed reliability scores.

Supported authenticated adapters currently include OpenAI-compatible chat-completions endpoints and Google Gemini `generateContent`. New protocols must be added as explicit adapters with tests; the runner does not guess endpoint formats.

### Important limitations and next-stage work

This is an operational canary suite, not an SLA, uptime guarantee, formal cross-region benchmark, or comprehensive evaluation of reasoning, coding, multimodal performance, safety, or long-context quality. GitHub-hosted `ubuntu-latest` does not guarantee a fixed geographic region. Latency comparisons are therefore only indicative and should be repeated over consistent windows and infrastructure.

Independent probes are an optional experimental extension, not part of the core directory or reliability workflow. The core system runs from the existing GitHub-hosted automation and does not require a separate Worker, external probe hosts, per-probe HMAC secrets, or a probe-report branch. GitHub-hosted runner location is not guaranteed, so results are not represented as verified regional measurements. More comprehensive task-quality testing needs category-specific scoring and human-reviewed evaluation; the current canary score must not be presented as a comprehensive model ranking.

Benchmark results are evidence for human review. They do not automatically change `providers.json`, access classifications, discovery findings, or default model recommendations. The directory's original discovery, verification, comparison, quick-start, configuration, playground, and multilingual features remain the core product.


## Versioned reliability benchmark suites

The reliability runner loads its synthetic test tasks, score weights and latency reference
from `benchmarks/task_suites/default.json`. Task IDs must be unique, evaluator kinds must
be supported, and weights must total 100. Add or revise task definitions in this data file
rather than editing provider/model branches in the benchmark engine. Each report records
the suite version so results from different task suites are not silently treated as directly
equivalent.

Probe identity and region labels are optional operator-declared metadata. The current
GitHub-hosted runner does not guarantee a geographic location, and a supplied region label
is not independently verified. Reports therefore label the region source as
`operator_declared_unverified`; this is groundwork for independently operated probes,
not a claim that multi-region measurements are already active. Do not compare scores from
different suite versions as if they were identical tests.


### Independent probe aggregation

The runner records an optional probe ID and operator-declared region label. To compare
independently operated probes, place sanitized runner snapshots (the generated
`benchmarks/latest.json` files) in `benchmarks/probes/inbox/` and run:

```bash
python scripts/aggregate_benchmark_probes.py
```

The aggregator discovers every JSON snapshot in that folder; it does not maintain a
provider, model, probe, or region allowlist. It groups results by provider, model, suite
version and declared region, and requires distinct probe identities before it marks
multi-region samples as present. This is not geographic verification: region labels remain
operator-declared and are explicitly marked unverified. Results from different suite versions
are kept separate. No probe snapshots or credentials are bundled by default.


## Independent reliability probe network

The independent probe system is a separate service and does not replace the public directory Worker or alter its Wrangler configuration.

- `scripts/run_probe.py` runs the existing catalogue-driven benchmark on an independently operated host.
- Probe identity and region are supplied by environment variables; region labels remain explicitly unverified.
- The agent signs the exact report body with HMAC-SHA256 and refuses non-HTTPS ingestion URLs.
- `probe-ingest/worker.js` verifies the signature and timestamp, rejects oversized or malformed reports, strips fields outside the published report schema, and stores reports as create-only files on a dedicated `probe-reports` branch.
- The ingestion Worker never receives provider API keys. Provider credentials stay on the probe host and are used only for the synthetic tests.
- The report branch is created from `main` only if absent; report commits never target `main`.
- `.github/workflows/deploy-probe-ingest.yml` deploys this separate Worker only after manual approval and from a review branch.
- `.github/workflows/aggregate-probe-reports.yml` imports sanitized reports and commits the aggregate only to the selected review branch. It refuses to write from `main`.

Deployment and host setup instructions are in `probe-ingest/README.md`. The required Cloudflare and GitHub secrets must be configured by the repository owner; no service is deployed automatically by these code changes. Independent probe hosts must be provisioned and operated separately to produce genuine multi-region observations. A region label alone is not evidence of geographic location.


### Current operational status

The signed ingestion Worker, probe agent and aggregation workflow are implemented in this review branch but are not deployed or running. No regional probe hosts have been provisioned, no provider API credentials have been configured for probe hosts, and no live probe requests have been made. The public site therefore continues to show only actual available benchmark snapshots; it does not fabricate regional coverage.


Probe health monitoring discovers every previously observed probe ID from report history and flags agents that have not reported within the configured stale threshold (36 hours by default). It does not need a static probe list and explicitly reports that never-seen agents cannot be detected. The site displays observed healthy/stale probe counts and per-region benchmark comparisons when an aggregate is published.


### Independent probe operations

The separate ingestion Worker is deployed only through its own manually approved workflow and never changes the public site's Wrangler configuration. Per-probe HMAC keys authenticate each agent independently. Reports are stored create-only on the dedicated `probe-reports` branch, and the aggregation workflow commits only aggregate/health JSON to the selected review branch. The health monitor discovers observed probes dynamically and flags stale agents after 36 hours by default. It cannot detect a probe that has never checked in. See `probe-ingest/README.md` for deployment, secrets, host setup, and optional systemd scheduling.


## Separate discovered model catalogue

The daily discovery workflow builds `discovered-models.json` from the latest OpenRouter public model snapshot. This catalogue is searchable on the site but is intentionally separate from `providers.json`, the reviewed directory of provider access options.

- It includes the model ID, display name, publisher namespace, published context length, input/output modalities, and prompt/completion token prices when present in the source snapshot.
- Pricing is shown in USD per million tokens, derived from the source's per-token values. Missing or invalid prices remain unknown.
- A zero prompt and completion price is labeled a **zero-price candidate**, not verified free access. Request caps, account requirements, tool charges, routing availability, and other terms still need review.
- Every discovered entry remains classified as unverified and links to the public router catalogue. The build never writes to `providers.json` or changes the verified access classifications.
- The catalogue builder refuses to replace the output with an empty model list and writes atomically, so a failed or malformed source cannot silently erase the last good snapshot.

The current source is OpenRouter's public model catalogue. Additional provider-specific sources can be added later only when their access, pricing, and update semantics can be represented accurately; registry-only and open-weight listings must not be mistaken for hosted API access.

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

The site includes a client-side recommendation panel that re-ranks the current catalogue for general assistance, coding, reasoning, long-context work, or multimodal tasks. Users can also prefer recurring-free access or providers that do not require a payment method. The ranking is calculated from the catalogue's access classification, published signup/payment requirements, review freshness, documented limit information, listed modalities, context length, and generic model-name capability signals. It does not use a hardcoded provider allowlist, collect personal prompts, or send user profile selections to a server.

The displayed fit score is a transparent catalogue-fit heuristic, **not** a measured reliability, uptime, latency, or quality benchmark. Those metrics are not claimed unless independently collected from representative tests or official service-status sources. The current profile selection is local to the page session; it is not a global user-base analytics system. Future population-level adaptation should use explicit opt-in, aggregated and privacy-preserving feedback, with review before changing default rankings.


## Measured reliability benchmark engine

The reliability engine is separate from catalogue-fit recommendations. It records observed availability,
median and p95 latency, response-integrity checks, repeatability, sample count and a transparent 100-point
score (availability 40, latency 25, stability 20, response integrity 15). Small samples are explicitly
labelled low confidence; these measurements are not an SLA, uptime guarantee or general model-quality test.

### Safe, opt-in operation

- The workflow is manual-only and refuses to run from `main`. GitHub exposes manual dispatch only after the workflow file is present on the repository default branch; after this PR is merged, create/select a non-main review branch containing the workflow before dispatching a run.
- A human must explicitly confirm authenticated test calls in the GitHub Actions dispatch form.
- Configure the GitHub Actions secret `BENCHMARK_CREDENTIALS` as JSON keyed by provider ID, for example:
  `{"groq":{"api_key":"YOUR_KEY"},"cloudflare-workers-ai":{"api_key":"YOUR_TOKEN","account_id":"YOUR_ACCOUNT_ID"}}`.
  Never put credentials in repository files, issues, workflow inputs, or browser code.
- Only models already marked `free: true` with `free_tier` or `free_model` access are eligible.
  Trial, paid, developer-evaluation and legacy entries are excluded.
- The workflow offers bounded call counts, bounded repeats, timeouts and pauses. Even free-tier calls
  can consume quotas or incur charges if an account's billing configuration changes. Review provider
  billing settings before approving a run.
- The test prompt is fixed synthetic text. Response content, API keys and raw provider error bodies are
  never written to the result file.
- Results are written only to the selected non-main review branch and uploaded as a workflow artifact.
  Review the resulting measurements before merging the PR.
- Models without measurements are displayed as unmeasured, not assigned a guessed reliability score.

Supported authenticated adapters currently include OpenAI-compatible chat-completions endpoints and
Google Gemini generateContent. New API protocols should be added as separate tested adapters; the engine
does not guess endpoint formats. Benchmark scores are useful operational signals, but comparable
cross-provider rankings require larger repeated samples, controlled geographic vantage points, and
consistent test windows. Do not describe this first version as a certified industry-wide benchmark.

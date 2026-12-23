# Unified LLM platform architecture

## Purpose

Evolve the existing Free LLM API Directory into a Cloudflare-native LLM platform without replacing the working static directory. The directory remains the public discovery and comparison surface; new authenticated capabilities are introduced behind versioned `/api/v1/*` routes.

This is an incremental adaptation of product capabilities observed in FreeLLMAPI, not a code or architecture transplant. The current project is a static site with Python validation/discovery workflows, while the reference project is a multi-service Node/TypeScript application. Copying its server, database assumptions, or desktop client into this repository would not be compatible.

## Product boundaries

Keep these existing capabilities operational and independently deployable:

- Public provider and model directory backed by `providers.json`.
- Search, filters, comparison, recommendations and configuration generation.
- Browser playground, with its current direct-to-provider privacy model.
- Multi-source discovery, human review and provider verification.
- Reliability benchmark reporting and isolated probe ingestion.

New platform capabilities must not silently alter provider classifications, publish discovery findings, or turn a model listing into a claim of working or free access.

## Target Cloudflare architecture

| Layer | Responsibility | Proposed Cloudflare service |
| --- | --- | --- |
| Public experience | Existing directory and new account/API console | Workers Static Assets |
| API edge | Authentication, validation, rate limits, routing | Cloudflare Worker |
| Metadata | Users, encrypted provider credentials, model policies, usage records | D1 |
| Secret encryption | Envelope-encryption key material | Worker secret binding |
| Abuse controls | Per-account and per-token request throttles | Durable Objects or rate-limit binding, selected after load tests |
| Async work | Usage aggregation, health checks and bounded refresh jobs | Queues / Cron Triggers |
| Observability | Redacted operational events and aggregate metrics | Workers Logs / Analytics Engine |

The existing probe-ingestion Worker remains a separate service. Its GitHub write token and HMAC credentials must never be reused by the public API gateway.

## Security model

### Credentials

- Provider API keys are accepted only by authenticated API routes over HTTPS.
- Encrypt provider credentials before persistence using AES-GCM with a random per-record data-encryption key (DEK); wrap the DEK with a Cloudflare Worker secret-backed key-encryption key (KEK).
- Store ciphertext, nonce, wrapped DEK, key version, provider ID, owner ID, label and timestamps. Never store plaintext provider keys.
- Decrypt only inside the Worker immediately before an upstream request. Never return plaintext keys to the browser or include them in logs, traces, errors, analytics, Git, or usage records.
- Support key rotation by versioning the KEK and re-encrypting stored envelopes in bounded Worker Cron batches; do not require exposing existing plaintext keys.
- Require an authenticated owner context for every key read, update, delete, test and use operation. Do not rely on an unguessable record ID as authorization.

### Authentication and authorization

- Public self-service registration is a product requirement: users authenticate to the platform independently of the model providers whose API keys they connect.
- Use Supabase Auth email/password for platform sign-in; require confirmed email before creating a platform session. Never make a model-provider API key or account the platform login credential.
- Map the verified Supabase issuer and subject to an internal account key. Google OAuth is intentionally disabled and is not required.
- Use opaque, revocable browser sessions with only SHA-256 token hashes stored in D1; protect cookie-authenticated mutations with CSRF and Origin checks.
- Store only hashed platform API tokens; show a newly created token once.
- Enforce owner scoping in every D1 query and use parameterized SQL.
- Apply request-size limits, strict JSON schemas, CORS allowlists, origin-independent token authentication, and per-account/per-token rate limits.
- Never accept arbitrary upstream URLs from users. Provider adapters use a server-owned HTTPS hostname allowlist to prevent SSRF.
- Do not expose provider raw error bodies. Return normalized error classes and a correlation ID.

### Routing and billing safety

- Provider/model eligibility, endpoint verification, account-specific key access, quota availability and price are separate dimensions.
- A model's appearance in a provider catalogue is not proof that a particular key can invoke it.
- A successful small request is time-bounded endpoint evidence, not a free-tier or uptime guarantee.
- Never automatically fall back to a paid model or paid provider. Routing policy must explicitly exclude paid, trial-expired, legacy-restricted and unknown-cost candidates unless the caller opts in.
- Failover is allowed only for retry-safe failures and must have a strict attempt budget. Do not retry timeouts or ambiguous partial completions without an idempotency strategy.
- Record token usage only when upstream usage metadata is supplied; otherwise mark it unavailable rather than estimating it as fact.

## API contract (proposed)

All routes are versioned under `/api/v1`. Authentication is required except for health and public catalogue reads.

| Route | Purpose |
| --- | --- |
| `GET /api/v1/health` | Service health; no secrets or infrastructure internals |
| `GET /api/v1/providers` | Public provider/model metadata derived from reviewed catalogue data |
| `GET /api/v1/keys` | List the caller's key metadata; never key material |
| `POST /api/v1/keys` | Validate and encrypt a provider credential |
| `DELETE /api/v1/keys/:id` | Delete an owned credential |
| `POST /api/v1/keys/:id/check` | Explicit, bounded provider-specific access check |
| `GET /api/v1/models` | Public flattened provider catalogue; not an account-specific access guarantee |
| `POST /api/v1/chat/completions` | Opt-in, non-streaming completion pinned to one caller-selected provider, model and owned key |
| `GET /api/v1/usage` | Planned usage summary endpoint; not implemented |

The current code includes authenticated key/token management, explicit provider checks and an opt-in single-model chat endpoint. The inference feature flag remains off until the additive usage migration, keyring configuration and live preview security tests are complete.

## Provider adapter contract

Each adapter is selected by a stable provider ID from reviewed server-side configuration. It must define:

- Allowed HTTPS hostname(s) and API path construction.
- Authentication header/query convention, without exposing credentials to client code.
- Supported request/response protocol and model ID mapping.
- Model-list/access-check behavior, if the provider exposes one.
- Usage extraction and normalized error classification.
- Timeout, maximum response size and retry-safety policy.

No client-supplied base URL, arbitrary headers, redirect following, or unbounded streaming is permitted. Initial adapters should be selected from providers already in `providers.json`, prioritizing OpenAI-compatible providers and Google Gemini's distinct protocol.

## Incremental delivery plan

### Phase 0 — Architecture and threat model

- Document the Cloudflare-native target, API contract, security boundaries and compatibility requirements.
- Keep this plan separate from public provider claims and current production deployment.
- Review the plan before provisioning persistent resources.

### Phase 1 — API foundation

- **Implemented:** dedicated gateway Worker module, local test harness, `/api/v1/health` and public provider/model catalogue endpoints.
- **Implemented:** route only `/api/*` requests to the Worker while preserving static asset behavior, plus schema validation, bounded responses and request IDs.
- CORS remains disabled by default; no broad cross-origin access is granted.
- Production secrets and runtime integrations remain configured outside source control.

### Phase 2 — Identity and encrypted key vault

- **Implemented foundation:** add the initial D1 schema for external identity subjects, hashed platform API tokens and owner-scoped encrypted provider-key envelopes.
- **Implemented foundation:** add Web Crypto AES-256-GCM envelope encryption with random per-record DEKs, wrapped by a runtime-supplied KEK, and bind ciphertext to owner ID, record ID and key version using authenticated additional data.
- **Implemented tests:** cover round-trip encryption, nonce uniqueness, tamper detection, owner/key-ID binding, version rejection and invalid/oversized inputs.
- **Product decision confirmed:** public users can register and connect their own provider keys.
- **Implemented:** Supabase Auth adapter for email/password signup, verified-email login, default confirmation-email redirect completion, current-session introspection and logout. Google sign-in is not part of this implementation.
- **Implemented:** D1-backed opaque session hashes, per-IP HMAC rate counters, same-origin mutation checks and a public email/password account dialog. The legacy `auth_flows` table remains unused; no destructive schema change is needed.
- **Provisioned:** the existing `free-llm-platform-db` database has the migration applied and its foreign-key/index behavior verified. `wrangler.jsonc` declares the `PLATFORM_DB` binding with the existing database ID.
- **Configuration required:** Supabase project values and Worker secrets must be configured after the Worker runtime is merged and deployed. Custom SMTP/domain setup is deferred until public launch.
- **Still required:** complete an end-to-end preview integration test against the configured Supabase project before enabling real provider-key storage.
- **Implemented:** versioned KEK keyring configuration, validation of 32-byte base64 keys, and hourly rotation of up to 20 stored credential envelopes to the active key version. Old keys must remain configured until all records are migrated.
- **Implemented:** owner-scoped provider-key list/create/update/delete routes. Provider IDs are checked against the reviewed catalogue; key material is encrypted before D1 persistence and never returned by the API.
- **Implemented:** platform API token create/list/update/revoke lifecycle. Token hashes only are stored; tokens are shown once and scopes are restricted to `keys:read`, `keys:write` and `inference:invoke`.
- **Still required:** configure the keyring secrets and verify the complete credential lifecycle and scheduled rotation in a Cloudflare preview environment.
- **Implemented:** explicit, bounded provider checks for the supported provider adapters; they require charge acknowledgement and never follow redirects.
- **Implemented but disabled by default:** single-model non-streaming `/api/v1/chat/completions` proxy with strict message/output bounds, explicit charge acknowledgement, owner-scoped key lookup, one upstream attempt, no redirects/retries/fallback, account/token rate limits and redacted usage records.
- **Required before enabling inference:** apply additive D1 migration `0002_usage_events.sql`, configure the keyring and `INFERENCE_ENABLED` in preview, and complete live provider integration/security tests.

### Phase 3 — Provider access verification

- **Implemented initial explicit check:** `POST /api/v1/keys/:id/check` selects an exact model from the reviewed provider catalogue and sends one small fixed request using the caller's own encrypted key.
- **Implemented safety controls:** code-owned provider hostname allowlist, owner-scoped key lookup, scoped authorization, per-account HMAC rate limit, explicit charge acknowledgement, 10-second timeout, 64 KiB response cap, no redirects and no retries.
- **Implemented adapters:** Google AI Studio and OpenAI-compatible APIs for OpenRouter, Groq, Cerebras, NVIDIA, Cohere, Kilo AI Gateway and Alibaba Model Studio. Cloudflare Workers AI remains unsupported until account-ID handling is modeled explicitly.
- **Implemented result handling:** normalized pass/failure status and timestamp only; raw upstream response bodies and secrets are not returned or logged.
- **Still required:** preview integration tests against real provider accounts and explicit status distinctions for quota, not-listed, unsupported and transient check errors. A single successful request does not establish free-tier eligibility or quota.

### Phase 4 — OpenAI-compatible gateway

- **Implemented but disabled by default:** strict non-streaming `/api/v1/chat/completions` with caller-selected provider/model/key, OpenAI-compatible response normalization, bounded messages/output, request timeout and response cap.
- **Implemented safety:** explicit acknowledgement of possible provider charges, reviewed hostname/path allowlist, no arbitrary URLs, no retries, no redirects, no fallback, no streaming, account/token rate limits and redacted usage ledger.
- **Still required:** preview tests with real provider accounts, cost/quota policy and operational budget controls before enabling the route for production users.

### Phase 5 — Failover, usage and operations

- Add bounded failover for retry-safe errors only.
- Persist redacted usage, latency, provider/model, status and correlation ID.
- Add per-token rate limits, budget controls, health signals and operational dashboards.
- Add queues/cron only where asynchronous workloads require them.

### Phase 6 — Broader FreeLLMAPI capabilities

- Expand provider adapters from the reviewed catalogue.
- Add embeddings and other modalities only with explicit protocol contracts and tests.
- Consider CLI/client integrations after the HTTP API stabilizes.
- Treat desktop/mobile clients as a separate product decision, not a prerequisite for the web platform.

## Compatibility and release rules

- Preserve the current `wrangler.jsonc` asset directory, compatibility date and preview configuration unless a tested additive Worker route requires a specific change.
- Keep `providers.json` as the public catalogue source of truth and `provider-verification.json` as separate reviewed evidence.
- New API behavior must be additive. Existing page routes, assets, discovery workflows and probe ingestion must continue to work.
- Do not change production provider classifications or deploy new infrastructure automatically.
- Every phase ships on its own branch/PR with tests and an explicit resource/secret setup checklist. Merging and production deployment require separate approval.

## Acceptance criteria for Phase 0

- The architecture clearly separates public catalogue data, account-specific access and live quota/price.
- The credential lifecycle does not expose provider keys to browser storage, Git or logs.
- The gateway cannot proxy arbitrary URLs.
- Paid fallback is disabled by default.
- The plan preserves the current static directory and discovery functionality.

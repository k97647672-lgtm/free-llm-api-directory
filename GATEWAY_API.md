# Gateway API

All endpoints are served by the existing Cloudflare Worker. The current directory, static assets and public catalogue remain intact.

## Public endpoints

### `GET /api/v1/health`

Returns service identity and API version. It does not expose environment bindings, secrets, account IDs or deployment configuration.

### `GET /api/v1/providers`

Returns the reviewed `providers.json` catalogue with its `lastRefreshed` value and provider count. Responses are publicly cacheable for five minutes.

### `GET /api/v1/models`

Returns a flattened view of catalogue models, including `providerId` and `providerName`. Listing a model does not prove that a user's provider credential can invoke it or that its use is free.

## Platform account

Supabase Auth provides email/password identity. The Worker creates a separate opaque platform session only after verifying the Supabase identity and confirmed email.

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/api/v1/auth/signup` | Request email/password registration |
| POST | `/api/v1/auth/email/complete` | Complete the email-confirmation flow |
| POST | `/api/v1/auth/login` | Sign in with a verified email/password |
| GET | `/api/v1/auth/me` | Return the current platform account |
| POST | `/api/v1/auth/logout` | Revoke the current platform session |

Browser sessions use a Secure, HttpOnly, SameSite=Lax `__Host-` cookie. Only a SHA-256 hash of the opaque session token is stored in D1.

## Provider credential vault

These routes require an authenticated platform account. Browser cookie mutations require an exact same-origin `Origin` header. API-token calls use the relevant bearer-token scope and do not rely on browser cookies.

| Method | Route | Required authorization |
| --- | --- | --- |
| GET | `/api/v1/keys` | Session or `keys:read` token |
| POST | `/api/v1/keys` | Session or `keys:write` token |
| PUT | `/api/v1/keys/:id` | Session or `keys:write` token |
| POST | `/api/v1/keys/:id/check` | Session or `keys:write` token; one explicit provider request |
| DELETE | `/api/v1/keys/:id` | Session or `keys:write` token |

The request body for creating a key is:

```json
{
  "providerId": "groq",
  "label": "My Groq key",
  "apiKey": "provider-secret"
}
```

- `providerId` must match a provider in the reviewed catalogue. The client cannot supply an upstream URL.
- Credentials are encrypted in the Worker using AES-256-GCM envelope encryption before being written to D1.
- Each credential receives a random DEK; the DEK is wrapped by a versioned Worker-secret KEK.
- The API returns only key metadata. It never returns a stored provider credential or ciphertext.
- List operations return only the authenticated account's metadata. Update and delete SQL statements include both key ID and authenticated owner ID.
- Each account may store up to 100 provider credentials. Each request body is bounded.
- The key CRUD routes do not expose plaintext credentials or execute upstream requests; use the separate explicit check and inference routes described below.


### Explicit provider access check

`POST /api/v1/keys/:id/check` accepts:

```json
{
  "modelId": "openai/gpt-oss-120b",
  "acknowledgeCharges": true
}
```

- The model ID must match a model in that provider's reviewed catalogue.
- `acknowledgeCharges: true` is mandatory because a provider may charge for the request even when the catalogue describes a free tier.
- The Worker constructs the upstream URL from the provider's reviewed base URL and a code-owned hostname allowlist. No user-supplied URL or header is accepted.
- The check sends one small fixed prompt, with a 16-token output cap, a 10-second timeout, a 64 KiB response limit, no redirects and no retries.
- Only a normalized result, status, latency and verification timestamp are returned. Raw provider response bodies and credentials are never returned or logged.
- A successful check proves only that one request worked at that time. It does not establish free access, quota, future availability or production suitability.
- Current supported adapters are Google AI Studio, OpenRouter, Groq, Cerebras, NVIDIA, Cohere, Kilo AI Gateway and Alibaba Model Studio. Cloudflare Workers AI remains unsupported by this check until its account identifier can be stored and handled as a separate verified field.

## Inference endpoint (opt-in, non-streaming)

### `POST /api/v1/chat/completions`

This route is disabled unless the Worker runtime variable `INFERENCE_ENABLED=true` is explicitly set. It requires a browser session or a bearer token with `inference:invoke`.

Example request:

```json
{
  "providerId": "groq",
  "modelId": "openai/gpt-oss-120b",
  "keyId": "11111111-1111-4111-8111-111111111111",
  "messages": [{ "role": "user", "content": "Hello" }],
  "max_tokens": 256,
  "temperature": 0.7,
  "stream": false,
  "acknowledgeCharges": true
}
```

- The caller explicitly selects the provider, exact catalogue model and owned provider-key record. The key lookup is account-scoped.
- `acknowledgeCharges: true` is mandatory. The provider may charge for any request; the directory does not guarantee free access.
- Only OpenAI-compatible and Google AI Studio adapters in the reviewed hostname allowlist are accepted. The endpoint does not accept arbitrary URLs, headers, provider fallbacks or client-supplied provider credentials.
- Streaming is rejected. Requests are bounded to 20 messages, 20,000 total message characters, 512 output tokens and a 20-second timeout. Upstream responses are capped at 1 MiB.
- The Worker makes one upstream request, follows no redirects, performs no retries and does not fail over to another model or provider.
- Provider error bodies and credentials are never returned. The response uses an OpenAI-compatible non-streaming completion shape.
- Usage is stored in the additive `0002_usage_events.sql` ledger using only account/token/key/provider/model IDs, normalized status, latency and upstream-reported token counts. Prompts, completions and credentials are never stored. If usage persistence fails after a successful upstream response, the completion is still returned with `x-usage-recorded: false` to avoid encouraging a duplicate billable retry.
- Rate limits currently apply per account (30 requests per 15 minutes) and per API token (20 per 15 minutes). Add the Cloudflare edge rules in `CLOUDFLARE_EDGE_SECURITY.md` as an additional layer.

The D1 migration `migrations/0002_usage_events.sql` must be applied before enabling inference. The feature flag remains off by default. Provider-specific free-tier, quota and cost information is not inferred from a successful completion.

## Platform API tokens

Only a browser session can create, list, update or revoke API tokens. Tokens are shown once at creation; D1 stores only the SHA-256 digest.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/v1/tokens` | List token metadata |
| POST | `/api/v1/tokens` | Create a scoped token |
| PUT | `/api/v1/tokens/:id` | Update token label/scopes |
| DELETE | `/api/v1/tokens/:id` | Revoke a token |

Allowed scopes are currently `keys:read`, `keys:write` and `inference:invoke`. Tokens are account-scoped, revocable, and capped at 20 active tokens per account. A token cannot create or manage other tokens. The `inference:invoke` scope is available, but the inference route remains disabled unless `INFERENCE_ENABLED=true` is configured after migration and preview validation.

Example create request:

```json
{
  "label": "CLI access",
  "scopes": ["keys:read", "keys:write"]
}
```

The response contains the new `secret` once. Store it securely; it cannot be retrieved later. Send it as `Authorization: Bearer <token>` to the provider-key routes.

## Encryption keyring and rotation

The Worker reads two secret/variable values:

- `PROVIDER_KEY_ENCRYPTION_KEYS`: JSON object mapping positive integer versions to base64-encoded 32-byte random KEKs. Keep every old version needed to decrypt existing rows.
- `PROVIDER_KEY_ACTIVE_VERSION`: the version used for new credentials and the target for rotation.

For example, the *shape only* is:

```json
{"1":"<base64-encoded-32-byte-random-key>","2":"<base64-encoded-32-byte-random-key>"}
```

Never use the placeholders as keys. Generate independent cryptographically random values and store the JSON map as a Cloudflare Worker secret, not in source control or a plain `vars` entry.

The hourly Cron Trigger rotates at most 20 existing credential envelopes per run. It decrypts and re-encrypts each credential in Worker memory, updates only the same owner/key row and advances its encryption version. Keep the old KEKs configured until the D1 count of rows on each old version reaches zero and the rotation is verified. Only then may the retired key be removed. If a required old key is absent, rotation fails closed and does not update that row.

## Response and error behavior

- JSON responses include an `x-request-id` for support correlation.
- Public read routes reject unsupported methods with `405 method_not_allowed`.
- Unknown API routes return `404 not_found`.
- Catalogue failures return a generic `503 catalogue_unavailable`.
- Credential/token errors never include raw provider secrets, encryption key material, upstream error bodies or stack traces.
- Other site routes continue to be served by Workers Static Assets.

## Not yet implemented

- Provider-specific credential verification/check routes.
- Model availability and quota checks per user's own provider credential.
- Automatic model routing, paid fallback and failover; callers currently pin one provider and model.
- Usage dashboards, spend budgets and provider quota/billing reconciliation.
- Automatic model routing, failover and streaming.
- Cloudflare edge WAF/rate-limit policy.

Do not treat provider-key storage or a single successful check as proof of free access or quota. The inference endpoint remains disabled until the usage migration, keyring configuration and live preview integration tests have been completed.

## Tests

Run locally with:

```bash
node --test gateway/*.test.mjs platform/*.test.mjs
python -m unittest discover -s tests -p 'test_*.py'
```

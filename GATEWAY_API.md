# Public gateway API and platform foundation

## Phase 1 — Public read-only API

The Cloudflare Worker exposes read-only endpoints backed by the existing reviewed `providers.json` catalogue. No provider credentials are accepted or stored by an HTTP endpoint.

### `GET /api/v1/health`

Returns service identity and API version. It does not expose environment bindings, secrets, account IDs or deployment configuration.

### `GET /api/v1/providers`

Returns the existing provider catalogue with its `lastRefreshed` value and provider count. Responses are publicly cacheable for five minutes.

### `GET /api/v1/models`

Returns a flattened view of catalogue models. Each model includes `providerId` and `providerName` in addition to the existing model fields. The endpoint does not claim that a model is accessible with a particular key or that its use is free.

### Response and error behavior

- JSON responses include an `x-request-id` for support correlation.
- Non-GET methods return `405 method_not_allowed`.
- Unknown API routes return `404 not_found`.
- Missing, oversized, malformed or unavailable catalogue data returns a generic `503 catalogue_unavailable` response.
- Raw asset errors and stack traces are not returned.
- Other site routes continue to be served by Workers Static Assets.

## Phase 2 — Key-vault foundation (not yet enabled over HTTP)

This phase adds the data and cryptographic foundations only. Public self-service registration is the approved product direction, but this PR deliberately does **not** expose key CRUD routes or accept credentials from browsers until an OIDC identity provider, secure sessions, CSRF protection and owner authorization are implemented and tested.

### D1 schema

Migration `migrations/0001_platform_identity_and_provider_keys.sql` defines:

- `accounts`: stable internal account IDs mapped to an external authentication issuer and subject.
- `sessions`: revocable browser sessions with token hashes only.
- `api_tokens`: token hashes only; no plaintext platform bearer tokens.
- `provider_keys`: owner-scoped encrypted envelopes, provider IDs and labels.

The schema uses foreign keys and account-scoped indexes. It contains no plaintext provider key column.

### Credential encryption

`platform/credential-vault.js` implements AES-256-GCM envelope encryption using Web Crypto:

- Each credential gets a fresh random 256-bit data-encryption key (DEK).
- The credential is encrypted with a fresh 96-bit nonce.
- The DEK is separately wrapped with a 256-bit key-encryption key (KEK) supplied at runtime from a Worker secret binding.
- Authenticated additional data binds both encryption operations to the account ID, credential record ID and key version.
- The utility returns ciphertext and envelope metadata only; it does not persist, log, or return the plaintext after encryption.
- Decryption requires the same owner ID, record ID and key version.

The KEK must be a base64-encoded 32-byte random value held only as a Worker secret. Never put it in source control, `vars`, D1, browser code or logs. The current utility supports one supplied key version per operation; a versioned keyring/rotation workflow remains future work and must be completed before production credential storage.

### Not enabled yet

- The `free-llm-platform-db` D1 database has been provisioned and its migration verified. The `PLATFORM_DB` binding is declared in the PR's Wrangler configuration; it becomes active in Cloudflare when the Worker runtime configuration is deployed.
- The migration has not been applied to any database.
- No authentication/session provider has been selected.
- No API token issuance, key CRUD, key verification, provider proxy or inference endpoint is active.
- Do not send real provider credentials to this service yet.

### Resource setup (manual, when approved)

After selecting the authentication model and confirming the target Cloudflare account/environment:

1. Create a D1 database using Wrangler.
2. Add its actual returned database ID to the Worker configuration under a `PLATFORM_DB` binding.
3. Apply the migration to the intended environment only after reviewing the SQL.
4. Create and store a fresh 32-byte KEK as a Worker secret, with an explicit version identifier.
5. Configure and test authentication and owner scoping before adding any credential-writing route.

No database or secret provisioning is performed by this PR.

## Local tests

Run:

```bash
node --test gateway/*.test.mjs platform/*.test.mjs
```

The gateway source, platform source, migrations and tests are excluded from public static assets.


## Public account authentication (implemented, configuration required)

The Worker now routes these same-origin account endpoints to the Supabase Auth adapter:

- `POST /api/v1/auth/signup`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/email/complete`
- `GET /api/v1/auth/me`
- `POST /api/v1/auth/logout`

The static site includes an account dialog for email/password registration and sign-in only. Supabase's default confirmation email is retained; after Supabase verifies the email it redirects to the configured site origin with a short-lived access token in the URL fragment. The browser forwards that token to the Worker, which verifies the confirmed identity before creating a platform session. Session tokens are opaque, stored only as SHA-256 hashes in D1, and issued in secure HttpOnly cookies.

These routes intentionally fail closed until the Worker runtime is deployed and the Supabase project values and Worker secrets are configured. See `AUTHENTICATION.md` for the email-only setup and deployment checklist. Custom SMTP and a custom domain are deferred for initial testing; configure a verified sender before public launch. Do not send real provider API keys until the auth flow and preview security tests are complete.

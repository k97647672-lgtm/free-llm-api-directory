# Public gateway API (Phase 1)

The Cloudflare Worker exposes read-only endpoints backed by the existing reviewed `providers.json` catalogue. No provider credentials are accepted or stored in this phase.

## Endpoints

### `GET /api/v1/health`

Returns service identity and API version. It does not expose environment bindings, secrets, account IDs or deployment configuration.

### `GET /api/v1/providers`

Returns the existing provider catalogue with its `lastRefreshed` value and provider count. Responses are publicly cacheable for five minutes.

### `GET /api/v1/models`

Returns a flattened view of catalogue models. Each model includes `providerId` and `providerName` in addition to the existing model fields. The endpoint does not claim that a model is accessible with a particular key or that its use is free.

## Response and error behavior

- JSON responses include an `x-request-id` for support correlation.
- Non-GET methods return `405 method_not_allowed`.
- Unknown API routes return `404 not_found`.
- Missing, oversized, malformed or unavailable catalogue data returns a generic `503 catalogue_unavailable` response.
- Raw asset errors and stack traces are not returned.
- The API is read-only and has no credential, account, proxy or inference functionality yet.

## Local tests

Run:

```bash
node --test gateway/*.test.mjs
```

The Cloudflare Worker routes only `/api/*` through the Worker first. Other requests continue to be served by the existing static asset directory. The gateway source and tests are excluded from public static assets.

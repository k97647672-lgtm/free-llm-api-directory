# Cloudflare edge security deployment checklist

This repository cannot safely create or attach Cloudflare zone-level WAF and Rate Limiting rules by changing Worker source alone. These controls belong to the Cloudflare zone and must be configured in the account that owns the deployed hostname. This file is a review checklist, not evidence that the rules are already active.

## Required protections before public credential use

Create and test the following rules in the Cloudflare dashboard for the zone serving `free-llm-api-directory.k97647672.workers.dev` (or the eventual custom domain). Apply them to the production hostname only after validating the same policy on a preview hostname.

### Rate limiting

Use Cloudflare Rate Limiting rules, keyed by the trusted connecting client IP, for these POST routes:

| Route | Suggested starting threshold | Action |
| --- | ---: | --- |
| `/api/v1/auth/signup` | 5 requests per 15 minutes | Block for 15 minutes |
| `/api/v1/auth/login` | 10 requests per 15 minutes | Block for 15 minutes |
| `/api/v1/auth/email/complete` | 10 requests per 15 minutes | Block for 15 minutes |
| `/api/v1/keys/*/check` | 5 requests per 15 minutes | Managed challenge or short block |
| `/api/v1/chat/completions` | 20 requests per 15 minutes | Managed challenge or short block |

For the separate probe-ingestion Worker hostname, also apply a rate limit to `POST /v1/reports` (for example, 10 requests per minute per trusted client IP). Probe HMAC signatures remain mandatory; edge limits reduce abuse and do not replace signature verification.

These are conservative starting values, not universal capacity limits. Tune using legitimate traffic and false-positive review. The Worker also has D1-backed HMAC limits; edge limits are an additional layer, not a replacement.

Do not key rules on caller-supplied `X-Forwarded-For`, `X-Real-IP`, or custom headers. Use Cloudflare's trusted client-IP field.

### WAF and bot controls

- Enable Cloudflare's managed WAF ruleset for the production hostname and review events before moving from log/simulate to block where that mode is available.
- Enable managed DDoS protection.
- Consider bot protections for authentication POST routes, but do not challenge every API request indiscriminately.
- Keep public `GET /api/v1/providers` and `GET /api/v1/models` accessible to directory consumers.
- Do not block Supabase confirmation redirects to the exact configured app origin.
- Do not expose Worker secrets or provider credentials in custom response headers or logs.

### Validation

Before switching a rule to block:

1. Verify a normal signup, login, confirmation completion, logout and public catalogue request.
2. Verify the browser's same-origin provider-key CRUD requests.
3. Verify a bearer-token CLI request to the key API.
4. Verify repeated requests cross the configured threshold and are blocked/challenged.
5. Confirm unrelated static pages, scripts, stylesheets and catalogue assets remain accessible.
6. Review sampled Security Events and ensure legitimate users are not being blocked.

## Operational notes

- Keep edge rule IDs, thresholds, actions and last-review date in the operator's change record.
- Review thresholds after traffic grows or provider-check behavior changes.
- Never treat a successful WAF deployment as proof that application authorization or owner-scoped D1 checks are correct.
- No zone-level WAF, DDoS or Rate Limiting settings are changed by this repository PR.

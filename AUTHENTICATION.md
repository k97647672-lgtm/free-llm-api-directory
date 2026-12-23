# Public account authentication

## Product decision

The platform supports public self-service registration using **email and password only**. Google sign-in and Google Cloud are not required. Users obtain their own model-provider API keys directly from those providers; platform login credentials and provider API keys remain separate.

Supabase Auth manages password hashing, confirmation emails and identity tokens. The Worker creates its own opaque platform session only after independently verifying the Supabase user and confirming that Supabase marks the email as verified. When email confirmation is enabled, registration returns an enumeration-safe 202 response and the user completes the email-link flow. If the Supabase project has confirmation disabled and returns an access token, the Worker validates that token against Supabase and creates a session only if the returned identity is already confirmed.

The code does not require custom SMTP, a custom domain, a custom email template, or a Supabase service-role key. Supabase's default confirmation email is used for initial testing. Its delivery limits may be restrictive; configure a verified sender and SMTP service before public launch.

## Email/password flow

- `POST /api/v1/auth/signup` validates the email/password and sends the signup request to Supabase with a fixed, same-origin redirect target: the configured app root (`/`), which is already in the Supabase redirect allowlist.
- When email confirmation is enabled, Supabase sends its normal **Confirm signup** email using the project's default template and default verification URL. When confirmation is disabled, Supabase may return an access token; the Worker verifies it through `/auth/v1/user` and creates a local session only if the identity is confirmed.
- Supabase verifies the email, then redirects the browser to the allowlisted Worker origin with the short-lived Supabase session in the URL fragment.
- The browser client detects the signup type in the returned URL fragment, reads only the access token, immediately removes the fragment from browser history, and POSTs the access token to `/api/v1/auth/email/complete`.
- The Worker calls Supabase's authenticated user endpoint, requires a confirmed email, and creates the platform's own session cookie. The Supabase access token is not persisted in localStorage, cookies, D1, or logs.
- `POST /api/v1/auth/login` uses Supabase's password grant and independently confirms the email before creating a platform session.
- Passwords are sent only to Supabase over HTTPS. They are never written to D1, browser storage, logs, or the platform database.
- New passwords must be 12–72 UTF-8 bytes. Configure Supabase's password policy and leaked-password protection as additional controls.

## Worker routes

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/api/v1/auth/signup` | Request email/password registration |
| POST | `/api/v1/auth/email/complete` | Verify the returned Supabase signup session and create a platform session |
| POST | `/api/v1/auth/login` | Sign in with a verified email/password |
| GET | `/api/v1/auth/me` | Return the current platform account |
| POST | `/api/v1/auth/logout` | Revoke the current platform session |

Google OAuth endpoints are intentionally not part of this email-only implementation. The legacy `auth_flows` table remains in the already-applied D1 schema but is unused; no migration or destructive database change is required.

## Session and browser security

- The Worker generates a random opaque session token and stores only its SHA-256 hash in D1.
- The session cookie is `HttpOnly; Secure; SameSite=Lax; Path=/`, uses the `__Host-` prefix, and expires after seven days.
- Logout revokes the server-side session. Expired sessions cannot authenticate.
- Signup, email completion and logout require an exact same-origin `Origin` header.
- State-changing requests have a small JSON body limit and use same-origin browser requests.
- Signup, login and email completion have D1-backed per-IP request limits. Stored rate-limit identifiers are HMACs keyed by a Worker secret, not raw IP addresses or guessable plain hashes.
- Expired session and rate-limit rows are cleaned by an hourly Worker Cron Trigger, not by global DELETE sweeps on every authentication request.
- Account upsert and session insertion are grouped into a transactional D1 batch so a partial session-creation failure does not leave a half-completed account/session write.
- Supabase also applies its own Auth rate limits. Add Cloudflare edge rate limits/WAF rules before public launch; D1 counters are a baseline control, not a replacement for edge abuse protection.
- No session token, provider key, password, or platform API token is stored in localStorage or included in application logs.
- Authentication responses avoid disclosing whether an email address already has an account.

## Supabase project configuration

1. Keep **Email** enabled and **Confirm email** enabled.
2. Keep Google sign-in disabled; no Google Cloud project or OAuth credentials are needed.
3. Set the Site URL to the exact deployed app origin:
   `https://free-llm-api-directory.k97647672.workers.dev`
4. Add that same origin to the Auth redirect URL allowlist. The signup redirect target is the exact app root URL.
5. Keep the default **Confirm signup** email template. Do not paste a custom template or enable custom SMTP for this initial test.
6. Test actual email delivery and the full signup-confirmation-login-logout flow. Supabase's default email sender has low-volume/testing restrictions; configure a verified sender domain and SMTP service before inviting the public.
7. Review the password policy, leaked-password protection and Supabase Auth rate limits.

## Cloudflare Worker configuration

The Wrangler configuration binds the existing D1 database as `PLATFORM_DB`. The Worker also requires these environment values:

- `SUPABASE_URL`: `https://kbuhjwebjufylqytgrrt.supabase.co`
- `SUPABASE_ANON_KEY`: the project's publishable key, configured as a Worker secret/variable and never pasted into source code.
- `APP_ORIGIN`: `https://free-llm-api-directory.k97647672.workers.dev`
- `AUTH_RATE_LIMIT_SECRET`: a cryptographically random secret of at least 32 characters, configured as a Worker secret. Do not commit or share it.
- `PROVIDER_KEY_ENCRYPTION_KEYS`: a JSON keyring mapping integer versions to independent base64-encoded 32-byte random KEKs. Configure it as a Worker secret; retain old versions during rotation.
- `PROVIDER_KEY_ACTIVE_VERSION`: the positive integer version used for new provider credentials and as the target for scheduled rotation.
- `INFERENCE_ENABLED`: leave unset or set to `false` until migration `0002` and the preview inference tests are complete. Only then may a preview explicitly set it to `true`.

No service-role/secret key, Google OAuth secret, callback URL, custom SMTP credential, or custom domain is required for this flow. Configure production and preview values separately.

The D1 migration `migrations/0001_platform_identity_and_provider_keys.sql` creates the account, session, auth-flow, rate-limit, API-token and provider-key tables. It has already been applied and verified in the existing database; do not reapply it to that database. The additive `migrations/0002_usage_events.sql` creates the redacted inference usage ledger; apply it once to the existing D1 database before enabling the inference route.

## Authorization and provider keys

Every future provider-key operation must be scoped to the authenticated internal account ID. A caller-supplied account ID is never an authorization decision. D1 queries include the authenticated owner ID and use parameterized statements.

Provider API keys must be encrypted with the envelope utility in `platform/credential-vault.js` before persistence. Plaintext should exist only in Worker memory for the shortest possible time during encryption or an upstream request. It must never be returned to the browser, stored in browser storage, or logged.

A selected model is not proof that a provider key can call it. Provider-specific access checks, quotas, billing/free-tier status and rate limits remain separate evidence governed by the upstream provider.

## Still required before production

- Merge and deploy the reviewed Worker runtime before Cloudflare runtime bindings become available in the production dashboard.
- Configure the Worker secrets/variables without exposing them in chat or source control.
- Test confirmation email delivery and the full auth lifecycle in a non-production preview.
- Add Cloudflare edge rate limits and verify abuse controls.
- Configure the versioned keyring secrets and verify owner-scoped provider-key CRUD, provider checks and scheduled rotation in a Cloudflare preview before production credential storage.

Do not enter real provider API keys into the site until the Worker, database binding, identity service and preview security tests are all verified.


## Provider keys and platform API tokens

Authenticated provider-key routes are available at `/api/v1/keys`. They list, create, update and delete only credentials belonging to the current account. New credentials are encrypted before D1 persistence; responses contain metadata only. Provider IDs must exist in the reviewed public catalogue. The Worker never accepts a caller-supplied upstream URL.

The key vault requires both `PROVIDER_KEY_ENCRYPTION_KEYS` and `PROVIDER_KEY_ACTIVE_VERSION`. Without a valid keyring, credential writes fail closed. Generate a random 32-byte key for each version, base64-encode it, and keep the JSON map only in a Worker secret. Do not use a key from an example or commit the value.

The hourly Worker Cron Trigger rotates at most 20 credential envelopes per run to the active key version. During rotation, keep old key versions in the secret map. Remove an old key only after confirming that no D1 `provider_keys` row references that version and validating the new ciphertext. Missing old key material causes rotation to fail closed.

Platform API tokens are managed through `/api/v1/tokens` using a browser session. The token is shown once; only its SHA-256 digest is stored in D1. Current scopes are `keys:read`, `keys:write` and `inference:invoke`; tokens cannot manage other tokens. Inference remains disabled by default and requires an explicit Worker feature flag after the usage migration and preview tests. Browser cookie mutations require the exact app Origin; bearer-token operations use explicit scopes.

The provider-key and API-token endpoints are code-complete but still require preview integration testing and Cloudflare runtime-secret configuration before accepting real production credentials. The explicit provider-check and single-model inference routes are implemented; inference remains disabled until migration 0002 and preview tests are complete. Automatic routing and failover remain unimplemented.


## Optional inference gateway

The non-streaming `POST /api/v1/chat/completions` route is implemented but remains disabled unless `INFERENCE_ENABLED=true` is explicitly configured. It requires a session or an API token with `inference:invoke`, an owned provider key, an exact reviewed catalogue model, and `acknowledgeCharges: true`.

The route sends one bounded request to the selected provider. It does not stream, retry, fail over, choose a paid alternative or accept arbitrary upstream URLs. Per-account and per-token rate limits apply. The usage ledger stores identifiers, normalized outcome, latency and upstream-reported token counts only; it never stores prompts, completions or credentials. If usage persistence fails after the provider has returned a successful completion, the response is still returned with `x-usage-recorded: false` so clients are not encouraged to repeat a potentially billable request.

Do not set `INFERENCE_ENABLED=true` in production until migration 0002 is applied, keyring secrets are configured, and preview tests have exercised successful calls, provider errors, rate limits, owner isolation and usage persistence.

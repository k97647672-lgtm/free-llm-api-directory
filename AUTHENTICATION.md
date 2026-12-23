# Public account authentication

## Product decision

The platform is public and self-service. Anyone can create a platform account, sign in with Google or with an email/password, and connect API keys they obtain directly from model providers. Platform login credentials and model-provider API keys are separate credentials.

Email/password registration requires successful email confirmation before a platform session is created. Google sign-in uses the Google identity provider through Supabase Auth. Both methods resolve to the same internal account model.

## Initial identity service

The first implementation uses **Supabase Auth** as the managed identity service. This avoids storing passwords or implementing a custom password-hashing system in the Cloudflare Worker. Supabase handles password hashing, confirmation emails, Google OAuth and identity token issuance. The Worker creates its own opaque platform session after confirming the Supabase user identity and verified email.

The Supabase project is not provisioned or connected by this code change. All authentication routes fail closed until the operator configures the real project settings and D1 binding.

### Email/password

- `POST /api/v1/auth/signup`: validates the email and password, forwards signup to Supabase Auth and returns an enumeration-safe response. Supabase must have email confirmations enabled.
- `POST /api/v1/auth/login`: uses Supabase's password grant, then calls the Supabase user endpoint and requires a confirmed email before creating a local session.
- Passwords are sent only to Supabase over HTTPS. They are never written to D1, browser storage, logs, or the platform's own database.
- New passwords must be 12–72 UTF-8 bytes. Supabase's password policy and breached-password protection should also be configured in the Supabase project.

### Email confirmation template

Configure the Supabase **Confirm signup** email template to link directly to the Worker verification endpoint using the token hash. For example:

```html
<h2>Confirm your Free LLM API Directory account</h2>
<p>Click below to verify your email address and finish creating your account.</p>
<p><a href="{{ .SiteURL }}/api/v1/auth/email/verify?token_hash={{ .TokenHash }}&type=signup">Verify email address</a></p>
```

Set the Supabase Site URL to the exact `APP_ORIGIN` configured for this deployment. Do not use the default confirmation link if it returns tokens in a URL fragment; the Worker needs the token hash in the query so it can exchange it server-side. The Worker accepts only `type=signup`.

### Google sign-in

- `GET /api/v1/auth/google` creates a short-lived, one-time PKCE verifier record in D1 and redirects to Supabase Auth's Google authorization endpoint using S256.
- Supabase performs Google OAuth and redirects the authorization code to the exact Worker callback URL.
- `GET /api/v1/auth/google/callback` requires the browser's short-lived, HttpOnly flow cookie, consumes the PKCE flow once, exchanges the code with Supabase, verifies the returned user through Supabase's authenticated user endpoint, and creates a local session.
- The Google identity is managed by Supabase. The Google OAuth client secret is configured in Supabase, never in the Worker or browser.

## Worker routes

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/api/v1/auth/signup` | Request email/password registration and confirmation |
| POST | `/api/v1/auth/login` | Sign in with a verified email/password |
| GET | `/api/v1/auth/google` | Start Google OAuth with PKCE |
| GET | `/api/v1/auth/google/callback` | Complete Google OAuth and create platform session |
| GET | `/api/v1/auth/email/verify` | Verify Supabase signup token hash and create session |
| GET | `/api/v1/auth/me` | Return the current platform account |
| POST | `/api/v1/auth/logout` | Revoke the current platform session |

## Session and browser security

- The Worker generates a random opaque session token and stores only its SHA-256 hash in D1.
- The session cookie is `HttpOnly; Secure; SameSite=Lax; Path=/`, uses the `__Host-` prefix, and expires after seven days.
- Logout revokes the server-side session. Expired sessions cannot authenticate.
- Signup, password login and logout require an exact same-origin `Origin` header.
- State-changing requests have a small JSON body limit and use same-origin browser requests.
- Google OAuth uses S256 PKCE and a one-time D1 flow record with a short expiry. Supabase validates its OAuth state and Google provider callback.
- Signup, login, Google OAuth start and email verification have D1-backed per-IP request limits. The Worker stores an HMAC of the action/IP combination using a Worker secret, not the raw IP address or a guessable plain hash.
- Supabase also applies its own auth rate limits. Add Cloudflare WAF/rate-limit rules for these public endpoints before production launch, because D1 counters are a baseline control, not a replacement for edge abuse protection.
- No session token, provider key, password, OAuth client secret or platform API token is stored in localStorage or included in application logs.
- Authentication routes return generic errors and do not disclose whether an email address already has an account.

## Required configuration (not performed by this PR)

### Supabase project

1. Create a Supabase project.
2. Set the Site URL to the exact deployed `APP_ORIGIN`.
3. Add the exact `AUTH_CALLBACK_URL` to the Auth redirect URL allowlist.
4. Enable email confirmations and configure the Confirm signup email template above.
5. Configure a production SMTP sender/domain and test delivery, bounce and resend behavior.
6. Enable the Google provider in Supabase Auth.
7. Create a Google OAuth client in Google Cloud. Register Supabase's displayed OAuth callback URL (normally `https://<project-ref>.supabase.co/auth/v1/callback`) in Google Cloud, then enter the Google client ID and secret in Supabase. Do not put the Google secret in this repository.
8. Review Supabase password policy, leaked-password protection and rate limits.

### Cloudflare Worker

Configure these environment-specific values:

- `SUPABASE_URL`: project URL, for example `https://<project-ref>.supabase.co`.
- `SUPABASE_ANON_KEY`: the project's publishable/anon key, stored as a Worker secret for this integration.
- `APP_ORIGIN`: exact HTTPS origin of the deployed site, with no trailing slash or path.
- `AUTH_CALLBACK_URL`: exact HTTPS URL `<APP_ORIGIN>/api/v1/auth/google/callback`.
- `AUTH_RATE_LIMIT_SECRET`: a random secret of at least 32 characters, used as an HMAC key so stored rate-limit identifiers cannot be reversed by guessing IP addresses.
- `PLATFORM_DB`: D1 binding to the provisioned platform database.

The D1 migration `migrations/0001_platform_identity_and_provider_keys.sql` creates the required account, session, OAuth flow, rate-limit, API-token and provider-key tables. Apply it to a newly provisioned database only after reviewing the target environment. Do not use a placeholder database ID in production configuration.

For Cloudflare previews, use a separate Supabase redirect allowlist entry and environment-specific callback/origin values. Do not allow arbitrary callback URLs supplied by a browser.

## Authorization and provider keys

Every future provider-key operation must be scoped to the authenticated internal account ID. A caller-supplied account ID is never an authorization decision. D1 queries include the authenticated owner ID and use parameterized statements.

Provider API keys are encrypted with the envelope utility in `platform/credential-vault.js` before persistence. Plaintext is held only in Worker memory for the shortest possible time during encryption or an upstream request. It is never returned to the browser, stored in browser storage, or logged.

Provider key scopes are distinct from actual provider access:
- A user can select all models or a subset to allow through the gateway.
- A selected model is not proof that the provider key can call it.
- A provider-specific access check supplies separate evidence and may be unsupported.
- Quotas, billing/free-tier status, and rate limits remain governed by the upstream provider.

## Still required before production

- Provision D1, configure the binding and apply the reviewed migration.
- Configure Supabase project, Google OAuth credentials, email confirmation template and SMTP.
- Add Cloudflare WAF/rate limits and verify all auth flows in a non-production preview.
- Add integration tests against a dedicated Supabase test project, including OAuth state/replay, expired confirmation links, account linking, email deliverability and abuse controls.
- Complete keyring rotation, owner-scoped provider-key CRUD and provider-specific access checks before accepting real provider credentials.

No provider key should be entered into the live site until the database and identity service are configured and the preview security tests pass.

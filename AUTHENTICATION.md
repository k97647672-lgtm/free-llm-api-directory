# Public account authentication

## Product decision

The platform is a public, self-service service. Any visitor should be able to register an account, sign in, and connect provider API keys that they obtain directly from the relevant model platform. Provider keys are user-owned credentials, not keys issued by this directory.

A user must be able to:
1. Create and access their own platform account.
2. Add a provider key from a provider listed in the directory.
3. See only masked key metadata after saving; never retrieve the original key from the platform UI or API.
4. Explicitly test the key against a supported provider adapter.
5. Choose which models the key is permitted to serve, including an "all current and future models" scope where the provider supports that behavior.
6. Revoke/delete a connected key and revoke platform sessions/API tokens.

## Identity approach

Use a standards-based OpenID Connect (OIDC) identity adapter rather than inventing a password database or tying platform identity to any model provider. The OIDC issuer is selected and configured by the platform operator, not supplied by a browser.

The adapter must enforce:
- Authorization Code flow with PKCE (S256).
- Exact registered redirect URI matching.
- Cryptographically random, one-time `state` and `nonce`, with short expiry and replay rejection.
- Signature verification against issuer-published JWKS, and strict `iss`, `aud`, `azp`, `exp`, `iat`, and `nonce` checks as applicable.
- A verified email claim if email is used for account display or recovery; never treat an unverified email as proof of identity.
- Internal account identity keyed by the pair `(issuer, subject)`, not by email alone.
- Generic callback errors that do not disclose whether an account exists.

The first production identity provider is intentionally not hard-coded in this change. The selected issuer, client ID, client secret, and exact callback URL must be configured as environment-specific Worker settings/secrets after the operator chooses the identity provider. This avoids assuming that a Google, GitHub, or other login account is required.

## Session and browser security

- Generate an opaque session token with Web Crypto; persist only its SHA-256 hash in D1.
- Set the browser cookie with `HttpOnly; Secure; SameSite=Lax; Path=/` and a bounded lifetime.
- Rotate the session after login and invalidate it on logout; support server-side revocation and expiry.
- Require Origin validation and a CSRF token for state-changing cookie-authenticated requests. SameSite is defense-in-depth, not the only CSRF control.
- Do not place session tokens, provider keys, OAuth client secrets, or platform API tokens in localStorage, URL query strings, analytics, or logs.
- Keep public registration endpoints behind abuse controls: request-size limits, per-IP and per-account rate limits using trusted platform metadata, and optional bot challenge at the edge.
- Account recovery and email changes require a separate verified flow; do not add weak security-question recovery.

## Authorization and provider keys

Every key operation is scoped to the authenticated internal account ID. A caller-supplied account ID is never accepted as an authorization decision. D1 queries include the authenticated owner ID and use parameterized statements.

Provider API keys are encrypted with the envelope utility in `platform/credential-vault.js` before persistence. Plaintext is held only in Worker memory for the shortest possible time during encryption or an upstream request. It is never returned to the browser, stored in browser storage, or logged.

Provider key scopes are distinct from actual provider access:
- A user can select all models or a subset to allow through the gateway.
- A selected model is not proof that the provider key can call it.
- A provider-specific access check supplies separate evidence and may be unsupported.
- Quotas, billing/free-tier status, and rate limits remain governed by the upstream provider.

## Platform API tokens

Later, users can create personal platform API tokens for server-to-server use. Show the raw token once, store only its cryptographic hash, support scopes, expiration and revocation, and never reuse provider keys as platform credentials. Token authentication must resolve the internal account and pass the same owner-scoped authorization checks as browser sessions.

## Deployment gates

Public signup and key management are not live yet. Before enabling them:
1. Choose the OIDC provider and configure its application with the exact callback URL.
2. Provision D1 and apply the reviewed migration.
3. Configure OIDC client secrets, session/state signing secrets, and versioned credential-encryption KEK as Worker secrets.
4. Implement and test OIDC callback, session rotation/revocation, CSRF, account isolation, rate limits, and safe error handling.
5. Implement key CRUD and explicit provider checks with redaction tests.
6. Run the full CI suite and a preview-environment security test before any production release.

No provider key should be entered into the live site until these gates are complete.

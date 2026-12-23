import test from "node:test";
import assert from "node:assert/strict";
import { handleAuthRequest } from "./auth.js";

const requestId = "test-request";
function request(path, { method = "GET", body, headers = {}, cookie } = {}) {
  const h = new Headers(headers);
  if (body !== undefined) h.set("content-type", "application/json");
  if (cookie) h.set("cookie", cookie);
  if (!h.has("cf-connecting-ip")) h.set("cf-connecting-ip", "203.0.113.8");
  return new Request("https://app.example.test" + path, {
    method, headers: h, body: body === undefined ? undefined : JSON.stringify(body)
  });
}
function dbStub({ rateCount = 1, account = null, flow = null, session = null } = {}) {
  return {
    prepare(query) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async run() { return { meta: { changes: 1 } }; },
        async first() {
          if (query.includes("auth_rate_limits")) return { request_count: rateCount };
          if (query.includes("FROM auth_flows")) return flow;
          if (query.includes("FROM accounts")) return account;
          if (query.includes("FROM sessions")) return session;
          return null;
        }
      };
    }
  };
}
function env(overrides = {}) {
  return {
    PLATFORM_DB: dbStub(),
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_ANON_KEY: "public-test-key",
    APP_ORIGIN: "https://app.example.test",
    AUTH_CALLBACK_URL: "https://app.example.test/api/v1/auth/google/callback",
    AUTH_RATE_LIMIT_SECRET: "test-only-rate-limit-secret-32-bytes-minimum",
    ...overrides
  };
}
function call(path, req, bindings = env()) {
  return handleAuthRequest(req, bindings, new URL("https://app.example.test" + path), requestId);
}
const confirmedUser = { id: "supabase-user-1", email: "person@example.com", email_confirmed_at: "2026-12-23T10:00:00Z" };
const account = { id: "platform-account-1", email: confirmedUser.email, email_verified_at: confirmedUser.email_confirmed_at };

test("auth routes fail closed when Supabase or D1 configuration is missing", async () => {
  const response = await call("/api/v1/auth/signup", request("/api/v1/auth/signup", {
    method: "POST", body: { email: "a@example.com", password: "correct-horse-battery-staple" },
    headers: { origin: "https://app.example.test" }
  }), {});
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "authentication_unavailable");
});

test("signup rejects invalid passwords before contacting the identity service", async () => {
  const response = await call("/api/v1/auth/signup", request("/api/v1/auth/signup", {
    method: "POST", body: { email: "a@example.com", password: "short" },
    headers: { origin: "https://app.example.test" }
  }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "invalid_signup");
});

test("signup sends the password only to Supabase and returns an enumeration-safe response", async t => {
  let sentBody;
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sentBody = JSON.parse(init.body);
    return new Response(JSON.stringify({ id: "pending-user" }), { status: 200 });
  });
  const response = await call("/api/v1/auth/signup", request("/api/v1/auth/signup", {
    method: "POST", body: { email: "Person@Example.com", password: "correct-horse-battery-staple" },
    headers: { origin: "https://app.example.test" }
  }));
  assert.equal(response.status, 202);
  assert.match((await response.json()).message, /verification email/i);
  assert.equal(sentBody.email, "person@example.com");
  assert.equal(sentBody.password, "correct-horse-battery-staple");
});

test("signup rate limits a single IP without exposing its address", async () => {
  const response = await call("/api/v1/auth/signup", request("/api/v1/auth/signup", {
    method: "POST", body: { email: "a@example.com", password: "correct-horse-battery-staple" },
    headers: { origin: "https://app.example.test" }
  }), env({ PLATFORM_DB: dbStub({ rateCount: 6 }) }));
  assert.equal(response.status, 429);
  assert.equal(JSON.stringify(await response.json()).includes("203.0.113.8"), false);
});

test("state-changing auth routes reject a foreign Origin", async () => {
  const response = await call("/api/v1/auth/login", request("/api/v1/auth/login", {
    method: "POST", body: { email: "a@example.com", password: "correct-horse-battery-staple" },
    headers: { origin: "https://attacker.example" }
  }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, "origin_not_allowed");
});

test("email verification accepts only signup token hashes", async () => {
  const path = "/api/v1/auth/email/verify?token_hash=abc123&type=recovery";
  const response = await call(path, request(path));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "verification_invalid");
});

test("Google callback rejects missing flow cookie and clears it", async () => {
  const path = "/api/v1/auth/google/callback?code=abc";
  const response = await call(path, request(path));
  assert.equal(response.status, 400);
  assert.match(response.headers.get("set-cookie"), /__Host-llm_oauth=;/);
});

test("Google sign-in creates a short-lived PKCE flow and redirects to Supabase", async () => {
  const response = await call("/api/v1/auth/google", request("/api/v1/auth/google"));
  assert.equal(response.status, 303);
  const location = new URL(response.headers.get("location"));
  assert.equal(location.origin, "https://project.supabase.co");
  assert.equal(location.pathname, "/auth/v1/authorize");
  assert.equal(location.searchParams.get("provider"), "google");
  assert.equal(location.searchParams.get("code_challenge_method"), "s256");
  assert.match(location.searchParams.get("code_challenge"), /^[A-Za-z0-9_-]{43}$/);
  assert.match(response.headers.get("set-cookie"), /__Host-llm_oauth=/);
});

test("session introspection requires a session cookie", async () => {
  const response = await call("/api/v1/auth/me", request("/api/v1/auth/me"));
  assert.equal(response.status, 401);
});

test("auth configuration rejects non-HTTPS or cross-origin callback URLs", async () => {
  const response = await call("/api/v1/auth/google", request("/api/v1/auth/google"), env({
    AUTH_CALLBACK_URL: "https://evil.example/callback"
  }));
  assert.equal(response.status, 503);
});

test("verified email/password login creates an opaque HttpOnly platform session", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("/token?grant_type=password")) {
      return new Response(JSON.stringify({ access_token: "supabase-access-token" }), { status: 200 });
    }
    return new Response(JSON.stringify(confirmedUser), { status: 200 });
  });
  const bindings = env({ PLATFORM_DB: dbStub({ account }) });
  const response = await call("/api/v1/auth/login", request("/api/v1/auth/login", {
    method: "POST", body: { email: "person@example.com", password: "correct-horse-battery-staple" },
    headers: { origin: "https://app.example.test" }
  }), bindings);
  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  assert.match(response.headers.get("set-cookie"), /__Host-llm_session=.*Secure.*HttpOnly.*SameSite=Lax/);
  const body = await response.json();
  assert.equal(body.account.emailVerified, true);
  assert.equal(body.account.id, "platform-account-1");
});

test("email verification exchanges only the signup token and establishes a session", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url: String(url), body: init.body });
    if (String(url).endsWith("/auth/v1/verify")) {
      return new Response(JSON.stringify({ access_token: "verified-access-token" }), { status: 200 });
    }
    return new Response(JSON.stringify(confirmedUser), { status: 200 });
  });
  const path = "/api/v1/auth/email/verify?token_hash=abc123&type=signup";
  const response = await call(path, request(path), env({ PLATFORM_DB: dbStub({ account }) }));
  assert.equal(response.status, 303);
  assert.equal(new URL(response.headers.get("location")).searchParams.get("auth"), "verified");
  assert.equal(JSON.parse(calls[0].body).type, "signup");
  assert.match(response.headers.get("set-cookie"), /__Host-llm_session=/);
});

test("Google OAuth callback consumes its PKCE flow and clears the transient cookie", async t => {
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (String(url).includes("/token?grant_type=pkce")) {
      const body = JSON.parse(init.body);
      assert.equal(body.auth_code, "oauth-code");
      assert.equal(body.code_verifier, "stored-verifier");
      return new Response(JSON.stringify({ access_token: "google-access-token" }), { status: 200 });
    }
    return new Response(JSON.stringify(confirmedUser), { status: 200 });
  });
  const flowId = "a".repeat(32);
  const path = "/api/v1/auth/google/callback?code=oauth-code";
  const response = await call(path, request(path, {
    cookie: "__Host-llm_oauth=" + flowId
  }), env({ PLATFORM_DB: dbStub({ account, flow: { code_verifier: "stored-verifier" } }) }));
  assert.equal(response.status, 303);
  assert.equal(new URL(response.headers.get("location")).searchParams.get("auth"), "google");
  assert.match(response.headers.get("set-cookie"), /__Host-llm_session=/);
  assert.match(response.headers.get("set-cookie"), /__Host-llm_oauth=;/);
});

test("session introspection returns only the current account's public identity", async () => {
  const token = "b".repeat(43);
  const response = await call("/api/v1/auth/me", request("/api/v1/auth/me", {
    cookie: "__Host-llm_session=" + token
  }), env({ PLATFORM_DB: dbStub({ session: account }) }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.account.email, "person@example.com");
  assert.equal(body.account.emailVerified, true);
  assert.equal(JSON.stringify(body).includes(token), false);
});

test("logout revokes the session and clears the browser cookie", async () => {
  const token = "c".repeat(43);
  const response = await call("/api/v1/auth/logout", request("/api/v1/auth/logout", {
    method: "POST",
    cookie: "__Host-llm_session=" + token,
    headers: { origin: "https://app.example.test" }
  }));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /__Host-llm_session=;/);
});

test("signup refuses an identity project that auto-confirms email addresses", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({
    access_token: "unexpected-session-token",
    user: confirmedUser
  }), { status: 200 }));
  const response = await call("/api/v1/auth/signup", request("/api/v1/auth/signup", {
    method: "POST",
    body: { email: "person@example.com", password: "correct-horse-battery-staple" },
    headers: { origin: "https://app.example.test" }
  }));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "email_confirmation_required");
});

test("auth configuration requires a sufficiently strong rate-limit HMAC secret", async () => {
  const response = await call("/api/v1/auth/google", request("/api/v1/auth/google"), env({
    AUTH_RATE_LIMIT_SECRET: "too-short"
  }));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "authentication_unavailable");
});

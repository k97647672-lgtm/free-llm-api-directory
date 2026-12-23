import test from "node:test";
import assert from "node:assert/strict";
import { handleAuthRequest } from "./auth.js";

const requestId = "test-request";
function request(path, { method = "GET", body, headers = {}, cookie } = {}) {
  const h = new Headers(headers);
  if (body !== undefined) h.set("content-type", "application/json");
  if (cookie) h.set("cookie", cookie);
  return new Request("https://app.example.test" + path, {
    method, headers: h, body: body === undefined ? undefined : JSON.stringify(body)
  });
}
function dbStub() {
  return { prepare() { return { bind() { return this; }, async run() { return { meta: { changes: 1 } }; }, async first() { return null; } }; } };
}
function env(overrides = {}) {
  return {
    PLATFORM_DB: dbStub(),
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_ANON_KEY: "public-test-key",
    APP_ORIGIN: "https://app.example.test",
    AUTH_CALLBACK_URL: "https://app.example.test/api/v1/auth/google/callback",
    ...overrides
  };
}

test("auth routes fail closed when Supabase or D1 configuration is missing", async () => {
  const response = await handleAuthRequest(request("/api/v1/auth/signup", { method: "POST", body: { email: "a@example.com", password: "correct-horse-battery-staple" }, headers: { origin: "https://app.example.test" } }), {}, new URL("https://app.example.test/api/v1/auth/signup"), requestId);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "authentication_unavailable");
});

test("signup rejects invalid passwords before contacting the identity service", async () => {
  const response = await handleAuthRequest(request("/api/v1/auth/signup", { method: "POST", body: { email: "a@example.com", password: "short" }, headers: { origin: "https://app.example.test" } }), env(), new URL("https://app.example.test/api/v1/auth/signup"), requestId);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "invalid_signup");
});

test("state-changing auth routes reject a foreign Origin", async () => {
  const response = await handleAuthRequest(request("/api/v1/auth/login", { method: "POST", body: { email: "a@example.com", password: "correct-horse-battery-staple" }, headers: { origin: "https://attacker.example" } }), env(), new URL("https://app.example.test/api/v1/auth/login"), requestId);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, "origin_not_allowed");
});

test("email verification accepts only signup token hashes", async () => {
  const response = await handleAuthRequest(request("/api/v1/auth/email/verify?token_hash=abc123&type=recovery"), env(), new URL("https://app.example.test/api/v1/auth/email/verify?token_hash=abc123&type=recovery"), requestId);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "verification_invalid");
});

test("Google callback rejects missing flow cookie and clears it", async () => {
  const response = await handleAuthRequest(request("/api/v1/auth/google/callback?code=abc"), env(), new URL("https://app.example.test/api/v1/auth/google/callback?code=abc"), requestId);
  assert.equal(response.status, 400);
  assert.match(response.headers.get("set-cookie"), /__Host-llm_oauth=;/);
});

test("session introspection requires a session cookie", async () => {
  const response = await handleAuthRequest(request("/api/v1/auth/me"), env(), new URL("https://app.example.test/api/v1/auth/me"), requestId);
  assert.equal(response.status, 401);
});

test("auth configuration rejects non-HTTPS or cross-origin callback URLs", async () => {
  const response = await handleAuthRequest(request("/api/v1/auth/google"), env({ AUTH_CALLBACK_URL: "https://evil.example/callback" }), new URL("https://app.example.test/api/v1/auth/google"), requestId);
  assert.equal(response.status, 503);
});

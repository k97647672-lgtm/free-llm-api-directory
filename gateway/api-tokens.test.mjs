import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { handleApiTokenRequest } from "./api-tokens.js";
import { getAuthenticatedAccount } from "./auth.js";

const sessionToken = "A".repeat(43);
const account = { id: "account-1", email: "person@example.test", email_verified_at: "2026-12-23T00:00:00.000Z" };
const envBase = {
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_ANON_KEY: "public-test-key",
  APP_ORIGIN: "https://app.example.test",
  AUTH_RATE_LIMIT_SECRET: "test-secret-that-is-at-least-32-bytes"
};
function database() {
  const state = { inserts: [], updates: [], lookups: [], tokenRow: null, list: [] };
  state.db = {
    prepare(sql) {
      return {
        sql, values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (this.sql.includes("FROM sessions s JOIN accounts")) return account;
          if (this.sql.includes("COUNT(*) AS count FROM api_tokens")) return { count: state.list.length };
          if (this.sql.includes("FROM api_tokens t JOIN accounts")) { state.lookups.push(this.values); return state.tokenRow; }
          return null;
        },
        async all() { return { results: state.list }; },
        async run() {
          if (this.sql.startsWith("INSERT INTO api_tokens")) state.inserts.push(this.values);
          if (this.sql.startsWith("UPDATE api_tokens")) state.updates.push(this.values);
          return { meta: { changes: 1 } };
        }
      };
    }
  };
  return state;
}
function request(path, { method = "GET", body, bearer, origin = "https://app.example.test" } = {}) {
  return new Request("https://app.example.test" + path, {
    method,
    headers: {
      ...(sessionToken && !bearer ? { cookie: "__Host-llm_session=" + sessionToken } : {}),
      ...(bearer ? { authorization: "Bearer " + bearer } : {}),
      ...(origin ? { origin } : {}),
      ...(body ? { "content-type": "application/json" } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}
async function call(path, options, state) {
  return handleApiTokenRequest(request(path, options), {
    ...envBase, PLATFORM_DB: state.db
  }, new URL("https://app.example.test" + path), "request-1");
}

test("creates a random scoped API token and stores only its SHA-256 digest", async () => {
  const state = database();
  const response = await call("/api/v1/tokens", {
    method: "POST", body: { label: "CLI access", scopes: ["keys:read", "keys:write"] }
  }, state);
  const body = await response.json();
  assert.equal(response.status, 201);
  assert.match(body.token.secret, /^llm_[A-Za-z0-9_-]{43}$/);
  assert.equal(state.inserts.length, 1);
  assert.equal(state.inserts[0][2].byteLength, 32);
  assert.equal(Buffer.from(state.inserts[0][2]).toString("utf8").includes(body.token.secret), false);
  assert.deepEqual(JSON.parse(state.inserts[0][4]), ["keys:read", "keys:write"]);
});

test("rejects unsupported API token scopes", async () => {
  const state = database();
  const response = await call("/api/v1/tokens", {
    method: "POST", body: { label: "Too broad", scopes: ["admin:*"] }
  }, state);
  assert.equal(response.status, 400);
  assert.equal(state.inserts.length, 0);
});

test("token management never returns stored token hashes", async () => {
  const state = database();
  state.list = [{ id: "token-1", label: "CLI", scopes_json: '["keys:read"]', created_at: "now", last_used_at: null }];
  const response = await call("/api/v1/tokens", {}, state);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.tokens[0].label, "CLI");
  assert.equal(JSON.stringify(body).includes("token_hash"), false);
});

test("bearer tokens authenticate only when the requested scope is present", async () => {
  const state = database();
  const token = "llm_" + "B".repeat(43);
  const digest = await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  state.tokenRow = {
    token_id: "token-1", scopes_json: '["keys:read"]',
    id: account.id, email: account.email, email_verified_at: account.email_verified_at
  };
  const env = { ...envBase, PLATFORM_DB: state.db };
  const allowed = await getAuthenticatedAccount(request("/api/v1/keys", { bearer: token }), env, "keys:read");
  const denied = await getAuthenticatedAccount(request("/api/v1/keys", { bearer: token }), env, "keys:write");
  assert.equal(allowed.id, account.id);
  assert.equal(allowed.authMethod, "api_token");
  assert.equal(denied, null);
  assert.equal(Buffer.compare(Buffer.from(state.lookups[0][0]), Buffer.from(digest)), 0);
  assert.equal(state.updates.length, 1);
  assert.equal(state.updates[0][1], "token-1");
});

test("token mutations require the configured same origin", async () => {
  const state = database();
  const response = await call("/api/v1/tokens", {
    method: "POST", origin: "https://attacker.example",
    body: { label: "CLI", scopes: ["keys:read"] }
  }, state);
  assert.equal(response.status, 403);
  assert.equal(state.inserts.length, 0);
});


test("revokes only the current account's active token", async () => {
  const state = database();
  const response = await call("/api/v1/tokens/11111111-1111-4111-8111-111111111111", { method: "DELETE" }, state);
  assert.equal(response.status, 200);
  assert.equal(state.updates.length, 1);
  assert.equal(state.updates[0][1], "11111111-1111-4111-8111-111111111111");
  assert.equal(state.updates[0][2], "account-1");
});

test("does not allow a bearer token to manage other API tokens", async () => {
  const state = database();
  const token = "llm_" + "B".repeat(43);
  const response = await handleApiTokenRequest(request("/api/v1/tokens", {
    bearer: token, method: "POST", body: { label: "Escalation", scopes: ["keys:write"] }
  }), { ...envBase, PLATFORM_DB: state.db }, new URL("https://app.example.test/api/v1/tokens"), "request-1");
  assert.equal(response.status, 401);
  assert.equal(state.inserts.length, 0);
});

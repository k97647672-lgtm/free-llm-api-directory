import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { handleProviderKeyRequest } from "./provider-keys.js";

const sessionToken = "A".repeat(43);
const account = { id: "account-1", email: "person@example.test", email_verified_at: "2026-12-23T00:00:00.000Z" };
const key = Buffer.alloc(32, 31).toString("base64");
const envBase = {
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_ANON_KEY: "public-test-key",
  APP_ORIGIN: "https://app.example.test",
  AUTH_RATE_LIMIT_SECRET: "test-secret-that-is-at-least-32-bytes",
  PROVIDER_KEY_ENCRYPTION_KEYS: JSON.stringify({ "1": key }),
  PROVIDER_KEY_ACTIVE_VERSION: "1",
  ASSETS: { async fetch() {
    return new Response(JSON.stringify({ providers: [{ id: "sample-provider", name: "Sample", models: [] }] }));
  }}
};
async function sessionHash() {
  const digest = await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(sessionToken));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
function database({ keyRows = [] } = {}) {
  const state = { inserts: [], updates: [], deletes: [], keyRows };
  state.db = {
    prepare(sql) {
      return {
        sql, values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (this.sql.includes("FROM sessions s JOIN accounts")) return account;
          if (this.sql.includes("FROM provider_keys WHERE id = ? AND account_id = ?")) {
            return state.keyRows.find(row => row.id === this.values[0] && row.account_id === this.values[1]) || null;
          }
          return null;
        },
        async all() {
          if (this.sql.includes("FROM provider_keys WHERE account_id = ?")) {
            return { results: state.keyRows.filter(row => row.account_id === this.values[0]) };
          }
          return { results: [] };
        },
        async run() {
          if (this.sql.startsWith("INSERT INTO provider_keys")) state.inserts.push(this.values);
          if (this.sql.startsWith("UPDATE provider_keys")) state.updates.push(this.values);
          if (this.sql.startsWith("DELETE FROM provider_keys")) {
            state.deletes.push(this.values);
            const before = state.keyRows.length;
            state.keyRows = state.keyRows.filter(row => !(row.id === this.values[0] && row.account_id === this.values[1]));
            return { meta: { changes: before - state.keyRows.length } };
          }
          return { meta: { changes: 1 } };
        }
      };
    }
  };
  return state;
}
function request(path, { method = "GET", body, origin = "https://app.example.test" } = {}) {
  return new Request("https://app.example.test" + path, {
    method,
    headers: {
      cookie: "__Host-llm_session=" + sessionToken,
      ...(origin ? { origin } : {}),
      ...(body ? { "content-type": "application/json" } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}
async function call(path, options, state) {
  const env = { ...envBase, PLATFORM_DB: state.db };
  return handleProviderKeyRequest(request(path, options), env, new URL("https://app.example.test" + path), "request-1");
}

test("creates encrypted provider credentials and never returns plaintext", async () => {
  const state = database();
  const secret = "provider-secret-do-not-return";
  const response = await call("/api/v1/keys", {
    method: "POST", body: { providerId: "sample-provider", label: "My key", apiKey: secret }
  }, state);
  const body = await response.json();
  assert.equal(response.status, 201);
  assert.equal(state.inserts.length, 1);
  assert.equal(state.inserts[0][1], account.id);
  assert.equal(state.inserts[0][2], "sample-provider");
  assert.equal(Buffer.from(state.inserts[0][6]).toString("utf8").includes(secret), false);
  assert.equal(JSON.stringify(body).includes(secret), false);
  assert.equal(body.key.label, "My key");
});

test("lists only the authenticated owner's credential metadata", async () => {
  const state = database({ keyRows: [
    { id: "owned-key", account_id: "account-1", provider_id: "sample-provider", label: "Owned", created_at: "now", updated_at: "now", last_verified_at: null },
    { id: "other-key", account_id: "account-2", provider_id: "sample-provider", label: "Other", created_at: "now", updated_at: "now", last_verified_at: null }
  ]});
  const response = await call("/api/v1/keys", {}, state);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.keys.map(row => row.id), ["owned-key"]);
  assert.equal(JSON.stringify(body).includes("ciphertext"), false);
});

test("rejects cross-origin credential writes", async () => {
  const state = database();
  const response = await call("/api/v1/keys", {
    method: "POST", origin: "https://attacker.example",
    body: { providerId: "sample-provider", label: "Key", apiKey: "secret" }
  }, state);
  assert.equal(response.status, 403);
  assert.equal(state.inserts.length, 0);
});

test("rejects providers not present in the reviewed catalogue", async () => {
  const state = database();
  const response = await call("/api/v1/keys", {
    method: "POST", body: { providerId: "attacker-provider", label: "Key", apiKey: "secret" }
  }, state);
  assert.equal(response.status, 400);
  assert.equal(state.inserts.length, 0);
});

test("deletes only a key owned by the authenticated account", async () => {
  const state = database({ keyRows: [
    { id: "11111111-1111-4111-8111-111111111111", account_id: "account-1" }
  ]});
  const response = await call("/api/v1/keys/11111111-1111-4111-8111-111111111111", { method: "DELETE" }, state);
  assert.equal(response.status, 200);
  assert.deepEqual(state.deletes[0], ["11111111-1111-4111-8111-111111111111", "account-1"]);
});


test("updates a provider key only when the record belongs to the caller", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const state = database({ keyRows: [{ id, account_id: "account-1", provider_id: "sample-provider", label: "Old" }] });
  const response = await call("/api/v1/keys/" + id, {
    method: "PUT", body: { label: "Updated", apiKey: "replacement-secret" }
  }, state);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.key.label, "Updated");
  assert.equal(state.updates.length, 1);
  assert.equal(state.updates[0][8], id);
  assert.equal(state.updates[0][9], "account-1");
});

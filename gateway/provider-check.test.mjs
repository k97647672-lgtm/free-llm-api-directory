import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { encryptProviderCredential } from "../platform/credential-vault.js";
import { handleProviderCheckRequest } from "./provider-check.js";

const sessionToken = "A".repeat(43);
const account = { id: "account-1", email: "person@example.test", email_verified_at: "2026-12-23T00:00:00.000Z" };
const keyEncryptionKey = Buffer.alloc(32, 44).toString("base64");
const provider = {
  id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1",
  models: [{ id: "test-model", model: "test-model", apiStyle: "openai", baseUrl: "https://api.groq.com/openai/v1" }]
};
async function makeState({ owned = true } = {}) {
  const id = "11111111-1111-4111-8111-111111111111";
  const envelope = await encryptProviderCredential({
    plaintext: "provider-secret", ownerId: account.id, keyId: id,
    keyEncryptionKey, keyVersion: 1, cryptoImpl: webcrypto
  });
  const row = owned ? {
    id, account_id: account.id, provider_id: "groq",
    algorithm: envelope.algorithm, encryption_version: 1,
    ciphertext: Uint8Array.from(Buffer.from(envelope.ciphertext, "base64")),
    ciphertext_iv: Uint8Array.from(Buffer.from(envelope.ciphertextIv, "base64")),
    wrapped_dek: Uint8Array.from(Buffer.from(envelope.wrappedDek, "base64")),
    wrapped_dek_iv: Uint8Array.from(Buffer.from(envelope.wrappedDekIv, "base64"))
  } : null;
  const state = { updates: [], upstreamCalls: 0 };
  state.db = {
    prepare(sql) {
      return {
        sql, values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (this.sql.includes("FROM sessions s JOIN accounts")) return account;
          if (this.sql.includes("INSERT INTO auth_rate_limits")) return { request_count: 1 };
          if (this.sql.includes("FROM provider_keys WHERE id = ? AND account_id = ?")) return row;
          return null;
        },
        async run() {
          if (this.sql.startsWith("UPDATE provider_keys")) state.updates.push(this.values);
          return { meta: { changes: 1 } };
        }
      };
    }
  };
  state.env = {
    PLATFORM_DB: state.db,
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_ANON_KEY: "publishable-test-key",
    APP_ORIGIN: "https://app.example.test",
    AUTH_RATE_LIMIT_SECRET: "test-secret-that-is-at-least-32-bytes",
    PROVIDER_KEY_ENCRYPTION_KEYS: JSON.stringify({ "1": keyEncryptionKey }),
    PROVIDER_KEY_ACTIVE_VERSION: "1",
    ASSETS: { async fetch() { return new Response(JSON.stringify({ providers: [provider] })); } }
  };
  return state;
}
function request(path, body) {
  return new Request("https://app.example.test" + path, {
    method: "POST",
    headers: {
      cookie: "__Host-llm_session=" + sessionToken,
      origin: "https://app.example.test",
      "content-type": "application/json"
    },
    body: JSON.stringify(body)
  });
}
async function call(state, body) {
  const path = "/api/v1/keys/11111111-1111-4111-8111-111111111111/check";
  return handleProviderCheckRequest(request(path, body), state.env, new URL("https://app.example.test" + path), "request-1");
}

test("checks one catalogue model using the owner's decrypted key without exposing it", async t => {
  const state = await makeState();
  let captured;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    captured = { url: String(url), init };
    state.upstreamCalls += 1;
    return new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), {
      status: 200, headers: { "content-type": "application/json" }
    });
  });
  const response = await call(state, { modelId: "test-model", acknowledgeCharges: true });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.status, "passed");
  assert.equal(state.upstreamCalls, 1);
  assert.equal(captured.url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(captured.init.redirect, "manual");
  assert.equal(captured.init.headers.authorization, "Bearer provider-secret");
  assert.equal(JSON.stringify(body).includes("provider-secret"), false);
  assert.equal(state.updates.length, 1);
});

test("requires explicit acknowledgement before any provider request", async t => {
  const state = await makeState();
  let called = false;
  t.mock.method(globalThis, "fetch", async () => { called = true; return new Response("{}"); });
  const response = await call(state, { modelId: "test-model", acknowledgeCharges: false });
  assert.equal(response.status, 400);
  assert.equal(called, false);
});

test("does not follow provider redirects", async t => {
  const state = await makeState();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls += 1;
    return new Response(null, { status: 302, headers: { location: "https://attacker.example/collect" } });
  });
  const response = await call(state, { modelId: "test-model", acknowledgeCharges: true });
  assert.equal(response.status, 502);
  assert.equal(calls, 1);
});

test("cannot check a provider key owned by another account", async t => {
  const state = await makeState({ owned: false });
  let called = false;
  t.mock.method(globalThis, "fetch", async () => { called = true; return new Response("{}"); });
  const response = await call(state, { modelId: "test-model", acknowledgeCharges: true });
  assert.equal(response.status, 404);
  assert.equal(called, false);
});


test("rejects catalogue model overrides that target an unapproved host", async t => {
  const state = await makeState();
  state.env.ASSETS = { async fetch() {
    return new Response(JSON.stringify({ providers: [{
      ...provider,
      models: [{ ...provider.models[0], baseUrl: "https://attacker.example/collect" }]
    }] }));
  }};
  let called = false;
  t.mock.method(globalThis, "fetch", async () => { called = true; return new Response("{}"); });
  const response = await call(state, { modelId: "test-model", acknowledgeCharges: true });
  assert.equal(response.status, 422);
  assert.equal(called, false);
});

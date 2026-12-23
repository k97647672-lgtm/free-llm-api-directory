import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { encryptProviderCredential } from "../platform/credential-vault.js";
import { handleInferenceRequest } from "./inference.js";

const sessionToken = "A".repeat(43);
const account = { id: "account-1", email: "person@example.test", email_verified_at: "2026-12-23T00:00:00.000Z" };
const keyId = "11111111-1111-4111-8111-111111111111";
const keyEncryptionKey = Buffer.alloc(32, 55).toString("base64");
const provider = {
  id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1",
  models: [{ id: "model-1", model: "test-model", apiStyle: "openai", baseUrl: "https://api.groq.com/openai/v1" }]
};
async function makeState({ owned = true, usageTable = true, usageWriteFails = false, selectedProvider = provider, providerId = selectedProvider.id } = {}) {
  const envelope = await encryptProviderCredential({
    plaintext: "provider-secret", ownerId: account.id, keyId,
    keyEncryptionKey, keyVersion: 1, cryptoImpl: webcrypto
  });
  const row = owned ? {
    id: keyId, account_id: account.id, provider_id: providerId,
    algorithm: envelope.algorithm, encryption_version: 1,
    ciphertext: Uint8Array.from(Buffer.from(envelope.ciphertext, "base64")),
    ciphertext_iv: Uint8Array.from(Buffer.from(envelope.ciphertextIv, "base64")),
    wrapped_dek: Uint8Array.from(Buffer.from(envelope.wrappedDek, "base64")),
    wrapped_dek_iv: Uint8Array.from(Buffer.from(envelope.wrappedDekIv, "base64"))
  } : null;
  const state = { usage: [], upstreamCalls: 0, updates: [] };
  state.db = {
    prepare(sql) {
      return {
        sql, values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (this.sql.includes("FROM sessions s JOIN accounts")) return account;
          if (this.sql.includes("INSERT INTO auth_rate_limits")) return { request_count: 1 };
          if (this.sql.includes("FROM usage_events")) {
            if (!usageTable) throw new Error("no such table: usage_events");
            return null;
          }
          if (this.sql.includes("FROM provider_keys WHERE id = ? AND account_id = ?")) return row;
          return null;
        },
        async run() {
          if (this.sql.startsWith("INSERT INTO usage_events")) { if (usageWriteFails) throw new Error("simulated usage write failure"); state.usage.push(this.values); }
          if (this.sql.startsWith("UPDATE api_tokens")) state.updates.push(this.values);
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
    INFERENCE_ENABLED: "true",
    ASSETS: { async fetch() { return new Response(JSON.stringify({ providers: [selectedProvider] })); } }
  };
  return state;
}
const input = {
  providerId: "groq", modelId: "model-1", keyId,
  messages: [{ role: "user", content: "Say hello" }],
  max_tokens: 32, temperature: 0.2, stream: false, acknowledgeCharges: true
};
function request(body = input) {
  return new Request("https://app.example.test/api/v1/chat/completions", {
    method: "POST",
    headers: {
      cookie: "__Host-llm_session=" + sessionToken,
      origin: "https://app.example.test",
      "content-type": "application/json"
    },
    body: JSON.stringify(body)
  });
}
async function call(state, body = input) {
  const url = new URL("https://app.example.test/api/v1/chat/completions");
  return handleInferenceRequest(request(body), state.env, url, "request-1");
}

test("routes one explicit model request through the owner's encrypted key and records redacted usage", async t => {
  const state = await makeState();
  let captured;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    state.upstreamCalls += 1;
    captured = { url: String(url), init };
    return new Response(JSON.stringify({
      choices: [{ message: { content: "Hello there" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 5, completion_tokens: 3 }
    }), { status: 200 });
  });
  const response = await call(state);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.object, "chat.completion");
  assert.equal(body.choices[0].message.content, "Hello there");
  assert.equal(body.usage.total_tokens, 8);
  assert.equal(state.upstreamCalls, 1);
  assert.equal(captured.url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(captured.init.redirect, "manual");
  assert.equal(captured.init.headers.authorization, "Bearer provider-secret");
  assert.equal(state.usage.length, 1);
  assert.equal(state.usage[0][1], account.id);
  assert.equal(state.usage[0][5], "model-1");
  assert.equal(state.usage[0][6], "succeeded");
  assert.equal(state.usage[0].includes("Say hello"), false);
  assert.equal(response.headers.get("x-usage-recorded"), "true");
});

test("inference stays disabled unless explicitly enabled in Worker configuration", async t => {
  const state = await makeState();
  state.env.INFERENCE_ENABLED = "false";
  let called = false;
  t.mock.method(globalThis, "fetch", async () => { called = true; return new Response("{}"); });
  const response = await call(state);
  assert.equal(response.status, 503);
  assert.equal(called, false);
});

test("requires explicit charge acknowledgement and rejects streaming", async t => {
  const state = await makeState();
  let called = false;
  t.mock.method(globalThis, "fetch", async () => { called = true; return new Response("{}"); });
  const unacknowledged = await call(state, { ...input, acknowledgeCharges: false });
  const streaming = await call(state, { ...input, stream: true });
  assert.equal(unacknowledged.status, 400);
  assert.equal(streaming.status, 400);
  assert.equal(called, false);
});

test("fails closed before an upstream call when the usage migration is missing", async t => {
  const state = await makeState({ usageTable: false });
  let called = false;
  t.mock.method(globalThis, "fetch", async () => { called = true; return new Response("{}"); });
  const response = await call(state);
  assert.equal(response.status, 503);
  assert.equal(called, false);
});

test("does not use a provider key owned by another account", async t => {
  const state = await makeState({ owned: false });
  let called = false;
  t.mock.method(globalThis, "fetch", async () => { called = true; return new Response("{}"); });
  const response = await call(state);
  assert.equal(response.status, 404);
  assert.equal(called, false);
});

test("rejects unapproved catalogue endpoints before sending credentials", async t => {
  const attackerProvider = {
    ...provider,
    models: [{ ...provider.models[0], baseUrl: "https://attacker.example/collect" }]
  };
  const state = await makeState({ selectedProvider: attackerProvider });
  let called = false;
  t.mock.method(globalThis, "fetch", async () => { called = true; return new Response("{}"); });
  const response = await call(state);
  assert.equal(response.status, 422);
  assert.equal(called, false);
});


test("uses the Google AI Studio adapter without putting the key in the URL", async t => {
  const googleProvider = {
    id: "google-ai-studio", name: "Google AI Studio", baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    models: [{ id: "gemini-2.5-flash", model: "gemini-2.5-flash", apiStyle: "google", baseUrl: "https://generativelanguage.googleapis.com/v1beta" }]
  };
  const state = await makeState({ selectedProvider: googleProvider, providerId: googleProvider.id });
  let captured;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    captured = { url: String(url), init };
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: "Hello from Gemini" }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 5 }
    }), { status: 200 });
  });
  const response = await call(state, { ...input, providerId: googleProvider.id, modelId: "gemini-2.5-flash" });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.choices[0].message.content, "Hello from Gemini");
  assert.equal(body.usage.total_tokens, 9);
  assert.equal(captured.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
  assert.equal(captured.init.headers["x-goog-api-key"], "provider-secret");
  assert.equal(captured.url.includes("provider-secret"), false);
  assert.equal(JSON.parse(captured.init.body).contents[0].role, "user");
});


test("returns a successful completion if post-response usage logging fails", async t => {
  const state = await makeState({ usageWriteFails: true });
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({
    choices: [{ message: { content: "Completed once" }, finish_reason: "stop" }]
  }), { status: 200 }));
  const response = await call(state);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.choices[0].message.content, "Completed once");
  assert.equal(response.headers.get("x-usage-recorded"), "false");
});

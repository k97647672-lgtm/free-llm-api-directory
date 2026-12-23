import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";

const catalogue = { lastRefreshed: "2026-12-22", providers: [{ id: "sample-provider", name: "Sample Provider", models: [{ id: "sample-model", name: "Sample Model", free: true }] }] };
function envWithAsset(body = JSON.stringify(catalogue), status = 200) {
  return { ASSETS: { async fetch(request) {
    assert.equal(new URL(request.url).pathname, "/providers.json");
    return new Response(body, { status, headers: { "content-type": "application/json" } });
  }}};
}

test("health endpoint returns service status without storage bindings", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/v1/health"), {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "ok");
  assert.ok(response.headers.get("x-request-id"));
});
test("provider endpoint serves the existing catalogue", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/v1/providers"), envWithAsset());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.catalogueUpdatedAt, "2026-12-22");
  assert.equal(body.providers[0].id, "sample-provider");
  assert.match(response.headers.get("cache-control"), /max-age=300/);
});
test("model endpoint adds provider identity to each model", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/v1/models"), envWithAsset());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.count, 1);
  assert.equal(body.models[0].providerId, "sample-provider");
  assert.equal(body.models[0].id, "sample-model");
});
test("unknown API routes return 404", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/v1/unknown"), envWithAsset());
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, "not_found");
});
test("write methods are rejected before catalogue access", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/v1/providers", { method: "POST" }), envWithAsset());
  assert.equal(response.status, 405);
});
test("invalid catalogue JSON fails closed with a generic response", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/v1/providers"), envWithAsset("{not-json"));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "catalogue_unavailable");
});
test("non-API requests pass through to static assets", async () => {
  const request = new Request("https://example.test/");
  const env = { ASSETS: { async fetch(received) { assert.equal(received, request); return new Response("site"); }}};
  const response = await worker.fetch(request, env);
  assert.equal(await response.text(), "site");
});


test("scheduled maintenance deletes expired auth rows in one D1 batch", async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return { sql, bind(...values) { this.values = values; return this; } };
    },
    async batch(items) {
      statements.push(...items);
      return items.map(() => ({ success: true }));
    }
  };
  await worker.scheduled({ cron: "0 * * * *", scheduledTime: Date.parse("2026-12-23T12:00:00Z") }, {
    PLATFORM_DB: db
  });
  assert.equal(statements.length, 2);
  assert.match(statements[0].sql, /DELETE FROM sessions WHERE expires_at <= \?/);
  assert.match(statements[1].sql, /DELETE FROM auth_rate_limits WHERE expires_at <= \?/);
  assert.equal(statements[0].values[0], "2026-12-23T12:00:00.000Z");
  assert.equal(statements[1].values[0], "2026-12-23T12:00:00.000Z");
});

test("scheduled maintenance ignores unrelated cron events", async () => {
  let called = false;
  await worker.scheduled({ cron: "15 * * * *", scheduledTime: Date.now() }, {
    PLATFORM_DB: { batch: async () => { called = true; } }
  });
  assert.equal(called, false);
});


test("scheduled maintenance rotates at most one selected batch of provider credentials", async () => {
  const { webcrypto } = await import("node:crypto");
  const { encryptProviderCredential, decryptProviderCredential } = await import("../platform/credential-vault.js");
  const oldKey = Buffer.alloc(32, 11).toString("base64");
  const newKey = Buffer.alloc(32, 22).toString("base64");
  const oldEnvelope = await encryptProviderCredential({
    plaintext: "provider-secret", ownerId: "account-1", keyId: "key-1",
    keyEncryptionKey: oldKey, keyVersion: 1, cryptoImpl: webcrypto
  });
  const row = {
    id: "key-1", account_id: "account-1", algorithm: oldEnvelope.algorithm,
    encryption_version: 1,
    ciphertext: Uint8Array.from(Buffer.from(oldEnvelope.ciphertext, "base64")),
    ciphertext_iv: Uint8Array.from(Buffer.from(oldEnvelope.ciphertextIv, "base64")),
    wrapped_dek: Uint8Array.from(Buffer.from(oldEnvelope.wrappedDek, "base64")),
    wrapped_dek_iv: Uint8Array.from(Buffer.from(oldEnvelope.wrappedDekIv, "base64"))
  };
  const batched = [];
  const db = {
    prepare(sql) {
      return {
        sql,
        values: [],
        bind(...values) { this.values = values; return this; },
        async all() { return { results: [row] }; }
      };
    },
    async batch(items) { batched.push(...items); return items.map(() => ({ success: true })); }
  };
  await worker.scheduled({
    cron: "0 * * * *", scheduledTime: Date.parse("2026-12-23T12:00:00Z")
  }, {
    PLATFORM_DB: db,
    PROVIDER_KEY_ENCRYPTION_KEYS: JSON.stringify({ "1": oldKey, "2": newKey }),
    PROVIDER_KEY_ACTIVE_VERSION: "2"
  });
  assert.equal(batched.length, 3);
  assert.match(batched[2].sql, /UPDATE provider_keys SET/);
  assert.equal(batched[2].values[1], 2);
  const rotated = {
    algorithm: batched[2].values[0],
    keyVersion: batched[2].values[1],
    ciphertext: Buffer.from(batched[2].values[2]).toString("base64"),
    ciphertextIv: Buffer.from(batched[2].values[3]).toString("base64"),
    wrappedDek: Buffer.from(batched[2].values[4]).toString("base64"),
    wrappedDekIv: Buffer.from(batched[2].values[5]).toString("base64")
  };
  assert.equal(await decryptProviderCredential({
    envelope: rotated, ownerId: "account-1", keyId: "key-1",
    keyEncryptionKey: newKey, expectedKeyVersion: 2, cryptoImpl: webcrypto
  }), "provider-secret");
});

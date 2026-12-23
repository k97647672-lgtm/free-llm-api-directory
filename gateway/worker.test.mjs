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

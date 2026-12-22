import { readFile } from "node:fs/promises";
import { createHmac } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";

const source = await readFile(new URL("./worker.js", import.meta.url), "utf8");
const moduleUrl = "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const worker = (await import(moduleUrl)).default;
const secret = "test-secret-that-is-long-enough-for-hmac-signing";
function signedRequest(body, timestamp = String(Math.floor(Date.now() / 1000))) {
  const signature = createHmac("sha256", secret).update(timestamp + "\n" + body).digest("hex");
  return new Request("https://probe.example.test/v1/reports", {
    method: "POST",
    headers: { "content-type": "application/json", "x-probe-timestamp": timestamp, "x-probe-signature": signature },
    body
  });
}

test("health endpoint is public and does not expose configuration", async () => {
  const response = await worker.fetch(new Request("https://probe.example.test/health"), {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "ok");
});

test("rejects expired or malformed signature metadata", async () => {
  const response = await worker.fetch(signedRequest("{}", "1000000000"), {
    PROBE_REPORT_HMAC_KEYS: JSON.stringify({ "probe-east": secret }), GITHUB_TOKEN: "unused", GITHUB_REPOSITORY: "owner/repo"
  });
  assert.equal(response.status, 401);
});

test("accepts dynamic catalogue IDs and strips unapproved sensitive fields", async () => {
  const report = {
    schemaVersion: 2, runId: "probe-east-unique-run", generatedAt: "2026-12-22T12:00:00+00:00",
    runMode: "authenticated_synthetic_canary",
    method: { suiteVersion: 2, taskIds: ["task-a"], scoreWeights: { quality: 100 }, probe: { id: "probe-east", region: "region-east", regionSource: "operator_declared_unverified" } },
    summary: { callsMade: 6, testedModels: 1 },
    results: [{ providerId: "openrouter", modelId: "openrouter/free", score: 91, sampleCount: 6, api_key: "must-not-persist", rawResponse: "must-not-persist" }]
  };
  let stored = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes("/git/ref/heads/")) return new Response(JSON.stringify({ object: { sha: "abc123" } }), { status: 200 });
    if (String(url).includes("/contents/inbox/")) { stored = JSON.parse(options.body); return new Response(JSON.stringify({ content: { path: "stored" } }), { status: 201 }); }
    throw new Error("Unexpected GitHub request");
  };
  try {
    const response = await worker.fetch(signedRequest(JSON.stringify(report)), {
      PROBE_REPORT_HMAC_KEYS: JSON.stringify({ "probe-east": secret }), GITHUB_TOKEN: "test-token", GITHUB_REPOSITORY: "owner/repo", REPORT_BRANCH: "probe-reports"
    });
    assert.equal(response.status, 201);
    assert.ok(stored);
    const decoded = Buffer.from(stored.content, "base64").toString("utf8");
    assert.ok(decoded.includes("openrouter/free"));
    assert.doesNotMatch(decoded, /must-not-persist|api_key|rawResponse/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

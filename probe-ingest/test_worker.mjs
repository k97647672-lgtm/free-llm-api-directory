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
    PROBE_REPORT_HMAC_KEYS: JSON.stringify({ "probe-east": secret }), GITHUB_TOKEN: "test-github-token-for-probe-ingestion", GITHUB_REPOSITORY: "owner/repo"
  });
  assert.equal(response.status, 401);
});

test("accepts dynamic catalogue IDs and strips unapproved sensitive fields", async () => {
  const report = {
    schemaVersion: 2, runId: "probe-east-unique-run", generatedAt: "2026-12-22T12:00:00+00:00",
    runMode: "authenticated_synthetic_canary",
    method: {
      suiteVersion: 2, taskIds: ["task-a"],
      scoreWeights: { availability: 30, latency: 20, stability: 10, protocolIntegrity: 20, taskQuality: 20 },
      latencyReferenceMs: 1000, timeoutSeconds: 20, repeatsPerTask: 1, maxCalls: 6,
      probe: { id: "probe-east", region: "region-east", regionSource: "operator_declared_unverified" },
      note: "attacker supplied note must not persist"
    },
    summary: { callsMade: 6, testedModels: 1, successfulModels: 1, failedModels: 0 },
    results: [{
      providerId: "openrouter", modelId: "openrouter/free", providerName: "OpenRouter",
      modelName: "Free model", model: "openrouter/free", accessType: "free_tier",
      score: 91, confidence: "low", sampleCount: 6, successCount: 6,
      availabilityPct: 100, medianLatencyMs: 100, p95LatencyMs: 200,
      protocolIntegrityPct: 100, taskPassPct: 100,
      taskResults: { "task-a": { attempts: 6, passed: 6, passPct: 100 } },
      scoreBreakdown: { availability: 30, latency: 20, stability: 10, protocolIntegrity: 20, taskQuality: 20 },
      errorClasses: [], lastTestedAt: "2026-12-22T12:00:00+00:00",
      api_key: "must-not-persist", rawResponse: "must-not-persist"
    }],
    notice: "attacker supplied notice must not persist"
  };
  let stored = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    assert.equal(options.redirect, "error");
    assert.ok(options.signal);
    if (String(url).includes("/git/ref/heads/")) return new Response(JSON.stringify({ object: { sha: "abc123" } }), { status: 200 });
    if (String(url).includes("/contents/inbox/")) { stored = JSON.parse(options.body); return new Response(JSON.stringify({ content: { path: "stored" } }), { status: 201 }); }
    throw new Error("Unexpected GitHub request");
  };
  try {
    const response = await worker.fetch(signedRequest(JSON.stringify(report)), {
      PROBE_REPORT_HMAC_KEYS: JSON.stringify({ "probe-east": secret }), GITHUB_TOKEN: "test-github-token-for-probe-ingestion", GITHUB_REPOSITORY: "owner/repo", REPORT_BRANCH: "probe-reports"
    });
    assert.equal(response.status, 201);
    assert.ok(stored);
    const decoded = Buffer.from(stored.content, "base64").toString("utf8");
    assert.ok(decoded.includes("openrouter/free"));
    assert.doesNotMatch(decoded, /must-not-persist|api_key|rawResponse|attacker supplied/);
    assert.match(decoded, /Canary evidence only/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("rejects malformed nested metrics and unsupported report modes", async () => {
  const report = {
    schemaVersion: 2, runId: "probe-east-invalid-run", generatedAt: "2026-12-22T12:00:00+00:00",
    runMode: "authenticated_synthetic_canary",
    method: {
      suiteVersion: 2, taskIds: ["task-a"],
      scoreWeights: { availability: 30, latency: 20, stability: 10, protocolIntegrity: 20, taskQuality: 20 },
      latencyReferenceMs: 1000, timeoutSeconds: 20, repeatsPerTask: 1, maxCalls: 6,
      probe: { id: "probe-east", region: "region-east", regionSource: "operator_declared_unverified" }
    },
    summary: { callsMade: 6, testedModels: 1, successfulModels: 1, failedModels: 0 },
    results: [{ providerId: "openrouter", modelId: "openrouter/free", score: 91,
      sampleCount: 6, successCount: 6,
      taskResults: { "task-a": { attempts: 6, passed: 7, passPct: 100 } }
    }]
  };
  const response = await worker.fetch(signedRequest(JSON.stringify(report)), {
    PROBE_REPORT_HMAC_KEYS: JSON.stringify({ "probe-east": secret }),
    GITHUB_TOKEN: "test-github-token-for-probe-ingestion", GITHUB_REPOSITORY: "owner/repo"
  });
  assert.equal(response.status, 400);
});

test("rejects non-JSON content types before signature processing", async () => {
  const response = await worker.fetch(new Request("https://probe.example.test/v1/reports", {
    method: "POST", headers: { "content-type": "text/plain" }, body: "{}"
  }), {
    PROBE_REPORT_HMAC_KEYS: JSON.stringify({ "probe-east": secret }),
    GITHUB_TOKEN: "test-github-token-for-probe-ingestion", GITHUB_REPOSITORY: "owner/repo"
  });
  assert.equal(response.status, 415);
});

test("rejects malformed HMAC key registries", async () => {
  const response = await worker.fetch(signedRequest("{\"method\":{\"probe\":{\"id\":\"probe-east\"}}}"), {
    PROBE_REPORT_HMAC_KEYS: JSON.stringify({ "bad/id": "short" }),
    GITHUB_TOKEN: "test-github-token-for-probe-ingestion", GITHUB_REPOSITORY: "owner/repo"
  });
  assert.equal(response.status, 503);
});

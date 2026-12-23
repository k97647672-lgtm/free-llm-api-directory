const MAX_BODY_BYTES = 256 * 1024;
const MAX_RESULTS = 200;
const SAFE_TOP = ["schemaVersion", "runId", "generatedAt", "runMode", "method", "summary", "results", "notice"];
const SAFE_METHOD = ["suiteVersion", "taskIds", "scoreWeights", "latencyReferenceMs", "timeoutSeconds", "repeatsPerTask", "maxCalls", "probe", "note"];
const SAFE_SUMMARY = ["callsMade", "testedModels", "successfulModels", "failedModels"];
const SAFE_RESULT = ["providerId", "providerName", "modelId", "modelName", "model", "accessType", "sampleCount", "successCount", "availabilityPct", "medianLatencyMs", "p95LatencyMs", "protocolIntegrityPct", "taskPassPct", "taskResults", "score", "confidence", "errorClasses", "lastTestedAt", "scoreBreakdown"];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
function pick(source, fields) {
  const out = {};
  for (const field of fields) if (source && Object.hasOwn(source, field)) out[field] = source[field];
  return out;
}
function validId(value) {
  return typeof value === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(value);
}
function validBranch(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 100 &&
    /^[A-Za-z0-9._/-]+$/.test(value) && !value.includes("..") && !value.startsWith("/") && !value.endsWith("/");
}

function validCatalogueId(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);
}
function safeText(value, maxLength = 256) {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength &&
    !/[\u0000-\u001f\u007f]/.test(value);
}
function validTimestamp(value) {
  return safeText(value, 40) && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}
function finiteRange(value, min, max) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
function integerRange(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}
function sanitizeReport(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Report must be a JSON object");
  if (input.schemaVersion !== 2 || !validId(input.runId) ||
      input.runMode !== "authenticated_synthetic_canary" || !validTimestamp(input.generatedAt)) {
    throw new Error("Unsupported report schema or invalid run metadata");
  }
  const method = input.method || {};
  const probe = method.probe || {};
  if (!Number.isSafeInteger(method.suiteVersion) || method.suiteVersion < 1) throw new Error("Missing benchmark suite version");
  if (!validId(probe.id) || !validId(probe.region) || probe.regionSource !== "operator_declared_unverified") {
    throw new Error("Invalid probe identity or region provenance");
  }
  if (!Array.isArray(method.taskIds) || method.taskIds.length < 1 || method.taskIds.length > 50 ||
      !method.taskIds.every(validId)) throw new Error("Invalid benchmark task list");
  if (!method.scoreWeights || typeof method.scoreWeights !== "object" || Array.isArray(method.scoreWeights)) {
    throw new Error("Invalid score weights");
  }
  const weightKeys = ["availability", "latency", "stability", "protocolIntegrity", "taskQuality"];
  const weights = pick(method.scoreWeights, weightKeys);
  if (Object.keys(method.scoreWeights).length !== weightKeys.length ||
      Object.keys(weights).length !== weightKeys.length ||
      !Object.values(weights).every(value => finiteRange(value, 0, 100)) ||
      Math.abs(Object.values(weights).reduce((sum, value) => sum + value, 0) - 100) > 0.001) {
    throw new Error("Invalid score weights");
  }
  if (!finiteRange(method.latencyReferenceMs, 1, 600000) ||
      !finiteRange(method.timeoutSeconds, 1, 60) ||
      !integerRange(method.repeatsPerTask, 1, 10) ||
      !integerRange(method.maxCalls, 1, 300)) throw new Error("Invalid benchmark limits");

  if (!Array.isArray(input.results) || input.results.length < 1 || input.results.length > MAX_RESULTS) {
    throw new Error("Invalid result count");
  }
  const seenModels = new Set();
  const results = input.results.map(result => {
    if (!result || typeof result !== "object" || Array.isArray(result) ||
        !validCatalogueId(result.providerId) || !validCatalogueId(result.modelId)) {
      throw new Error("Invalid provider/model result identity");
    }
    const identity = result.providerId + "|" + result.modelId;
    if (seenModels.has(identity)) throw new Error("Duplicate provider/model result");
    seenModels.add(identity);
    if (!finiteRange(result.score, 0, 100) ||
        !integerRange(result.sampleCount, 1, 10000) ||
        !integerRange(result.successCount, 0, result.sampleCount)) {
      throw new Error("Invalid model score or sample counts");
    }
    for (const field of ["availabilityPct", "protocolIntegrityPct", "taskPassPct"]) {
      if (result[field] !== undefined && !finiteRange(result[field], 0, 100)) throw new Error("Invalid percentage metric");
    }
    for (const field of ["medianLatencyMs", "p95LatencyMs"]) {
      if (result[field] !== undefined && result[field] !== null && !finiteRange(result[field], 0, 600000)) {
        throw new Error("Invalid latency metric");
      }
    }
    if (result.confidence !== undefined && !["low", "moderate", "higher"].includes(result.confidence)) {
      throw new Error("Invalid confidence value");
    }
    for (const field of ["providerName", "modelName", "model", "accessType"]) {
      if (result[field] !== undefined && !safeText(result[field], 256)) throw new Error("Invalid model metadata");
    }
    if (result.lastTestedAt !== undefined && !validTimestamp(result.lastTestedAt)) throw new Error("Invalid result timestamp");
    const clean = pick(result, SAFE_RESULT);
    if (result.taskResults !== undefined) {
      if (!result.taskResults || typeof result.taskResults !== "object" || Array.isArray(result.taskResults) ||
          Object.keys(result.taskResults).length > 50) throw new Error("Invalid task result map");
      clean.taskResults = Object.create(null);
      for (const [taskId, value] of Object.entries(result.taskResults)) {
        if (!validId(taskId) || !value || typeof value !== "object" || Array.isArray(value) ||
            !integerRange(value.attempts, 0, 100) || !integerRange(value.passed, 0, value.attempts) ||
            !finiteRange(value.passPct, 0, 100)) throw new Error("Invalid task result");
        clean.taskResults[taskId] = pick(value, ["attempts", "passed", "passPct"]);
      }
    }
    if (result.scoreBreakdown !== undefined) {
      if (!result.scoreBreakdown || typeof result.scoreBreakdown !== "object" || Array.isArray(result.scoreBreakdown)) {
        throw new Error("Invalid score breakdown");
      }
      const breakdownKeys = ["availability", "latency", "stability", "protocolIntegrity", "taskQuality"];
      const breakdown = pick(result.scoreBreakdown, breakdownKeys);
      if (Object.keys(breakdown).length !== breakdownKeys.length ||
          !Object.values(breakdown).every(value => finiteRange(value, 0, 100))) {
        throw new Error("Invalid score breakdown");
      }
      clean.scoreBreakdown = breakdown;
    }
    if (result.errorClasses !== undefined) {
      if (!Array.isArray(result.errorClasses) || result.errorClasses.length > 30 ||
          !result.errorClasses.every(item => typeof item === "string" && /^[a-z0-9_-]{1,64}$/.test(item))) {
        throw new Error("Invalid error classifications");
      }
      clean.errorClasses = [...new Set(result.errorClasses)];
    }
    return clean;
  });
  const summary = input.summary || {};
  if (!integerRange(summary.callsMade, 1, 300) ||
      !integerRange(summary.testedModels, 1, MAX_RESULTS) ||
      !integerRange(summary.successfulModels, 0, summary.testedModels) ||
      !integerRange(summary.failedModels, 0, summary.testedModels) ||
      summary.successfulModels + summary.failedModels !== summary.testedModels ||
      summary.testedModels !== results.length || summary.callsMade > method.maxCalls) {
    throw new Error("Invalid report summary");
  }
  const clean = pick(input, SAFE_TOP);
  clean.runMode = "authenticated_synthetic_canary";
  clean.method = pick(method, SAFE_METHOD);
  clean.method.probe = { id: probe.id, region: probe.region, regionSource: "operator_declared_unverified" };
  clean.method.scoreWeights = weights;
  clean.method.note = "Canary evidence only. This task suite is not a comprehensive model-quality evaluation.";
  clean.summary = pick(summary, SAFE_SUMMARY);
  clean.results = results;
  clean.notice = "Synthetic canary evidence only. API quotas may be consumed; results do not establish free access, quota or geographic verification. No prompts, response text or credentials are stored.";
  return { report: clean, probeId: probe.id, runId: input.runId };
}
function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
async function verifySignature(secret, timestamp, body, signature) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "\n" + body));
  const expected = [...new Uint8Array(signed)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  if (expected.length !== signature.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return difference === 0;
}
async function githubRequest(env, path, options = {}) {
  const response = await fetch("https://api.github.com/repos/" + env.GITHUB_REPOSITORY + path, {
    ...options,
    redirect: "error",
    signal: options.signal || AbortSignal.timeout(10000),
    headers: { "accept": "application/vnd.github+json", "authorization": "Bearer " + env.GITHUB_TOKEN, "x-github-api-version": "2022-11-28", "user-agent": "free-llm-probe-ingest", ...(options.headers || {}) }
  });
  return response;
}
async function ensureReportBranch(env) {
  const branch = encodeURIComponent(env.REPORT_BRANCH || "probe-reports");
  let response = await githubRequest(env, "/git/ref/heads/" + branch);
  if (response.ok) return;
  if (response.status !== 404) throw new Error("Could not inspect report branch");
  const base = encodeURIComponent(env.BASE_BRANCH || "main");
  const baseResponse = await githubRequest(env, "/git/ref/heads/" + base);
  if (!baseResponse.ok) throw new Error("Could not read base branch");
  const baseData = await baseResponse.json();
  response = await githubRequest(env, "/git/refs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ref: "refs/heads/" + (env.REPORT_BRANCH || "probe-reports"), sha: baseData.object.sha }) });
  if (!response.ok && response.status !== 422) throw new Error("Could not initialize isolated report branch");
}
async function storeReport(env, clean, probeId, runId) {
  await ensureReportBranch(env);
  const branch = env.REPORT_BRANCH || "probe-reports";
  const path = "contents/inbox/" + encodeURIComponent(probeId) + "/" + encodeURIComponent(runId) + ".json";
  const response = await githubRequest(env, "/" + path, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: "Add sanitized benchmark report " + probeId + "/" + runId, content: toBase64(JSON.stringify(clean, null, 2) + "\n"), branch })
  });
  if (response.ok) return "stored";
  if (response.status === 422) {
    const existing = await githubRequest(env, "/" + path + "?ref=" + encodeURIComponent(branch));
    if (existing.ok) return "duplicate";
  }
  throw new Error("Report could not be stored in the isolated report branch");
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return json({ status: "ok", service: "probe-ingest", storage: "isolated-github-branch" });
    if (request.method !== "POST" || url.pathname !== "/v1/reports") return json({ error: "Not found" }, 404);
    const repositoryParts = typeof env.GITHUB_REPOSITORY === "string" ? env.GITHUB_REPOSITORY.split("/") : [];
    if (!env.PROBE_REPORT_HMAC_KEYS || typeof env.GITHUB_TOKEN !== "string" || env.GITHUB_TOKEN.length < 20 ||
        repositoryParts.length !== 2 || !repositoryParts.every(part => /^[A-Za-z0-9_.-]{1,100}$/.test(part)) ||
        !validBranch(env.REPORT_BRANCH || "probe-reports") ||
        !validBranch(env.BASE_BRANCH || "main") ||
        (env.REPORT_BRANCH || "probe-reports") === (env.BASE_BRANCH || "main")) {
      return json({ error: "Service is not configured" }, 503);
    }
    if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
      return json({ error: "Expected application/json" }, 415);
    }
    const length = Number(request.headers.get("content-length") || 0);
    if (length > MAX_BODY_BYTES) return json({ error: "Report too large" }, 413);
    const body = await request.text();
    if (new TextEncoder().encode(body).length > MAX_BODY_BYTES) return json({ error: "Report too large" }, 413);
    const timestamp = request.headers.get("x-probe-timestamp") || "";
    const signature = request.headers.get("x-probe-signature") || "";
    if (!/^\d{10}$/.test(timestamp) || !/^[a-f0-9]{64}$/.test(signature) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return json({ error: "Invalid or expired signature metadata" }, 401);
    let parsed;
    try { parsed = JSON.parse(body); } catch { return json({ error: "Invalid JSON" }, 400); }
    const probeId = parsed?.method?.probe?.id;
    if (!validId(probeId)) return json({ error: "Invalid probe identity" }, 400);
    let keyMap;
    try { keyMap = JSON.parse(env.PROBE_REPORT_HMAC_KEYS); } catch { return json({ error: "Probe key registry is invalid" }, 503); }
    if (!keyMap || typeof keyMap !== "object" || Array.isArray(keyMap) ||
        Object.keys(keyMap).length < 1 || Object.keys(keyMap).length > 100 ||
        !Object.entries(keyMap).every(([id, secret]) => validId(id) &&
          typeof secret === "string" && secret.length >= 32 && secret.length <= 256)) {
      return json({ error: "Probe key registry is invalid" }, 503);
    }
    const probeSecret = Object.hasOwn(keyMap, probeId) ? keyMap[probeId] : undefined;
    if (typeof probeSecret !== "string") return json({ error: "Probe is not authorized" }, 401);
    if (!await verifySignature(probeSecret, timestamp, body, signature)) return json({ error: "Signature verification failed" }, 401);
    let sanitized;
    try { sanitized = sanitizeReport(parsed); } catch (error) { return json({ error: error.message }, 400); }
    try {
      const status = await storeReport(env, sanitized.report, sanitized.probeId, sanitized.runId);
      return json({ accepted: true, status, probeId: sanitized.probeId, runId: sanitized.runId }, status === "duplicate" ? 200 : 201);
    } catch {
      return json({ error: "Report storage failed; retry with the same report ID" }, 502);
    }
  }
};

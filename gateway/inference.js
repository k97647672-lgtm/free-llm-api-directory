import { getAuthenticatedAccount, hasValidMutationOrigin, enforceAccountRateLimit } from "./auth.js";
import { decryptProviderCredential } from "../platform/credential-vault.js";
import { loadProviderKeyring } from "../platform/keyring.js";
import { endpointFor, validProviderResponse } from "./provider-check.js";

const MAX_BODY_BYTES = 32 * 1024;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 8000;
const encoder = new TextEncoder();
const ALLOWED_BODY_FIELDS = new Set([
  "providerId", "modelId", "keyId", "messages", "max_tokens",
  "temperature", "stream", "acknowledgeCharges"
]);

function json(data, status, requestId, extraHeaders = {}) {
  return new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-request-id": requestId,
    ...extraHeaders
  }});
}
function base64FromBytes(value) {
  if (typeof value === "string") return value;
  const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
  if (!(bytes instanceof Uint8Array)) throw new Error("Invalid credential envelope");
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
async function readBody(request) {
  if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) return null;
  if (Number(request.headers.get("content-length") || 0) > MAX_BODY_BYTES) return null;
  const raw = await request.text();
  if (encoder.encode(raw).byteLength > MAX_BODY_BYTES) return null;
  try { return JSON.parse(raw); } catch { return null; }
}
function validateRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some(key => !ALLOWED_BODY_FIELDS.has(key)) ||
      typeof body.providerId !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(body.providerId) ||
      typeof body.modelId !== "string" || body.modelId.length < 1 || body.modelId.length > 200 ||
      typeof body.keyId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.keyId) ||
      body.acknowledgeCharges !== true || (body.stream !== undefined && body.stream !== false) ||
      !Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > MAX_MESSAGES) {
    return null;
  }
  let totalChars = 0;
  let hasUserMessage = false;
  const messages = [];
  for (const item of body.messages) {
    if (!item || typeof item !== "object" || Array.isArray(item) ||
        Object.keys(item).some(key => key !== "role" && key !== "content") ||
        !["system", "user", "assistant"].includes(item.role) ||
        typeof item.content !== "string" || item.content.length < 1 ||
        item.content.length > MAX_MESSAGE_CHARS || item.content.includes("\u0000")) return null;
    if (item.role === "user") hasUserMessage = true;
    totalChars += item.content.length;
    if (totalChars > 20000) return null;
    messages.push({ role: item.role, content: item.content });
  }
  if (!hasUserMessage) return null;
  const maxTokens = body.max_tokens === undefined ? 256 : body.max_tokens;
  const temperature = body.temperature === undefined ? 0.7 : body.temperature;
  if (!Number.isSafeInteger(maxTokens) || maxTokens < 1 || maxTokens > 512 ||
      typeof temperature !== "number" || !Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
    return null;
  }
  return { providerId: body.providerId, modelId: body.modelId, keyId: body.keyId,
    messages, maxTokens, temperature };
}
async function readLimitedBody(stream) {
  if (!stream) return "";
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("Upstream response too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder("utf-8", { fatal: true }).decode(merged);
}
function tokenCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}
function parseCompletion(data, style) {
  if (!validProviderResponse(data, style)) return null;
  if (style === "google") {
    const candidate = data.candidates[0];
    const content = candidate.content.parts.map(part => part?.text || "").join("");
    return {
      content,
      finishReason: typeof candidate.finishReason === "string" ? candidate.finishReason.toLowerCase() : "stop",
      inputTokens: tokenCount(data.usageMetadata?.promptTokenCount),
      outputTokens: tokenCount(data.usageMetadata?.candidatesTokenCount)
    };
  }
  const choice = data.choices[0];
  return {
    content: choice.message.content,
    finishReason: typeof choice.finish_reason === "string" ? choice.finish_reason : "stop",
    inputTokens: tokenCount(data.usage?.prompt_tokens),
    outputTokens: tokenCount(data.usage?.completion_tokens)
  };
}
async function recordUsage(env, requestId, account, keyRow, providerId, modelId, status, upstreamStatus, latencyMs, inputTokens, outputTokens) {
  await env.PLATFORM_DB.prepare(
    "INSERT INTO usage_events (id, account_id, api_token_id, provider_key_id, provider_id, model_id, status, upstream_status, latency_ms, input_tokens, output_tokens) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    requestId, account.id, account.authMethod === "api_token" ? account.tokenId : null,
    keyRow.id, providerId, modelId, status, upstreamStatus, latencyMs, inputTokens, outputTokens
  ).run();
}
async function runInference(request, env, requestId, account) {
  if (account.authMethod === "session" && !hasValidMutationOrigin(request, env)) {
    return json({ error: { code: "origin_not_allowed" } }, 403, requestId);
  }
  if (!await enforceAccountRateLimit(env, account.id, "inference-account", 30)) {
    return json({ error: { code: "try_later" } }, 429, requestId);
  }
  if (account.authMethod === "api_token" &&
      !await enforceAccountRateLimit(env, account.tokenId, "inference-token", 20)) {
    return json({ error: { code: "try_later" } }, 429, requestId);
  }
  const input = validateRequest(await readBody(request));
  if (!input) return json({ error: { code: "invalid_request", message: "Provide a supported model, owned key, bounded messages and acknowledge possible provider charges." } }, 400, requestId);

  // Check the usage table before making a billable upstream call. This fails
  // closed when migration 0002 has not yet been applied.
  await env.PLATFORM_DB.prepare("SELECT 1 AS ready FROM usage_events LIMIT 1").first();

  const keyRow = await env.PLATFORM_DB.prepare(
    "SELECT id, account_id, provider_id, algorithm, encryption_version, ciphertext, ciphertext_iv, wrapped_dek, wrapped_dek_iv FROM provider_keys WHERE id = ? AND account_id = ? AND provider_id = ? LIMIT 1"
  ).bind(input.keyId, account.id, input.providerId).first();
  if (!keyRow) return json({ error: { code: "provider_key_not_found" } }, 404, requestId);

  const asset = await env.ASSETS.fetch(new Request(new URL("/providers.json", request.url)));
  if (!asset.ok) return json({ error: { code: "catalogue_unavailable" } }, 503, requestId);
  const catalogueText = await asset.text();
  if (encoder.encode(catalogueText).byteLength > 2 * 1024 * 1024) return json({ error: { code: "catalogue_unavailable" } }, 503, requestId);
  const catalogue = JSON.parse(catalogueText);
  const provider = catalogue.providers?.find(item => item?.id === input.providerId);
  const model = provider?.models?.find(item => item?.id === input.modelId);
  if (!provider || !model || typeof model.model !== "string") {
    return json({ error: { code: "model_not_supported" } }, 400, requestId);
  }
  let upstreamUrl;
  try { upstreamUrl = endpointFor(provider, model); }
  catch { return json({ error: { code: "provider_not_supported" } }, 422, requestId); }

  const keyring = loadProviderKeyring(env);
  if (!keyring) return json({ error: { code: "credential_vault_unavailable" } }, 503, requestId);
  const version = Number(keyRow.encryption_version);
  const keyEncryptionKey = keyring.keys.get(version);
  if (!keyEncryptionKey) return json({ error: { code: "credential_key_version_unavailable" } }, 503, requestId);
  const credential = await decryptProviderCredential({
    envelope: {
      algorithm: keyRow.algorithm, keyVersion: version,
      ciphertext: base64FromBytes(keyRow.ciphertext),
      ciphertextIv: base64FromBytes(keyRow.ciphertext_iv),
      wrappedDek: base64FromBytes(keyRow.wrapped_dek),
      wrappedDekIv: base64FromBytes(keyRow.wrapped_dek_iv)
    },
    ownerId: account.id, keyId: keyRow.id, keyEncryptionKey, expectedKeyVersion: version
  });

  const headers = { "content-type": "application/json" };
  let payload;
  if (model.apiStyle === "google") {
    headers["x-goog-api-key"] = credential;
    const systemMessages = input.messages.filter(message => message.role === "system").map(message => message.content);
    payload = {
      ...(systemMessages.length ? { systemInstruction: { parts: systemMessages.map(text => ({ text })) } } : {}),
      contents: input.messages.filter(message => message.role !== "system").map(message => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }]
      })),
      generationConfig: { temperature: input.temperature, maxOutputTokens: input.maxTokens }
    };
  } else {
    headers.authorization = "Bearer " + credential;
    payload = {
      model: model.model,
      messages: input.messages,
      temperature: input.temperature,
      max_tokens: input.maxTokens,
      stream: false
    };
  }

  const started = Date.now();
  let response;
  let raw;
  try {
    response = await fetch(upstreamUrl, {
      method: "POST", headers, body: JSON.stringify(payload),
      redirect: "manual", signal: AbortSignal.timeout(20000)
    });
    const latency = Math.max(0, Date.now() - started);
    if (response.status < 200 || response.status >= 300) {
      try { await response.body?.cancel(); } catch {}
      try { await recordUsage(env, requestId, account, keyRow, input.providerId, input.modelId,
        "upstream_rejected", response.status, latency, null, null); } catch {}
      return json({ error: { code: "upstream_rejected", message: "The selected provider did not accept the request.", upstreamStatus: response.status } }, 502, requestId);
    }
    raw = await readLimitedBody(response.body);
  } catch {
    const latency = Math.max(0, Date.now() - started);
    try { await recordUsage(env, requestId, account, keyRow, input.providerId, input.modelId,
      "upstream_unavailable", null, latency, null, null); } catch {}
    return json({ error: { code: "upstream_unavailable", message: "The selected provider is temporarily unavailable." } }, 502, requestId);
  }

  let parsed;
  try { parsed = JSON.parse(raw); } catch {
    const latency = Math.max(0, Date.now() - started);
    try { await recordUsage(env, requestId, account, keyRow, input.providerId, input.modelId,
      "invalid_response", response.status, latency, null, null); } catch {}
    return json({ error: { code: "invalid_provider_response" } }, 502, requestId);
  }
  const completion = parseCompletion(parsed, model.apiStyle);
  if (!completion) {
    const latency = Math.max(0, Date.now() - started);
    try { await recordUsage(env, requestId, account, keyRow, input.providerId, input.modelId,
      "invalid_response", response.status, latency, null, null); } catch {}
    return json({ error: { code: "invalid_provider_response" } }, 502, requestId);
  }

  const latencyMs = Math.max(0, Date.now() - started);
  let usageRecorded = true;
  try {
    await recordUsage(env, requestId, account, keyRow, input.providerId, input.modelId,
      "succeeded", response.status, latencyMs, completion.inputTokens, completion.outputTokens);
  } catch { usageRecorded = false; }
  const usage = completion.inputTokens === null || completion.outputTokens === null ? undefined : {
    prompt_tokens: completion.inputTokens,
    completion_tokens: completion.outputTokens,
    total_tokens: completion.inputTokens + completion.outputTokens
  };
  return json({
    id: "chatcmpl_" + requestId,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: model.model,
    choices: [{ index: 0, message: { role: "assistant", content: completion.content }, finish_reason: completion.finishReason }],
    ...(usage ? { usage } : {})
  }, 200, requestId, { "x-usage-recorded": usageRecorded ? "true" : "false" });
}

export async function handleInferenceRequest(request, env, url, requestId) {
  if (request.method !== "POST") return json({ error: { code: "method_not_allowed" } }, 405, requestId);
  if (env.INFERENCE_ENABLED !== "true") return json({ error: { code: "inference_disabled", message: "Inference is not enabled on this deployment." } }, 503, requestId);
  try {
    const account = await getAuthenticatedAccount(request, env, "inference:invoke");
    if (!account) return json({ error: { code: "unauthenticated" } }, 401, requestId);
    return await runInference(request, env, requestId, account);
  } catch {
    return json({ error: { code: "inference_unavailable", message: "The inference request could not be completed." } }, 503, requestId);
  }
}

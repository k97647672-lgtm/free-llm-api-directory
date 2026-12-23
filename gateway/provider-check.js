import { getAuthenticatedAccount, hasValidMutationOrigin, enforceAccountRateLimit } from "./auth.js";
import { decryptProviderCredential } from "../platform/credential-vault.js";
import { loadProviderKeyring } from "../platform/keyring.js";

const MAX_BODY_BYTES = 2048;
const MAX_RESPONSE_BYTES = 64 * 1024;
const encoder = new TextEncoder();
const TRUSTED_HOSTS = {
  "google-ai-studio": "generativelanguage.googleapis.com",
  "openrouter": "openrouter.ai",
  "groq": "api.groq.com",
  "cerebras": "api.cerebras.ai",
  "nvidia": "integrate.api.nvidia.com",
  "cohere": "api.cohere.ai",
  "kilo-ai-gateway": "ai-gateway.kilo.ai",
  "alibaba-model-studio": "dashscope-intl.aliyuncs.com"
};

function json(data, status, requestId) {
  return new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-request-id": requestId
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
async function getCatalogue(request, env) {
  if (!env.ASSETS || typeof env.ASSETS.fetch !== "function") throw new Error("Catalogue unavailable");
  const response = await env.ASSETS.fetch(new Request(new URL("/providers.json", request.url)));
  if (!response.ok) throw new Error("Catalogue unavailable");
  const raw = await response.text();
  if (encoder.encode(raw).byteLength > 2 * 1024 * 1024) throw new Error("Catalogue unavailable");
  const catalogue = JSON.parse(raw);
  if (!Array.isArray(catalogue?.providers)) throw new Error("Catalogue unavailable");
  return catalogue;
}
export function endpointFor(provider, model) {
  const trustedHost = TRUSTED_HOSTS[provider.id];
  const base = String(model.baseUrl || provider.baseUrl || "").replace(/\/$/, "");
  if (!trustedHost || !base || base.includes("{") || base.includes("}")) {
    throw new Error("Unsupported provider endpoint");
  }
  const trustedBase = new URL(provider.baseUrl);
  const parsed = new URL(base);
  if (trustedBase.protocol !== "https:" || trustedBase.hostname !== trustedHost ||
      trustedBase.username || trustedBase.password || trustedBase.port && trustedBase.port !== "443" ||
      trustedBase.search || trustedBase.hash ||
      parsed.protocol !== "https:" || parsed.hostname !== trustedHost ||
      parsed.username || parsed.password || parsed.port && parsed.port !== "443" ||
      parsed.search || parsed.hash || parsed.pathname !== trustedBase.pathname.replace(/\/$/, "") &&
        !parsed.pathname.startsWith(trustedBase.pathname.replace(/\/$/, "") + "/")) {
    throw new Error("Unapproved provider endpoint");
  }
  if (model.apiStyle === "google") {
    return base + "/models/" + encodeURIComponent(model.model) + ":generateContent";
  }
  if (model.apiStyle === "openai") return base + "/chat/completions";
  throw new Error("Unsupported provider protocol");
}
export function validProviderResponse(data, style) {
  if (style === "google") {
    return Array.isArray(data?.candidates) &&
      Array.isArray(data.candidates[0]?.content?.parts) &&
      data.candidates[0].content.parts.some(part => typeof part?.text === "string");
  }
  return Array.isArray(data?.choices) && typeof data.choices[0]?.message?.content === "string";
}
async function runCheck(request, env, requestId, keyId, account) {
  if (account.authMethod === "session" && !hasValidMutationOrigin(request, env)) {
    return json({ error: { code: "origin_not_allowed" } }, 403, requestId);
  }
  if (!await enforceAccountRateLimit(env, account.id, "provider-key-check", 5)) {
    return json({ error: { code: "try_later" } }, 429, requestId);
  }
  const body = await readBody(request);
  if (!body || typeof body.modelId !== "string" || body.modelId.length > 200 ||
      body.acknowledgeCharges !== true) {
    return json({ error: { code: "invalid_check_request", message: "Select a catalogue model and acknowledge that the provider may charge for this test." } }, 400, requestId);
  }
  if (!/^[0-9a-f-]{36}$/i.test(keyId)) return json({ error: { code: "not_found" } }, 404, requestId);
  const row = await env.PLATFORM_DB.prepare(
    "SELECT id, account_id, provider_id, algorithm, encryption_version, ciphertext, ciphertext_iv, wrapped_dek, wrapped_dek_iv FROM provider_keys WHERE id = ? AND account_id = ? LIMIT 1"
  ).bind(keyId, account.id).first();
  if (!row) return json({ error: { code: "not_found" } }, 404, requestId);

  const catalogue = await getCatalogue(request, env);
  const provider = catalogue.providers.find(item => item?.id === row.provider_id);
  const model = provider?.models?.find(item => item?.id === body.modelId);
  if (!provider || !model || typeof model.model !== "string" || model.model.length > 200) {
    return json({ error: { code: "model_not_supported" } }, 400, requestId);
  }
  let upstreamUrl;
  try { upstreamUrl = endpointFor(provider, model); }
  catch { return json({ error: { code: "provider_check_unsupported" } }, 422, requestId); }

  const keyring = loadProviderKeyring(env);
  if (!keyring) return json({ error: { code: "credential_vault_unavailable" } }, 503, requestId);
  const version = Number(row.encryption_version);
  const keyEncryptionKey = keyring.keys.get(version);
  if (!keyEncryptionKey) return json({ error: { code: "credential_key_version_unavailable" } }, 503, requestId);
  const envelope = {
    algorithm: row.algorithm,
    keyVersion: version,
    ciphertext: base64FromBytes(row.ciphertext),
    ciphertextIv: base64FromBytes(row.ciphertext_iv),
    wrappedDek: base64FromBytes(row.wrapped_dek),
    wrappedDekIv: base64FromBytes(row.wrapped_dek_iv)
  };
  const credential = await decryptProviderCredential({
    envelope, ownerId: account.id, keyId: row.id, keyEncryptionKey, expectedKeyVersion: version
  });

  const headers = { "content-type": "application/json" };
  let payload;
  if (model.apiStyle === "google") {
    headers["x-goog-api-key"] = credential;
    payload = {
      contents: [{ parts: [{ text: "Reply with exactly: OK" }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 16 }
    };
  } else {
    headers.authorization = "Bearer " + credential;
    payload = {
      model: model.model,
      messages: [{ role: "user", content: "Reply with exactly: OK" }],
      temperature: 0,
      max_tokens: 16,
      stream: false
    };
  }
  const started = Date.now();
  let response;
  let raw;
  try {
    response = await fetch(upstreamUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      redirect: "manual",
      signal: AbortSignal.timeout(10000)
    });
    if (response.status < 200 || response.status >= 300) {
      try { await response.body?.cancel(); } catch {}
      return json({ ok: false, status: "upstream_rejected", httpStatus: response.status }, 502, requestId);
    }
    raw = await readLimitedBody(response.body);
  } catch {
    return json({ ok: false, status: "upstream_unavailable" }, 502, requestId);
  }
  let parsed;
  try { parsed = JSON.parse(raw); } catch {
    return json({ ok: false, status: "invalid_provider_response", httpStatus: response.status }, 502, requestId);
  }
  if (!validProviderResponse(parsed, model.apiStyle)) {
    return json({ ok: false, status: "invalid_provider_response", httpStatus: response.status }, 502, requestId);
  }
  const latencyMs = Math.max(0, Date.now() - started);
  const verifiedAt = new Date().toISOString();
  await env.PLATFORM_DB.prepare(
    "UPDATE provider_keys SET last_verified_at = ?, updated_at = ? WHERE id = ? AND account_id = ?"
  ).bind(verifiedAt, verifiedAt, row.id, account.id).run();
  return json({
    ok: true, status: "passed", providerId: provider.id, modelId: model.id,
    httpStatus: response.status, latencyMs, verifiedAt,
    note: "One small request succeeded. This does not establish free access, remaining quota or future availability."
  }, 200, requestId);
}

export async function handleProviderCheckRequest(request, env, url, requestId) {
  if (request.method !== "POST") return json({ error: { code: "method_not_allowed" } }, 405, requestId);
  try {
    const account = await getAuthenticatedAccount(request, env, "keys:write");
    if (!account) return json({ error: { code: "unauthenticated" } }, 401, requestId);
    const match = url.pathname.match(/^\/api\/v1\/keys\/([0-9a-f-]{36})\/check$/i);
    if (!match) return json({ error: { code: "not_found" } }, 404, requestId);
    return await runCheck(request, env, requestId, match[1], account);
  } catch {
    return json({ error: { code: "provider_check_failed", message: "The provider check could not be completed." } }, 503, requestId);
  }
}

import { getAuthenticatedAccount, hasValidMutationOrigin } from "./auth.js";
import { encryptProviderCredential } from "../platform/credential-vault.js";
import { loadProviderKeyring } from "../platform/keyring.js";

const MAX_BODY_BYTES = 20 * 1024;
const encoder = new TextEncoder();

function json(data, status, requestId) {
  return new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-request-id": requestId
  }});
}
function bytesFromBase64(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}
async function readBody(request) {
  if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) return null;
  if (Number(request.headers.get("content-length") || 0) > MAX_BODY_BYTES) return null;
  const raw = await request.text();
  if (encoder.encode(raw).byteLength > MAX_BODY_BYTES) return null;
  try { return JSON.parse(raw); } catch { return null; }
}
function validLabel(value) {
  return typeof value === "string" && value.trim().length > 0 &&
    value.trim().length <= 80 && !/[\u0000-\u001f\u007f]/.test(value);
}
async function knownProvider(request, env, providerId) {
  if (typeof providerId !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(providerId)) return false;
  if (!env.ASSETS || typeof env.ASSETS.fetch !== "function") throw new Error("Catalogue unavailable");
  const response = await env.ASSETS.fetch(new Request(new URL("/providers.json", request.url)));
  if (!response.ok) throw new Error("Catalogue unavailable");
  const raw = await response.text();
  if (encoder.encode(raw).byteLength > 2 * 1024 * 1024) throw new Error("Catalogue unavailable");
  const catalogue = JSON.parse(raw);
  return Array.isArray(catalogue?.providers) &&
    catalogue.providers.some(provider => provider?.id === providerId);
}
function keyMetadata(row) {
  return {
    id: row.id, providerId: row.provider_id, label: row.label,
    createdAt: row.created_at, updatedAt: row.updated_at,
    lastVerifiedAt: row.last_verified_at || null
  };
}
async function requireOwner(request, env, requestId, scope) {
  const account = await getAuthenticatedAccount(request, env, scope);
  if (!account) return { response: json({ error: { code: "unauthenticated" } }, 401, requestId) };
  return { account };
}
async function createKey(request, env, requestId, account) {
  if (account.authMethod === "session" && !hasValidMutationOrigin(request, env)) return json({ error: { code: "origin_not_allowed" } }, 403, requestId);
  const body = await readBody(request);
  if (!body || !validLabel(body.label) || typeof body.apiKey !== "string" ||
      body.apiKey.length === 0 || encoder.encode(body.apiKey).byteLength > 16 * 1024 ||
      !await knownProvider(request, env, body.providerId)) {
    return json({ error: { code: "invalid_provider_key", message: "Provide a supported provider, label and valid credential." } }, 400, requestId);
  }
  const count = await env.PLATFORM_DB.prepare(
    "SELECT COUNT(*) AS count FROM provider_keys WHERE account_id = ?"
  ).bind(account.id).first();
  if (Number(count?.count || 0) >= 100) return json({ error: { code: "provider_key_limit_reached" } }, 409, requestId);
  const keyring = loadProviderKeyring(env);
  if (!keyring) return json({ error: { code: "credential_vault_unavailable" } }, 503, requestId);
  const id = crypto.randomUUID();
  const envelope = await encryptProviderCredential({
    plaintext: body.apiKey,
    ownerId: account.id,
    keyId: id,
    keyEncryptionKey: keyring.keys.get(keyring.activeVersion),
    keyVersion: keyring.activeVersion
  });
  await env.PLATFORM_DB.prepare(
    "INSERT INTO provider_keys (id, account_id, provider_id, label, algorithm, encryption_version, ciphertext, ciphertext_iv, wrapped_dek, wrapped_dek_iv) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    id, account.id, body.providerId, body.label.trim(), envelope.algorithm, envelope.keyVersion,
    bytesFromBase64(envelope.ciphertext), bytesFromBase64(envelope.ciphertextIv),
    bytesFromBase64(envelope.wrappedDek), bytesFromBase64(envelope.wrappedDekIv)
  ).run();
  return json({ ok: true, key: { id, providerId: body.providerId, label: body.label.trim() } }, 201, requestId);
}
async function updateKey(request, env, requestId, account, keyId) {
  if (!hasValidMutationOrigin(request, env)) return json({ error: { code: "origin_not_allowed" } }, 403, requestId);
  if (!/^[0-9a-f-]{36}$/i.test(keyId)) return json({ error: { code: "not_found" } }, 404, requestId);
  const existing = await env.PLATFORM_DB.prepare(
    "SELECT id, provider_id, label FROM provider_keys WHERE id = ? AND account_id = ? LIMIT 1"
  ).bind(keyId, account.id).first();
  if (!existing) return json({ error: { code: "not_found" } }, 404, requestId);
  const body = await readBody(request);
  if (!body || typeof body.apiKey !== "string" || body.apiKey.length === 0 ||
      encoder.encode(body.apiKey).byteLength > 16 * 1024 ||
      (body.label !== undefined && !validLabel(body.label))) {
    return json({ error: { code: "invalid_provider_key" } }, 400, requestId);
  }
  const keyring = loadProviderKeyring(env);
  if (!keyring) return json({ error: { code: "credential_vault_unavailable" } }, 503, requestId);
  const envelope = await encryptProviderCredential({
    plaintext: body.apiKey, ownerId: account.id, keyId,
    keyEncryptionKey: keyring.keys.get(keyring.activeVersion),
    keyVersion: keyring.activeVersion
  });
  const label = body.label === undefined ? existing.label : body.label.trim();
  await env.PLATFORM_DB.prepare(
    "UPDATE provider_keys SET label = ?, algorithm = ?, encryption_version = ?, ciphertext = ?, ciphertext_iv = ?, wrapped_dek = ?, wrapped_dek_iv = ?, updated_at = ? WHERE id = ? AND account_id = ?"
  ).bind(
    label, envelope.algorithm, envelope.keyVersion, bytesFromBase64(envelope.ciphertext),
    bytesFromBase64(envelope.ciphertextIv), bytesFromBase64(envelope.wrappedDek),
    bytesFromBase64(envelope.wrappedDekIv), new Date().toISOString(), keyId, account.id
  ).run();
  return json({ ok: true, key: { id: keyId, providerId: existing.provider_id, label } }, 200, requestId);
}
async function handle(request, env, url, requestId) {
  const requiredScope = request.method === "GET" ? "keys:read" : "keys:write";
  const owner = await requireOwner(request, env, requestId, requiredScope);
  if (owner.response) return owner.response;
  const account = owner.account;
  if (url.pathname === "/api/v1/keys" && request.method === "GET") {
    const result = await env.PLATFORM_DB.prepare(
      "SELECT id, provider_id, label, created_at, updated_at, last_verified_at FROM provider_keys WHERE account_id = ? ORDER BY created_at DESC LIMIT 200"
    ).bind(account.id).all();
    return json({ ok: true, keys: (result?.results || []).map(keyMetadata) }, 200, requestId);
  }
  if (url.pathname === "/api/v1/keys" && request.method === "POST") {
    return createKey(request, env, requestId, account);
  }
  const match = url.pathname.match(/^\/api\/v1\/keys\/([0-9a-f-]{36})$/i);
  if (match && request.method === "PUT") return updateKey(request, env, requestId, account, match[1]);
  if (match && request.method === "DELETE") {
    if (!hasValidMutationOrigin(request, env)) return json({ error: { code: "origin_not_allowed" } }, 403, requestId);
    const result = await env.PLATFORM_DB.prepare(
      "DELETE FROM provider_keys WHERE id = ? AND account_id = ?"
    ).bind(match[1], account.id).run();
    if (!result?.meta?.changes) return json({ error: { code: "not_found" } }, 404, requestId);
    return json({ ok: true }, 200, requestId);
  }
  return json({ error: { code: "not_found" } }, 404, requestId);
}

export async function handleProviderKeyRequest(request, env, url, requestId) {
  if (!["GET", "POST", "PUT", "DELETE"].includes(request.method)) {
    return json({ error: { code: "method_not_allowed" } }, 405, requestId);
  }
  try { return await handle(request, env, url, requestId); }
  catch {
    return json({ error: { code: "provider_key_operation_failed", message: "The provider-key operation could not be completed." } }, 503, requestId);
  }
}

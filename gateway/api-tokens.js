import { getSessionAccount, hasValidMutationOrigin } from "./auth.js";

const MAX_BODY_BYTES = 4096;
const ALLOWED_SCOPES = new Set(["keys:read", "keys:write", "inference:invoke"]);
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
function validScopes(value) {
  return Array.isArray(value) && value.length > 0 && value.length <= ALLOWED_SCOPES.size &&
    new Set(value).size === value.length && value.every(scope => ALLOWED_SCOPES.has(scope));
}
function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return "llm_" + btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function tokenHash(token) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
}
async function owner(request, env, requestId) {
  const account = await getSessionAccount(request, env);
  if (!account) return { response: json({ error: { code: "unauthenticated" } }, 401, requestId) };
  return { account };
}
function mutationAllowed(request, env) {
  return hasValidMutationOrigin(request, env);
}
async function handle(request, env, url, requestId) {
  const result = await owner(request, env, requestId);
  if (result.response) return result.response;
  const account = result.account;

  if (url.pathname === "/api/v1/tokens" && request.method === "GET") {
    const rows = await env.PLATFORM_DB.prepare(
      "SELECT id, label, scopes_json, created_at, last_used_at FROM api_tokens WHERE account_id = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 100"
    ).bind(account.id).all();
    const tokens = (rows?.results || []).map(row => {
      let scopes = [];
      try { scopes = JSON.parse(row.scopes_json); } catch { scopes = []; }
      return { id: row.id, label: row.label, scopes, createdAt: row.created_at, lastUsedAt: row.last_used_at || null };
    });
    return json({ ok: true, tokens }, 200, requestId);
  }

  if (url.pathname === "/api/v1/tokens" && request.method === "POST") {
    if (!mutationAllowed(request, env)) return json({ error: { code: "origin_not_allowed" } }, 403, requestId);
    const body = await readBody(request);
    if (!body || !validLabel(body.label) || !validScopes(body.scopes)) {
      return json({ error: { code: "invalid_token_request", message: "Provide a label and supported scopes." } }, 400, requestId);
    }
    const count = await env.PLATFORM_DB.prepare(
      "SELECT COUNT(*) AS count FROM api_tokens WHERE account_id = ? AND revoked_at IS NULL"
    ).bind(account.id).first();
    if (Number(count?.count || 0) >= 20) return json({ error: { code: "token_limit_reached" } }, 409, requestId);
    const token = newToken();
    const id = crypto.randomUUID();
    await env.PLATFORM_DB.prepare(
      "INSERT INTO api_tokens (id, account_id, token_hash, label, scopes_json) VALUES (?, ?, ?, ?, ?)"
    ).bind(id, account.id, await tokenHash(token), body.label.trim(), JSON.stringify([...body.scopes].sort())).run();
    return json({ ok: true, token: { id, label: body.label.trim(), scopes: [...body.scopes].sort(), secret: token } }, 201, requestId);
  }

  const match = url.pathname.match(/^\/api\/v1\/tokens\/([0-9a-f-]{36})$/i);
  if (match && request.method === "PUT") {
    if (!mutationAllowed(request, env)) return json({ error: { code: "origin_not_allowed" } }, 403, requestId);
    const body = await readBody(request);
    if (!body || !validLabel(body.label) || !validScopes(body.scopes)) {
      return json({ error: { code: "invalid_token_request" } }, 400, requestId);
    }
    const update = await env.PLATFORM_DB.prepare(
      "UPDATE api_tokens SET label = ?, scopes_json = ? WHERE id = ? AND account_id = ? AND revoked_at IS NULL"
    ).bind(body.label.trim(), JSON.stringify([...body.scopes].sort()), match[1], account.id).run();
    if (!update?.meta?.changes) return json({ error: { code: "not_found" } }, 404, requestId);
    return json({ ok: true }, 200, requestId);
  }
  if (match && request.method === "DELETE") {
    if (!mutationAllowed(request, env)) return json({ error: { code: "origin_not_allowed" } }, 403, requestId);
    const update = await env.PLATFORM_DB.prepare(
      "UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND account_id = ? AND revoked_at IS NULL"
    ).bind(new Date().toISOString(), match[1], account.id).run();
    if (!update?.meta?.changes) return json({ error: { code: "not_found" } }, 404, requestId);
    return json({ ok: true }, 200, requestId);
  }
  return json({ error: { code: "not_found" } }, 404, requestId);
}

export async function handleApiTokenRequest(request, env, url, requestId) {
  if (!["GET", "POST", "PUT", "DELETE"].includes(request.method)) {
    return json({ error: { code: "method_not_allowed" } }, 405, requestId);
  }
  try { return await handle(request, env, url, requestId); }
  catch {
    return json({ error: { code: "api_token_operation_failed", message: "The API-token operation could not be completed." } }, 503, requestId);
  }
}

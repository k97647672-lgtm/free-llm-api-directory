import { readBoundedJson } from "./http.js";
const SESSION_COOKIE = "__Host-llm_session";
const SESSION_SECONDS = 60 * 60 * 24 * 7;
const MAX_BODY_BYTES = 8 * 1024;
const encoder = new TextEncoder();

function json(data, status, requestId, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-request-id": requestId,
    ...headers
  }});
}
function redirect(location, headers = {}) {
  return new Response(null, { status: 303, headers: {
    location,
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    ...headers
  }});
}
function cookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;
}
function clearCookie(name) {
  return `${name}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`;
}
function getCookie(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const item of raw.split(";")) {
    const index = item.indexOf("=");
    if (index < 0) continue;
    if (item.slice(0, index).trim() === name) return item.slice(index + 1).trim();
  }
  return null;
}
function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}
function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function randomToken(length = 32) {
  return base64url(randomBytes(length));
}
async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
function nowIso() { return new Date().toISOString(); }
function plusSeconds(seconds) { return new Date(Date.now() + seconds * 1000).toISOString(); }

function config(env) {
  if (!env.PLATFORM_DB || typeof env.PLATFORM_DB.prepare !== "function") {
    throw new Error("missing_PLATFORM_DB");
  }
  if (typeof env.SUPABASE_URL !== "string" || !env.SUPABASE_URL) {
    throw new Error("missing_SUPABASE_URL");
  }
  if (typeof env.SUPABASE_ANON_KEY !== "string" || !env.SUPABASE_ANON_KEY) {
    throw new Error("missing_SUPABASE_ANON_KEY");
  }
  if (typeof env.APP_ORIGIN !== "string" || !env.APP_ORIGIN) {
    throw new Error("missing_APP_ORIGIN");
  }
  if (typeof env.AUTH_RATE_LIMIT_SECRET !== "string" || env.AUTH_RATE_LIMIT_SECRET.length < 32) {
    throw new Error("missing_or_short_AUTH_RATE_LIMIT_SECRET");
  }

  let supabase;
  let app;
  try { supabase = new URL(env.SUPABASE_URL); } catch {
    throw new Error("invalid_SUPABASE_URL");
  }
  try { app = new URL(env.APP_ORIGIN); } catch {
    throw new Error("invalid_APP_ORIGIN");
  }
  if (supabase.protocol !== "https:" || supabase.username || supabase.password ||
      supabase.pathname !== "/" || supabase.search || supabase.hash) {
    throw new Error("invalid_SUPABASE_URL");
  }
  if (app.protocol !== "https:" || app.origin !== env.APP_ORIGIN) {
    throw new Error("invalid_APP_ORIGIN");
  }
  return { db: env.PLATFORM_DB, supabase: supabase.origin, anonKey: env.SUPABASE_ANON_KEY,
    appOrigin: app.origin, rateLimitSecret: env.AUTH_RATE_LIMIT_SECRET };
}
async function readJson(request) {
  return readBoundedJson(request, MAX_BODY_BYTES);
}
function validEmail(email) {
  return typeof email === "string" && email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
function validPassword(password) {
  return typeof password === "string" && encoder.encode(password).byteLength >= 12 &&
    encoder.encode(password).byteLength <= 72;
}
function originAllowed(request, appOrigin) {
  return request.headers.get("origin") === appOrigin;
}
async function supabaseRequest(cfg, path, init = {}) {
  const response = await fetch(cfg.supabase + path, {
    ...init,
    redirect: "error",
    headers: {
      apikey: cfg.anonKey,
      "content-type": "application/json",
      ...(init.headers || {})
    }
  });
  const text = await response.text();
  if (text.length > 64 * 1024) throw new Error("Identity response too large");
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { throw new Error("Invalid identity response"); }
  return { response, body };
}
function verifiedUser(user) {
  const verifiedAt = user?.email_confirmed_at || user?.confirmed_at;
  return user && typeof user.id === "string" && user.id.length <= 128 &&
    validEmail(user.email) && typeof verifiedAt === "string" && verifiedAt.length > 0
    ? { id: user.id, email: user.email.toLowerCase(), verifiedAt } : null;
}
async function userFromAccessToken(cfg, accessToken) {
  if (typeof accessToken !== "string" || accessToken.length > 16 * 1024) return null;
  const { response, body } = await supabaseRequest(cfg, "/auth/v1/user", {
    headers: { authorization: `Bearer ${accessToken}` }
  });
  if (!response.ok) return null;
  return verifiedUser(body);
}
async function createLocalSession(cfg, issuer, user) {
  const principal = user && typeof user.id === "string" && validEmail(user.email) &&
    typeof user.verifiedAt === "string" && user.verifiedAt.length > 0
    ? user : verifiedUser(user);
  if (!principal) throw new Error("Verified identity required");
  const rawToken = randomToken(32);
  const tokenHash = await sha256(rawToken);
  const sessionId = crypto.randomUUID();
  const expiresAt = plusSeconds(SESSION_SECONDS);

  // D1 batch is transactional: the account upsert and session insert either
  // both commit or both roll back. The SELECT in the INSERT uses the canonical
  // account id even when the unique identity already existed.
  await cfg.db.batch([
    cfg.db.prepare(
      `INSERT INTO accounts (id, auth_issuer, auth_subject, email, email_verified_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(auth_issuer, auth_subject) DO UPDATE SET
         email = excluded.email,
         email_verified_at = excluded.email_verified_at,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
    ).bind(crypto.randomUUID(), issuer, principal.id, principal.email, principal.verifiedAt),
    cfg.db.prepare(
      `INSERT INTO sessions (id, account_id, session_token_hash, expires_at)
       SELECT ?, id, ?, ? FROM accounts
       WHERE auth_issuer = ? AND auth_subject = ?`
    ).bind(sessionId, tokenHash, expiresAt, issuer, principal.id)
  ]);

  const account = await cfg.db.prepare(
    "SELECT id, email, email_verified_at FROM accounts WHERE auth_issuer = ? AND auth_subject = ? LIMIT 1"
  ).bind(issuer, principal.id).first();
  if (!account?.id || !account.email_verified_at) throw new Error("Account creation failed");
  return { rawToken, account: { id: account.id, email: account.email, emailVerified: true } };
}
async function setSession(requestId, cfg, session) {
  return json({ ok: true, account: session.account }, 200, requestId, {
    "set-cookie": cookie(SESSION_COOKIE, session.rawToken, SESSION_SECONDS)
  });
}
async function requireSession(request, cfg) {
  const rawToken = getCookie(request, SESSION_COOKIE);
  if (!rawToken || !/^[A-Za-z0-9_-]{40,64}$/.test(rawToken)) return null;
  const tokenHash = await sha256(rawToken);
  const row = await cfg.db.prepare(
    `SELECT a.id, a.email, a.email_verified_at
     FROM sessions s JOIN accounts a ON a.id = s.account_id
     WHERE s.session_token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?
     LIMIT 1`
  ).bind(tokenHash, nowIso()).first();
  if (!row?.id || !row.email_verified_at) return null;
  return { id: row.id, email: row.email, emailVerified: true, tokenHash };
}
async function hmacSha256(value, secret) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), {
    name: "HMAC", hash: "SHA-256"
  }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return [...new Uint8Array(signature)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
async function enforceRateLimit(request, cfg, action, limit) {
  const ip = request.headers.get("cf-connecting-ip");
  if (!ip || ip.length > 128) return false;
  const keyHash = await hmacSha256(action + "|" + ip, cfg.rateLimitSecret);
  const now = nowIso();
  const expires = plusSeconds(15 * 60);
  const row = await cfg.db.prepare(
    `INSERT INTO auth_rate_limits (key_hash, request_count, expires_at)
     VALUES (?, 1, ?)
     ON CONFLICT(key_hash) DO UPDATE SET
       request_count = CASE WHEN auth_rate_limits.expires_at <= ? THEN 1 ELSE auth_rate_limits.request_count + 1 END,
       expires_at = CASE WHEN auth_rate_limits.expires_at <= ? THEN excluded.expires_at ELSE auth_rate_limits.expires_at END
     RETURNING request_count`
  ).bind(keyHash, expires, now, now).first();
  return Number.isSafeInteger(row?.request_count) && row.request_count <= limit;
}
export async function enforceAccountRateLimit(env, accountId, action, limit) {
  const cfg = config(env);
  if (typeof accountId !== "string" || !accountId) return false;
  const keyHash = await hmacSha256(action + "|account:" + accountId, cfg.rateLimitSecret);
  const now = nowIso();
  const expires = plusSeconds(15 * 60);
  const row = await cfg.db.prepare(
    `INSERT INTO auth_rate_limits (key_hash, request_count, expires_at)
     VALUES (?, 1, ?)
     ON CONFLICT(key_hash) DO UPDATE SET
       request_count = CASE WHEN auth_rate_limits.expires_at <= ? THEN 1 ELSE auth_rate_limits.request_count + 1 END,
       expires_at = CASE WHEN auth_rate_limits.expires_at <= ? THEN excluded.expires_at ELSE auth_rate_limits.expires_at END
     RETURNING request_count`
  ).bind(keyHash, expires, now, now).first();
  return Number.isSafeInteger(row?.request_count) && row.request_count <= limit;
}

async function handleSignup(request, env, cfg, requestId) {
  if (!originAllowed(request, cfg.appOrigin)) return json({ error: { code: "origin_not_allowed" } }, 403, requestId);
  if (!await enforceRateLimit(request, cfg, "signup", 5)) return json({ error: { code: "try_later", message: "Please wait before trying again." } }, 429, requestId);
  const body = await readJson(request);
  if (!body || !validEmail(body.email) || !validPassword(body.password)) {
    return json({ error: { code: "invalid_signup", message: "Enter a valid email and a password of 12–72 UTF-8 bytes." } }, 400, requestId);
  }
  const email = body.email.trim().toLowerCase();
  const redirectTo = cfg.appOrigin + "/";
  const { response, body: signupResult } = await supabaseRequest(cfg,
    "/auth/v1/signup?redirect_to=" + encodeURIComponent(redirectTo), {
      method: "POST", body: JSON.stringify({ email, password: body.password })
    });
  if (response.status === 429) return json({ error: { code: "try_later", message: "Please wait before trying again." } }, 429, requestId);
  if (response.status >= 500) return json({ error: { code: "identity_unavailable", message: "Registration is temporarily unavailable." } }, 503, requestId);
  if (response.ok) {
    const signupToken = typeof signupResult?.access_token === "string" ? signupResult.access_token
      : typeof signupResult?.session?.access_token === "string" ? signupResult.session.access_token : null;
    if (signupToken) {
      const user = await userFromAccessToken(cfg, signupToken);
      if (!user) return json({ error: { code: "email_not_verified", message: "Confirm your email before signing in." } }, 403, requestId);
      const session = await createLocalSession(cfg, cfg.supabase + "/auth/v1", user);
      return setSession(requestId, cfg, session);
    }
  }
  if (response.status >= 400) return json({ error: { code: "invalid_signup", message: "The registration details could not be accepted." } }, 400, requestId);
  return json({ ok: true, message: "If registration can proceed, a verification email will be sent. Open the link in that email to verify your address before signing in." }, 202, requestId);
}
async function handleLogin(request, env, cfg, requestId) {
  if (!originAllowed(request, cfg.appOrigin)) return json({ error: { code: "origin_not_allowed" } }, 403, requestId);
  if (!await enforceRateLimit(request, cfg, "login", 10)) return json({ error: { code: "try_later", message: "Please wait before trying again." } }, 429, requestId);
  const body = await readJson(request);
  if (!body || !validEmail(body.email) || typeof body.password !== "string" || body.password.length > 1024) {
    return json({ error: { code: "invalid_credentials", message: "Email or password is incorrect." } }, 400, requestId);
  }
  const { response, body: token } = await supabaseRequest(cfg, "/auth/v1/token?grant_type=password", {
    method: "POST", body: JSON.stringify({ email: body.email.trim().toLowerCase(), password: body.password })
  });
  if (response.status === 429) return json({ error: { code: "try_later" } }, 429, requestId);
  if (!response.ok || typeof token?.access_token !== "string") {
    return json({ error: { code: "invalid_credentials", message: "Email or password is incorrect, or the email is not verified." } }, 401, requestId);
  }
  const user = await userFromAccessToken(cfg, token.access_token);
  if (!user) return json({ error: { code: "email_not_verified" } }, 403, requestId);
  const session = await createLocalSession(cfg, cfg.supabase + "/auth/v1", user);
  return setSession(requestId, cfg, session);
}
async function handleEmailComplete(request, cfg, requestId) {
  if (!originAllowed(request, cfg.appOrigin)) return json({ error: { code: "origin_not_allowed" } }, 403, requestId);
  if (!await enforceRateLimit(request, cfg, "email-complete", 10)) return json({ error: { code: "try_later" } }, 429, requestId);
  const body = await readJson(request);
  if (!body || typeof body.access_token !== "string" || body.access_token.length < 20 || body.access_token.length > 16 * 1024) {
    return json({ error: { code: "verification_invalid", message: "This verification link is invalid or expired." } }, 400, requestId);
  }
  const user = await userFromAccessToken(cfg, body.access_token);
  if (!user) return json({ error: { code: "verification_invalid", message: "This verification link is invalid or expired." } }, 400, requestId);
  const session = await createLocalSession(cfg, cfg.supabase + "/auth/v1", user);
  return setSession(requestId, cfg, session);
}
async function handleLogout(request, cfg, requestId) {
  if (!originAllowed(request, cfg.appOrigin)) return json({ error: { code: "origin_not_allowed" } }, 403, requestId);
  const rawToken = getCookie(request, SESSION_COOKIE);
  if (rawToken && /^[A-Za-z0-9_-]{40,64}$/.test(rawToken)) {
    await cfg.db.prepare(
      "UPDATE sessions SET revoked_at = ? WHERE session_token_hash = ? AND revoked_at IS NULL"
    ).bind(nowIso(), await sha256(rawToken)).run();
  }
  return json({ ok: true }, 200, requestId, { "set-cookie": clearCookie(SESSION_COOKIE) });
}
async function bearerAccount(request, cfg, requiredScope) {
  const authorization = request.headers.get("authorization") || "";
  const match = authorization.match(/^Bearer (llm_[A-Za-z0-9_-]{40,64})$/);
  if (!match || !requiredScope) return null;
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(match[1]));
  const tokenHash = new Uint8Array(digest);
  const row = await cfg.db.prepare(
    "SELECT t.id AS token_id, t.scopes_json, a.id, a.email, a.email_verified_at FROM api_tokens t JOIN accounts a ON a.id = t.account_id WHERE t.token_hash = ? AND t.revoked_at IS NULL LIMIT 1"
  ).bind(tokenHash).first();
  if (!row?.id || !row.email_verified_at) return null;
  let scopes;
  try { scopes = JSON.parse(row.scopes_json); } catch { return null; }
  if (!Array.isArray(scopes) || !scopes.includes(requiredScope)) return null;
  await cfg.db.prepare("UPDATE api_tokens SET last_used_at = ? WHERE id = ? AND revoked_at IS NULL")
    .bind(nowIso(), row.token_id).run();
  return { id: row.id, email: row.email, emailVerified: true, authMethod: "api_token", tokenId: row.token_id };
}
export async function getSessionAccount(request, env) {
  const cfg = config(env);
  return requireSession(request, cfg);
}
export async function getAuthenticatedAccount(request, env, requiredScope) {
  const cfg = config(env);
  const session = await requireSession(request, cfg);
  if (session) return { ...session, authMethod: "session" };
  return bearerAccount(request, cfg, requiredScope);
}
export function hasValidMutationOrigin(request, env) {
  try {
    const appOrigin = new URL(env.APP_ORIGIN).origin;
    return originAllowed(request, appOrigin);
  } catch {
    return false;
  }
}

async function handleMe(request, cfg, requestId) {
  const account = await requireSession(request, cfg);
  if (!account) return json({ error: { code: "unauthenticated" } }, 401, requestId);
  return json({ ok: true, account: { id: account.id, email: account.email, emailVerified: true } }, 200, requestId);
}

export async function handleAuthRequest(request, env, url, requestId) {
  let cfg;
  try { cfg = config(env); } catch (error) {
    // Log only the failed setting name, never environment values or secret material.
    console.error("auth_configuration_unavailable", {
      requestId,
      reason: error instanceof Error ? error.message : "unknown_configuration_error"
    });
    return json({ error: { code: "authentication_unavailable", message: "Account authentication is not configured yet." } }, 503, requestId);
  }
  try {
    const path = url.pathname;
    if (path === "/api/v1/auth/signup" && request.method === "POST") return await handleSignup(request, env, cfg, requestId);
    if (path === "/api/v1/auth/login" && request.method === "POST") return await handleLogin(request, env, cfg, requestId);
    if (path === "/api/v1/auth/logout" && request.method === "POST") return await handleLogout(request, cfg, requestId);
    if (path === "/api/v1/auth/me" && request.method === "GET") return await handleMe(request, cfg, requestId);
    if (path === "/api/v1/auth/email/complete" && request.method === "POST") return await handleEmailComplete(request, cfg, requestId);
    return json({ error: { code: "not_found", message: "Authentication route not found." } }, 404, requestId);
  } catch {
    return json({ error: { code: "authentication_unavailable", message: "Authentication could not be completed. Please try again." } }, 503, requestId);
  }
}

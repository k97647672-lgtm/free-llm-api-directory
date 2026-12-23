const SESSION_COOKIE = "__Host-llm_session";
const OAUTH_COOKIE = "__Host-llm_oauth";
const SESSION_SECONDS = 60 * 60 * 24 * 7;
const FLOW_SECONDS = 60 * 10;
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
  if (!env.PLATFORM_DB || typeof env.PLATFORM_DB.prepare !== "function") throw new Error("Auth storage unavailable");
  if (typeof env.SUPABASE_URL !== "string" || typeof env.SUPABASE_ANON_KEY !== "string" || !env.SUPABASE_ANON_KEY ||
      typeof env.APP_ORIGIN !== "string" || typeof env.AUTH_CALLBACK_URL !== "string" ||
      typeof env.AUTH_RATE_LIMIT_SECRET !== "string" || env.AUTH_RATE_LIMIT_SECRET.length < 32) {
    throw new Error("Auth is not configured");
  }
  const supabase = new URL(env.SUPABASE_URL);
  const app = new URL(env.APP_ORIGIN);
  const callback = new URL(env.AUTH_CALLBACK_URL);
  if (supabase.protocol !== "https:" || app.protocol !== "https:" || callback.protocol !== "https:" ||
      supabase.username || supabase.password || supabase.pathname !== "/" || supabase.search || supabase.hash ||
      app.origin !== env.APP_ORIGIN || callback.origin !== app.origin ||
      callback.pathname !== "/api/v1/auth/google/callback" || callback.search || callback.hash) {
    throw new Error("Invalid auth configuration");
  }
  return { db: env.PLATFORM_DB, supabase: supabase.origin, anonKey: env.SUPABASE_ANON_KEY,
    appOrigin: app.origin, callbackUrl: callback.toString(), rateLimitSecret: env.AUTH_RATE_LIMIT_SECRET };
}
async function readJson(request) {
  const type = request.headers.get("content-type") || "";
  if (!type.toLowerCase().includes("application/json")) return null;
  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_BODY_BYTES) return null;
  const raw = await request.text();
  if (encoder.encode(raw).byteLength > MAX_BODY_BYTES) return null;
  try { return JSON.parse(raw); } catch { return null; }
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
  const accountId = crypto.randomUUID();
  await cfg.db.prepare(
    `INSERT INTO accounts (id, auth_issuer, auth_subject, email, email_verified_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(auth_issuer, auth_subject) DO UPDATE SET
       email = excluded.email,
       email_verified_at = excluded.email_verified_at,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
  ).bind(accountId, issuer, principal.id, principal.email, principal.verifiedAt).run();

  const account = await cfg.db.prepare(
    "SELECT id, email, email_verified_at FROM accounts WHERE auth_issuer = ? AND auth_subject = ? LIMIT 1"
  ).bind(issuer, principal.id).first();
  if (!account?.id) throw new Error("Account creation failed");

  await cfg.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(nowIso()).run();
  const rawToken = randomToken(32);
  const tokenHash = await sha256(rawToken);
  const sessionId = crypto.randomUUID();
  await cfg.db.prepare(
    "INSERT INTO sessions (id, account_id, session_token_hash, expires_at) VALUES (?, ?, ?, ?)"
  ).bind(sessionId, account.id, tokenHash, plusSeconds(SESSION_SECONDS)).run();
  return { rawToken, account: { id: account.id, email: account.email, emailVerified: true } };
}
async function setSession(requestId, cfg, session, clearOAuthCookie = false) {
  const response = json({ ok: true, account: session.account }, 200, requestId, {
    "set-cookie": cookie(SESSION_COOKIE, session.rawToken, SESSION_SECONDS)
  });
  if (clearOAuthCookie) response.headers.append("set-cookie", clearCookie(OAUTH_COOKIE));
  return response;
}
function redirectWithSession(cfg, session, clearOAuthCookie = false) {
  const response = redirect(cfg.appOrigin + "/?auth=google", {
    "set-cookie": cookie(SESSION_COOKIE, session.rawToken, SESSION_SECONDS)
  });
  if (clearOAuthCookie) response.headers.append("set-cookie", clearCookie(OAUTH_COOKIE));
  return response;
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
  await cfg.db.prepare("DELETE FROM auth_rate_limits WHERE expires_at <= ?").bind(now).run();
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
  const { response, body: signupResult } = await supabaseRequest(cfg, "/auth/v1/signup", {
    method: "POST", body: JSON.stringify({ email, password: body.password })
  });
  if (response.status === 429) return json({ error: { code: "try_later", message: "Please wait before trying again." } }, 429, requestId);
  if (response.status >= 500) return json({ error: { code: "identity_unavailable", message: "Registration is temporarily unavailable." } }, 503, requestId);
  if (response.ok && (typeof signupResult?.access_token === "string" || typeof signupResult?.session?.access_token === "string")) {
    return json({ error: { code: "email_confirmation_required", message: "Email confirmation is not enabled for this identity project. Registration is temporarily unavailable." } }, 503, requestId);
  }
  if (response.status >= 400) return json({ error: { code: "invalid_signup", message: "The registration details could not be accepted." } }, 400, requestId);
  // Keep the response identical for existing and new addresses to prevent account enumeration.
  return json({ ok: true, message: "If registration can proceed, a verification email will be sent. Verify your address before signing in." }, 202, requestId);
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
async function handleGoogleStart(request, cfg, requestId) {
  if (!await enforceRateLimit(request, cfg, "google-oauth", 10)) return json({ error: { code: "try_later" } }, 429, requestId);
  await cfg.db.prepare("DELETE FROM auth_flows WHERE expires_at <= ? OR consumed_at IS NOT NULL").bind(nowIso()).run();
  const flowId = randomToken(24);
  const verifier = randomToken(48);
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(verifier));
  const challenge = base64url(new Uint8Array(digest));
  await cfg.db.prepare(
    "INSERT INTO auth_flows (id, provider, code_verifier, expires_at) VALUES (?, 'google', ?, ?)"
  ).bind(flowId, verifier, plusSeconds(FLOW_SECONDS)).run();
  const authorize = new URL(cfg.supabase + "/auth/v1/authorize");
  authorize.searchParams.set("provider", "google");
  authorize.searchParams.set("redirect_to", cfg.callbackUrl);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "s256");
  return redirect(authorize.toString(), { "set-cookie": cookie(OAUTH_COOKIE, flowId, FLOW_SECONDS) });
}
async function handleGoogleCallback(request, cfg, requestId) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const flowId = getCookie(request, OAUTH_COOKIE);
  const clearFlowCookie = clearCookie(OAUTH_COOKIE);
  if (!code || code.length > 4096 || !flowId || !/^[A-Za-z0-9_-]{32,64}$/.test(flowId)) {
    return json({ error: { code: "oauth_failed", message: "Google sign-in could not be completed. Please try again." } }, 400, requestId, { "set-cookie": clearFlowCookie });
  }
  const flow = await cfg.db.prepare(
    "SELECT code_verifier FROM auth_flows WHERE id = ? AND provider = 'google' AND consumed_at IS NULL AND expires_at > ? LIMIT 1"
  ).bind(flowId, nowIso()).first();
  if (!flow?.code_verifier) return json({ error: { code: "oauth_expired" } }, 400, requestId, { "set-cookie": clearFlowCookie });
  const consume = await cfg.db.prepare(
    "UPDATE auth_flows SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL AND expires_at > ?"
  ).bind(nowIso(), flowId, nowIso()).run();
  if (consume.meta?.changes !== 1) return json({ error: { code: "oauth_replayed" } }, 400, requestId, { "set-cookie": clearFlowCookie });
  await cfg.db.prepare("DELETE FROM auth_flows WHERE id = ?").bind(flowId).run();

  const { response, body: token } = await supabaseRequest(cfg, "/auth/v1/token?grant_type=pkce", {
    method: "POST", body: JSON.stringify({ auth_code: code, code_verifier: flow.code_verifier })
  });
  if (!response.ok || typeof token?.access_token !== "string") {
    return json({ error: { code: "oauth_failed", message: "Google sign-in could not be completed. Please try again." } }, 401, requestId, { "set-cookie": clearFlowCookie });
  }
  const user = await userFromAccessToken(cfg, token.access_token);
  if (!user) return json({ error: { code: "verified_identity_required" } }, 403, requestId, { "set-cookie": clearFlowCookie });
  const session = await createLocalSession(cfg, cfg.supabase + "/auth/v1", user);
  return redirectWithSession(cfg, session, true);
}
async function handleEmailVerify(request, cfg, requestId) {
  if (!await enforceRateLimit(request, cfg, "email-verify", 10)) return json({ error: { code: "try_later" } }, 429, requestId);
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  if (type !== "signup" || !tokenHash || tokenHash.length > 512 || !/^[A-Za-z0-9_-]+$/.test(tokenHash)) {
    return json({ error: { code: "verification_invalid", message: "This verification link is invalid or expired." } }, 400, requestId);
  }
  const { response, body: token } = await supabaseRequest(cfg, "/auth/v1/verify", {
    method: "POST", body: JSON.stringify({ token_hash: tokenHash, type: "signup" })
  });
  if (!response.ok || typeof token?.access_token !== "string") {
    return json({ error: { code: "verification_invalid", message: "This verification link is invalid or expired." } }, 400, requestId);
  }
  const user = await userFromAccessToken(cfg, token.access_token);
  if (!user) return json({ error: { code: "verification_required" } }, 403, requestId);
  const session = await createLocalSession(cfg, cfg.supabase + "/auth/v1", user);
  return redirect(cfg.appOrigin + "/?auth=verified", {
    "set-cookie": cookie(SESSION_COOKIE, session.rawToken, SESSION_SECONDS)
  });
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
async function handleMe(request, cfg, requestId) {
  const account = await requireSession(request, cfg);
  if (!account) return json({ error: { code: "unauthenticated" } }, 401, requestId);
  return json({ ok: true, account: { id: account.id, email: account.email, emailVerified: true } }, 200, requestId);
}

export async function handleAuthRequest(request, env, url, requestId) {
  let cfg;
  try { cfg = config(env); } catch {
    return json({ error: { code: "authentication_unavailable", message: "Account authentication is not configured yet." } }, 503, requestId);
  }
  try {
    const path = url.pathname;
    if (path === "/api/v1/auth/signup" && request.method === "POST") return await handleSignup(request, env, cfg, requestId);
    if (path === "/api/v1/auth/login" && request.method === "POST") return await handleLogin(request, env, cfg, requestId);
    if (path === "/api/v1/auth/logout" && request.method === "POST") return await handleLogout(request, cfg, requestId);
    if (path === "/api/v1/auth/me" && request.method === "GET") return await handleMe(request, cfg, requestId);
    if (path === "/api/v1/auth/google" && request.method === "GET") return await handleGoogleStart(request, cfg, requestId);
    if (path === "/api/v1/auth/google/callback" && request.method === "GET") return await handleGoogleCallback(request, cfg, requestId);
    if (path === "/api/v1/auth/email/verify" && request.method === "GET") return await handleEmailVerify(request, cfg, requestId);
    return json({ error: { code: "not_found", message: "Authentication route not found." } }, 404, requestId);
  } catch {
    return json({ error: { code: "authentication_unavailable", message: "Authentication could not be completed. Please try again." } }, 503, requestId);
  }
}

import { handleAuthRequest } from "./auth.js";

const CATALOGUE_PATH = "/providers.json";
const MAX_CATALOGUE_BYTES = 2 * 1024 * 1024;

function json(data, status, id, cacheControl = "no-store") {
  return new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": cacheControl,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-request-id": id
  }});
}
function requestId() { return crypto.randomUUID(); }

async function readCatalogue(request, env) {
  if (!env.ASSETS || typeof env.ASSETS.fetch !== "function") throw new Error("Asset binding unavailable");
  const assetResponse = await env.ASSETS.fetch(new Request(new URL(CATALOGUE_PATH, request.url), { method: "GET" }));
  if (!assetResponse.ok) throw new Error("Catalogue unavailable");
  const declaredLength = Number(assetResponse.headers.get("content-length") || 0);
  if (declaredLength > MAX_CATALOGUE_BYTES) throw new Error("Catalogue too large");
  const body = await assetResponse.text();
  if (new TextEncoder().encode(body).byteLength > MAX_CATALOGUE_BYTES) throw new Error("Catalogue too large");
  const catalogue = JSON.parse(body);
  if (!catalogue || typeof catalogue !== "object" || !Array.isArray(catalogue.providers)) throw new Error("Invalid catalogue");
  return catalogue;
}
function isValidProvider(provider) {
  return provider && typeof provider.id === "string" && typeof provider.name === "string" && Array.isArray(provider.models);
}

export default {
  async scheduled(controller, env) {
    // Periodic maintenance keeps global expiry sweeps out of user-facing requests.
    if (controller.cron !== "0 * * * *") return;
    if (!env.PLATFORM_DB || typeof env.PLATFORM_DB.batch !== "function") {
      throw new Error("Platform database unavailable for scheduled maintenance");
    }
    const now = new Date(controller.scheduledTime || Date.now()).toISOString();
    await env.PLATFORM_DB.batch([
      env.PLATFORM_DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
      env.PLATFORM_DB.prepare("DELETE FROM auth_rate_limits WHERE expires_at <= ?").bind(now)
    ]);
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    const id = requestId();
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (url.pathname.startsWith("/api/v1/auth/")) {
      return handleAuthRequest(request, env, url, id);
    }
    if (request.method !== "GET") return json({ error: { code: "method_not_allowed", message: "Only GET is supported by this public API." } }, 405, id);
    if (url.pathname === "/api/v1/health") return json({ status: "ok", service: "free-llm-api-directory-gateway", apiVersion: 1 }, 200, id);
    if (url.pathname !== "/api/v1/providers" && url.pathname !== "/api/v1/models") return json({ error: { code: "not_found", message: "API route not found." } }, 404, id);
    try {
      const catalogue = await readCatalogue(request, env);
      const providers = catalogue.providers.filter(isValidProvider);
      if (url.pathname === "/api/v1/providers") {
        return json({ catalogueUpdatedAt: catalogue.lastRefreshed || null, count: providers.length, providers }, 200, id, "public, max-age=300, stale-while-revalidate=60");
      }
      const models = providers.flatMap(provider => provider.models
        .filter(model => model && typeof model.id === "string")
        .map(model => ({ providerId: provider.id, providerName: provider.name, ...model })));
      return json({ catalogueUpdatedAt: catalogue.lastRefreshed || null, count: models.length, models }, 200, id, "public, max-age=300, stale-while-revalidate=60");
    } catch {
      return json({ error: { code: "catalogue_unavailable", message: "The public provider catalogue is temporarily unavailable." } }, 503, id);
    }
  }
};

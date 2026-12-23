/**
 * Authenticated browser client for the Unique Market Cloudflare API.
 *
 * The caller must provide a Firebase ID-token getter. This module deliberately
 * does not implement login, persist credentials, or fall back to Supabase.
 */
export class CloudflareApiError extends Error {
  constructor(message, { status = 0, code = "NETWORK_ERROR", details = null } = {}) {
    super(message);
    this.name = "CloudflareApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function normalizeBaseUrl(value) {
  if (!value) throw new Error("VITE_CLOUDFLARE_API_URL is required");
  const url = new URL(value);
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new Error("Cloudflare API URL must use HTTPS");
  }
  return url.toString().replace(/\/$/, "");
}

function normalizePath(path) {
  if (typeof path !== "string" || !path.startsWith("/v1/") || path.startsWith("//")) {
    throw new TypeError("API path must be a relative /v1/ route");
  }
  if (path.split("/").some((part) => part === "." || part === "..")) {
    throw new TypeError("API path traversal is not allowed");
  }
  return path;
}

export function createCloudflareApi({
  baseUrl = import.meta.env?.VITE_CLOUDFLARE_API_URL,
  getIdToken,
  fetchImpl = globalThis.fetch,
} = {}) {
  const root = normalizeBaseUrl(baseUrl);
  if (typeof getIdToken !== "function") {
    throw new TypeError("getIdToken must be a function returning a Firebase ID token");
  }
  if (typeof fetchImpl !== "function") throw new TypeError("fetch implementation is required");

  async function request(method, path, body, options = {}) {
    const route = normalizePath(path);
    const token = await getIdToken();
    if (typeof token !== "string" || !token.trim()) {
      throw new CloudflareApiError("Authentication required", { status: 401, code: "NO_ID_TOKEN" });
    }

    const headers = new Headers(options.headers || {});
    headers.set("Authorization", `Bearer ${token}`);
    const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
    if (body !== undefined && body !== null && !isFormData && !(body instanceof Blob)) {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetchImpl(`${root}${route}`, {
        method,
        headers,
        body: body ?? undefined,
        signal: options.signal,
        cache: "no-store",
      });
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      throw new CloudflareApiError("Cloudflare API request failed", {
        code: "NETWORK_ERROR",
        details: error?.message || null,
      });
    }

    if (response.status === 204) return null;
    const contentType = response.headers?.get?.("content-type") || "";
    let payload;
    if (contentType.includes("application/json")) {
      try { payload = await response.json(); }
      catch { throw new CloudflareApiError("Invalid JSON response from API", { status: response.status, code: "INVALID_RESPONSE" }); }
    } else {
      const text = await response.text();
      payload = text ? { message: text.slice(0, 500) } : null;
    }

    if (!response.ok || payload?.ok === false) {
      throw new CloudflareApiError(
        payload?.error || payload?.message || `Cloudflare API returned HTTP ${response.status}`,
        { status: response.status, code: payload?.code || "API_ERROR", details: payload?.details || null },
      );
    }
    return payload;
  }

  return Object.freeze({
    request,
    get: (path, options) => request("GET", path, undefined, options),
    post: (path, body, options) => request("POST", path, body, options),
    patch: (path, body, options) => request("PATCH", path, body, options),
    delete: (path, options) => request("DELETE", path, undefined, options),
  });
}

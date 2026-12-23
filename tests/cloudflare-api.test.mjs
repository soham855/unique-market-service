import test from "node:test";
import assert from "node:assert/strict";
import { createCloudflareApi, CloudflareApiError } from "../src/lib/cloudflare-api.js";

const response = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json" },
});

test("attaches a fresh Firebase bearer token and parses JSON", async () => {
  let calls = 0;
  const api = createCloudflareApi({
    baseUrl: "https://api.example.test",
    getIdToken: async () => { calls++; return "firebase-token"; },
    fetchImpl: async (url, init) => {
      assert.equal(url, "https://api.example.test/v1/auth/me");
      assert.equal(init.headers.get("authorization"), "Bearer firebase-token");
      assert.equal(init.cache, "no-store");
      return response({ ok: true, user: { id: "u1" } });
    },
  });
  assert.deepEqual(await api.get("/v1/auth/me"), { ok: true, user: { id: "u1" } });
  assert.equal(calls, 1);
});

test("serializes JSON request bodies", async () => {
  const api = createCloudflareApi({
    baseUrl: "https://api.example.test",
    getIdToken: async () => "token",
    fetchImpl: async (_url, init) => {
      assert.equal(init.headers.get("content-type"), "application/json");
      assert.deepEqual(JSON.parse(init.body), { title: "Fault" });
      return response({ ok: true });
    },
  });
  await api.post("/v1/customer/complaints", { title: "Fault" });
});

test("fails closed when no ID token is available", async () => {
  const api = createCloudflareApi({
    baseUrl: "https://api.example.test",
    getIdToken: async () => null,
    fetchImpl: async () => { throw new Error("must not call fetch"); },
  });
  await assert.rejects(api.get("/v1/auth/me"), (error) =>
    error instanceof CloudflareApiError && error.status === 401 && error.code === "NO_ID_TOKEN");
});

test("rejects absolute URLs and path traversal", () => {
  const api = createCloudflareApi({
    baseUrl: "https://api.example.test",
    getIdToken: async () => "token",
    fetchImpl: async () => response({ ok: true }),
  });
  assert.throws(() => api.get("https://evil.test/v1/auth/me"), /relative \/v1\//);
  assert.throws(() => api.get("/v1/../admin"), /traversal/);
});

test("surfaces API authorization failures", async () => {
  const api = createCloudflareApi({
    baseUrl: "https://api.example.test",
    getIdToken: async () => "token",
    fetchImpl: async () => response({ ok: false, error: "Forbidden" }, 403),
  });
  await assert.rejects(api.get("/v1/admin/dashboard"), (error) =>
    error instanceof CloudflareApiError && error.status === 403 && error.message === "Forbidden");
});

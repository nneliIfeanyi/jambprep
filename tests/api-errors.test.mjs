import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/api.js", import.meta.url), "utf8");

async function setup(fetch, apiBaseUrl = "https://example.test", examLocked = false) {
  const storage = new Map();
  const context = vm.createContext({
    window: { GOODSCORES_CONFIG: { apiBaseUrl }, GOODSCORES_EXAM_LOCKED: examLocked, dispatchEvent() {} },
    localStorage: { getItem(key) { return storage.get(key) ?? null; }, removeItem(key) { storage.delete(key); }, setItem(key, value) { storage.set(key, value); } },
    Event: class Event { constructor(type) { this.type = type; } },
    fetch, TypeError, SyntaxError,
    console: { error() {} }
  });
  const module = new vm.SourceTextModule(source, { context });
  await module.link(() => {});
  await module.evaluate();
  return module.namespace;
}

test("server failures preserve safe API messages and distinguish HTTP errors from network failures", async () => {
  for (const { response, message } of [
    {
      response: new Response(JSON.stringify({ message: "The database is temporarily unavailable." }), { status: 503 }),
      message: "The database is temporarily unavailable."
    },
    {
      response: new Response("<html>error</html>", { status: 502 }),
      message: "The server returned an error (502). Please try again shortly."
    },
    { response: new Response("not json", { status: 200 }), message: "Server not reachable" },
    { response: new Response("[]", { status: 200 }), message: "Server not reachable" }
  ]) {
    const api = await setup(async () => response);
    await assert.rejects(api.apiGet("/test"), (error) =>
      error instanceof api.ApiError && error.message === message && error.status === response.status);
  }
  const api = await setup(() => { throw new Error("Fetch should not run."); }, "");
  await assert.rejects(api.apiGet("/test"), (error) => error.message === "Server not reachable");
});

test("network failures and request timeouts use the network message", async () => {
  const network = await setup(async () => { throw new TypeError("Failed to fetch"); });
  await assert.rejects(network.apiGet("/test"), (error) => error instanceof network.ApiError && error.message === "Network timed out");
  const timeout = await setup(async () => new Response("", { status: 408 }));
  await assert.rejects(timeout.apiGet("/test"), (error) => error.message === "Network timed out" && error.status === 408);
  const interrupted = await setup(async () => ({ status: 200, json: async () => { throw new TypeError("Connection lost"); } }));
  await assert.rejects(interrupted.apiGet("/test"), (error) => error.message === "Network timed out");
});

test("validation and authentication errors retain their messages, status, and codes", async () => {
  const api = await setup(async () => new Response(JSON.stringify({ message: "Invalid input.", code: "INVALID" }), { status: 422 }));
  await assert.rejects(api.apiGet("/test"), (error) =>
    error instanceof api.ApiError && error.message === "Invalid input." && error.status === 422 && error.code === "INVALID");
  const auth = await setup(async () => new Response(JSON.stringify({ message: "Sign in again." }), { status: 401 }));
  await assert.rejects(auth.apiGet("/test"), (error) => error.status === 401 && error.message === "Sign in again.");
  const success = await setup(async () => new Response(JSON.stringify({ data: { ok: true } }), { status: 200 }));
  assert.equal((await success.apiGet("/test")).ok, true);
});

test("unexpected errors are not disguised as network failures", async () => {
  const original = new Error("Unexpected failure");
  const api = await setup(async () => { throw original; });
  await assert.rejects(api.apiGet("/test"), (error) => error === original);
});

test("a report authentication failure does not invalidate an active exam", async () => {
  const api = await setup(async (url) => {
    if (url.endsWith("/api/auth/me")) return new Response(JSON.stringify({ data: { user: { id: 12, role: "student" } } }), { status: 200 });
    if (url.endsWith("/api/csrf-token")) return new Response(JSON.stringify({ data: { csrfToken: "test" } }), { status: 200 });
    return new Response(JSON.stringify({ message: "Sign in again." }), { status: 401 });
  }, "https://example.test", true);
  await api.apiGet("/api/auth/me");
  await assert.rejects(api.apiRequest("/api/questions/reports", { method: "POST", body: {} }), (error) => error.status === 401);
  assert.equal(api.getStoredUserId(), 12);
  assert.equal(api.getAuthNavigation().authenticated, true);
  await assert.rejects(api.apiGet("/another-route"), (error) => error.status === 401);
  assert.equal(api.getStoredUserId(), null);
});

test("a report sync can preserve a saved exam before the runner mounts", async () => {
  const api = await setup(async (url) => {
    if (url.endsWith("/api/auth/me")) return new Response(JSON.stringify({ data: { user: { id: 12, role: "student" } } }), { status: 200 });
    if (url.endsWith("/api/csrf-token")) return new Response(JSON.stringify({ data: { csrfToken: "test" } }), { status: 200 });
    return new Response(JSON.stringify({ message: "Sign in again." }), { status: 401 });
  });
  await api.apiGet("/api/auth/me");
  await assert.rejects(api.apiRequest("/api/questions/reports", { method: "POST", body: {}, preserveExamAuth: true }), (error) => error.status === 401);
  assert.equal(api.getStoredUserId(), 12);
});

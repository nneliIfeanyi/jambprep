import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/api.js", import.meta.url), "utf8");

async function setup(fetch, apiBaseUrl = "https://example.test") {
  const context = vm.createContext({
    window: { GOODSCORES_CONFIG: { apiBaseUrl }, dispatchEvent() {} },
    localStorage: { removeItem() {}, setItem() {} },
    Event: class Event { constructor(type) { this.type = type; } },
    fetch, TypeError, SyntaxError,
    console: { error() {} }
  });
  const module = new vm.SourceTextModule(source, { context });
  await module.link(() => {});
  await module.evaluate();
  return module.namespace;
}

test("server failures and bad server responses use the server message", async () => {
  for (const response of [
    new Response(JSON.stringify({ message: "PHP is not configured" }), { status: 503 }),
    new Response("<html>error</html>", { status: 500 }),
    new Response("not json", { status: 200 }),
    new Response("[]", { status: 200 })
  ]) {
    const api = await setup(async () => response);
    await assert.rejects(api.apiGet("/test"), (error) =>
      error instanceof api.ApiError && error.message === "Server not reachable" && error.status === response.status);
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

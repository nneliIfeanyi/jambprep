import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const demoSource = await readFile(new URL("../assets/js/pages/guestDemo.js", import.meta.url), "utf8");
const cacheSource = await readFile(new URL("../assets/js/questionCache.js", import.meta.url), "utf8");
const question = (id) => ({ id, question: "Test", options: { a: "Answer" }, answer: "a" });

test("guest preparation loads database subjects and starts seven fetched questions", async () => {
  const calls = [];
  const routes = [];
  const elements = new Map();
  for (const id of ["guest-demo-loading", "guest-demo-content", "guest-demo-error", "retry-guest-demo", "guest-demo-subject", "start-guest-demo"]) {
    elements.set(`#${id}`, { hidden: false, value: "biology", addEventListener(_type, handler) { this.click = handler; } });
  }
  const root = { innerHTML: "", querySelector: (selector) => elements.get(selector) };
  const window = {};
  const context = vm.createContext({ window, console });
  const mocks = {
    "../api.js": { apiGet: async (path) => {
      calls.push(path);
      return path.endsWith("/subjects")
        ? { subjects: [{ slug: "biology", name: "Biology" }] }
        : { subjectSlug: "biology", subjectName: "Biology", year: 2024, questions: Array.from({ length: 7 }, (_, index) => question(index + 1)) };
    } },
    "../buttonLoading.js": { setButtonLoading() {} },
    "../questionCache.js": {
      clearLegacyGuestDemo: async () => {},
      getActiveExam: async () => null,
      createActiveExam: async (attempt) => calls.push(attempt)
    },
    "../dom.js": { escapeHtml: String, icon: () => "", showToast: (message) => { throw new Error(message); } }
  };
  const module = new vm.SourceTextModule(demoSource, { context });
  await module.link((specifier) => new vm.SyntheticModule(Object.keys(mocks[specifier]), function () {
    for (const [name, value] of Object.entries(mocks[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  await module.namespace.mountGuestDemo(root, (route) => routes.push(route));
  assert.match(root.innerHTML, /past UTME questions/);
  assert.doesNotMatch(root.innerHTML, /not past JAMB|stays on this device/);
  await elements.get("#start-guest-demo").click();
  assert.equal(calls[0], "/api/questions/guest-demo/subjects");
  assert.equal(calls[1], "/api/questions/guest-demo?subject=biology");
  assert.equal(calls[2].year, 2024);
  assert.equal(calls[2].questions.length, 7);
  assert.equal(calls[2].guest, true);
  assert.equal(routes[0], "/demo/exam");
});

test("guest answers and results are memory-only and cleared after the next action", async () => {
  const window = { addEventListener() {} };
  const context = vm.createContext({ window, crypto: { randomUUID: () => "guest-attempt" }, Date });
  const module = new vm.SourceTextModule(cacheSource, { context });
  await module.link(() => new vm.SyntheticModule(["apiGet", "apiGetBlob", "apiRequest", "getStoredUserId"], function () {
    this.setExport("apiGet", () => { throw new Error("Unexpected API call"); });
    this.setExport("apiGetBlob", () => { throw new Error("Unexpected API call"); });
    this.setExport("apiRequest", () => { throw new Error("Unexpected API call"); });
    this.setExport("getStoredUserId", () => 5);
  }, { context }));
  await module.evaluate();
  const cache = module.namespace;
  const questions = [question(1)];
  const attempt = await cache.createActiveExam({ mode: "demo", year: 2024, questions, guest: true });
  assert.equal(attempt.userId, null);
  assert.equal((await cache.getActiveExam({ guest: true })).id, attempt.id);
  await cache.saveExamAnswer(attempt.id, 1, "a", { guest: true });
  const result = {
    id: attempt.id, mode: "demo", year: 2024, questions, answers: { 1: "a" },
    score: 1, subjectScores: { biology: { name: "Biology", score: 1, total: 1 } }
  };
  await cache.completeActiveExam(attempt.id, result, { guest: true });
  assert.equal(await cache.getActiveExam({ guest: true }), null);
  assert.equal((await cache.getExamResult(attempt.id, { guest: true })).score, 1);
  cache.clearGuestDemo();
  assert.equal(await cache.getExamResult(attempt.id, { guest: true }), null);
  await assert.rejects(cache.createActiveExam({ mode: "full", year: 2024, questions, guest: true }));
});

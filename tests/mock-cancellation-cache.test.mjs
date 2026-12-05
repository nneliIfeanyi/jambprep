import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/questionCache.js", import.meta.url), "utf8");

test("cancelled mocks are retained locally for retakes but excluded from progress and sync", async () => {
  const question = { id: 1, subjectSlug: "english", question: "Question", options: { a: "Answer" }, answer: "a" };
  const exam = { key: "exam:active", id: "attempt", userId: 1 };
  const result = {
    id: exam.id, mode: "full", year: 2020, questions: [question], answers: {},
    startedAt: 1000, submittedAt: 2000, finishReason: "cancelled", score: 0,
    subjectScores: { english: { name: "English", score: 0, total: 1 } }
  };
  const records = new Map([[exam.key, exam]]);
  const calls = [];
  const database = {
    transaction() {
      const transaction = {
        objectStore() {
          return {
            get(key) {
              const request = {};
              queueMicrotask(() => { request.result = records.get(key); request.onsuccess(); });
              return request;
            },
            getAll() {
              const request = {};
              queueMicrotask(() => { request.result = [...records.values()].filter((item) => item.key.startsWith("result:")); request.onsuccess(); });
              return request;
            },
            put(record) { records.set(record.key, record); },
            delete(key) { records.delete(key); }
          };
        }
      };
      setImmediate(() => transaction.oncomplete?.());
      return transaction;
    }
  };
  const indexedDB = { open() {
    const request = {};
    queueMicrotask(() => { request.result = database; request.onsuccess(); });
    return request;
  } };
  const window = { indexedDB, addEventListener() {} };
  const context = vm.createContext({ window, indexedDB, IDBKeyRange: { bound: () => ({}) }, console });
  const module = new vm.SourceTextModule(source, { context });
  await module.link(() => new vm.SyntheticModule(["apiGet", "apiGetBlob", "apiRequest", "getStoredUserId"], function () {
    this.setExport("apiGet", async () => { calls.push("get"); return { userId: 1, results: [], hasMore: false }; });
    this.setExport("apiGetBlob", async () => {});
    this.setExport("apiRequest", async () => { calls.push("post"); });
    this.setExport("getStoredUserId", () => 1);
  }, { context }));
  await module.evaluate();
  await module.namespace.completeActiveExam(exam.id, result);
  assert.equal(records.has("exam:active"), false);
  assert.equal(records.get("result:attempt").pendingSync, false);
  assert.equal((await module.namespace.getExamResult("attempt")).finishReason, "cancelled");
  assert.equal(await module.namespace.getCachedMockProgress(1), null);
  const recent = await module.namespace.getCachedMockProgress(1, { includeCancelled: true });
  assert.equal(recent.results.length, 1);
  assert.equal(recent.results[0].finishReason, "cancelled");
  assert.equal(recent.localIds.has("attempt"), true);
  await module.namespace.getMockProgress(1);
  assert.deepEqual(calls, ["get"]);
});

import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/questionCache.js", import.meta.url), "utf8");

async function setup() {
  const records = new Map();
  const calls = [];
  let userId = 1;
  let fail = false;
  const database = {
    transaction() {
      const transaction = {
        objectStore() {
          return {
            put(record) { records.set(record.key, record); },
            delete(key) { records.delete(key); },
            get(key) {
              const request = {};
              queueMicrotask(() => { request.result = records.get(key); request.onsuccess(); });
              return request;
            },
            getAll(range) {
              const request = {};
              queueMicrotask(() => {
                request.result = [...records.values()].filter((item) => item.key >= range.lower && item.key <= range.upper);
                request.onsuccess();
              });
              return request;
            }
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
  const context = vm.createContext({ window, indexedDB, crypto: webcrypto, IDBKeyRange: { bound: (lower, upper) => ({ lower, upper }) }, console });
  const module = new vm.SourceTextModule(source, { context });
  await module.link(() => new vm.SyntheticModule(["apiGet", "apiGetBlob", "apiRequest", "getStoredUserId"], function () {
    this.setExport("apiGet", async () => {});
    this.setExport("apiGetBlob", async () => {});
    this.setExport("apiRequest", async (_path, { body, preserveExamAuth }) => {
      calls.push({ ...body, preserveExamAuth });
      if (fail) throw new Error("Offline");
      return { submitted: true };
    });
    this.setExport("getStoredUserId", () => userId);
  }, { context }));
  await module.evaluate();
  return { module: module.namespace, records, calls, setUser: (id) => { userId = id; }, setFail: (value) => { fail = value; } };
}

test("reports survive offline failures, sync once, and remain tied to their owner", async () => {
  const { module, records, calls, setUser, setFail } = await setup();
  const report = await module.queueQuestionReport({ questionId: -17, subjectSlug: "physics", year: 2020, reason: " Wrong spelling " });
  assert.match(report.clientId, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal(report.reason, "Wrong spelling");
  assert.equal(records.size, 1);
  setFail(true);
  await assert.rejects(module.syncQuestionReports(1), /Offline/);
  assert.equal(records.size, 1);
  setUser(2);
  setFail(false);
  assert.equal(await module.syncQuestionReports(2), 0);
  assert.equal(records.size, 1);
  setUser(1);
  assert.equal(await module.syncQuestionReports(1), 1);
  assert.equal(records.size, 0);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].clientId, calls[1].clientId);
});

test("invalid reports are rejected before being saved", async () => {
  const { module, records } = await setup();
  await assert.rejects(module.queueQuestionReport({ questionId: 1, subjectSlug: "physics", year: 2020, reason: "bad" }), /invalid/);
  assert.equal(records.size, 0);
});

test("sync preserves exam identity even before the exam screen mounts", async () => {
  const { module, records, calls } = await setup();
  records.set("exam:active", { key: "exam:active", userId: 1 });
  await module.queueQuestionReport({ questionId: 7, subjectSlug: "physics", year: 2020, reason: "Wrong answer" });
  await module.syncQuestionReports(1);
  assert.equal(calls[0].preserveExamAuth, true);
  assert.equal(records.has("exam:active"), true);
});

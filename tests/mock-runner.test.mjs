import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/examRunner.js", import.meta.url), "utf8");

function makeQuestions(slug, count, start) {
  return Array.from({ length: count }, (_, i) => ({
    id: start + i, subjectSlug: slug, subjectName: slug === "english" ? "Use of English" : slug,
    question: `${slug} ${i + 1}`, options: { a: "Yes", b: "No" }, answer: "a"
  }));
}

async function setup({ mode = "full", expiresAt = Date.now() + 120000, fail = false, result = null } = {}) {
  const questions = mode === "full"
    ? [...makeQuestions("physics", 40, 100), ...makeQuestions("english", 60, 200),
      ...makeQuestions("biology", 40, 300), ...makeQuestions("chemistry", 38, 400)]
    : makeQuestions("physics", 7, 100);
  let exam = { id: "exam-1", userId: 1, mode, year: 2020, questions, answers: { 100: "a" }, startedAt: Date.now() - 1000, expiresAt };
  const calls = [];
  const elements = new Map();
  function element(selector) {
    if (mode !== "full" && selector === "#cancel-exam") return null;
    if (!elements.has(selector)) {
      const el = {
        innerHTML: "", textContent: "", hidden: false, disabled: false,
        dataset: {}, parentElement: { querySelector: () => ({ textContent: "" }) },
        addEventListener(type, handler) { this[type] = handler; },
        querySelector: element,
        querySelectorAll(query) {
          const attribute = query.match(/^\[data-(subject-index|question-index)\]$/)?.[1];
          if (!attribute) return [];
          const datasetKey = attribute === "subject-index" ? "subjectIndex" : "questionIndex";
          if (this.lastQuery === query && this.lastHtml === this.innerHTML) return this.children;
          this.lastQuery = query;
          this.lastHtml = this.innerHTML;
          this.children = [...this.innerHTML.matchAll(new RegExp(`data-${attribute}="(\\d+)"`, "g"))].map((match) => ({
            dataset: { [datasetKey]: match[1] },
            addEventListener(type, handler) { this[type] = handler; }
          }));
          return this.children;
        },
        showModal() { this.open = true; }, close() { this.open = false; }, focus() {}
      };
      elements.set(selector, el);
    }
    return elements.get(selector);
  }
  const document = { querySelector: () => null, addEventListener() {}, removeEventListener() {}, visibilityState: "visible" };
  const window = { location: { hash: "" }, addEventListener() {}, removeEventListener() {}, setInterval: () => 1 };
  const context = vm.createContext({ window, document, clearInterval() {}, localStorage: { getItem: () => null, removeItem() {} }, console });
  const mocks = {
    "../questionCache.js": {
      getActiveExam: async () => exam,
      completeActiveExam: async (_id, result) => {
        if (fail) throw vm.runInContext('new Error("Storage failed")', context);
        calls.push(["complete", result]);
        exam = null;
      },
      getExamResult: async () => result, getMockProgress: async () => calls.push(["sync"]),
      saveExamAnswer: async (_id, questionId, answer) => {
        exam.answers[questionId] = answer;
        return exam;
      }
    },
    "../dom.js": { escapeHtml: String, formatQuestionText: String, icon: () => "", questionImage: () => "", showToast: (message) => calls.push(["toast", message]), watchQuestionImages() {} },
    "../savedItems.js": { getSavedItems: () => [], toggleSavedItem() {} }
  };
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => new vm.SyntheticModule(Object.keys(mocks[specifier]), function () {
    for (const [name, value] of Object.entries(mocks[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  await module.namespace.mountExamRunner({ innerHTML: "", querySelector: element });
  return { elements, element, calls, window, exam, module };
}

test("full mock starts on English and switches to subject-sized maps", async () => {
  const { elements } = await setup();
  const tabs = elements.get("#subject-tabs");
  const map = elements.get("#question-map");
  assert.match(tabs.innerHTML, /Use of English[\s\S]*physics/);
  assert.equal(map.querySelectorAll("[data-question-index]").length, 60);
  assert.equal(elements.get("#question-progress").textContent, "Use of English · Question 1 of 60");
  tabs.querySelectorAll("[data-subject-index]")[1].click();
  assert.equal(map.querySelectorAll("[data-question-index]").length, 40);
  assert.equal(elements.get("#answered-count").textContent, "1/40 answered");
  assert.equal(elements.get("#question-progress").textContent, "physics · Question 1 of 40");
  map.querySelectorAll("[data-question-index]")[39].click();
  elements.get("#next-question").click();
  assert.equal(elements.get("#question-progress").textContent, "biology · Question 1 of 40");
  elements.get("#previous-question").click();
  assert.equal(elements.get("#question-progress").textContent, "physics · Question 40 of 40");
  tabs.querySelectorAll("[data-subject-index]")[3].click();
  assert.equal(map.querySelectorAll("[data-question-index]").length, 38);
});

test("cancelling requires confirmation and saves an unsubmitted attempt", async () => {
  const { elements, calls, window } = await setup();
  elements.get("#cancel-exam").click();
  assert.equal(elements.get("#cancel-confirmation").open, true);
  elements.get("#keep-exam").click();
  assert.equal(elements.get("#cancel-confirmation").open, false);
  assert.equal(calls.length, 0);
  elements.get("#confirm-cancel-exam").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.find(([type]) => type === "complete")[1].finishReason, "cancelled");
  assert.equal(calls.some(([type]) => type === "sync"), false);
  assert.equal(window.location.hash, "#/mock");
});

test("a failed cancellation leaves the exam active and allows retry", async () => {
  const { elements, calls, window } = await setup({ fail: true });
  elements.get("#confirm-cancel-exam").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert(calls.some(([type, message]) => type === "toast" && message === "Storage failed"));
  assert.equal(elements.get("#cancel-exam").disabled, false);
  assert.equal(window.location.hash, "");
});

test("an expired mock is submitted rather than cancelled", async () => {
  const { elements, calls, window, exam } = await setup();
  exam.expiresAt = Date.now() - 1;
  elements.get("#confirm-cancel-exam").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.find(([type]) => type === "complete")[1].finishReason, "time_expired");
  assert(calls.some(([type]) => type === "sync"));
  assert.match(window.location.hash, /#\/mock\/results/);
});

test("demo retains its single map and has no cancel control", async () => {
  const { elements } = await setup({ mode: "demo", expiresAt: null });
  assert.doesNotMatch(elements.get("#exam-content").innerHTML, /id="subject-tabs"|id="cancel-exam"/);
  assert.equal(elements.get("#question-map").querySelectorAll("[data-question-index]").length, 7);
});

test("full mock review uses the same subject-relative question numbers", async () => {
  const questions = [...makeQuestions("physics", 2, 1), ...makeQuestions("english", 2, 3)];
  const result = { mode: "full", questions, answers: {}, score: 0, subjectScores: {}, finishReason: "submitted" };
  const { elements, element, module } = await setup({ result });
  await module.namespace.mountExamResult({ innerHTML: "", querySelector: element }, "exam-1");
  const content = elements.get("#result-content");
  assert.match(content.innerHTML, /Question 2 · physics/);
  assert.match(content.innerHTML, /Question 1 · Use of English/);
});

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

async function setup({ mode = "full", expiresAt = Date.now() + 120000, fail = false, result = null, online = true, reportFails = false, syncPending = false } = {}) {
  const questions = mode === "full"
    ? [...makeQuestions("physics", 40, 100), ...makeQuestions("english", 60, 200),
      ...makeQuestions("biology", 40, 300), ...makeQuestions("chemistry", 38, 400)]
    : makeQuestions("physics", 7, 100);
  let exam = { id: "exam-1", userId: 1, mode, year: 2020, questions, answers: { 100: "a" }, startedAt: Date.now() - 1000, expiresAt };
  const calls = [];
  const saved = new Map();
  const elements = new Map();
  function element(selector) {
    if (mode !== "full" && selector === "#cancel-exam") return null;
    if (!elements.has(selector)) {
      const el = {
        innerHTML: "", textContent: "", hidden: false, disabled: false,
        dataset: {}, attributes: {}, elements: { reason: { value: "Wrong spelling" } }, parentElement: { querySelector: () => ({ textContent: "" }) },
        addEventListener(type, handler) { this[type] = handler; },
        setAttribute(name, value) { this.attributes[name] = value; },
        reset() {}, reportValidity() { return true; },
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
  const context = vm.createContext({ window, document, navigator: { onLine: online }, clearInterval() {}, localStorage: { getItem: () => null, removeItem() {} }, console });
  const mocks = {
    "../questionCache.js": {
      clearGuestDemo() {},
      getActiveExam: async () => exam,
      completeActiveExam: async (_id, result) => {
        if (fail) throw vm.runInContext('new Error("Storage failed")', context);
        calls.push(["complete", result]);
        exam = null;
      },
      getExamResult: async () => result, getMockProgress: async () => calls.push(["sync"]),
      queueQuestionReport: async (report) => {
        if (reportFails) throw vm.runInContext('new Error("Storage failed")', context);
        calls.push(["report", report]);
        return { userId: 1 };
      },
      syncQuestionReports: async (userId) => {
        calls.push(["report-sync", userId]);
        if (syncPending) await new Promise(() => {});
      },
      saveExamAnswer: async (_id, questionId, answer) => {
        exam.answers[questionId] = answer;
        return exam;
      }
    },
    "../dom.js": { escapeHtml: String, formatQuestionText: String, icon: () => "", questionImage: () => "", showToast: (message) => calls.push(["toast", message]), watchQuestionImages() {} },
    "../savedItems.js": {
      getSavedItems: () => [...saved.values()],
      toggleSavedItem: (_kind, item) => {
        if (saved.has(item.key)) { saved.delete(item.key); return false; }
        saved.set(item.key, item);
        return true;
      }
    }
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
  assert.match(tabs.innerHTML, /aria-label="Use of English"[\s\S]*physics/);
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

test("full mock header shows only its title and year, with calculator by the bookmark", async () => {
  const { elements } = await setup();
  const html = elements.get("#exam-content").innerHTML;
  const toolbar = html.slice(html.indexOf('class="exam-toolbar'), html.indexOf('id="subject-tabs"'));
  assert.match(toolbar, /Full UTME mock · 2020/);
  assert.doesNotMatch(toolbar, /178 questions|id="open-calculator"/);
  assert.match(html, /id="open-calculator"[\s\S]*id="bookmark-question"/);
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
  assert.equal(elements.get("#exam-timer").textContent, "00:00");
});

test("bookmarks the current question and updates its state while navigating", async () => {
  const { elements } = await setup();
  const button = elements.get("#bookmark-question");
  button.click({ currentTarget: button });
  assert.equal(button.attributes["aria-pressed"], "true");
  elements.get("#next-question").click();
  assert.equal(button.attributes["aria-pressed"], "false");
  elements.get("#previous-question").click();
  assert.equal(button.attributes["aria-pressed"], "true");
  button.click({ currentTarget: button });
  assert.equal(button.attributes["aria-pressed"], "false");
});

test("reports the selected question in place, saving offline without syncing", async () => {
  const { elements, calls, window } = await setup({ online: false });
  elements.get("#subject-tabs").querySelectorAll("[data-subject-index]")[1].click();
  elements.get("#report-question").click();
  assert.equal(elements.get("#question-report-dialog").open, true);
  await elements.get("#question-report-form").submit({ preventDefault() {} });
  const report = calls.find(([type]) => type === "report")[1];
  assert.equal(report.questionId, 100);
  assert.equal(report.subjectSlug, "physics");
  assert.equal(report.year, 2020);
  assert.equal(report.reason, "Wrong spelling");
  assert.equal(elements.get("#question-report-dialog").open, false);
  assert.equal(calls.some(([type]) => type === "report-sync"), false);
  assert.equal(window.location.hash, "");
});

test("a report storage error keeps the modal open for retry", async () => {
  const { elements, calls } = await setup({ reportFails: true });
  elements.get("#report-question").click();
  await elements.get("#question-report-form").submit({ preventDefault() {} });
  assert.equal(elements.get("#question-report-dialog").open, true);
  assert(calls.some(([type, message]) => type === "toast" && message === "Storage failed"));
});

test("online reports sync without leaving the exam", async () => {
  const { elements, calls, window } = await setup();
  elements.get("#report-question").click();
  await elements.get("#question-report-form").submit({ preventDefault() {} });
  assert.equal(calls.find(([type]) => type === "report")[1].questionId, 200);
  assert(calls.some(([type, userId]) => type === "report-sync" && userId === 1));
  assert.equal(elements.get("#question-report-dialog").open, false);
  assert.equal(window.location.hash, "");
});

test("a slow report upload does not block reporting another question", async () => {
  const { elements } = await setup({ syncPending: true });
  elements.get("#report-question").click();
  await elements.get("#question-report-form").submit({ preventDefault() {} });
  assert.equal(elements.get("#submit-question-report").disabled, false);
  elements.get("#next-question").click();
  elements.get("#report-question").click();
  assert.equal(elements.get("#question-report-dialog").open, true);
});

test("map can collapse independently of submission controls", async () => {
  const { elements } = await setup();
  const html = elements.get("#exam-content").innerHTML;
  assert.match(html, /<details id="question-map-container" open>[\s\S]*id="question-map"[\s\S]*<\/details>\s*<button[^>]*id="finish-exam"/);
  assert.match(html, /id="finish-exam"[\s\S]*id="cancel-exam"/);
  assert.match(html, /id="open-calculator"[^>]*aria-label="Open calculator"/);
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

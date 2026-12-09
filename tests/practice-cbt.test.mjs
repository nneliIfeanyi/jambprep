import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/practiceCbt.js", import.meta.url), "utf8");
const stylesheet = await readFile(new URL("../assets/css/app.css", import.meta.url), "utf8");

async function setup({ activeExam = null, failure = false, requestGate = null, examGate = null, createExamGate = null, catalog = {
  documents: [{ id: 1, name: "Biology" }, { id: 4, name: "Physics" }],
  topics: [
    { id: 2, document_id: 1, section: "Life", title: "Cells" },
    { id: 5, document_id: 4, section: "Mechanics", title: "Motion" }
  ]
} } = {}) {
  const calls = [];
  function element(value = "") {
    let html = "";
    return {
      value, disabled: false, hidden: false, textContent: "",
      set innerHTML(content) {
        html = content;
        const firstOption = content.match(/<option value="([^"]*)"/);
        if (firstOption) this.value = firstOption[1];
      },
      get innerHTML() { return html; },
      addEventListener(type, handler) { this[type] = handler; }
    };
  }
  const controls = {
    "#cbt-subject": element(), "#cbt-topic": element(), "#cbt-subtopic": element(),
    "#cbt-count": element("20"), "#cbt-duration": element("30"),
    "#cbt-status": element(), "#cbt-retry-subtopics": element()
  };
  const submit = element();
  const searchableControls = [];
  function createSearchableChoices(select, options) {
    const choices = {
      select,
      options,
      items: Array.from(select.innerHTML.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g), (match) => ({
        value: match[1], label: match[2]
      })),
      setChoices(items) {
        this.items = items;
        select.value = items.find((item) => item.selected)?.value ?? items[0]?.value ?? "";
      },
      disable() { select.disabled = true; },
      enable() { select.disabled = false; },
      destroy() { this.destroyed = true; }
    };
    searchableControls.push(choices);
    return choices;
  }
  const form = {
    elements: [...Object.values(controls), submit],
    querySelector() { return submit; },
    reportValidity() { return true; },
    addEventListener(type, handler) { this[type] = handler; }
  };
  const root = {
    innerHTML: "",
    querySelector(selector) {
      if (selector === "#cbt-form") return form;
      if (controls[selector]) return controls[selector];
      throw new Error(`Unexpected selector: ${selector}`);
    }
  };
  const context = vm.createContext({ window: {}, crypto: { randomUUID: () => "request-id" } });
  const mocks = {
    "../buttonLoading.js": { setButtonLoading: (target, loading) => { target.loading = loading; } },
    "../api.js": {
      ApiError: class ApiError extends Error {},
      apiGet: async (path) => {
        calls.push(["get", path]);
        return { subtopics: [{ id: 3, text: "Cell structure" }] };
      },
      apiRequest: async (path, options) => {
        calls.push(["request", path, options.body]);
        if (requestGate) await requestGate;
        if (failure) throw vm.runInContext('new Error("Generation failed.")', context);
        return { questions: Array.from({ length: options.body.questionCount }, (_, id) => ({ id })) };
      }
    },
    "../dom.js": { escapeHtml: String, showToast: (message) => calls.push(["toast", message]) },
    "../questionCache.js": {
      getActiveExam: async () => { if (examGate) await examGate; return activeExam; },
      createActiveExam: async (exam) => {
        calls.push(["create", exam]);
        if (createExamGate) await createExamGate;
      }
    },
    "../generationProgress.js": { startGenerationModal: () => {
      calls.push(["progress-start"]);
      return () => calls.push(["progress-stop"]);
    } }
  };
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => {
    const exports = mocks[specifier];
    if (!exports) throw new Error(`Unexpected dependency: ${specifier}`);
    return new vm.SyntheticModule(Object.keys(exports), function () {
      for (const [name, value] of Object.entries(exports)) this.setExport(name, value);
    }, { context });
  });
  await module.evaluate();
  const dispose = module.namespace.mountPracticeCbt(root, catalog, (path) => calls.push(["navigate", path]), createSearchableChoices);
  await new Promise((resolve) => setImmediate(resolve));
  return { calls, context, controls, form, submit, root, dispose, searchableControls };
}

test("CBT section starts collapsed", async () => {
  const { root } = await setup();
  assert.match(root.innerHTML, /<details class="[^"]*practice-section">/);
});

test("subject, topic, and subtopic selectors use searchable lesson-style controls", async () => {
  const { searchableControls } = await setup();
  assert.deepEqual(searchableControls.map(({ options }) => options.searchPlaceholderValue), [
    "Search subjects",
    "Search topics or sections",
    "Search subtopics"
  ]);
  assert.deepEqual(searchableControls[0].items.map(({ label }) => label), ["Biology", "Physics"]);
  assert.deepEqual(Array.from(searchableControls[1].items, ({ label }) => label), ["Life · Cells"]);
  assert.deepEqual(Array.from(searchableControls[2].items, ({ label }) => label), [
    "All subtopics in this topic",
    "Cell structure"
  ]);
});

test("changing the subject loads its topics and subtopics", async () => {
  const { calls, controls, searchableControls } = await setup();
  controls["#cbt-subject"].value = "4";
  controls["#cbt-subject"].change();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controls["#cbt-topic"].value, "5");
  assert.deepEqual(Array.from(searchableControls[1].items, ({ label }) => label), ["Mechanics · Motion"]);
  assert(calls.some(([type, path]) => type === "get" && path === "/api/tutor/topics/5/subtopics"));
});

test("empty catalog shows an empty subject message and prevents submission", async () => {
  const { searchableControls, submit, controls } = await setup({ catalog: { documents: [], topics: [] } });
  assert.equal(searchableControls[0].items[0].label, "No subjects available");
  assert.equal(controls["#cbt-subject"].value, "");
  assert.equal(submit.disabled, true);
});

test("destroys searchable selectors when leaving practice", async () => {
  const { searchableControls, dispose } = await setup();
  dispose();
  assert(searchableControls.every(({ destroyed }) => destroyed));
});

test("CBT searchable dropdowns use the readable theme colors", () => {
  assert.match(stylesheet, /#cbt-form \.choices__inner,[\s\S]*?#cbt-form \.choices__list--dropdown,[\s\S]*?background-color: var\(--bs-body-bg\);\s*color: var\(--bs-body-color\)/);
  assert.match(stylesheet, /#cbt-form \.choices__list--dropdown \.choices__item--selectable\.is-highlighted\s*\{\s*background-color: var\(--bs-tertiary-bg\);/);
});

test("generates the selected subtopic and starts a 60-question, 10-minute practice", async () => {
  const { calls, context, controls, form } = await setup();
  controls["#cbt-subtopic"].value = "3";
  controls["#cbt-count"].value = "60";
  controls["#cbt-duration"].value = "10";
  await form.submit({ preventDefault() {} });
  const request = calls.find(([type]) => type === "request");
  assert.equal(request[1], "/api/tutor/practice");
  assert.equal(request[2].topicId, 2);
  assert.equal(request[2].subtopicId, 3);
  assert.equal(request[2].questionCount, 60);
  const exam = calls.find(([type]) => type === "create")[1];
  assert.equal(exam.mode, "practice");
  assert.equal(exam.questions.length, 60);
  assert.equal(exam.durationMinutes, 10);
  assert.equal(context.window.GOODSCORES_EXAM_LOCKED, true);
  assert(calls.some(([type, path]) => type === "navigate" && path === "/mock/exam"));
  assert(calls.some(([type]) => type === "progress-start"));
  assert(calls.some(([type]) => type === "progress-stop"));
});

test("does not generate questions while another exam is active", async () => {
  const { calls, form } = await setup({ activeExam: { id: "active" } });
  await form.submit({ preventDefault() {} });
  assert(!calls.some(([type]) => type === "request" || type === "create"));
  assert(!calls.some(([type]) => type === "progress-start"));
  assert(calls.some(([type, path]) => type === "navigate" && path === "/mock/exam"));
});

test("reports generation failures and allows retry", async () => {
  const { calls, form, submit } = await setup({ failure: true });
  await form.submit({ preventDefault() {} });
  assert(calls.some(([type, message]) => type === "toast" && message === "Generation failed."));
  assert(!calls.some(([type]) => type === "create"));
  assert.equal(submit.disabled, false);
  assert.equal(submit.loading, false);
  assert(calls.some(([type]) => type === "progress-stop"));
});

test("stops progress when leaving during generation", async () => {
  let resolve;
  const requestGate = new Promise((done) => { resolve = done; });
  const { calls, form, submit, dispose } = await setup({ requestGate });
  const request = form.submit({ preventDefault() {} });
  await new Promise((done) => setImmediate(done));
  assert(calls.some(([type]) => type === "progress-start"));
  assert.equal(submit.loading, true);
  dispose();
  assert(calls.some(([type]) => type === "progress-stop"));
  resolve();
  await request;
  assert.equal(submit.loading, false);
  assert(!calls.some(([type]) => type === "create"));
});

test("does not start a request or timer after leaving during the exam check", async () => {
  let resolve;
  const examGate = new Promise((done) => { resolve = done; });
  const { calls, form, dispose } = await setup({ examGate });
  const request = form.submit({ preventDefault() {} });
  dispose();
  resolve();
  await request;
  assert(!calls.some(([type]) => type === "progress-start" || type === "request"));
});

test("does not navigate after leaving while a generated exam is being saved", async () => {
  let resolve;
  const createExamGate = new Promise((done) => { resolve = done; });
  const { calls, form, dispose } = await setup({ createExamGate });
  const request = form.submit({ preventDefault() {} });
  await new Promise((done) => setImmediate(done));
  assert(calls.some(([type]) => type === "create"));
  dispose();
  resolve();
  await request;
  assert(!calls.some(([type]) => type === "navigate"));
});

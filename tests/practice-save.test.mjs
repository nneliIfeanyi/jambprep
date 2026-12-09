import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/practice.js", import.meta.url), "utf8");

async function setup({ lessonId = "", initialSaved = {}, storageFails = false, slides = null, sections = null, history = [], explanationFails = false, lessonGate = null, lessonFails = false } = {}) {
  const calls = [];
  const downloads = [];
  const saved = { slides: [...(initialSaved.slides ?? [])], audio: [...(initialSaved.audio ?? [])] };
  function element() {
    return {
      value: "1", hidden: false, disabled: false, textContent: "", innerHTML: "",
      addEventListener(type, handler) { this[type] = handler; },
      setAttribute() {}, replaceChildren() { this.children = []; }, append(...children) { this.children ??= []; this.children.push(...children); },
      scrollIntoView() {}, focus() {}, pause() {}, setCustomValidity() {}, reportValidity() {},
      querySelector() { return element(); }, querySelectorAll() { return []; }
    };
  }
  const elements = new Map();
  const canvasContext = { measureText: () => ({ width: 10 }), fillRect() {}, fillText() {} };
  const root = {
    innerHTML: "",
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, element());
      const result = elements.get(selector);
      if (selector === "#lesson-screen" && !result.initialized) {
        result.hidden = true;
        result.initialized = true;
      }
      if (selector === "#lesson-continuous" && !result.sectionButtons) {
        result.sectionButtons = [];
        result.sectionForms = [];
        result.sectionResults = [];
        Object.defineProperty(result, "innerHTML", {
          get() { return this.html ?? ""; },
          set(value) {
            this.html = value;
            const indices = [...value.matchAll(/data-lesson-section="(\d+)"/g)].map((match) => match[1]);
            this.sectionButtons = indices.map((sectionIndex) => ({ ...element(), dataset: { lessonSection: sectionIndex } }));
            this.sectionForms = indices.map((sectionIndex) => {
              const input = element();
              const submit = element();
              const status = element();
              return {
                ...element(), hidden: true, dataset: { sectionForm: sectionIndex }, input, submitButton: submit, status,
                querySelector(selector) {
                  return { textarea: input, "[data-section-submit]": submit, "[data-section-status]": status }[selector];
                }
              };
            });
            this.sectionResults = indices.map((sectionIndex) => ({ ...element(), dataset: { sectionResults: sectionIndex } }));
          }
        });
        result.querySelectorAll = (selector) => ({
          "[data-lesson-section]": result.sectionButtons,
          "[data-section-form]": result.sectionForms,
          "[data-section-submit]": result.sectionForms.map((form) => form.submitButton),
          "[data-section-form] textarea": result.sectionForms.map((form) => form.input),
          "[data-section-results]": result.sectionResults
        }[selector] ?? []);
        result.querySelector = (selector) => {
          const form = selector.match(/^\[data-section-form="(\d+)"\]$/);
          const results = selector.match(/^\[data-section-results="(\d+)"\]$/);
          return form ? result.sectionForms[Number(form[1])] : results ? result.sectionResults[Number(results[1])] : null;
        };
      }
      if (selector === "#lesson-slide") result.getContext = () => canvasContext;
      if (selector === "#lesson-tier" && result.value === "1") result.value = "standard";
      return result;
    }
  };
  const lesson = sections
    ? { id: 8, topicId: 1, title: "A lesson about cells", hasAudio: false, format: "continuous", sections }
    : { id: 8, topicId: 1, title: "Cells", hasAudio: true, slides: slides ?? [{ title: "Cells", points: ["A point"], diagram: { steps: [] }, narration: "Notes" }] };
  const context = vm.createContext({
    URLSearchParams, Blob,
    URL: { createObjectURL(blob) { downloads.push({ blob }); return "blob:test"; }, revokeObjectURL() {} },
    document: { createElement: () => ({ ...element(), style: {}, click() { downloads[downloads.length - 1].filename = this.download; } }) },
    navigator: { onLine: true },
    crypto: { randomUUID: () => "11111111-1111-4111-8111-111111111111" },
    window: {
      location: { hash: lessonId ? `#/practice?lesson=${lessonId}` : "#/practice" },
      history: { replaceState(_state, _title, hash) { context.window.location.hash = hash; } },
      setTimeout: (callback) => callback()
    },
    console
  });
  const mocks = {
    "../buttonLoading.js": { setButtonLoading: (target, loading) => { target.loading = loading; } },
    "../api.js": {
      ApiError: class ApiError extends Error {},
      getApiBaseUrl: () => "https://example.test",
      apiGetAudioBlob: async () => ({ type: "audio/mpeg" }),
      apiGet: async (path) => {
        if (path === "/api/tutor/catalog") return { documents: [{ id: 1, name: "Biology" }], topics: [{ id: 1, document_id: 1, section: "Life", title: "Cells" }] };
        if (path === "/api/tutor/credits") return { balance: 100 };
        if (path.endsWith("/explanations")) return { explanations: history };
        if (path.startsWith("/api/tutor/lessons/")) return { lesson };
        throw new Error(`Unexpected API request: ${path}`);
      },
      apiRequest: async (path, options) => {
        calls.push([path, options.body]);
        if (path === "/api/tutor/lessons" && lessonGate) await lessonGate;
        if (path === "/api/tutor/lessons" && lessonFails) throw vm.runInContext('new Error("Lesson failed")', context);
        if (path === "/api/tutor/explanations" && explanationFails) throw vm.runInContext('new Error("Request failed")', context);
        return path === "/api/tutor/explanations"
          ? { explanation: { id: 1, slideIndex: options.body.slideIndex, mode: options.body.mode, question: options.body.question, explanation: "Answer" } }
          : { lesson };
      }
    },
    "../dom.js": { escapeHtml: (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]), icon: () => "", showToast: (message, type) => calls.push([message, type]) },
    "../generationProgress.js": { startGenerationModal: () => {
      calls.push(["modal-open"]);
      let stopped = false;
      return () => { if (!stopped) { stopped = true; calls.push(["modal-close"]); } };
    } },
    "../navigation.js": {
      backButton: () => '<button data-page-back>Back</button>',
      goBack: (fallback) => { calls.push(["back", fallback]); },
      pushLessonView: (id) => { context.window.location.hash = `#/practice?lesson=${id}`; }
    },
    "../questionCache.js": { saveLessonAudio: async () => {} },
    "../savedItems.js": {
      getSavedItems: (kind) => {
        if (storageFails) throw vm.runInContext('new Error("Storage unavailable")', context);
        return saved[kind];
      },
      toggleSavedItem: (kind, item) => {
        const index = saved[kind].findIndex((existing) => existing.key === item.key);
        if (index >= 0) saved[kind].splice(index, 1);
        else saved[kind].push(item);
        return index < 0;
      }
    },
    "../vendor/choices.js": { default: class {
      constructor(select) { this.select = select; }
      setChoices(options) { this.select.value = options[0].value; }
      enable() {} disable() {} destroy() {}
    } },
    "./practiceCbt.js": { mountPracticeCbt: () => () => {} }
  };
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => new vm.SyntheticModule(Object.keys(mocks[specifier]), function () {
    for (const [name, value] of Object.entries(mocks[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  const dispose = await module.namespace.mountPractice(root, () => {});
  return { root, elements, saved, calls, downloads, context, dispose };
}

test("saved lesson links open the separate lesson view and back returns to practice", async () => {
  const normal = await setup();
  assert.match(normal.root.innerHTML, /<details class="[^"]*practice-section" id="lesson-section">/);
  assert.match(normal.root.innerHTML, /id="practice-loading"[^>]*aria-label="Loading practice"[\s\S]*?<img/);
  assert.doesNotMatch(normal.root.innerHTML, /Loading practice and AI tutor/);
  const linked = await setup({ lessonId: "8" });
  assert.equal(linked.elements.get("#practice-main").hidden, true);
  assert.equal(linked.elements.get("#lesson-screen").hidden, false);
  assert.equal(linked.elements.get("#lesson-section").open, true);
  linked.elements.get("[data-page-back]").click();
  assert(linked.calls.some(([type, fallback]) => type === "back" && fallback === "/practice"));
});

test("lesson generation keeps the modal open until the separate view is ready", async () => {
  let resolve;
  const lessonGate = new Promise((done) => { resolve = done; });
  const { elements, calls, context } = await setup({ lessonGate });
  const request = elements.get("#lesson-form").submit({ preventDefault() {} });
  assert(calls.some(([type]) => type === "modal-open"));
  assert(!calls.some(([type]) => type === "modal-close"));
  assert.equal(elements.get("#lesson-screen").hidden, true);
  resolve();
  await request;
  assert(calls.some(([type]) => type === "modal-close"));
  assert.equal(elements.get("#practice-main").hidden, true);
  assert.equal(elements.get("#lesson-screen").hidden, false);
  assert.equal(context.window.location.hash, "#/practice?lesson=8");
});

test("failed or abandoned lesson generation closes the modal without opening a lesson", async () => {
  const failed = await setup({ lessonFails: true });
  await failed.elements.get("#lesson-form").submit({ preventDefault() {} });
  assert(failed.calls.some(([type]) => type === "modal-close"));
  assert(failed.calls.some(([message]) => message === "Lesson failed"));
  assert.equal(failed.elements.get("#lesson-screen").hidden, true);

  let resolve;
  const lessonGate = new Promise((done) => { resolve = done; });
  const abandoned = await setup({ lessonGate });
  const request = abandoned.elements.get("#lesson-form").submit({ preventDefault() {} });
  abandoned.dispose();
  assert(abandoned.calls.some(([type]) => type === "modal-close"));
  resolve();
  await request;
  assert.equal(abandoned.elements.get("#lesson-screen").hidden, true);
  assert.equal(abandoned.context.window.location.hash, "#/practice");
});

test("lesson tier selection is sent with the request", async () => {
  const { root, elements, calls } = await setup();
  assert.match(root.innerHTML, /Comprehensive lesson · 40 credits/);
  const tier = elements.get("#lesson-tier");
  tier.value = "comprehensive";
  tier.change();
  await elements.get("#lesson-form").submit({ preventDefault() {} });
  const request = calls.find(([path]) => path === "/api/tutor/lessons");
  assert.equal(request[1].lessonTier, "comprehensive");
  assert.equal(request[1].topicId, 1);
});

test("saving slides and audio keeps offline copies and never removes them from practice", async () => {
  const { root, elements, saved, calls } = await setup({ lessonId: "8" });
  assert.equal(elements.get("#export-pptx").hidden, false);
  assert.equal(elements.get("#export-lesson-text").hidden, true);
  const slidesButton = elements.get("#save-slides");
  await slidesButton.click({ currentTarget: slidesButton });
  assert.equal(slidesButton.textContent, "Saved slides");
  assert.equal(slidesButton.disabled, true);
  assert.equal(saved.slides.length, 1);
  assert.equal(saved.slides[0].topicTitle, "Cells");
  assert.equal(saved.slides[0].slides.length, 1);

  const audioButton = elements.get("#save-audio");
  await audioButton.click({ currentTarget: audioButton });
  assert.equal(audioButton.textContent, "Download voiceover again");
  assert.equal(saved.audio.length, 1);
  await audioButton.click({ currentTarget: audioButton });
  assert.equal(saved.audio.length, 1);
  assert.deepEqual(calls.filter(([type]) => type !== "modal-open" && type !== "modal-close"), [
    ["Slides saved on this device.", "success"],
    ["Voiceover saved on this device.", "success"],
    ["Voiceover saved on this device.", "success"]
  ]);
});

test("continuous lessons offer inline section questions and save and download text", async () => {
  const sections = [{ title: "First <part>", text: "One & two\nNext paragraph" }, { title: "Second", text: "More detail" }];
  const { elements, saved, calls, downloads } = await setup({ lessonId: "8", sections });
  const view = elements.get("#lesson-continuous");
  assert.match(view.innerHTML, /First &lt;part&gt;/);
  assert.match(view.innerHTML, /One &amp; two\nNext paragraph/);
  assert.equal(elements.get("#slide-presentation").hidden, true);
  assert.equal(elements.get("#generate-voice").hidden, true);
  assert.equal(elements.get("#export-pptx").hidden, true);
  assert.equal(elements.get("#export-lesson-text").hidden, false);
  assert.equal(elements.get("#slide-clarification").hidden, true);
  assert.equal(elements.get("#clarification-results").hidden, true);
  assert.match(view.innerHTML, /Dig deeper · 25 credits/);
  assert.match(view.innerHTML, /Ask AI · 25 credits/);
  assert.equal(view.sectionForms[1].hidden, true);
  view.sectionButtons[1].click();
  assert.equal(view.sectionForms[1].hidden, false);
  assert.equal(view.sectionForms[0].hidden, true);
  view.sectionForms[0].input.value = "Keep this draft";
  view.sectionForms[1].input.value = "Why is this so?";
  view.sectionForms[1].submit({ preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const request = calls.find(([path]) => path === "/api/tutor/explanations")[1];
  assert.equal(request.slideIndex, 1);
  assert.equal(request.mode, "question");
  assert.equal(request.question, "Why is this so?");
  assert.equal(request.expectedCost, 25);
  assert.equal(view.sectionForms[0].input.value, "Keep this draft");
  assert.equal(view.sectionForms[1].input.value, "");
  assert.equal(view.sectionResults[1].children[0].children[1].textContent, "Answer");
  assert.equal(view.sectionResults[0].children.length, 0);
  const button = elements.get("#save-slides");
  await button.click({ currentTarget: button });
  assert.equal(saved.slides[0].format, "continuous");
  assert.equal(saved.slides[0].sections[1].text, "More detail");
  elements.get("#export-lesson-text").click();
  assert.equal(downloads[0].filename, "goodscores-lesson.txt");
  assert.match(await downloads[0].blob.text(), /First <part>\nOne & two\nNext paragraph\n\nSecond\nMore detail/);
});

test("Dig deeper answers can be saved with their question, topic and section without another request", async () => {
  const sections = [{ title: "First section", text: "A" }, { title: "Second section", text: "B" }];
  const { elements, saved, calls } = await setup({ lessonId: "8", sections });
  const view = elements.get("#lesson-continuous");
  view.sectionForms[1].input.value = "Why is this so?";
  view.sectionForms[1].submit({ preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const save = view.sectionResults[1].children[0].children[2];
  assert.equal(save.textContent, "Save Dig deeper");
  save.click();
  assert.equal(save.textContent, "Saved to this device");
  assert.equal(save.disabled, true);
  assert.equal(saved.slides.length, 1);
  assert.equal(saved.slides[0].title, "Why is this so?");
  assert.equal(saved.slides[0].topicTitle, "Cells");
  assert.equal(saved.slides[0].sectionTitle, "Second section");
  assert.equal(saved.slides[0].explanation, "Answer");
  assert.equal(saved.slides[0].format, "dig-deeper");
  save.click();
  assert.equal(saved.slides.length, 1);
  assert.equal(calls.filter(([path]) => path === "/api/tutor/explanations").length, 1);
});

test("previously saved answers stay saved and storage failures are reported", async () => {
  const sections = [{ title: "First section", text: "A" }];
  const history = [{ id: 2, slideIndex: 0, mode: "question", question: "Before?", explanation: "Previous answer" }];
  const existing = { key: "explanation:8:2", format: "dig-deeper" };
  const restored = await setup({ lessonId: "8", sections, history, initialSaved: { slides: [existing] } });
  const savedButton = restored.elements.get("#lesson-continuous").sectionResults[0].children[0].children[2];
  assert.equal(savedButton.disabled, true);
  assert.equal(savedButton.textContent, "Saved to this device");
  savedButton.click();
  assert.equal(restored.saved.slides.length, 1);
  const failure = await setup({ lessonId: "8", sections, history, storageFails: true });
  failure.elements.get("#lesson-continuous").sectionResults[0].children[0].children[2].click();
  assert(failure.calls.some(([message]) => message === "Storage unavailable"));
  assert.equal(failure.saved.slides.length, 0);
});

test("section histories stay with their section and failed requests retain the draft and request ID", async () => {
  const sections = [{ title: "First", text: "A" }, { title: "Second", text: "B" }];
  const history = [{ id: 2, slideIndex: 0, mode: "question", question: "Before?", explanation: "Previous answer" }];
  const { elements, calls } = await setup({ lessonId: "8", sections, history, explanationFails: true });
  const view = elements.get("#lesson-continuous");
  assert.equal(view.sectionResults[0].children[0].children[1].textContent, "Previous answer");
  view.sectionResults[0].children[0].children[2].click();
  assert(calls.some(([message]) => message === "Dig deeper saved on this device."));
  assert.equal(view.sectionResults[1].children.length, 0);
  view.sectionButtons[1].click();
  view.sectionForms[1].input.value = "Retry this";
  view.sectionForms[1].submit({ preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(view.sectionForms[1].input.value, "Retry this");
  assert.match(view.sectionForms[1].status.textContent, /Retry/);
  view.sectionForms[1].submit({ preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const requests = calls.filter(([path]) => path === "/api/tutor/explanations");
  assert.equal(requests.length, 2);
  assert.equal(requests[0][1].requestId, requests[1][1].requestId);
});

test("standard slide explanations retain their existing controls and request", async () => {
  const { root, elements, calls } = await setup({ lessonId: "8" });
  assert.equal(elements.get("#slide-clarification").hidden, false);
  assert.match(root.innerHTML, /Explain this slide further · 10 credits/);
  elements.get("#expand-slide").click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const request = calls.find(([path]) => path === "/api/tutor/explanations")[1];
  assert.equal(request.mode, "expand");
  assert.equal(request.slideIndex, 0);
  assert.equal("expectedCost" in request, false);
});

test("already saved items remain saved and storage errors are reported", async () => {
  const { elements, saved } = await setup({ lessonId: "8", initialSaved: { slides: [{ key: "8" }] } });
  assert.equal(elements.get("#save-slides").disabled, true);
  await elements.get("#save-slides").click({ currentTarget: elements.get("#save-slides") });
  assert.equal(saved.slides.length, 1);
  const failure = await setup({ lessonId: "8", storageFails: true });
  await failure.elements.get("#save-slides").click({ currentTarget: failure.elements.get("#save-slides") });
  assert(failure.calls.some(([message]) => message === "Storage unavailable"));
});

test("mobile slide follows navigation and safely displays points and diagram steps", async () => {
  const slides = [
    { title: "First <slide>", points: ["Point & detail"], diagram: { caption: "Steps", steps: ["One", "Two"] }, narration: "First notes" },
    { title: "Second slide", points: ["Next point"], diagram: { steps: [] }, narration: "Second notes" }
  ];
  const { elements } = await setup({ lessonId: "8", slides });
  const mobile = elements.get("#lesson-slide-mobile");
  assert.match(mobile.innerHTML, /First &lt;slide&gt;/);
  assert.match(mobile.innerHTML, /Point &amp; detail/);
  assert.match(mobile.innerHTML, /<h4>Steps<\/h4>/);
  assert.match(mobile.innerHTML, /<li>One<\/li><li>Two<\/li>/);
  elements.get("#slide-next").click();
  assert.match(mobile.innerHTML, /Second slide/);
  assert.doesNotMatch(mobile.innerHTML, /First|practice-slide-diagram/);
  assert.equal(elements.get("#slide-notes").textContent, "Second notes");
});

test("saved lessons list by syllabus topic and open read-only offline content", async () => {
  const savedSource = await readFile(new URL("../assets/js/pages/saved.js", import.meta.url), "utf8");
  let cachedHtml = null;
  const cachedButtons = new Map();
  const content = {
    innerHTML: "",
    querySelectorAll(selector) {
      if (cachedHtml !== this.innerHTML) {
        cachedHtml = this.innerHTML;
        cachedButtons.clear();
      }
      if (cachedButtons.has(selector)) return cachedButtons.get(selector);
      const attribute = selector === "[data-open]" ? "data-open"
        : selector === "[data-back]" ? "data-back" : null;
      if (!attribute) return [];
      const matches = [...this.innerHTML.matchAll(new RegExp(`${attribute}(?:="(\\d+)")?`, "g"))];
      const buttons = matches.map((match) => ({
        dataset: attribute === "data-open" ? { open: match[1] } : {},
        addEventListener(type, handler) { this.clickHandler = handler; },
        click() { this.clickHandler?.({ currentTarget: this }); }
      }));
      cachedButtons.set(selector, buttons);
      return buttons;
    }
  };
  const back = { addEventListener() {} };
  const root = { innerHTML: "", querySelector: (selector) => selector === "[data-page-back]" ? back : content };
  const items = [
    { key: "deep", title: "Why <this>?", format: "dig-deeper", topicTitle: "Cells & tissue", sectionTitle: "Second <section>", explanation: "Answer & detail\nMore" },
    { key: "continuous", title: "Continuous", topicTitle: "Cells", format: "continuous", sections: [{ title: "Intro <tag>", text: "First & second\nNext" }] },
    { key: "legacy", title: "Legacy", slides: [{ title: "Old slide", points: ["A point"], narration: "Notes" }] }
  ];
  const mocks = {
    "../api.js": { apiGet() {}, ApiError: class extends Error {} },
    "../buttonLoading.js": { setButtonLoading() {} },
    "../dom.js": { escapeHtml: (value) => String(value).replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]), icon: () => "", formatQuestionText() {}, questionImage() {}, showToast() {}, watchQuestionImages() {} },
    "../navigation.js": { backButton: () => '<button data-page-back>Back</button>', goBack() {} },
    "../savedItems.js": { getSavedItems: () => items, toggleSavedItem() {} },
    "../questionCache.js": { getSavedLessonAudio() {} },
    "./payment.js": { startPaystackCheckout() {} }
  };
  const context = vm.createContext({ URL });
  const module = new vm.SourceTextModule(savedSource, { context });
  await module.link((specifier) => new vm.SyntheticModule(Object.keys(mocks[specifier]), function () {
    for (const [name, value] of Object.entries(mocks[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  await module.namespace.mountSaved(root, "slides");
  const cellsTitlePosition = content.innerHTML.indexOf('<span class="d-block fw-semibold">Cells</span>');
  const tissueTitlePosition = content.innerHTML.indexOf('<span class="d-block fw-semibold">Cells &amp; tissue</span>');
  assert.ok(cellsTitlePosition >= 0 && cellsTitlePosition < tissueTitlePosition);
  assert.doesNotMatch(content.innerHTML, /Answer &amp; detail|First &amp; second|Old slide/);
  const openDigDeeper = content.querySelectorAll("[data-open]").find((button) => button.dataset.open === "0");
  openDigDeeper.click();
  assert.match(content.innerHTML, /Why &lt;this&gt;\?/);
  assert.match(content.innerHTML, /<h2 class="h5 fw-bold mb-1">Cells &amp; tissue<\/h2>/);
  assert.match(content.innerHTML, /<strong>Section:<\/strong> Second &lt;section&gt;/);
  assert.match(content.innerHTML, /Answer &amp; detail\nMore/);
  content.querySelectorAll("[data-back]")[0].click();
  const openContinuous = content.querySelectorAll("[data-open]").find((button) => button.dataset.open === "1");
  openContinuous.click();
  assert.match(content.innerHTML, /Intro &lt;tag&gt;/);
  assert.match(content.innerHTML, /First &amp; second\nNext/);
  content.querySelectorAll("[data-back]")[0].click();
  const openLegacy = content.querySelectorAll("[data-open]").find((button) => button.dataset.open === "2");
  openLegacy.click();
  assert.match(content.innerHTML, /Slide 1 of 1/);
  assert.match(content.innerHTML, /Old slide/);
});

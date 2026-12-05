import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/practice.js", import.meta.url), "utf8");

async function setup({ lessonId = "", initialSaved = {}, storageFails = false, slides = null } = {}) {
  const calls = [];
  const saved = { slides: [...(initialSaved.slides ?? [])], audio: [...(initialSaved.audio ?? [])] };
  function element() {
    return {
      value: "1", hidden: false, disabled: false, textContent: "", innerHTML: "",
      addEventListener(type, handler) { this[type] = handler; },
      setAttribute() {}, replaceChildren() {}, append() {},
      querySelector() { return element(); }
    };
  }
  const elements = new Map();
  const canvasContext = { measureText: () => ({ width: 10 }), fillRect() {}, fillText() {} };
  const root = {
    innerHTML: "",
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, element());
      const result = elements.get(selector);
      if (selector === "#lesson-slide") result.getContext = () => canvasContext;
      if (selector === "#lesson-tier" && result.value === "1") result.value = "standard";
      return result;
    }
  };
  const lesson = { id: 8, title: "Cells", hasAudio: true, slides: slides ?? [{ title: "Cells", points: ["A point"], diagram: { steps: [] }, narration: "Notes" }] };
  const context = vm.createContext({
    URLSearchParams,
    navigator: { onLine: true },
    crypto: { randomUUID: () => "11111111-1111-4111-8111-111111111111" },
    window: { location: { hash: lessonId ? `#/practice?lesson=${lessonId}` : "#/practice" } },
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
        if (path.endsWith("/explanations")) return { explanations: [] };
        if (path.startsWith("/api/tutor/lessons/")) return { lesson };
        throw new Error(`Unexpected API request: ${path}`);
      },
      apiRequest: async (path, options) => { calls.push([path, options.body]); return { lesson }; }
    },
    "../dom.js": { escapeHtml: (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]), icon: () => "", showToast: (message, type) => calls.push([message, type]) },
    "../generationProgress.js": { startGenerationProgress: () => () => {} },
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
  await module.namespace.mountPractice(root, () => {});
  return { root, elements, saved, calls };
}

test("lesson section starts collapsed but opens when following a saved lesson link", async () => {
  const normal = await setup();
  assert.match(normal.root.innerHTML, /<details class="[^"]*practice-section" id="lesson-section">/);
  const linked = await setup({ lessonId: "8" });
  assert.equal(linked.elements.get("#lesson-section").open, true);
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
  assert.match(root.innerHTML, /<div class="d-flex flex-wrap gap-2 mt-3">\s*<button[^>]+id="save-slides"[^>]*>Save slides<\/button>\s*<button[^>]+id="export-pptx"[^>]*>Download PowerPoint<\/button>\s*<button[^>]+id="generate-voice"/);
  const slidesButton = elements.get("#save-slides");
  await slidesButton.click({ currentTarget: slidesButton });
  assert.equal(slidesButton.textContent, "Saved slides");
  assert.equal(slidesButton.disabled, true);
  assert.equal(saved.slides.length, 1);
  assert.equal(saved.slides[0].slides.length, 1);

  const audioButton = elements.get("#save-audio");
  await audioButton.click({ currentTarget: audioButton });
  assert.equal(audioButton.textContent, "Download voiceover again");
  assert.equal(saved.audio.length, 1);
  await audioButton.click({ currentTarget: audioButton });
  assert.equal(saved.audio.length, 1);
  assert.deepEqual(calls, [
    ["Slides saved on this device.", "success"],
    ["Voiceover saved on this device.", "success"],
    ["Voiceover saved on this device.", "success"]
  ]);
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

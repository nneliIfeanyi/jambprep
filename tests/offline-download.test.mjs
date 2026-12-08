import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/mockPreparation.js", import.meta.url), "utf8");

async function setup({ online = true, cached = false, saveError = null, onFetch = null } = {}) {
  const elements = new Map();
  const calls = [];
  const subjects = ["english", "biology", "chemistry", "physics"].map(slug => ({ slug, name: slug }));
  const sets = new Map();
  for (const [index, subject] of subjects.entries()) {
    sets.set(subject.slug, cached ? questions(subject.slug, index) : []);
  }
  function questions(slug, index) {
    return Array.from({ length: slug === "english" ? 60 : 40 }, (_, i) => ({
      id: index * 100 + i + 1, subjectSlug: slug
    }));
  }
  function element(selector) {
    if (!elements.has(selector)) {
      elements.set(selector, {
        value: selector === "#full-mock-year" ? "2020" : "",
        innerHTML: "", textContent: "", disabled: false, hidden: false,
        classList: { add() {}, remove() {}, toggle() {} },
        addEventListener(type, handler) { this[type] = handler; },
        querySelector: element, querySelectorAll: () => [],
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = value; },
        removeAttribute(name) { delete this.attributes[name]; },
        focus() {}
      });
    }
    return elements.get(selector);
  }
  const root = { innerHTML: "", querySelector: element };
  const profile = {
    user: { id: 1, accessExpiresAt: "2099-01-01 00:00:00" },
    onboardingComplete: true,
    subjects
  };
  const context = vm.createContext({ navigator: { onLine: online, userAgent: "Test" }, window: {}, console, URLSearchParams, Error });
  let prepared;
  const mocks = {
    "../api.js": {
      ApiError: class ApiError extends Error {},
      apiGet: async () => profile,
      apiRequest: async (path, options) => {
        if (path === "/api/devices/authorize") return {};
        calls.push(options.body);
        if (onFetch) await onFetch(options.body);
        const index = subjects.findIndex(subject => subject.slug === options.body.subjectSlug);
        return { questions: questions(options.body.subjectSlug, index), returnedCount: options.body.limit };
      }
    },
    "../buttonLoading.js": { setButtonLoading() {} },
    "../dom.js": { escapeHtml: String, icon: () => "", showToast: (message) => calls.push(message) },
    "../questionCache.js": {
      FULL_MOCK_MAX_MISSING: 5, FULL_MOCK_TARGET: 180,
      createActiveExam() {}, getActiveExam: async () => null,
      getAvailableYears: async () => [2020], getOfflineProfile: async () => profile,
      getPreparedMock: async () => prepared,
      getQuestionSet: async (slug) => ({ questions: sets.get(slug) }),
      mergeQuestionSet: async (slug, _year, values) => {
        sets.set(slug, values);
        return { record: { questions: values } };
      },
      saveAvailableYears: async () => {}, saveOfflineProfile: async () => {},
      savePreparedMock: async (_year, values) => { prepared = values; },
      saveMockForOffline: async (year) => {
        calls.push(["save", year]);
        if (saveError) throw new Error(saveError);
      }
    }
  };
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => new vm.SyntheticModule(Object.keys(mocks[specifier]), function () {
    for (const [name, value] of Object.entries(mocks[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  await module.namespace.mountMockPreparation(root, () => {});
  return { elements, calls, getPrepared: () => prepared };
}

test("prepares selected subjects and offers save offline instead of archive downloads", async () => {
  const { elements, calls, getPrepared } = await setup();
  const content = elements.get("#mock-content");
  assert.doesNotMatch(content.innerHTML, /Offline packs|Download Now|archive pack/i);
  assert.match(content.innerHTML, /Start 2-hour exam[\s\S]*Save offline/);
  assert.match(content.innerHTML, /<option value="2016"/);
  await elements.get("#prepare-full-mock").click();
  assert.deepEqual(calls.map(call => call.limit), [60, 40, 40, 40]);
  assert.equal(getPrepared().length, 180);
  assert.equal(elements.get("#save-mock-offline").disabled, false);
  await elements.get("#save-mock-offline").click();
  assert.deepEqual(calls.at(-1), ["save", 2020]);
  assert.match(elements.get("#mock-offline-status").textContent, /Saved for offline use/);
});

test("uses cached questions without fetching when offline", async () => {
  const { elements, calls, getPrepared } = await setup({ online: false, cached: true });
  await elements.get("#prepare-full-mock").click();
  assert.equal(getPrepared().length, 180);
  assert.equal(calls.length, 0);
});

test("reports an offline save failure without claiming success", async () => {
  const { elements } = await setup({ cached: true, saveError: "Some question images could not be saved." });
  await elements.get("#prepare-full-mock").click();
  await elements.get("#save-mock-offline").click();
  assert.match(elements.get("#mock-offline-status").textContent, /could not be saved/);
  assert.equal(elements.get("#save-mock-offline").disabled, false);
});

test("shows each active subject loading and enables start only after preparation", async () => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  let requested;
  const started = new Promise((resolve) => { requested = resolve; });
  const { elements } = await setup({
    onFetch: async (body) => {
      if (body.subjectSlug === "english") {
        requested();
        await pending;
      }
    }
  });
  const preparation = elements.get("#prepare-full-mock").click();
  await started;
  const english = elements.get("#cache-count-english");
  assert.equal(english.attributes["data-state"], "loading");
  assert.match(english.textContent, /Preparing.*0\/60/);
  assert.equal(elements.get("#start-full-mock").disabled, true);
  release();
  await preparation;
  assert.equal(english.attributes["data-state"], "complete");
  assert.match(english.textContent, /Ready: 60\/60/);
  assert.match(elements.get("#cache-count-physics").textContent, /Ready: 40\/40/);
  assert.equal(elements.get("#start-full-mock").disabled, false);
});

test("marks a failed subject and keeps the exam unavailable", async () => {
  const { elements } = await setup({ onFetch: async () => { throw new Error("Network unavailable"); } });
  await elements.get("#prepare-full-mock").click();
  assert.equal(elements.get("#cache-count-english").attributes["data-state"], "error");
  assert.match(elements.get("#cache-count-english").textContent, /Retry/);
  assert.match(elements.get("#mock-progress").textContent, /Network unavailable/);
  assert.equal(elements.get("#start-full-mock").disabled, true);
});

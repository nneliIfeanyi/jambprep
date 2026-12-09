import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/dashboard.js", import.meta.url), "utf8");

async function renderDashboard({ expiry = null, results = [] } = {}) {
  const content = { innerHTML: "", hidden: true };
  const loading = { hidden: false };
  const root = {
    innerHTML: "",
    querySelector(selector) {
      return selector === "#home-content" ? content : loading;
    }
  };
  const profile = {
    user: { id: 1, name: "Student", accessExpiresAt: expiry },
    onboardingComplete: true,
    subjects: [{ slug: "biology", name: "Biology" }, { slug: "physics", name: "Physics" }]
  };
  const context = vm.createContext({ navigator: { onLine: true }, console });
  const mocks = {
    "../api.js": { ApiError: class ApiError extends Error {}, apiGet: async () => profile },
    "../dom.js": { escapeHtml: String, showToast: (message) => { throw new Error(message); } },
    "../questionCache.js": {
      getMockProgress: async () => ({ results, localIds: new Set() }),
      getCachedMockProgress: async () => null,
      getOfflineProfile: async () => null,
      saveOfflineProfile: async () => {}
    }
  };
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => new vm.SyntheticModule(Object.keys(mocks[specifier]), function () {
    for (const [name, value] of Object.entries(mocks[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  await module.namespace.mountDashboard(root, () => { throw new Error("Unexpected navigation"); });
  assert.equal(loading.hidden, true);
  assert.equal(content.hidden, false);
  return content.innerHTML;
}

test("empty dashboard scores show zero for subscribed and unsubscribed students", async () => {
  for (const expiry of [null, "2099-01-01 00:00:00"]) {
    const html = await renderDashboard({ expiry });
    assert.doesNotMatch(html, /Not yet/);
    for (const label of ["Latest mock", "Average score", "Best score"]) {
      assert.match(html, new RegExp(`${label}<\\/p><strong class="h3 mb-0">0%<\\/strong>`));
    }
    assert.match(html, /Biology<\/span><strong>0%<\/strong>/);
    assert.match(html, /Physics<\/span><strong>0%<\/strong>/);
  }
});

test("completed mocks retain calculated scores while unscored subjects show zero", async () => {
  const html = await renderDashboard({
    results: [{ id: "1", year: 2025, submittedAt: 1, score: 60, total: 100, subjectScores: { biology: { score: 30, total: 50 } } }]
  });
  assert.match(html, /Latest mock<\/p><strong class="h3 mb-0">60%<\/strong>/);
  assert.match(html, /Average score<\/p><strong class="h3 mb-0">60%<\/strong>/);
  assert.match(html, /Best score<\/p><strong class="h3 mb-0">60%<\/strong>/);
  assert.match(html, /Biology<\/span><strong>60%<\/strong>/);
  assert.match(html, /Physics<\/span><strong>0%<\/strong>/);
});

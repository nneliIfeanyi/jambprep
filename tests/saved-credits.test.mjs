import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/saved.js", import.meta.url), "utf8");

async function setup({ kind, items = [], transactions = [], audio = null } = {}) {
  const calls = [];
  const controls = new Map();
  const content = {
    innerHTML: "",
    querySelector(selector) {
      if (!controls.has(selector)) controls.set(selector, { hidden: false, textContent: "" });
      return controls.get(selector);
    },
    querySelectorAll() { return []; }
  };
  const back = { addEventListener(_type, callback) { this.click = callback; } };
  const root = {
    innerHTML: "",
    querySelector(selector) { return selector === "[data-page-back]" ? back : content; }
  };
  const context = vm.createContext({ URL: { createObjectURL: () => "blob:test", revokeObjectURL: (url) => calls.push(["revoke", url]) } });
  const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
  const mocks = {
    "../api.js": { ApiError: class extends Error {}, apiGet: async () => ({ balance: 75, transactions }) },
    "../buttonLoading.js": { setButtonLoading() {} },
    "../dom.js": { escapeHtml, icon: (name) => `<svg>${name}</svg>`, formatQuestionText: String, questionImage: () => "", showToast: (message) => calls.push(["toast", message]), watchQuestionImages() {} },
    "../navigation.js": { backButton: () => '<button data-page-back>Back</button>', goBack: (fallback) => calls.push(["back", fallback]) },
    "../savedItems.js": { getSavedItems: () => items, toggleSavedItem() {} },
    "../questionCache.js": { getSavedLessonAudio: async () => audio },
    "./payment.js": { startPaystackCheckout() {} }
  };
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => new vm.SyntheticModule(Object.keys(mocks[specifier]), function () {
    for (const [name, value] of Object.entries(mocks[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  const dispose = kind === "credits"
    ? await module.namespace.mountCredits(root, false, () => {})
    : await module.namespace.mountSaved(root, kind, () => {});
  return { root, back, content, controls, calls, dispose };
}

test("credit activity shows balance, escaped transactions and their dates", async () => {
  const { root, back, content, calls } = await setup({
    kind: "credits",
    transactions: [
      { reason: "Welcome <credits>", amount: 100, balanceAfter: 100, createdAt: "2026-01-02 12:00:00" },
      { reason: "Lesson", amount: -25, balanceAfter: 75, createdAt: "2026-01-03 14:00:00" }
    ]
  });
  assert.match(root.innerHTML, /data-page-back/);
  assert.match(content.innerHTML, /Available balance[\s\S]*>75<\/strong>/);
  assert.match(content.innerHTML, /Welcome &lt;credits&gt;[\s\S]*2026-01-02 12:00:00[\s\S]*\+100/);
  assert.match(content.innerHTML, /Lesson[\s\S]*-25[\s\S]*Balance 75/);
  assert.match(content.innerHTML, /#\/credits\/purchase/);
  back.click();
  assert.deepEqual(calls, [["back", "/dashboard"]]);
});

test("saved audio loads offline copies and reports missing recordings", async () => {
  const available = await setup({ kind: "audio", items: [{ key: "1", title: "Cells" }], audio: {} });
  assert.match(available.content.innerHTML, /Cells/);
  assert.equal(available.controls.get('[data-saved-audio="0"]').src, "blob:test");
  assert.equal(available.controls.get('[data-audio-status="0"]').textContent, "Available offline on this device.");
  available.dispose();
  assert.deepEqual(available.calls, [["revoke", "blob:test"]]);

  const missing = await setup({ kind: "audio", items: [{ key: "1", title: "Cells" }] });
  assert.equal(missing.controls.get('[data-saved-audio="0"]').hidden, true);
  assert.match(missing.controls.get('[data-audio-status="0"]').textContent, /not downloaded/);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/mock.js", import.meta.url), "utf8");

async function setup({ activeExam = null, expiry = "2099-01-01 00:00:00", refreshedExpiry = expiry, resultAvailable = true, cancelled = false } = {}) {
  const calls = [];
  const questions = [{ id: 1 }];
  const results = [
    { id: "local", year: 2020, submittedAt: 2000, score: 120, total: 180, finishReason: cancelled ? "cancelled" : "submitted" },
    { id: "remote", year: 2021, submittedAt: 3000, score: 130, total: 180 }
  ];
  const buttons = [];
  const recent = {
    innerHTML: "",
    textContent: "",
    querySelectorAll() {
      for (const match of this.innerHTML.matchAll(/data-retake-id="([^"]+)"/g)) {
        buttons.push({
          dataset: { retakeId: match[1] },
          disabled: false,
          addEventListener(_type, handler) { this.click = handler; }
        });
      }
      return buttons;
    }
  };
  const root = {
    innerHTML: "",
    querySelector(selector) {
      assert.equal(selector, "#recent-mocks");
      return recent;
    }
  };
  const context = vm.createContext({ window: {}, navigator: { onLine: true, userAgent: "Test browser" }, console });
  const mocks = {
    "../buttonLoading.js": { setButtonLoading: (target, loading) => { target.loading = loading; } },
    "../api.js": {
      ApiError: class ApiError extends Error {},
      apiGet: async (_path, options) => ({
        user: { id: 1, accessExpiresAt: options?.refresh ? refreshedExpiry : expiry }
      }),
      apiRequest: async (path) => { calls.push(["request", path]); }
    },
    "../dom.js": {
      escapeHtml: (value) => String(value),
      showToast: (message) => { calls.push(["toast", message]); }
    },
    "../questionCache.js": {
      getCachedMockProgress: async (_id, options) => {
        assert.equal(options.includeCancelled, true);
        return { results, localIds: new Set(["local"]) };
      },
      getActiveExam: async () => activeExam,
      getOfflineProfile: async () => null,
      getExamResult: async (id) => resultAvailable
        ? { id, userId: 1, mode: "full", year: 2020, questions }
        : null,
      createActiveExam: async (exam) => { calls.push(["create", exam]); }
    }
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
  await module.namespace.mountMock(root, (path) => calls.push(["navigate", path]));
  return { buttons, calls, context, questions, recent, root };
}

test("retakes local recent mocks without fetching questions", async () => {
  const { buttons, calls, context, questions, recent } = await setup();
  assert.match(recent.innerHTML, /2020 mock/);
  assert.doesNotMatch(recent.innerHTML, /2021 mock/);
  assert.equal(buttons.length, 1);
  await buttons[0].click();
  assert.deepEqual(calls.filter(([type]) => type === "request").map(([, path]) => path), ["/api/devices/authorize"]);
  const exam = calls.find(([type]) => type === "create")[1];
  assert.equal(exam.mode, "full");
  assert.equal(exam.year, 2020);
  assert.equal(exam.questions, questions);
  assert.equal(context.window.GOODSCORES_EXAM_LOCKED, true);
  assert(calls.some(([type, path]) => type === "navigate" && path === "/mock/exam"));
  assert.equal(buttons[0].disabled, false);
});

test("prepare and recent mocks are displayed in separate cards", async () => {
  const { root } = await setup();
  assert.match(root.innerHTML, /Prepare a mock<\/a>[\s\S]*<\/div><\/div>\s*<section class="card[^"]*" aria-labelledby="recent-mocks-heading">/);
  assert.match(root.innerHTML, /id="recent-mocks"/);
});

test("resumes an active exam instead of creating a retake", async () => {
  const { buttons, calls } = await setup({ activeExam: { id: "active" } });
  await buttons[0].click();
  assert(!calls.some(([type]) => type === "create"));
  assert(calls.some(([type, path]) => type === "navigate" && path === "/mock/exam"));
});

test("labels cancelled mocks as attempted and lets them be retaken", async () => {
  const { buttons, calls, recent } = await setup({ cancelled: true });
  assert.match(recent.innerHTML, /Attempted · Cancelled/);
  assert.doesNotMatch(recent.innerHTML, /120\/180/);
  await buttons[0].click();
  assert(calls.some(([type]) => type === "create"));
});

test("rejects a retake if subscription expires before clicking", async () => {
  const { buttons, calls } = await setup({ refreshedExpiry: "2000-01-01 00:00:00" });
  await buttons[0].click();
  assert(!calls.some(([type]) => type === "request" || type === "create"));
  assert(calls.some(([type, path]) => type === "navigate" && path === "/account?tab=subscription"));
});

test("reports a missing local result rather than fetching it", async () => {
  const { buttons, calls, context } = await setup({ resultAvailable: false });
  await buttons[0].click();
  assert(calls.some(([type, message]) => type === "toast" && message.includes("no longer available")));
  assert(!calls.some(([type]) => type === "create" || type === "navigate"));
  assert.notEqual(context.window.GOODSCORES_EXAM_LOCKED, true);
});

test("shows recent mocks without a retake action when access is inactive", async () => {
  const { buttons, recent } = await setup({ expiry: "2000-01-01 00:00:00" });
  assert.equal(buttons.length, 0);
  assert.match(recent.innerHTML, /Activate subscription to retake/);
});

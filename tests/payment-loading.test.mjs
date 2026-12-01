import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/payment.js", import.meta.url), "utf8");

async function setup() {
  let finishRetry;
  const retry = new Promise((resolve) => { finishRetry = resolve; });
  let calls = 0;
  const button = {
    hidden: true, disabled: false,
    addEventListener(_type, handler) { this.click = handler; }
  };
  const status = { textContent: "" };
  const result = { replaceChildren() {}, innerHTML: "" };
  const root = {
    innerHTML: "",
    querySelector(selector) {
      return { "#payment-status": status, "#payment-result": result, "#verify-payment": button }[selector];
    }
  };
  const context = vm.createContext({ URLSearchParams, Error, window: { location: { search: "", hash: "#/payment/return?reference=test" } } });
  const mocks = {
    "../api.js": { ApiError: class ApiError extends Error {}, apiRequest: async () => {
      calls++;
      if (calls === 1) return { paid: false };
      return retry;
    } },
    "../buttonLoading.js": { setButtonLoading: (target, loading) => { target.loading = loading; } },
    "../dom.js": { escapeHtml: String, icon: () => "", showToast() {} }
  };
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => new vm.SyntheticModule(Object.keys(mocks[specifier]), function () {
    for (const [name, value] of Object.entries(mocks[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  await module.namespace.mountPaymentReturn(root, () => {});
  return { button, finishRetry };
}

test("payment retry stays visible and busy while verification is pending", async () => {
  const { button, finishRetry } = await setup();
  assert.equal(button.hidden, false);
  const request = button.click();
  assert.equal(button.hidden, false);
  assert.equal(button.disabled, true);
  assert.equal(button.loading, true);
  finishRetry({ paid: false });
  await request;
  assert.equal(button.hidden, false);
  assert.equal(button.disabled, false);
  assert.equal(button.loading, false);
});

test("payment retry clears its loading state after confirmation", async () => {
  const { button, finishRetry } = await setup();
  const request = button.click();
  finishRetry({ paid: true, type: "ai_credits", credits: 50 });
  await request;
  assert.equal(button.hidden, true);
  assert.equal(button.loading, false);
});

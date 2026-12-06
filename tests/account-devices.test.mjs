import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/account.js", import.meta.url), "utf8");

async function renderDevices(devices) {
  const elements = new Map();
  function element() {
    return {
      innerHTML: "", textContent: "", hidden: false, disabled: false,
      addEventListener(type, handler) { this[type] = handler; },
      querySelector: get, querySelectorAll: () => [], setCustomValidity() {}
    };
  }
  function get(selector) {
    if (selector === "#referral-form") return null;
    if (!elements.has(selector)) elements.set(selector, element());
    return elements.get(selector);
  }
  const root = { innerHTML: "", querySelector: get };
  const errors = [];
  const mocks = {
    "../api.js": {
      ApiError: class extends Error {},
      apiGet: async (path) => path === "/api/account/devices" ? { devices } : {
        onboardingComplete: true, subjects: [], user: {
          name: "Student", email: "student@example.test", accessExpiresAt: null,
          activationBasePriceNaira: 100, activationPriceNaira: 100, hasReferralPromo: true, emailVerified: true
        }
      },
      apiRequest() {}
    },
    "../buttonLoading.js": { setButtonLoading() {} },
    "../dom.js": {
      escapeHtml: (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]),
      icon: () => "", showToast: (message) => errors.push(message)
    },
    "./auth.js": { isValidNewPassword: () => true },
    "./payment.js": { startPaystackCheckout() {} },
    "./profileDetails.js": { mountProfileDetails() {}, renderProfileDetails: () => "" },
    "../questionCache.js": { getOfflineProfile() {}, saveOfflineProfile: async () => {} }
  };
  const context = vm.createContext({ navigator: { onLine: true } });
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => new vm.SyntheticModule(Object.keys(mocks[specifier]), function () {
    for (const [name, value] of Object.entries(mocks[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  await module.namespace.mountAccount(root, () => {});
  assert.deepEqual(errors, []);
  return { html: get("#account-devices").innerHTML, account: get("#account-content").innerHTML };
}

function device(id, label, current = false) {
  return { id, label, current, registeredAt: "2025-01-02 12:00:00" };
}

test("registered devices show recognizable browser and platform with current browser marked", async () => {
  const { html, account } = await renderDevices([
    device(300, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0", true),
    device(400, "Mozilla/5.0 (Linux; Android 13; SM-A125F Build/ABC) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36")
  ]);
  assert.match(html, /Device 1 · This browser/);
  assert.match(html, /Microsoft Edge on Windows computer/);
  assert.match(html, /Device 2/);
  assert.match(html, /Chrome on Android device \(SM-A125F\)/);
  assert.doesNotMatch(html, /Mozilla|Device #300/);
  assert.match(account, /Different browsers or profiles on the same device may count separately/);
});

test("reduced or unknown device descriptions are not guessed and labels are escaped", async () => {
  const { html } = await renderDevices([
    device(1, "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36"),
    device(2, "My <phone>")
  ]);
  assert.match(html, /Chrome on Android device/);
  assert.doesNotMatch(html, /Android device \(K\)/);
  assert.match(html, /My &lt;phone&gt;/);
});

test("iPhone Safari and incomplete browser data have understandable descriptions", async () => {
  const { html } = await renderDevices([
    device(1, "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"),
    device(2, "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36")
  ]);
  assert.match(html, /Safari on iPhone/);
  assert.match(html, /Browser on Android device/);
  assert.doesNotMatch(html, /Mozilla|AppleWebKit/);
});

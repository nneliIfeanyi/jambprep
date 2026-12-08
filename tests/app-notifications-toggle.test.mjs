import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/appNotifications.js", import.meta.url), "utf8");

async function setup({ browserSubscribed = false, accountSubscribed = false, failStatus = false, failSubscribe = false } = {}) {
  const elements = new Map();
  const toasts = [];
  let active = accountSubscribed;
  let subscription = null;
  function makeSubscription() {
    return {
      endpoint: "https://fcm.googleapis.com/fcm/send/test",
      toJSON() { return { endpoint: this.endpoint, keys: { p256dh: "key", auth: "auth" } }; },
      async unsubscribe() { subscription = null; return true; }
    };
  }
  if (browserSubscribed) subscription = makeSubscription();
  function element(selector) {
    if (!elements.has(selector)) {
      elements.set(selector, {
        disabled: false, textContent: "", innerHTML: "",
        classList: { add() {} },
        addEventListener(type, handler) { this[type] = handler; },
        querySelector: element,
        showModal() {}, close() {}
      });
    }
    return elements.get(selector);
  }
  const shell = { querySelector: element };
  const pushManager = {
    async getSubscription() { return subscription; },
    async subscribe() { subscription = makeSubscription(); return subscription; }
  };
  const Notification = { requestPermission: async () => "granted" };
  const PushManager = { supportedContentEncodings: ["aes128gcm"] };
  const navigator = { serviceWorker: { ready: Promise.resolve({ pushManager }) }, userAgent: "Test browser" };
  const context = vm.createContext({ window: { PushManager, Notification }, navigator, Notification, PushManager, Uint8Array, Error, atob });
  const mocks = {
    "./api.js": {
      apiGet: async (path) => path.endsWith("public-key")
        ? { publicKey: "BA" } : { notifications: [], hasMore: false },
      apiRequest: async (path) => {
        if (path.endsWith("subscription-status")) {
          if (failStatus) throw new Error("Status unavailable");
          return { subscribed: active };
        }
        if (path.endsWith("/subscribe")) {
          if (failSubscribe) throw new Error("Could not save subscription");
          active = true;
        }
        if (path.endsWith("/unsubscribe")) active = false;
        return {};
      }
    },
    "./dom.js": { escapeHtml: String, showToast: (message) => toasts.push(message) }
  };
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => new vm.SyntheticModule(Object.keys(mocks[specifier]), function () {
    for (const [name, value] of Object.entries(mocks[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  module.namespace.mountAppNotifications(shell);
  async function open() {
    element("#app-notification-trigger").click();
    await new Promise((resolve) => setImmediate(resolve));
  }
  return { elements, toasts, open, isActive: () => active };
}

test("one button enables and disables notifications and reflects saved state", async () => {
  const app = await setup();
  await app.open();
  const button = app.elements.get("[data-notification-toggle]");
  assert.equal(button.textContent, "Enable notifications");
  await button.click();
  assert.equal(button.textContent, "Disable notifications");
  assert.equal(app.isActive(), true);
  await app.open();
  assert.equal(button.textContent, "Disable notifications");
  await button.click();
  assert.equal(button.textContent, "Enable notifications");
  assert.equal(app.isActive(), false);
  assert.match(app.elements.get("#app-notification-dialog").innerHTML, /Enable notifications to receive realtime updates\./);
});

test("an existing browser subscription for another account is not shown as enabled", async () => {
  const app = await setup({ browserSubscribed: true, accountSubscribed: false });
  await app.open();
  assert.equal(app.elements.get("[data-notification-toggle]").textContent, "Enable notifications");
});

test("status and subscription errors do not claim notifications were enabled", async () => {
  const unavailable = await setup({ browserSubscribed: true, accountSubscribed: true, failStatus: true });
  await unavailable.open();
  assert.equal(unavailable.elements.get("[data-notification-toggle]").textContent, "Retry notification status");
  assert.ok(unavailable.toasts.includes("Status unavailable"));

  const failed = await setup({ failSubscribe: true });
  await failed.open();
  await failed.elements.get("[data-notification-toggle]").click();
  assert.equal(failed.elements.get("[data-notification-toggle]").textContent, "Enable notifications");
  assert.ok(failed.toasts.includes("Could not save subscription"));
});

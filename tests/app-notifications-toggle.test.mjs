import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/appNotifications.js", import.meta.url), "utf8");

async function setup({ browserSubscribed = false, accountSubscribed = false, failStatus = false, failSubscribe = false, notifications = [], hasMore = false } = {}) {
  const elements = new Map();
  const toasts = [];
  const calls = [];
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
      apiGet: async (path) => {
        calls.push(["get", path]);
        return path.endsWith("public-key") ? { publicKey: "BA" } : { notifications, hasMore };
      },
      apiRequest: async (path) => {
        calls.push(["request", path]);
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
    "./dom.js": { escapeHtml: (value) => String(value).replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]), icon: (name) => `<svg>${name}</svg>`, showToast: (message) => toasts.push(message) }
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
  return { elements, toasts, calls, open, isActive: () => active };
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

test("notification cards preserve unread actions, dates and pagination", async () => {
  const app = await setup({
    notifications: [
      { id: 7, title: "News <today>", message: "First & second", sentAt: "2026-01-02T12:00:00Z", readAt: null },
      { id: 8, title: "Read item", message: "Earlier", sentAt: "2026-01-01T10:00:00Z", readAt: "2026-01-02T12:00:00Z" }
    ],
    hasMore: true
  });
  await app.open();
  const list = app.elements.get("[data-list]");
  assert.match(list.innerHTML, /News &lt;today&gt;/);
  assert.match(list.innerHTML, /First &amp; second/);
  assert.match(list.innerHTML, /2026/);
  assert.match(list.innerHTML, /notification-card is-unread/);
  assert.match(list.innerHTML, /data-read="7"/);
  assert.doesNotMatch(list.innerHTML, /data-read="8"/);
  assert.equal(app.elements.get("[data-prev]").disabled, true);
  assert.equal(app.elements.get("[data-next]").disabled, false);
  const button = { dataset: { read: "7" }, disabled: false };
  app.elements.get("#app-notification-dialog").click({ target: { closest: () => button } });
  await new Promise((resolve) => setImmediate(resolve));
  assert(app.calls.some(([kind, path]) => kind === "request" && path === "/api/app-notifications/7/read"));
  app.elements.get("[data-next]").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert(app.calls.some(([kind, path]) => kind === "get" && path === "/api/app-notifications?page=2"));
  assert.equal(app.elements.get("[data-prev]").disabled, false);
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

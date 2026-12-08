import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../sw.js", import.meta.url), "utf8");

function setup(windows = []) {
  const handlers = {};
  const calls = [];
  const self = {
    registration: {
      scope: "https://example.test/app/",
      showNotification: async (title, options) => { calls.push({ title, options }); }
    },
    clients: {
      matchAll: async () => windows,
      openWindow: async (url) => { calls.push({ opened: url }); }
    },
    addEventListener: (name, handler) => { handlers[name] = handler; }
  };
  vm.runInNewContext(source, { self, URL, Date, console });
  return { handlers, calls };
}

test("push displays the message and timestamp", async () => {
  const { handlers, calls } = setup();
  let task;
  handlers.push({
    data: { json: () => ({ title: "News", message: "Update", sentAt: "2026-12-07T10:00:00Z" }) },
    waitUntil: (promise) => { task = promise; }
  });
  await task;
  assert.equal(calls[0].title, "News");
  assert.equal(calls[0].options.body, "Update");
  assert.equal(calls[0].options.timestamp, Date.parse("2026-12-07T10:00:00Z"));
});

test("notification click opens the app rather than focusing the admin", async () => {
  let adminFocused = false;
  const { handlers, calls } = setup([{ url: "https://example.test/app/admin/", focus: () => { adminFocused = true; } }]);
  let task;
  let closed = false;
  handlers.notificationclick({
    notification: { close: () => { closed = true; } },
    waitUntil: (promise) => { task = promise; }
  });
  await task;
  assert.equal(closed, true);
  assert.equal(adminFocused, false);
  assert.equal(calls[0].opened, "https://example.test/app/");
});

test("notification click focuses an existing app window", async () => {
  let focused = false;
  const { handlers, calls } = setup([{ url: "https://example.test/app/#/dashboard", focus: () => { focused = true; } }]);
  let task;
  handlers.notificationclick({
    notification: { close() {} },
    waitUntil: (promise) => { task = promise; }
  });
  await task;
  assert.equal(focused, true);
  assert.equal(calls.length, 0);
});

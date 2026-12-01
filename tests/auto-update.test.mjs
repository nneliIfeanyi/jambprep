import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/main.js", import.meta.url), "utf8");
const updateCode = source.slice(source.indexOf('if ("serviceWorker" in navigator && window.location.protocol !== "file:")'))
  .replace('new URL("../../sw.js", import.meta.url)', '"sw.js"');

async function setup({ controlled = true, activeExam = null } = {}) {
  const listeners = {};
  const on = (target) => (name, handler) => { listeners[`${target}:${name}`] = handler; };
  let reloads = 0;
  let checks = 0;
  let exam = activeExam;
  class Element { closest() { return true; } }
  const document = { hidden: false, addEventListener: on("document") };
  const window = {
    GOODSCORES_EXAM_LOCKED: false,
    location: { protocol: "https:", reload: () => { reloads++; } },
    addEventListener: on("window"),
    setInterval() {}
  };
  const navigator = { serviceWorker: {
    controller: controlled ? {} : null,
    addEventListener: on("worker"),
    register: async () => ({ update: async () => { checks++; } })
  } };
  vm.runInNewContext(updateCode, { navigator, document, window, Element, getActiveExam: async () => exam, console });
  const fire = async (target, event, value) => {
    listeners[`${target}:${event}`]?.(value);
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { document, window, Element, fire, setExam: (value) => { exam = value; }, reloads: () => reloads, checks: () => checks };
}

test("checks for updates and reloads an existing client when safe", async () => {
  const app = await setup();
  await app.fire("window", "load");
  assert.equal(app.checks(), 1);
  await app.fire("worker", "controllerchange");
  assert.equal(app.reloads(), 1);
});

test("first installation does not reload", async () => {
  const app = await setup({ controlled: false });
  await app.fire("worker", "controllerchange");
  assert.equal(app.reloads(), 0);
});

test("defers reload for exams, hidden pages and edited forms", async () => {
  const app = await setup({ activeExam: {} });
  await app.fire("worker", "controllerchange");
  assert.equal(app.reloads(), 0);
  app.setExam(null);
  app.document.hidden = true;
  await app.fire("document", "visibilitychange");
  assert.equal(app.reloads(), 0);
  app.document.hidden = false;
  await app.fire("document", "input", { target: new app.Element() });
  await app.fire("document", "visibilitychange");
  assert.equal(app.reloads(), 0);
  await app.fire("window", "hashchange");
  assert.equal(app.reloads(), 1);
});

test("defers reload while exam is locked", async () => {
  const app = await setup();
  app.window.GOODSCORES_EXAM_LOCKED = true;
  await app.fire("worker", "controllerchange");
  await app.fire("window", "hashchange");
  assert.equal(app.reloads(), 0);
  app.window.GOODSCORES_EXAM_LOCKED = false;
  await app.fire("window", "hashchange");
  assert.equal(app.reloads(), 1);
});

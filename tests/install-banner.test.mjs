import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pwa.js", import.meta.url), "utf8");

async function setup({ previouslyDismissed = false, standalone = false } = {}) {
  const listeners = new Map();
  const storage = new Map(previouslyDismissed ? [["goodscores-prep:install-banner-dismissed", "1"]] : []);
  class Event { constructor(type) { this.type = type; } }
  const window = {
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    dispatchEvent(event) { for (const listener of listeners.get(event.type) ?? []) listener(event); },
    matchMedia: () => ({ matches: standalone })
  };
  const localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key)
  };
  const document = {
    createElement() {
      const buttons = new Map();
      return {
        hidden: false,
        querySelector(selector) {
          if (!buttons.has(selector)) buttons.set(selector, { addEventListener(_type, handler) { this.click = handler; } });
          return buttons.get(selector);
        }
      };
    }
  };
  const module = new vm.SourceTextModule(source, { context: vm.createContext({ window, document, navigator: {}, localStorage, Event, console }) });
  await module.link(() => {});
  await module.evaluate();
  const header = { before(banner) { this.banner = banner; } };
  const mount = (route) => { module.namespace.mountInstallBanner(header, route); return header.banner; };
  const offer = (outcome = "dismissed") => window.dispatchEvent({
    type: "beforeinstallprompt",
    preventDefault() {},
    prompt: async () => {},
    userChoice: Promise.resolve({ outcome })
  });
  return { mount, offer, window };
}

test("dismissal lasts until the dashboard or mock page loads", async () => {
  const app = await setup();
  app.offer();
  const first = app.mount("/practice");
  assert.equal(first.hidden, false);
  first.querySelector("[data-dismiss]").click();
  assert.equal(first.hidden, true);
  assert.equal(app.mount("/account").hidden, true);
  const dashboard = app.mount("/dashboard");
  assert.equal(dashboard.hidden, false);
  dashboard.querySelector("[data-dismiss]").click();
  assert.equal(app.mount("/practice").hidden, true);
  assert.equal(app.mount("/mock").hidden, false);
});

test("old permanent dismissals are cleared only on a reminder page", async () => {
  const app = await setup({ previouslyDismissed: true });
  app.offer();
  assert.equal(app.mount("/practice").hidden, true);
  assert.equal(app.mount("/mock").hidden, false);
});

test("a consumed native prompt stays hidden until the browser offers installation again", async () => {
  const app = await setup();
  app.offer();
  const banner = app.mount("/dashboard");
  await banner.querySelector("[data-install]").click();
  assert.equal(banner.hidden, true);
  assert.equal(app.mount("/account").hidden, true);
  app.offer();
  assert.equal(app.mount("/practice").hidden, true);
  assert.equal(app.mount("/mock").hidden, false);
});

test("does not display the banner in an installed app", async () => {
  const app = await setup({ standalone: true });
  app.offer();
  assert.equal(app.mount("/dashboard").hidden, true);
});

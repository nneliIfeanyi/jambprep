import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/generationProgress.js", import.meta.url), "utf8");

test("estimated progress shows elapsed time, stays below 100% and stops cleanly", async () => {
  let now = 0;
  let tick;
  let cleared = false;
  const message = {};
  const metrics = {};
  const element = {
    hidden: true,
    innerHTML: "",
    querySelector(selector) { return selector === "[data-generation-message]" ? message : metrics; }
  };
  const context = vm.createContext({
    performance: { now: () => now },
    setInterval: (callback, interval) => { assert.equal(interval, 1000); tick = callback; return 42; },
    clearInterval: (timer) => { assert.equal(timer, 42); cleared = true; }
  });

  const module = new vm.SourceTextModule(source, { context });
  await module.link(() => {});
  await module.evaluate();
  const stop = module.namespace.startGenerationProgress(element, "Generating…", 60);
  assert.equal(element.hidden, false);
  assert.equal(message.textContent, "Generating…");
  assert.equal(metrics.textContent, "Estimated progress: 0% · Elapsed: 0:00");
  now = 30000;
  tick();
  assert.equal(metrics.textContent, "Estimated progress: 45% · Elapsed: 0:30");
  now = 600000;
  tick();
  assert.equal(metrics.textContent, "Estimated progress: 95% · Elapsed: 10:00");
  stop();
  assert.equal(cleared, true);
  assert.equal(element.hidden, true);
});

test("generation modal blocks cancellation and closes once on cleanup", async () => {
  let clearCount = 0;
  const message = {};
  const metrics = {};
  const status = {
    hidden: true,
    querySelector(selector) { return selector === "[data-generation-message]" ? message : metrics; }
  };
  const listeners = new Map();
  const dialog = {
    open: false,
    addEventListener(type, handler) { listeners.set(type, handler); },
    removeEventListener(type, handler) { if (listeners.get(type) === handler) listeners.delete(type); },
    showModal() { this.open = true; },
    close() { this.open = false; this.closed = (this.closed ?? 0) + 1; },
    querySelector() { return status; }
  };
  const context = vm.createContext({
    performance: { now: () => 0 },
    setInterval: () => 42,
    clearInterval: () => { clearCount++; }
  });
  const module = new vm.SourceTextModule(source, { context });
  await module.link(() => {});
  await module.evaluate();
  const stop = module.namespace.startGenerationModal(dialog, "Please wait", 60);
  assert.equal(dialog.open, true);
  assert.equal(status.hidden, false);
  assert.equal(message.textContent, "Please wait");
  let prevented = false;
  listeners.get("cancel")({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  stop();
  stop();
  assert.equal(dialog.open, false);
  assert.equal(dialog.closed, 1);
  assert.equal(status.hidden, true);
  assert.equal(clearCount, 1);
  assert.equal(listeners.size, 0);
  dialog.querySelector = () => { throw new Error("Status unavailable"); };
  assert.throws(() => module.namespace.startGenerationModal(dialog, "Please wait", 60), /Status unavailable/);
  assert.equal(dialog.open, false);
  assert.equal(dialog.closed, 2);
  assert.equal(listeners.size, 0);
});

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

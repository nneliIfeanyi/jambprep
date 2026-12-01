import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/buttonLoading.js", import.meta.url), "utf8");

test("loading indicator sets and clears the visual and accessible busy state", async () => {
  const module = new vm.SourceTextModule(source, { context: vm.createContext({}) });
  await module.link(() => {});
  await module.evaluate();
  const classes = new Set();
  const attributes = new Map();
  const button = {
    classList: { toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); } },
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name)
  };
  module.namespace.setButtonLoading(button, true);
  assert(classes.has("is-loading"));
  assert.equal(attributes.get("aria-busy"), "true");
  module.namespace.setButtonLoading(button, false);
  assert(!classes.has("is-loading"));
  assert(!attributes.has("aria-busy"));
});

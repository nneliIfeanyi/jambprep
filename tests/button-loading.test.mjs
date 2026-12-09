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

test("dark disabled button styles maintain readable contrast", async () => {
  const css = await readFile(new URL("../assets/css/app.css", import.meta.url), "utf8");
  const rule = css.match(/\[data-bs-theme="dark"\] :is\(button:disabled, \.btn\.disabled, \.btn\[aria-disabled="true"\]\)\s*\{([^}]+)\}/);
  assert(rule, "Dark disabled button styles must cover buttons and disabled links");
  const color = rule[1].match(/(?:^|;)\s*color:\s*(#[0-9a-f]{6})/i)?.[1];
  const background = rule[1].match(/background-color:\s*(#[0-9a-f]{6})/i)?.[1];
  assert(color && background, "Disabled text and background colors must be explicit");
  const luminance = (hex) => {
    const components = [1, 3, 5].map((index) => {
      const channel = parseInt(hex.slice(index, index + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return components[0] * 0.2126 + components[1] * 0.7152 + components[2] * 0.0722;
  };
  const [lighter, darker] = [luminance(color), luminance(background)].sort((a, b) => b - a);
  assert((lighter + 0.05) / (darker + 0.05) >= 4.5);
  assert.match(rule[1], /opacity:\s*1\s*;/);
});

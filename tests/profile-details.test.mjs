import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/profileDetails.js", import.meta.url), "utf8");

test("profile saves phone and verifies email with the emailed code", async () => {
  const calls = [];
  const events = [];
  let resolveSave;
  const saveGate = new Promise((resolve) => { resolveSave = resolve; });
  const element = () => ({ hidden: false, disabled: false, addEventListener(type, handler) { this[type] = handler; } });
  const button = element();
  const profile = { ...element(), elements: { name: { value: "Student", setCustomValidity() {} }, whatsappPhone: { value: "+234 704 123 4567" } }, reportValidity: () => true, querySelector: () => button };
  const codeForm = { ...element(), elements: { code: { value: "012345", focus() {} } }, reportValidity: () => true, querySelector: () => button };
  const send = element();
  const status = element();
  const controls = element();
  const root = {
    querySelector(selector) { return { "#profile-form": profile, "#verification-code-form": codeForm, "#send-verification-code": send, "#email-verification-status": status, "#email-verification-controls": controls }[selector]; },
    dispatchEvent(event) { events.push(event.type); }
  };
  const context = vm.createContext({ CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail; } } });
  const mocks = {
    "../buttonLoading.js": { setButtonLoading: (target, loading) => { target.loading = loading; } },
    "../api.js": { apiRequest: async (path, options) => {
      calls.push([path, options.body]);
      if (path.endsWith("profile")) {
        await saveGate;
        return { name: "Student", whatsappPhone: "+234 704 123 4567" };
      }
      return path.endsWith("email-code") ? { sent: true } : { verified: true };
    } },
    "../dom.js": { escapeHtml: String, showToast() {} }
  };
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => new vm.SyntheticModule(Object.keys(mocks[specifier]), function () {
    for (const [name, value] of Object.entries(mocks[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  module.namespace.mountProfileDetails(root, (error) => { throw error; });
  const saving = profile.submit({ preventDefault() {} });
  assert.equal(button.disabled, true);
  assert.equal(button.loading, true);
  resolveSave();
  await saving;
  assert.equal(button.disabled, false);
  assert.equal(button.loading, false);
  await send.click();
  assert.equal(codeForm.hidden, false);
  await codeForm.submit({ preventDefault() {} });
  assert.equal(calls[0][1].whatsappPhone, "+234 704 123 4567");
  assert.equal(calls[2][1].code, "012345");
  assert.equal(status.textContent, "Email verified");
  assert.equal(controls.hidden, true);
  assert.deepEqual(events, ["goodscores:profile-updated", "goodscores:email-verified"]);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/emailAuth.js", import.meta.url), "utf8");
const authSource = await readFile(new URL("../assets/js/pages/auth.js", import.meta.url), "utf8");

async function setup(mode, token = "a".repeat(64), account = null, response = { completed: true }) {
  const calls = [];
  const elements = {
    "#email-auth-password": { value: "Newpass1!" },
    "#email-auth-confirm": { value: "Newpass1!" },
    "#email-auth-email": { value: "student@example.test" },
    "#email-auth-status": { textContent: "" },
    "#email-auth-sign-in": { innerHTML: "" }
  };
  const button = { disabled: false };
  const form = {
    removed: false,
    querySelector() { return button; },
    reportValidity() { return true; },
    addEventListener(type, handler) { this[type] = handler; },
    remove() { this.removed = true; }
  };
  const root = {
    innerHTML: "",
    querySelector(selector) {
      if (selector === "#email-auth-form") return form;
      if (elements[selector]) return elements[selector];
      throw new Error(`Unexpected selector ${selector}`);
    }
  };
  const context = vm.createContext({
    URLSearchParams,
    Event,
    window: {
      location: { hash: `#/${mode}?token=${token}${account ? `&account=${account}` : ""}`, pathname: "/prep/", search: "" },
      history: { replaceState(_state, _title, url) { calls.push(["replace", url]); } },
      dispatchEvent(event) { calls.push(["event", event.type]); }
    }
  });
  const mocks = {
    "../api.js": { apiRequest: async (path, options) => {
      calls.push(["request", path, options.body]);
      return response;
    } },
    "../dom.js": { escapeHtml: String, showToast: (message) => calls.push(["toast", message]) },
    "./auth.js": { isValidNewPassword: (value) => value.length >= 6 && /[0-9]/.test(value) && /[!]/.test(value) }
  };
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => {
    const exports = mocks[specifier];
    if (!exports) throw new Error(`Unexpected dependency: ${specifier}`);
    return new vm.SyntheticModule(Object.keys(exports), function () {
      for (const [name, value] of Object.entries(exports)) this.setExport(name, value);
    }, { context });
  });
  await module.evaluate();
  module.namespace.mountEmailAuth(root, mode);
  return { calls, elements, form, button, token, root };
}

test("redacts verification tokens and submits the registration password", async () => {
  const { calls, elements, form, token } = await setup("verify-email");
  assert.equal(calls[0][1], "/prep/#/verify-email");
  await form.submit({ preventDefault() {} });
  const request = calls.find(([kind]) => kind === "request");
  assert.equal(request[1], "/api/auth/verify-email");
  assert.equal(request[2].token, token);
  assert.equal(request[2].password, "Newpass1!");
  assert.equal(form.removed, true);
  assert.match(elements["#email-auth-status"].textContent, /verified/);
});

test("keeps agent recovery in the agent portal and strips the token", async () => {
  const { calls, root, form, elements } = await setup("verify-email", "b".repeat(64), "agent", { completed: true, accountType: "agent" });
  assert.equal(calls[0][1], "/prep/#/verify-email?account=agent");
  assert.match(root.innerHTML, /href="#\/agent\/login"/);
  assert.doesNotMatch(root.innerHTML, /href="#\/login"/);
  await form.submit({ preventDefault() {} });
  assert.match(elements["#email-auth-sign-in"].innerHTML, /#\/agent\/login/);
});

test("legacy links recover the correct account portal after confirmation", async () => {
  const { calls, root, form, elements } = await setup("reset-password", "c".repeat(64), null, { completed: true, accountType: "agent" });
  assert.doesNotMatch(root.innerHTML, /href="#\/(?:agent\/)?login"/);
  await form.submit({ preventDefault() {} });
  assert.match(elements["#email-auth-sign-in"].innerHTML, /#\/agent\/login/);
  assert(calls.some(([kind, url]) => kind === "replace" && url === "/prep/#/reset-password?account=agent"));
});

test("authentication screens show resend only following a pending verification response", async () => {
  const calls = [];
  const form = {
    addEventListener(type, handler) { this[type] = handler; },
    reportValidity() { return true; }
  };
  const recovery = { hidden: true };
  const password = { value: "Pass123!", addEventListener() {} };
  const email = { addEventListener(type, handler) { this[type] = handler; } };
  const toggle = { addEventListener() {} };
  const submit = {};
  const root = { querySelector(selector) {
    return { "#auth-form": form, "#submit-auth": submit, "#password": password, "#email": email, "#toggle-password": toggle, "#verification-recovery": recovery }[selector];
  } };
  const context = vm.createContext({
    URLSearchParams, TextEncoder, Error,
    window: { location: { search: "", hash: "#/agent/login" } },
    FormData: class { get(key) { return key === "email" ? "agent@example.test" : "Pass123!"; } }
  });
  const mocks = {
    "../api.js": { apiRequest: async () => { const error = new Error("Verify your email."); error.code = "verification_required"; throw error; } },
    "../dom.js": { escapeHtml: String, icon: () => "", showToast: (message) => calls.push(message) }
  };
  const module = new vm.SourceTextModule(authSource, { context });
  await module.link((specifier) => new vm.SyntheticModule(Object.keys(mocks[specifier]), function () {
    for (const [name, value] of Object.entries(mocks[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  for (const mode of ["login", "register", "agent-login", "agent-register"]) {
    const html = module.namespace.renderAuth(mode);
    assert.match(html, /id="verification-recovery"[^>]*hidden/);
    assert.doesNotMatch(html, mode.startsWith("agent") ? /href="#\/login"/ : /href="#\/agent\/login"/);
    if (mode.endsWith("login")) assert.match(html, new RegExp(`forgot-password\\?account=${mode === "agent-login" ? "agent" : "student"}`));
  }
  module.namespace.mountAuth(root, "agent-login", () => {});
  assert.equal(recovery.hidden, true);
  await form.submit({ preventDefault() {} });
  assert.equal(recovery.hidden, false);
  assert.deepEqual(calls, ["Verify your email."]);
  email.input();
  assert.equal(recovery.hidden, true);
});

test("rejects mismatched reset passwords before sending and supports retry", async () => {
  const { calls, elements, form, button } = await setup("reset-password");
  assert.equal(calls[0][1], "/prep/#/reset-password");
  elements["#email-auth-confirm"].value = "Other123!";
  await form.submit({ preventDefault() {} });
  assert(!calls.some(([kind]) => kind === "request"));
  assert(calls.some(([kind, message]) => kind === "toast" && message === "The passwords do not match."));
  elements["#email-auth-confirm"].value = "Newpass1!";
  await form.submit({ preventDefault() {} });
  assert(calls.some(([kind, path]) => kind === "request" && path === "/api/auth/reset-password"));
  assert.equal(button.disabled, false);
  assert.match(elements["#email-auth-status"].textContent, /password has been reset/);
});

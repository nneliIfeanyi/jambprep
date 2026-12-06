import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/agent.js", import.meta.url), "utf8");

async function setup(signups, initialTab) {
  const sections = ["dashboard", "signups", "payouts", "profile"];
  const elements = new Map();
  const makeElement = () => ({
    hidden: false, disabled: false, innerHTML: "", textContent: "",
    addEventListener(type, handler) { this[type] = handler; },
    querySelector() { return makeElement(); }
  });
  const panels = Object.fromEntries(sections.map((section) => [section, makeElement()]));
  const tabs = sections.map((section, index) => ({
    ...makeElement(), tabIndex: index ? -1 : 0,
    attributes: { "aria-controls": `agent-panel-${section}`, "aria-selected": String(index === 0) },
    getAttribute(name) { return this.attributes[name]; },
    setAttribute(name, value) { this.attributes[name] = value; },
    focus() { this.focused = true; }
  }));
  const content = {
    ...makeElement(),
    querySelectorAll(selector) { return selector === '[role="tab"]' ? tabs : []; },
    querySelector(selector) {
      if (selector.startsWith("#agent-panel-")) return panels[selector.slice(13)];
      if (!elements.has(selector)) elements.set(selector, makeElement());
      return elements.get(selector);
    }
  };
  const loading = makeElement();
  const root = {
    innerHTML: "",
    querySelector(selector) {
      if (selector === "#agent-content") return content;
      if (selector === "#agent-loading") return loading;
      return content.querySelector(selector);
    }
  };
  const data = {
    agent: { name: "Frank", referralCode: "FRA-678HB8M", referralUrl: "https://example.test/?ref=FRA-678HB8M" },
    summary: { signups: 1, paidReferrals: 1, salesNaira: 2900, earnedNaira: 580, pendingNaira: 580, paidNaira: 0 },
    signups
  };
  const payouts = { eligibility: { commissionCount: 0, minimumCommissions: 5, amountNaira: 0, canRequest: false }, destination: null, requests: [], notifications: [] };
  const escapeHtml = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
  const mocks = {
    "../api.js": { ApiError: class extends Error {}, apiGet: async (path) => path.endsWith("performance") ? data : path.endsWith("payouts") ? payouts : { user: { name: "Frank" } }, apiRequest: async () => ({}) },
    "../buttonLoading.js": { setButtonLoading() {} },
    "../dom.js": { escapeHtml, icon: () => "", showToast() {} },
    "./profileDetails.js": { renderProfileDetails: () => "PROFILE FORM", mountProfileDetails() {} }
  };
  const context = vm.createContext({ window: {}, navigator: {}, console });
  const module = new vm.SourceTextModule(source, { context });
  await module.link((specifier) => new vm.SyntheticModule(Object.keys(mocks[specifier]), function () {
    for (const [name, value] of Object.entries(mocks[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  await module.namespace.mountAgentDashboard(root, () => {}, initialTab);
  return { content, tabs, panels };
}

test("signup list is escaped and referral details are in the profile tab", async () => {
  const { content, tabs, panels } = await setup([
    { name: "<Student>", email: "student@example.test", registeredAt: "2025-01-01 10:00:00", paidAt: null, paymentStatus: "unpaid" }
  ]);
  assert.match(content.innerHTML, /&lt;Student>/);
  assert.match(content.innerHTML, /student@example\.test/);
  assert.match(content.innerHTML, /unpaid/);
  const profile = content.innerHTML.slice(content.innerHTML.indexOf('id="agent-panel-profile"'));
  assert.match(profile, /FRA-678HB8M/);
  assert.match(profile, /id="referral-link"/);
  tabs[1].click();
  assert.equal(panels.signups.hidden, false);
  assert.equal(panels.dashboard.hidden, true);
  assert.equal(tabs[1].getAttribute("aria-selected"), "true");
  let prevented = false;
  tabs[1].keydown({ key: "End", preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(panels.profile.hidden, false);
  assert.equal(tabs[3].focused, true);
});

test("an older API does not falsely report an empty signup list", async () => {
  const { content } = await setup(undefined);
  assert.match(content.innerHTML, /signup list is unavailable/i);
});

test("payouts remain selected after refreshing payout actions", async () => {
  const { content } = await setup([], "payouts");
  assert.match(content.innerHTML, /id="agent-tab-payouts"[^>]*aria-selected="true"/);
  assert.match(content.innerHTML, /id="agent-panel-payouts"[^>]*tabindex="0"\s*>/);
  assert.match(content.innerHTML, /No referred users yet\./);
});

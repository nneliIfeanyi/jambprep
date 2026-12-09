import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/main.js", import.meta.url), "utf8");
const code = source.slice(source.indexOf("function updateHeaderNavigation()"), source.indexOf("function storedRoleAllowsOfflineExam()"));

function renderNavigation(hash, auth) {
  const navigation = { innerHTML: "previous" };
  const menu = { hidden: false };
  const landingActions = { innerHTML: "" };
  const elements = {
    "#header-auth-navigation": navigation,
    "#student-menu-trigger": menu,
    "#landing-account-actions": landingActions
  };
  const context = {
    document: { querySelector: (selector) => elements[selector] || null },
    window: { location: { hash } },
    getAuthNavigation: () => auth,
    renderLandingActions: () => "landing actions",
    icon: () => ""
  };
  vm.runInNewContext(`${code}\nupdateHeaderNavigation();`, context);
  return { navigation, menu, landingActions };
}

test("guest sign-in and registration links appear only on the landing page", () => {
  const guest = { known: true, authenticated: false };
  for (const hash of ["", "#/", "#faq"]) {
    const { navigation } = renderNavigation(hash, guest);
    assert.match(navigation.innerHTML, /href="#\/login"/);
    assert.match(navigation.innerHTML, /href="#\/register"/);
  }
  for (const hash of ["#/login", "#/register", "#/agent/login", "#/agent/register",
    "#/verify-email?account=agent", "#/forgot-password?account=student"]) {
    assert.equal(renderNavigation(hash, guest).navigation.innerHTML, "", hash);
  }
});

test("authenticated navigation and landing actions remain available", () => {
  const agent = renderNavigation("#/agent", { known: true, authenticated: true, role: "agent", homeRoute: "/agent", homeLabel: "Agent dashboard" });
  assert.match(agent.navigation.innerHTML, /Agent dashboard/);
  const student = renderNavigation("#/", { known: true, authenticated: true, role: "student" });
  assert.equal(student.navigation.innerHTML, "");
  assert.equal(student.menu.hidden, false);
  assert.equal(student.landingActions.innerHTML, "landing actions");
});

test("student quick access retains its accessible label and uses a hamburger icon", () => {
  assert.match(source, /id="student-menu-trigger"[^>]*aria-label="Open quick access menu"[^>]*>[\s\S]*?<path d="M4 6h16M4 12h16M4 18h16"/);
});

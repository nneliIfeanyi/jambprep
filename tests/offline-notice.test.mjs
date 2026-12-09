import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/main.js", import.meta.url), "utf8");
const updateCode = source.slice(source.indexOf("function updateOfflineNotice()"), source.indexOf("function storedRoleAllowsOfflineExam()"));

test("offline notice follows connectivity changes without rerendering the page", () => {
  const classes = new Set();
  const shell = { classList: { toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name) } };
  const notice = { hidden: true, closest: () => shell };
  const navigator = { onLine: false };
  const context = vm.createContext({ document: { querySelector: () => notice }, navigator });
  vm.runInContext(`${updateCode}\nupdateOfflineNotice();`, context);
  assert.equal(notice.hidden, false);
  assert.equal(classes.has("is-offline"), true);
  navigator.onLine = true;
  vm.runInContext("updateOfflineNotice();", context);
  assert.equal(notice.hidden, true);
  assert.equal(classes.has("is-offline"), false);
  navigator.onLine = false;
  vm.runInContext("updateOfflineNotice();", context);
  assert.equal(notice.hidden, false);
});

test("the shared notice is inside the sticky header and listens for connectivity changes", () => {
  assert.match(source, /<header class="site-header[\s\S]*id="offline-notice"[^>]*>Offline mode\. Some features require an internet connection\.<\/div>\s*<\/header>/);
  assert.match(source, /window\.addEventListener\("online", updateOfflineNotice\)/);
  assert.match(source, /window\.addEventListener\("offline", updateOfflineNotice\)/);
});

test("offline page guidance does not add another generic alert box", async () => {
  const [account, dashboard, mock] = await Promise.all([
    readFile(new URL("../assets/js/pages/account.js", import.meta.url), "utf8"),
    readFile(new URL("../assets/js/pages/dashboard.js", import.meta.url), "utf8"),
    readFile(new URL("../assets/js/pages/mock.js", import.meta.url), "utf8")
  ]);
  assert.doesNotMatch(account, /alert alert-info/);
  assert.doesNotMatch(mock, /alert alert-info/);
  assert.doesNotMatch(dashboard, /alert-info/);
  assert.match(dashboard, /alert alert-warning[\s\S]*Sync failed/);
  assert.match(mock, /Offline mocks must first be prepared/);
});

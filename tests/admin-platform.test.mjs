import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const adminSource = await readFile(new URL("../admin/admin.js", import.meta.url), "utf8");
const adminHtml = await readFile(new URL("../admin/index.html", import.meta.url), "utf8");
const adminWorker = await readFile(new URL("../admin/sw.js", import.meta.url), "utf8");
const adminStyles = await readFile(new URL("../admin/admin.css", import.meta.url), "utf8");
const appStyles = await readFile(new URL("../assets/css/app.css", import.meta.url), "utf8");
const manifest = JSON.parse(await readFile(new URL("../admin/manifest.webmanifest", import.meta.url), "utf8"));

test("admin users can grant audited one-year mock access from the actions column", () => {
  assert.match(adminSource, /data-grant-subscription="\$\{Number\(user\.id\)\}">Grant 1-year access/);
  assert.match(adminSource, /querySelectorAll\("\[data-grant-subscription\]"\)\.forEach/);
  assert.match(adminSource, /\/api\/admin\/users\/\$\{userId\}\/subscription/);
  assert.match(adminSource, /One-year manual access; no payment is recorded or revenue added/);
});

test("admin has a separate installable PWA identity and service worker scope", () => {
  assert.match(adminHtml, /rel="manifest" href="\.\/manifest\.webmanifest"/);
  assert.equal(manifest.name, "UTME GoodScores Admin");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.display, "standalone");
  assert.match(adminSource, /serviceWorker\.register\("\.\/sw\.js", \{ scope: "\.\/"/);
  assert.match(adminWorker, /goodscores-admin-shell-v\d+/);
  assert.match(adminWorker, /api.*test\(url\.pathname\)/);
});

test("admin worker fetches shared config from the network instead of stale caches", async () => {
  const handlers = {};
  const calls = [];
  const scope = "https://example.test/prep/admin/";
  vm.runInNewContext(adminWorker, {
    URL,
    self: {
      registration: { scope },
      location: { origin: "https://example.test" },
      addEventListener(type, handler) { handlers[type] = handler; }
    },
    caches: { match(request) { calls.push(["cache", request.url]); return Promise.resolve("cached"); } },
    fetch(request, options) { calls.push(["network", request.url, options?.cache]); return Promise.resolve("fresh"); }
  });
  async function request(url) {
    let response;
    handlers.fetch({
      request: { url, method: "GET", mode: "no-cors" },
      respondWith(value) { response = value; }
    });
    return response === undefined ? undefined : await response;
  }
  assert.equal(await request("https://example.test/prep/config.js"), "fresh");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ["network", "https://example.test/prep/config.js", "no-cache"]);
  assert.equal(await request("https://example.test/prep/admin/admin.css"), "cached");
  assert.equal(await request("https://example.test/prep/api/admin/me"), undefined);
});

test("mobile student bottom navigation keeps equal-width items within the viewport", () => {
  const navStart = appStyles.indexOf(".student-nav {");
  const navEnd = appStyles.indexOf(".student-nav-link.is-active {", navStart);
  const navStyles = appStyles.slice(navStart, navEnd);
  assert.match(navStyles, /justify-content:\s*space-around/);
  assert.match(navStyles, /\.student-nav-link\s*\{[\s\S]*flex:\s*1/);
  assert.doesNotMatch(navStyles, /overflow-x:\s*auto/);
});

test("mobile admin bottom navigation scrolls through every section", () => {
  const mobileRules = adminStyles.slice(adminStyles.indexOf("@media (max-width: 760px)"));
  assert.match(mobileRules, /\.main-nav\s*\{[^}]*overflow-x:\s*auto/);
  assert.match(mobileRules, /\.nav-link\s*\{[^}]*flex:\s*0 0 5rem/);
  assert.match(mobileRules, /safe-area-inset-bottom/);
});

test("admin sidebar toggle switches compact state and accessible label", () => {
  const start = adminSource.indexOf('const sidebarToggle = document.querySelector("#sidebar-toggle")');
  const end = adminSource.indexOf('document.querySelector(".main-nav").addEventListener', start);
  const attributes = {};
  const icon = {};
  const button = {
    addEventListener(type, handler) { this.handler = handler; },
    setAttribute(name, value) { attributes[name] = value; },
    querySelector() { return icon; }
  };
  let collapsed = false;
  const context = {
    document: { querySelector: () => button },
    adminApp: { classList: { toggle: name => {
      assert.equal(name, "sidebar-collapsed");
      collapsed = !collapsed;
      return collapsed;
    } } }
  };
  vm.runInNewContext(adminSource.slice(start, end), context);
  button.handler();
  assert.equal(attributes["aria-expanded"], "false");
  assert.equal(attributes["aria-label"], "Expand sidebar");
  assert.equal(icon.textContent, "›");
  button.handler();
  assert.equal(attributes["aria-expanded"], "true");
  assert.equal(attributes["aria-label"], "Collapse sidebar");
  assert.equal(icon.textContent, "‹");
});

test("question archive rows fetch pending pages and advance only the selected subject and year", () => {
  assert.match(adminSource, /archive\.status === "pending" \? "Fetch" : "Fetch next"/);
  assert.match(adminSource, /data-archive-fetch="\$\{escapeHtml\(archive\.subjectSlug\)\}"/);
  assert.match(adminSource, /body: \{ subjectSlug, year \}/);
  assert.match(adminSource, /archive\.status === "failed"[\s\S]*data-archive-retry/);
  assert.match(adminSource, /\["pending", "running"\]\.includes\(archive\.status\)/);
});

test("targeted image cache sends the selected archive and retries only failures", async () => {
  const start = adminSource.indexOf("function setQuestionAssetCacheProgress(");
  const end = adminSource.indexOf("async function retryQuestionArchive(", start);
  const calls = [];
  const notices = [];
  const context = {
    URLSearchParams,
    questionAssetCacheRunning: false,
    questionAssetCachePaused: false,
    questionAssetCacheProgress: "",
    activeView: "question-bank",
    viewRoot: { querySelector: () => null, querySelectorAll: () => [] },
    window: { confirm: () => true, setTimeout: fn => fn() },
    formatNumber: value => String(value),
    showNotice: message => notices.push(message),
    renderView: async () => {},
    request: async (url, options) => {
      calls.push({ url, body: options?.body });
      if (!options) return { missing: 2, failed: 1 };
      return { afterId: 7, afterField: 1, processed: 1, cached: 1, alreadyCached: 0, failures: [], complete: true };
    }
  };
  vm.runInNewContext(`${adminSource.slice(start, end)}\nthis.runCache = runQuestionAssetCache;`, context);
  await context.runCache({ subjectSlug: "biology", year: 2024 }, true);
  assert.equal(calls[0].url, "/api/admin/question-bank/assets?subject=biology&year=2024");
  assert.equal(JSON.stringify(calls[1].body), JSON.stringify({
    afterId: 0, afterField: -1, subjectSlug: "biology", year: 2024, failedOnly: true
  }));
  assert.match(context.questionAssetCacheProgress, /biology · 2024.*1 downloaded/);
  assert.match(notices[0], /1 downloaded, 0 failed/);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/navigation.js", import.meta.url), "utf8");

async function setup(initialHash = "#/dashboard") {
  const calls = [];
  const location = { hash: initialHash, href: `https://example.test/${initialHash}` };
  const history = {
    state: null,
    replaceState(state) { this.state = state; },
    pushState(state, _title, hash) { this.state = state; location.hash = hash; },
    back() { calls.push("back"); }
  };
  const context = vm.createContext({ window: { location, history } });
  const module = new vm.SourceTextModule(source, { context });
  await module.link(() => new vm.SyntheticModule(["icon"], function () {
    this.setExport("icon", (name) => `<svg>${name}</svg>`);
  }, { context }));
  await module.evaluate();
  return { navigation: module.namespace, location, history, calls };
}

test("back uses in-app history and falls back safely on direct entry", async () => {
  const { navigation, location, history, calls } = await setup();
  navigation.recordNavigation();
  navigation.goBack("/dashboard", (path) => calls.push(path));
  assert.deepEqual(calls, ["/dashboard"]);
  location.hash = "#/saved/slides";
  history.state = null;
  navigation.recordNavigation();
  navigation.goBack("/dashboard", (path) => calls.push(path));
  assert.deepEqual(calls, ["/dashboard", "back"]);
  assert.match(navigation.backButton(), /chevron-left/);
});

test("generated lessons create a history entry and preserve the previous route", async () => {
  const { navigation, location, history, calls } = await setup("#/practice");
  navigation.recordNavigation();
  navigation.pushLessonView(8);
  assert.equal(location.hash, "#/practice?lesson=8");
  assert.equal(history.state.goodscoresNavigation.previous, "#/practice");
  navigation.goBack("/practice", (path) => calls.push(path));
  assert.deepEqual(calls, ["back"]);
});

test("returning to an existing entry does not replace its original history", async () => {
  const { navigation, location, history } = await setup("#/dashboard");
  navigation.recordNavigation();
  const dashboardState = history.state;
  location.hash = "#/saved/audio";
  history.state = null;
  navigation.recordNavigation();
  location.hash = "#/dashboard";
  history.state = dashboardState;
  navigation.recordNavigation();
  assert.equal(history.state.goodscoresNavigation.previous, null);
});

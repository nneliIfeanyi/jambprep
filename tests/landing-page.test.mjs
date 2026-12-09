import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/pages/landing.js", import.meta.url), "utf8");
const shellSource = await readFile(new URL("../assets/js/main.js", import.meta.url), "utf8");
const iconSource = await readFile(new URL("../assets/icons/lucide.svg", import.meta.url), "utf8");

async function loadLanding() {
  const context = vm.createContext({});
  const module = new vm.SourceTextModule(source, { context });
  await module.link(() => new vm.SyntheticModule(["icon"], function () {
    this.setExport("icon", (name) => `<svg data-icon="${name}" aria-hidden="true"></svg>`);
  }, { context }));
  await module.evaluate();
  return module.namespace;
}

test("landing page uses a clear headline, current product details and restrained preview", async () => {
  const landing = await loadLanding();
  const html = landing.renderLanding({ known: true, authenticated: false });
  assert.doesNotMatch(html, /A clearer way to prepare/);
  assert.match(html, /section class="hero container"/);
  assert.match(html, /Prepare for UTME<br><span>with confidence\./);
  assert.match(html, /row align-items-center g-4 g-lg-5/);
  assert.match(html, /lead text-secondary mt-3/);
  const hero = html.slice(0, html.indexOf('<section class="container py-5 my-lg-4"'));
  assert.doesNotMatch(hero, /landing-price|One year of mock access|₦4,500|₦2,900|AI lessons and voiceovers use separate AI credits/);
  assert.match(html, /Study your syllabus, practise questions, and take timed mocks/);
  assert.match(html, /Choose four subjects/);
  assert.match(html, /Up to 180 questions/);
  assert.match(html, /src="\.\/assets\/images\/landing-study\.jpg"/);
  assert.match(html, /alt="Two students studying together with an online practice quiz"/);
  assert.match(html, /class="hero-study-caption"/);
  assert.doesNotMatch(html, /class="exam-preview card/);
  assert.match(html, /in-depth written lessons/);
  assert.match(html, /comprehensive lesson follow-up questions cost 25 credits/);
  assert.doesNotMatch(html, /questions targeted|One year<\/strong><span>per mock attempt/);
  assert.doesNotMatch(html, /progressbar|Full mock format/);
  const actions = landing.renderLandingActions({ known: true, authenticated: false });
  assert.match(actions, /Create account/);
  assert.match(actions, /href="#\/demo"[^>]*>[\s\S]*Try free demo/);
  assert.doesNotMatch(actions, /Already have an account\? Sign in/);
});

test("landing support footer uses icons and links to the requested Facebook page", async () => {
  const footerStart = shellSource.indexOf('<footer class="site-footer">');
  const footerEnd = shellSource.indexOf("</footer>", footerStart);
  assert(footerStart >= 0 && footerEnd > footerStart, "Landing footer is missing.");
  assert.match(shellSource.slice(footerStart, footerEnd), /<img class="header-app-icon" src="\.\/assets\/icons\/app\.svg"/);

  const supportStart = shellSource.indexOf('<nav class="footer-links" aria-label="Support contacts">');
  const supportEnd = shellSource.indexOf("</nav>", supportStart);
  assert(supportStart >= 0 && supportEnd > supportStart, "Support footer is missing.");
  const support = shellSource.slice(supportStart, supportEnd);
  assert.match(support, /icon\("mail"\).*support@goodscores\.com\.ng/);
  assert.match(support, /icon\("message-circle"\).*WhatsApp/);
  assert.match(support, /href="https:\/\/www\.facebook\.com\/goodscores".*icon\("facebook"\).*Facebook/);
  for (const symbol of ["mail", "message-circle", "facebook"]) {
    assert.match(iconSource, new RegExp(`<symbol id="${symbol}"`));
  }
});

test("app head uses the app icon and includes crawl and social metadata", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /rel="icon" href="\.\/assets\/icons\/app\.svg"/);
  assert.match(html, /rel="canonical" href="\.\/"/);
  assert.match(html, /name="robots" content="index,follow/);
  assert.match(html, /property="og:title"/);
  assert.match(html, /property="og:image" content="\.\/assets\/icons\/app-512\.png"/);
  assert.match(html, /name="twitter:card"/);
});

test("SPA metadata uses the deployed app root and excludes private routes from indexing", () => {
  const functionStart = shellSource.indexOf("function updateSearchMetadata");
  const functionEnd = shellSource.indexOf("\nfunction renderShell", functionStart);
  assert(functionStart >= 0 && functionEnd > functionStart, "Search metadata updater is missing.");
  const elements = new Map();
  for (const selector of [
    'link[rel="canonical"]',
    'meta[name="description"]',
    'meta[name="robots"]',
    'meta[property="og:title"]',
    'meta[property="og:description"]',
    'meta[property="og:url"]',
    'meta[property="og:image"]',
    'meta[name="twitter:title"]',
    'meta[name="twitter:description"]',
    'meta[name="twitter:image"]'
  ]) {
    elements.set(selector, {
      href: "",
      textContent: "",
      attributes: {},
      setAttribute(name, value) { this.attributes[name] = value; }
    });
  }
  const context = vm.createContext({
    URL,
    JSON,
    window: { location: { href: "https://example.test/prep/#/login" } },
    document: {
      title: "",
      head: {
        appendChild(element) { elements.set("#site-structured-data", element); }
      },
      querySelector(selector) { return elements.get(selector) || null; },
      createElement() {
        return {
          textContent: "",
          setAttribute(name, value) { this[name] = value; },
          remove() { elements.delete("#site-structured-data"); }
        };
      }
    }
  });
  vm.runInContext(
    `${shellSource.slice(functionStart, functionEnd)}\nupdateSearchMetadata("/login", "Sign in");`,
    context
  );
  assert.equal(elements.get('link[rel="canonical"]').href, "https://example.test/prep/");
  assert.equal(elements.get('meta[name="robots"]').attributes.content, "noindex,nofollow");
  assert.equal(context.document.title, "Sign in | UTME GoodScores");
  assert.equal(elements.has("#site-structured-data"), false);

  context.window.location.href = "https://example.test/prep/?campaign=utm#/";
  vm.runInContext(
    `${shellSource.slice(functionStart, functionEnd)}\nupdateSearchMetadata("/", "Home");`,
    context
  );
  assert.equal(elements.get('meta[name="robots"]').attributes.content, "index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1");
  assert.equal(elements.get('meta[property="og:url"]').attributes.content, "https://example.test/prep/");
  assert.equal(elements.get('meta[property="og:image"]').attributes.content, "https://example.test/prep/assets/icons/app-512.png");
  const schema = JSON.parse(elements.get("#site-structured-data").textContent);
  assert.equal(schema["@graph"][0].logo.url, "https://example.test/prep/assets/icons/app-512.png");
});

import { apiGet, getAuthNavigation, getStoredAuthRole, getStoredUserId, ApiError } from "./api.js";
import { mountAuth, renderAuth } from "./pages/auth.js";
import { mountEmailAuth } from "./pages/emailAuth.js";
import { mountDashboard } from "./pages/dashboard.js";
import { mountAccount } from "./pages/account.js";
import { mountAgentDashboard } from "./pages/agent.js";
import { renderLanding, renderLandingActions } from "./pages/landing.js";
import { mountOnboarding } from "./pages/onboarding.js";
import { mountPaymentReturn } from "./pages/payment.js";
import { mountMockPreparation } from "./pages/mockPreparation.js";
import { mountMock } from "./pages/mock.js";
import { mountDemoPreparation } from "./pages/demoPreparation.js";
import { mountGuestDemo } from "./pages/guestDemo.js";
import { mountPractice } from "./pages/practice.js";
import { mountExamResult, mountExamRunner } from "./pages/examRunner.js";
import { icon, showToast } from "./dom.js";
import { getActiveExam, getMockProgress, getOfflineProfile, saveOfflineProfile, syncQuestionReports } from "./questionCache.js";
import { isInstalledPwa, mountInstallBanner } from "./pwa.js";
import { applySavedTheme, mountStudentMenu } from "./studentMenu.js";
import { mountAppNotifications } from "./appNotifications.js";
import { mountCredits, mountSaved } from "./pages/saved.js";
import { recordNavigation } from "./navigation.js";

const app = document.querySelector("#app");
let disposeCurrentPage = null;
window.GOODSCORES_EXAM_LOCKED = window.GOODSCORES_EXAM_LOCKED === true;
const studentRoutes = new Set([
  "/onboarding",
  "/dashboard",
  "/account",
  "/practice",
  "/saved/slides",
  "/saved/audio",
  "/saved/questions",
  "/credits/activity",
  "/credits/purchase",
  "/mock",
  "/payment/return",
  "/mock/prepare",
  "/mock/demo",
  "/mock/exam",
  "/mock/results"
]);
const offlineStudentRoutes = new Set([
  "/dashboard", "/account", "/practice", "/mock", "/mock/prepare", "/mock/exam", "/mock/results",
  "/saved/slides", "/saved/audio", "/saved/questions"
]);
const guestRoutes = new Set(["/login", "/register", "/agent/login", "/agent/register"]);
applySavedTheme();

function navigate(path) {
  window.location.hash = `#${path}`;
}

function appLaunchRoute(targetUrl) {
  if (typeof targetUrl !== "string") return null;
  const url = new URL(targetUrl, window.location.href);
  const root = new URL("../../", import.meta.url);
  if (url.origin !== root.origin || url.pathname !== root.pathname) return null;
  switch (url.searchParams.get("appLaunch")) {
    case "web+goodscores:demo": return "/mock/demo";
    case "web+goodscores:mock": return "/mock/prepare";
    default: return null;
  }
}

const launchUrl = new URL(window.location.href);
const initialLaunchRoute = appLaunchRoute(launchUrl.href);
if (launchUrl.searchParams.has("appLaunch")) {
  launchUrl.searchParams.delete("appLaunch");
  if (initialLaunchRoute && !window.GOODSCORES_EXAM_LOCKED) {
    launchUrl.hash = `#${initialLaunchRoute}`;
  }
  window.history.replaceState(null, "", launchUrl.href);
}

const callbackUrl = new URL(window.location.href);
const callbackReference = callbackUrl.searchParams.get("reference") || callbackUrl.searchParams.get("trxref");
if (callbackReference) {
  callbackUrl.searchParams.delete("reference");
  callbackUrl.searchParams.delete("trxref");
  callbackUrl.hash = `#/payment/return?reference=${encodeURIComponent(callbackReference)}`;
  window.history.replaceState(null, "", callbackUrl.href);
}
recordNavigation();

if ("launchQueue" in window) {
  window.launchQueue.setConsumer((params) => {
    const route = appLaunchRoute(params.targetURL);
    if (!route || window.location.hash === `#${route}`) return;
    if (window.GOODSCORES_EXAM_LOCKED) {
      showToast("An exam is already active. Finish it before opening another preparation screen.");
      return;
    }
    navigate(route);
  });
}

function updateHeaderNavigation() {
  const navigation = document.querySelector("#header-auth-navigation");
  if (!navigation) {
    return;
  }

  const auth = getAuthNavigation();
  const menuTrigger = document.querySelector("#student-menu-trigger");
  if (menuTrigger) menuTrigger.hidden = !(auth.authenticated && auth.role === "student");
  const notificationTrigger = document.querySelector("#app-notification-trigger");
  if (notificationTrigger) notificationTrigger.hidden = !auth.authenticated;
  const route = window.location.hash.slice(1).split("?")[0];
  const landingActions = document.querySelector("#landing-account-actions");
  if (landingActions) {
    landingActions.innerHTML = renderLandingActions(auth);
  }
  if (!auth.known) {
    navigation.innerHTML = '<span class="small text-secondary" role="status">Checking account…</span>';
    return;
  }
  if (!auth.authenticated) {
    if (route.startsWith("/") && route !== "/") {
      navigation.innerHTML = "";
      return;
    }
    navigation.innerHTML = `
      <a class="btn btn-link nav-link" href="#/login">${icon("log-in")} Sign in</a>
    `;
    return;
  }

  if (route === "/agent") {
    navigation.innerHTML = "";
    return;
  }

  if (menuTrigger && auth.role === "student") {
    navigation.innerHTML = "";
    return;
  }
  navigation.innerHTML = `
    <a class="btn btn-link nav-link" href="#${auth.homeRoute}">${icon("layout-dashboard")} ${auth.homeLabel}</a>
  `;
}

function updateOfflineNotice() {
  const notice = document.querySelector("#offline-notice");
  if (!notice) return;
  notice.hidden = navigator.onLine;
  notice.closest(".app-shell").classList.toggle("is-offline", !navigator.onLine);
}

function storedRoleAllowsOfflineExam() {
  const role = getStoredAuthRole();
  if (role === "student") {
    return true;
  }
  if (role === "agent") {
    navigate("/agent");
    return false;
  }
  navigate("/login");
  return false;
}

async function enforceRouteAccess(route) {
  const requiresStudent = studentRoutes.has(route);
  const requiresAgent = route === "/agent";
  const requiresGuest = guestRoutes.has(route);
  if (!requiresStudent && !requiresAgent && !requiresGuest) {
    return true;
  }
  if (offlineStudentRoutes.has(route) && !navigator.onLine && storedRoleAllowsOfflineExam()) {
    return true;
  }

  let profile;
  try {
    profile = await apiGet("/api/auth/me");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      if (requiresGuest) {
        return true;
      }
      if (offlineStudentRoutes.has(route) && (error instanceof ApiError && error.status === 0)
        && storedRoleAllowsOfflineExam()) {
        return true;
      }
      if (requiresAgent) {
        navigate("/agent/login");
      } else if (requiresStudent) {
        const reference = route === "/payment/return"
          ? new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("reference") : null;
        navigate(reference ? `/login?paymentReference=${encodeURIComponent(reference)}` : "/login");
      }
      return false;
    }

    if (offlineStudentRoutes.has(route) && storedRoleAllowsOfflineExam()) {
      return true;
    }
    if (requiresGuest && !getStoredAuthRole()) {
      return true;
    }
    showToast(error instanceof Error ? error.message : "Could not verify account access.");
    return false;
  }

  const user = profile?.user;
  const role = user?.role ?? (user?.salesAgent ? "agent" : user ? "student" : null);
  if (!role) {
    if (requiresGuest) {
      return true;
    }
    navigate(requiresAgent ? "/agent/login" : "/login");
    return false;
  }

  if (requiresGuest) {
    navigate(role === "agent" ? "/agent" : "/dashboard");
    return false;
  }
  if (requiresAgent && role !== "agent") {
    navigate("/dashboard");
    return false;
  }
  if (requiresStudent && role !== "student") {
    navigate("/agent");
    return false;
  }
  if (requiresStudent && role === "student") {
    try {
      await saveOfflineProfile(profile);
    } catch (error) {
      showToast(error instanceof Error ? `Offline account details could not be saved: ${error.message}` : "Offline account details could not be saved.");
    }
  }
  return true;
}

function refreshHeaderAuthentication() {
  if (getAuthNavigation().known || !navigator.onLine) {
    return;
  }
  apiGet("/api/auth/me").catch((error) => {
    if (!(error instanceof ApiError && error.status === 401)) {
      console.error("Could not check the signed-in navigation state.", error);
    }
  });
}

function updateSearchMetadata(route, pageLabel) {
  const isLanding = route === "/";
  const title = isLanding
    ? "UTME CBT Practice, AI Lessons & Mock Exams | UTME GoodScores"
    : `${pageLabel} | UTME GoodScores`;
  const description = isLanding
    ? "Prepare for UTME with syllabus-based AI lessons, subject practice, and timed CBT mock exams. Choose your subjects and an available exam year."
    : `${pageLabel} on UTME GoodScores.`;
  const canonicalUrl = new URL("./", window.location.href);
  canonicalUrl.search = "";
  canonicalUrl.hash = "";
  const imageUrl = new URL("./assets/icons/app-512.png", canonicalUrl).href;
  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) canonical.href = canonicalUrl.href;
  document.title = title;

  const metadata = [
    ['meta[name="description"]', "content", description],
    ['meta[name="robots"]', "content", isLanding ? "index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1" : "noindex,nofollow"],
    ['meta[property="og:title"]', "content", title],
    ['meta[property="og:description"]', "content", description],
    ['meta[property="og:url"]', "content", canonicalUrl.href],
    ['meta[property="og:image"]', "content", imageUrl],
    ['meta[name="twitter:title"]', "content", title],
    ['meta[name="twitter:description"]', "content", description],
    ['meta[name="twitter:image"]', "content", imageUrl]
  ];
  for (const [selector, attribute, value] of metadata) {
    const element = document.querySelector(selector);
    if (element) element.setAttribute(attribute, value);
  }

  let structuredData = document.querySelector("#site-structured-data");
  if (!isLanding) {
    if (structuredData) structuredData.remove();
    return;
  }
  if (!structuredData) {
    structuredData = document.createElement("script");
    structuredData.type = "application/ld+json";
    structuredData.id = "site-structured-data";
    document.head.appendChild(structuredData);
  }
  structuredData.textContent = JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${canonicalUrl.href}#organization`,
        name: "UTME GoodScores",
        url: canonicalUrl.href,
        logo: { "@type": "ImageObject", url: imageUrl },
        sameAs: ["https://www.facebook.com/goodscores"]
      },
      {
        "@type": "WebSite",
        "@id": `${canonicalUrl.href}#website`,
        name: "UTME GoodScores",
        url: canonicalUrl.href,
        inLanguage: "en-NG",
        publisher: { "@id": `${canonicalUrl.href}#organization` }
      }
    ]
  });
}

function renderShell(route) {
  const pageLabels = {
    "/": "Home",
    "/login": "Sign in",
    "/register": "Create account",
    "/agent/login": "Agent sign in",
    "/agent/register": "Agent registration",
    "/verify-email": "Verify email",
    "/resend-verification": "Resend verification",
    "/forgot-password": "Forgot password",
    "/reset-password": "Reset password",
    "/agent": "Agent dashboard",
    "/onboarding": "Choose subjects",
    "/dashboard": "Home",
    "/account": "Account",
    "/practice": "Practise",
    "/saved/slides": "Saved lessons",
    "/saved/audio": "Saved audio",
    "/saved/questions": "Bookmarked questions",
    "/credits/activity": "AI credit activity",
    "/credits/purchase": "Buy AI credits",
    "/mock": "Mock",
    "/mock/prepare": "Prepare mock",
    "/mock/demo": "Mock demo",
    "/mock/exam": "Exam",
    "/mock/results": "Results",
    "/demo": "Free demo",
    "/demo/exam": "Free demo",
    "/demo/results": "Demo results",
    "/payment/return": "Payment"
  };
  const pageLabel = pageLabels[route] || "Home";
  const headerBrandLabel = route === "/" ? "GoodScores Prep" : pageLabel;
  updateSearchMetadata(route, pageLabel);
  const studentShell = ["/dashboard", "/account", "/practice", "/mock", "/mock/prepare", "/mock/demo", "/mock/results", "/saved/slides", "/saved/audio", "/saved/questions", "/credits/activity", "/credits/purchase"].includes(route);
  const currentSection = route === "/dashboard" ? "Home"
    : route === "/account" ? "Account"
      : route === "/practice" ? "Practise" : route.startsWith("/mock") ? "Mock" : "";
  const items = [
    ["Home", "/dashboard", "layout-dashboard"],
    ["Practise", "/practice", "book-open"],
    ["Mock", "/mock", "clipboard-list"],
    ["Account", "/account", "users-round"]
  ];
  app.innerHTML = `
    <div class="app-shell d-flex flex-column min-vh-100 ${studentShell ? "student-shell" : ""}">
      <header class="site-header navbar navbar-expand">
        <div class="container">
          <a class="brand navbar-brand" href="#/" aria-label="UTME GoodScores home">
            <img class="header-app-icon" src="./assets/icons/app.svg" alt="" width="32" height="32">
            <span>${headerBrandLabel}</span>
          </a>
          <nav class="ms-auto d-flex align-items-center gap-2" id="header-auth-navigation" aria-label="Main navigation">
          </nav>
          ${studentShell || route === "/agent" ? `<button class="student-menu-trigger" id="app-notification-trigger" type="button" aria-label="Open notifications" aria-haspopup="dialog" aria-controls="app-notification-dialog" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"></path></svg></button>` : ""}
          ${studentShell ? `<button class="student-menu-trigger" id="student-menu-trigger" type="button" aria-label="Open quick access menu" aria-haspopup="dialog" aria-controls="student-menu" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"></path></svg></button>` : ""}
        </div>
        <div class="offline-notice" id="offline-notice" role="status" aria-live="polite" hidden>Offline mode. Some features require an internet connection.</div>
      </header>
      ${studentShell ? '<dialog class="student-menu" id="student-menu" aria-labelledby="student-menu-title"></dialog>' : ""}
      ${studentShell || route === "/agent" ? '<dialog class="student-menu" id="app-notification-dialog" aria-labelledby="app-notification-title"></dialog>' : ""}
      ${studentShell ? `<nav class="student-nav" aria-label="Student navigation">
        ${items.map(([label, path, glyph]) => `<a href="#${path}" class="student-nav-link ${currentSection === label ? "is-active" : ""}" ${currentSection === label ? 'aria-current="page"' : ""}>${icon(glyph)}<span>${label}</span></a>`).join("")}
      </nav>` : ""}
      <main class="flex-grow-1" id="page-view"></main>
      ${route === "/" ? `<footer class="site-footer">
        <div class="container">
          <div class="footer-content">
            <div>
              <a class="brand brand-footer" href="#/" aria-label="UTME GoodScores home">
                <img class="header-app-icon" src="./assets/icons/app.svg" alt="" width="32" height="32">
                <span>UTME <strong>GoodScores</strong></span>
              </a>
              <p class="footer-intro">UTME GoodScores helps students prepare for UTME with practice and mock exams.</p>
              <p class="footer-disclaimer">Independent exam preparation. Not affiliated with JAMB.</p>
            </div>
            <nav class="footer-links" aria-label="Footer navigation">
              <span>Explore</span>
              <a href="#/">Home</a>
              <a href="#faq">Frequently asked questions</a>
              <a href="#/agent/register">Referral benefits</a>
              <a href="./privacy.html">Privacy policy</a>
            </nav>
            <nav class="footer-links" aria-label="Support contacts">
              <span>Support</span>
              <a href="mailto:support@goodscores.com.ng">${icon("mail")}<span>support@goodscores.com.ng</span></a>
              <a href="https://wa.me/2347041184519" target="_blank" rel="noopener noreferrer">${icon("message-circle")}<span>WhatsApp</span></a>
              <a href="https://www.facebook.com/goodscores" target="_blank" rel="noopener noreferrer">${icon("facebook")}<span>Facebook</span></a>
            </nav>
          </div>
          <div class="footer-bottom">&copy; ${new Date().getFullYear()} UTME GoodScores. All rights reserved.</div>
        </div>
      </footer>` : ""}
    </div>
  `;
  updateHeaderNavigation();
  updateOfflineNotice();
  if (studentShell || route === "/agent") mountAppNotifications(app);
  if (route !== "/mock/exam" && route !== "/demo/exam") mountInstallBanner(app.querySelector(".site-header"), route);
  if (studentShell) mountStudentMenu(app, async () => {
    if (route === "/dashboard") await renderRoute();
  });
  return app.querySelector("#page-view");
}

async function renderRoute() {
  if (disposeCurrentPage) {
    disposeCurrentPage();
    disposeCurrentPage = null;
  }
  const hashRoute = window.location.hash.slice(1).split("?")[0] || "/";
  const isLandingAnchor = hashRoute !== "/" && !hashRoute.startsWith("/");
  const route = isLandingAnchor ? "/" : hashRoute;
  const page = renderShell(route);
  if (isLandingAnchor) {
    requestAnimationFrame(() => document.getElementById(hashRoute)?.scrollIntoView());
  }
  const showLoader = route === "/dashboard" || route === "/mock" || route.startsWith("/mock/");
  let loader;
  if (showLoader) {
    const targetYear = window.GOODSCORES_CONFIG?.examTargetYear;
    const year = Number.isInteger(targetYear) && targetYear >= 2000 && targetYear <= 9999 ? targetYear : 2027;
    loader = document.createElement("div");
    loader.className = "page-loader";
    loader.setAttribute("role", "status");
    loader.setAttribute("aria-label", "Loading page");
    loader.innerHTML = `<img src="./assets/icons/app.svg" alt="" width="96" height="96"><strong>UTME ${year}</strong><span class="visually-hidden">Loading…</span>`;
    app.append(loader);
  }
  try {
    const dispose = await renderPage(route, page);
    if (typeof dispose === "function") {
      if (page.isConnected) disposeCurrentPage = dispose;
      else dispose();
    }
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not load the page.");
  } finally {
    loader?.remove();
  }
}

async function renderPage(route, page) {
  if (!await enforceRouteAccess(route)) {
    return;
  }
  if (route !== "/mock/exam" && route !== "/demo/exam") {
    refreshHeaderAuthentication();
  } else {
    window.GOODSCORES_EXAM_LOCKED = true;
    window.GOODSCORES_EXAM_ROUTE = route;
  }

  if (route === "/register" || route === "/login" || route === "/agent/register" || route === "/agent/login") {
    const mode = route === "/agent/register"
      ? "agent-register"
      : route === "/agent/login" ? "agent-login" : route.slice(1);
    page.innerHTML = renderAuth(mode);
    mountAuth(page, mode, navigate);
    return;
  }

  if (["/verify-email", "/resend-verification", "/forgot-password", "/reset-password"].includes(route)) {
    mountEmailAuth(page, route.slice(1));
    return;
  }

  if (route === "/onboarding") {
    await mountOnboarding(page, navigate);
    return;
  }

  if (route === "/dashboard") {
    await mountDashboard(page, navigate);
    return;
  }

  if (route === "/account") {
    const hashQuery = window.location.hash.split("?")[1] ?? "";
    await mountAccount(page, navigate, new URLSearchParams(hashQuery).get("tab"));
    return;
  }

  if (route === "/practice") {
    return mountPractice(page, navigate);
  }
  if (route.startsWith("/saved/") && studentRoutes.has(route)) {
    return mountSaved(page, route.slice("/saved/".length), navigate);
  }
  if (route === "/credits/activity" || route === "/credits/purchase") {
    await mountCredits(page, route === "/credits/purchase", navigate);
    return;
  }

  if (route === "/mock") {
    await mountMock(page, navigate);
    return;
  }
  if (route === "/agent") {
    await mountAgentDashboard(page, navigate);
    return;
  }

  if (route === "/payment/return") {
    await mountPaymentReturn(page, navigate);
    return;
  }

  if (route === "/mock/prepare") {
    await mountMockPreparation(page, navigate);
    return;
  }

  if (route === "/mock/demo") {
    await mountDemoPreparation(page, navigate);
    return;
  }

  if (route === "/demo") {
    await mountGuestDemo(page, navigate);
    return;
  }

  if (route === "/demo/exam") {
    await mountExamRunner(page, { guest: true });
    return;
  }

  if (route === "/demo/results") {
    const hashQuery = window.location.hash.split("?")[1] ?? "";
    const resultId = new URLSearchParams(hashQuery).get("id");
    return mountExamResult(page, resultId, { guest: true });
  }

  if (route === "/mock/exam") {
    await mountExamRunner(page);
    return;
  }

  if (route === "/mock/results") {
    const hashQuery = window.location.hash.split("?")[1] ?? "";
    const resultId = new URLSearchParams(hashQuery).get("id");
    await mountExamResult(page, resultId);
    return;
  }

  if (route !== "/") {
    navigate("/");
    return;
  }

  page.innerHTML = renderLanding(getAuthNavigation());
  updateHeaderNavigation();
}

window.addEventListener("goodscores:auth-navigation-change", updateHeaderNavigation);
window.addEventListener("online", updateOfflineNotice);
window.addEventListener("offline", updateOfflineNotice);
let questionReportWarningShown = false;
function syncPendingQuestionReports() {
  const userId = getStoredUserId();
  if (!navigator.onLine || !userId) return;
  syncQuestionReports(userId).then(() => {
    questionReportWarningShown = false;
  }).catch((error) => {
    console.error("Could not sync saved question reports.", error);
    if (!questionReportWarningShown) {
      questionReportWarningShown = true;
      showToast("A saved question report could not be sent. It will be retried while the app is online.", "warning");
    }
  });
}
window.addEventListener("goodscores:auth-navigation-change", () => {
  if (getAuthNavigation().role === "student") syncPendingQuestionReports();
});
window.addEventListener("online", syncPendingQuestionReports);
window.setInterval(syncPendingQuestionReports, 60000);
syncPendingQuestionReports();
window.addEventListener("online", async () => {
  const auth = getAuthNavigation();
  if (auth.role !== "student" || !auth.userId || window.GOODSCORES_EXAM_LOCKED) return;
  try {
    await apiGet("/api/auth/me", { refresh: true });
    await getMockProgress(auth.userId, { refresh: true });
    if (window.location.hash.split("?")[0] === "#/dashboard") await renderRoute();
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not sync your progress after reconnecting.");
  }
});
async function initializeApp() {
  if (getStoredAuthRole() === "student"
    && window.location.hash.split("?")[0] !== "#/mock/exam") {
    try {
      const activeExam = await getActiveExam();
      if (activeExam && (isInstalledPwa() || activeExam.mode === "practice")) {
        navigate("/mock/exam");
        return;
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not check the active exam.");
    }
    if (isInstalledPwa() && (!window.location.hash || window.location.hash === "#/")) {
      navigate("/dashboard");
      return;
    }
  }
  await renderRoute();
}

window.addEventListener("hashchange", () => {
  recordNavigation();
  const hashRoute = window.location.hash.slice(1).split("?")[0];
  if (hashRoute && !hashRoute.startsWith("/") && document.getElementById(hashRoute)) {
    return;
  }
  const route = window.location.hash.slice(1).split("?")[0] || "/";
  const examRoute = window.GOODSCORES_EXAM_ROUTE || "/mock/exam";
  if (window.GOODSCORES_EXAM_LOCKED && route !== examRoute) {
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}#${examRoute}`
    );
    return;
  }
  initializeApp();
});
initializeApp();

if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
  let updatePending = false;
  let formTouched = false;
  let checkingUpdateSafety = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  for (const eventName of ["input", "change", "submit"]) {
    document.addEventListener(eventName, (event) => {
      if (event.target instanceof Element && event.target.closest("form")) formTouched = true;
    }, true);
  }
  async function applyPendingUpdate() {
    if (!updatePending || checkingUpdateSafety || document.hidden || formTouched || window.GOODSCORES_EXAM_LOCKED) return;
    checkingUpdateSafety = true;
    try {
      const activeExam = await getActiveExam();
      if (!activeExam && updatePending && !document.hidden && !formTouched && !window.GOODSCORES_EXAM_LOCKED) {
        window.location.reload();
      }
    } catch (error) {
      console.error("Could not check exam state before updating the app.", error);
    } finally {
      checkingUpdateSafety = false;
    }
  }
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return;
    updatePending = true;
    void applyPendingUpdate();
  });
  window.addEventListener("hashchange", () => {
    if (!window.GOODSCORES_EXAM_LOCKED) {
      formTouched = false;
      void applyPendingUpdate();
    }
  });
  document.addEventListener("visibilitychange", () => { void applyPendingUpdate(); });
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(new URL("../../sw.js", import.meta.url), { updateViaCache: "none" }).then((registration) => {
      const check = () => registration.update().catch((error) => console.error("App update check failed:", error));
      void check();
      window.setInterval(() => { if (!document.hidden) void check(); }, 5 * 60 * 1000);
    }).catch((error) => {
      console.error("Service worker registration failed:", error);
    });
  });
}

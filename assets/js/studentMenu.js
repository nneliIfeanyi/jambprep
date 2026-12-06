import { apiGet } from "./api.js";
import { setButtonLoading } from "./buttonLoading.js";
import { icon, showToast } from "./dom.js";
import { getMockProgress } from "./questionCache.js";
import { getSavedItems } from "./savedItems.js";

const THEME_KEY = "goodscores-prep:theme";

export function applySavedTheme() {
  document.documentElement.dataset.bsTheme = "dark";
  try {
    if (localStorage.getItem(THEME_KEY) === "light") {
      document.documentElement.dataset.bsTheme = "light";
    }
  } catch (error) {
    console.error("Could not read the theme preference.", error);
  }
}

export function mountStudentMenu(shell, refreshPage) {
  const trigger = shell.querySelector("#student-menu-trigger");
  const dialog = shell.querySelector("#student-menu");
  if (!trigger || !dialog) return;
  dialog.innerHTML = `
    <div class="student-menu-heading">
      <div><p class="eyebrow mb-1">Your space</p><h2 class="h4 mb-0" id="student-menu-title">Quick access</h2></div>
      <button class="btn btn-outline-secondary" type="button" id="student-menu-close" aria-label="Close menu">${icon("x")}</button>
    </div>
    <div class="student-menu-list">
      <button class="student-menu-item" id="menu-refresh" type="button">${icon("refresh-cw")}<span>Refresh progress</span></button>
      <section class="student-menu-card">
        <span class="student-menu-badge" id="menu-credits" aria-label="AI credit balance">…</span>
        <h3 class="h6 fw-bold">AI credits</h3>
        <div class="d-flex flex-wrap gap-2"><a class="btn btn-outline-success btn-sm" href="#/credits/activity">View activity</a><a class="btn btn-outline-success btn-sm" href="#/credits/purchase">Buy credits</a></div>
      </section>
      <a class="student-menu-item" href="#/saved/slides">${icon("book-open")}<span>Saved lessons</span><span class="student-menu-badge" data-count="slides">…</span></a>
      <a class="student-menu-item" href="#/saved/audio">${icon("circle-play")}<span>Saved audio</span><span class="student-menu-badge" data-count="audio">…</span></a>
      <a class="student-menu-item" href="#/saved/questions">${icon("save")}<span>Bookmarked questions</span><span class="student-menu-badge" data-count="questions">…</span></a>
      <div class="student-menu-item"><span>Use light theme</span><div class="form-check form-switch mb-0"><input class="form-check-input" id="menu-theme" type="checkbox" role="switch" aria-label="Use light theme"></div></div>
    </div>
    <p class="small text-secondary mt-3">Saved selections and bookmarks stay on this device.</p>`;
  const theme = dialog.querySelector("#menu-theme");
  theme.checked = document.documentElement.dataset.bsTheme === "light";
  theme.addEventListener("change", () => {
    const value = theme.checked ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, value);
      document.documentElement.dataset.bsTheme = value;
    } catch (error) {
      theme.checked = !theme.checked;
      showToast(error instanceof Error ? error.message : "Could not save your theme preference.");
    }
  });
  let closing = false;
  function closeMenu() {
    if (!dialog.open || closing) return;
    closing = true;
    dialog.classList.remove("is-open");
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220;
    window.setTimeout(() => {
      if (dialog.open) dialog.close();
      closing = false;
      if (trigger.isConnected) trigger.focus();
    }, delay);
  }
  function updateCounts() {
    try {
      dialog.querySelectorAll("[data-count]").forEach((badge) => {
        badge.textContent = String(getSavedItems(badge.dataset.count).length);
      });
    } catch (error) {
      dialog.querySelectorAll("[data-count]").forEach((badge) => { badge.textContent = "!"; });
      showToast(error instanceof Error ? error.message : "Could not read saved items.");
    }
  }
  async function loadCredits() {
    const badge = dialog.querySelector("#menu-credits");
    if (!navigator.onLine) {
      badge.textContent = "Offline";
      return;
    }
    badge.textContent = "…";
    try {
      const data = await apiGet("/api/tutor/credits");
      if (!Number.isSafeInteger(data.balance) || data.balance < 0) throw new Error("Invalid AI credit balance.");
      badge.textContent = String(data.balance);
    } catch (error) {
      badge.textContent = "!";
      showToast(error instanceof Error ? error.message : "Could not load AI credits.");
    }
  }
  let menuLoads = 0;
  trigger.addEventListener("click", async () => {
    updateCounts();
    dialog.showModal();
    requestAnimationFrame(() => dialog.classList.add("is-open"));
    if (++menuLoads === 1) setButtonLoading(trigger, true);
    try {
      await loadCredits();
    } finally {
      if (--menuLoads === 0) setButtonLoading(trigger, false);
    }
  });
  dialog.querySelector("#student-menu-close").addEventListener("click", closeMenu);
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
    }
  });
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); closeMenu(); });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeMenu();
    else if (event.target.closest("a")) closeMenu();
  });
  dialog.querySelector("#menu-refresh").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    setButtonLoading(button, true);
    try {
      const profile = await apiGet("/api/auth/me", { refresh: true });
      if (!profile.user?.id) throw new Error("Could not refresh your account.");
      await getMockProgress(profile.user.id, { refresh: true });
      await loadCredits();
      closeMenu();
      await refreshPage();
      showToast("Progress refreshed.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not refresh progress.");
    } finally {
      button.disabled = false;
      setButtonLoading(button, false);
    }
  });
}

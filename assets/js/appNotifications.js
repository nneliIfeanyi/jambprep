import { apiGet, apiRequest } from "./api.js";
import { escapeHtml, icon, showToast } from "./dom.js";

function dateTime(value) {
  const raw = String(value).replace(" ", "T");
  const timestamp = /(?:Z|[+-][0-9]{2}:[0-9]{2})$/i.test(raw) ? raw : `${raw}Z`;
  return new Date(timestamp).toLocaleString("en-NG", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos"
  });
}

function decodeKey(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), (character) => character.charCodeAt(0));
}

export function mountAppNotifications(shell) {
  const trigger = shell.querySelector("#app-notification-trigger");
  const dialog = shell.querySelector("#app-notification-dialog");
  if (!trigger || !dialog) return;
  dialog.innerHTML = `
    <div class="student-menu-heading">
      <div><p class="eyebrow mb-1">Your updates</p><h2 class="h4 mb-0" id="app-notification-title">Notifications</h2></div>
      <button class="btn btn-outline-secondary" type="button" data-close aria-label="Close notifications">${icon("x")}</button>
    </div>
    <div class="notification-settings">
      <div class="d-flex align-items-start gap-3">
        <span class="study-item-icon">${icon("bell")}</span>
        <div><h3 class="h6 fw-bold mb-1">Stay up to date</h3>
          <p class="small notification-muted mb-3">Enable notifications to receive realtime updates.</p>
      <button class="btn btn-outline-success btn-sm" type="button" data-notification-toggle disabled>Checking notifications…</button>
        </div>
      </div>
    </div>
    <div class="notification-list-heading"><h3 class="h6 fw-bold mb-0">Recent updates</h3></div>
    <div data-list aria-live="polite"></div>
    <div class="notification-pagination">
      <button class="btn btn-outline-secondary btn-sm" type="button" data-prev>Previous</button>
      <button class="btn btn-outline-secondary btn-sm" type="button" data-next>Next</button>
    </div>`;
  const list = dialog.querySelector("[data-list]");
  const previous = dialog.querySelector("[data-prev]");
  const next = dialog.querySelector("[data-next]");
  const toggle = dialog.querySelector("[data-notification-toggle]");
  let page = 1;
  let subscribed = null;
  let busy = false;

  function updateToggle() {
    toggle.textContent = subscribed === null ? "Retry notification status"
      : subscribed ? "Disable notifications" : "Enable notifications";
  }

  async function refreshSubscriptionState() {
    if (busy) return;
    busy = true;
    toggle.disabled = true;
    toggle.textContent = "Checking notifications…";
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        subscribed = false;
      } else {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
          subscribed = false;
        } else {
          const result = await apiRequest("/api/app-notifications/subscription-status", {
            method: "POST", body: { endpoint: subscription.endpoint }
          });
          if (typeof result.subscribed !== "boolean") throw new Error("Invalid notification subscription status.");
          subscribed = result.subscribed;
        }
      }
    } catch (error) {
      subscribed = null;
      showToast(error instanceof Error ? error.message : "Could not check notification status.");
    } finally {
      busy = false;
      toggle.disabled = false;
      updateToggle();
    }
  }

  async function load() {
    list.textContent = "Loading notifications…";
    previous.disabled = true;
    next.disabled = true;
    try {
      const { notifications, hasMore } = await apiGet(`/api/app-notifications?page=${page}`);
      list.innerHTML = notifications.length ? notifications.map((item) => `
        <article class="notification-card${item.readAt ? "" : " is-unread"}">
          <div class="notification-card-heading"><strong>${escapeHtml(item.title)}</strong>${item.readAt ? "" : '<span class="notification-new">New</span>'}</div>
          <div class="small notification-muted mt-1">${escapeHtml(dateTime(item.sentAt))}</div>
          <p class="notification-message">${escapeHtml(item.message)}</p>
          ${item.readAt ? "" : `<button class="btn btn-outline-success btn-sm" type="button" data-read="${Number(item.id)}">Mark as read</button>`}
        </article>`).join("") : `<div class="study-empty">${icon("bell")}<p class="mb-1 fw-semibold">No notifications yet</p><p class="notification-muted mb-0">Your updates will appear here.</p></div>`;
      previous.disabled = page === 1;
      next.disabled = !hasMore;
    } catch (error) {
      list.textContent = error instanceof Error ? error.message : "Could not load notifications.";
    }
  }
  trigger.addEventListener("click", () => {
    dialog.showModal();
    dialog.classList.add("is-open");
    load();
    refreshSubscriptionState();
  });
  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
  previous.addEventListener("click", () => { page--; load(); });
  next.addEventListener("click", () => { page++; load(); });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
    const button = event.target.closest("[data-read]");
    if (!button) return;
    button.disabled = true;
    apiRequest(`/api/app-notifications/${Number(button.dataset.read)}/read`, { method: "POST", body: {} })
      .then(load).catch((error) => { button.disabled = false; showToast(error.message); });
  });
  toggle.addEventListener("click", async () => {
    if (busy) return;
    if (subscribed === null) {
      await refreshSubscriptionState();
      return;
    }
    busy = true;
    toggle.disabled = true;
    let needsRefresh = false;
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        throw new Error("Push notifications are not supported here. On iPhone, install the app to your home screen first.");
      }
      if (subscribed) {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (!subscription) throw new Error("The browser subscription no longer exists. Check notification status again.");
        await apiRequest("/api/app-notifications/unsubscribe", { method: "POST", body: { endpoint: subscription.endpoint } });
        if (!await subscription.unsubscribe()) throw new Error("The browser could not remove this subscription.");
        subscribed = false;
        showToast("Notifications disabled on this device.", "success");
        return;
      }
      if (await Notification.requestPermission() !== "granted") throw new Error("Notification permission was not granted.");
      const { publicKey } = await apiGet("/api/app-notifications/public-key");
      const registration = await navigator.serviceWorker.ready;
      const applicationServerKey = decodeKey(publicKey);
      let subscription = await registration.pushManager.getSubscription();
      const existingKey = subscription?.options?.applicationServerKey;
      const oldKey = existingKey ? new Uint8Array(existingKey) : null;
      if (oldKey && (oldKey.length !== applicationServerKey.length || !oldKey.every((byte, index) => byte === applicationServerKey[index]))) {
        await apiRequest("/api/app-notifications/unsubscribe", { method: "POST", body: { endpoint: subscription.endpoint } });
        if (!await subscription.unsubscribe()) throw new Error("The browser could not replace its old subscription.");
        subscription = null;
      }
      if (!subscription) subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      await apiRequest("/api/app-notifications/subscribe", {
        method: "POST",
        body: { ...subscription.toJSON(), contentEncoding: PushManager.supportedContentEncodings?.includes("aesgcm") && !PushManager.supportedContentEncodings.includes("aes128gcm") ? "aesgcm" : "aes128gcm", label: navigator.userAgent.slice(0, 160) }
      });
      subscribed = true;
      showToast("Notifications enabled on this device.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not update notifications.");
      subscribed = null;
      needsRefresh = true;
    } finally {
      busy = false;
      toggle.disabled = false;
      updateToggle();
    }
    if (needsRefresh) await refreshSubscriptionState();
  });
}

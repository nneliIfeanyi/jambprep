import { apiGet, apiRequest } from "./api.js";
import { escapeHtml, showToast } from "./dom.js";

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
      <h2 class="h4 mb-0" id="app-notification-title">Notifications</h2>
      <button class="btn btn-outline-secondary" type="button" data-close aria-label="Close notifications">×</button>
    </div>
    <p class="small text-secondary mt-3">Enable notifications on each device to receive updates when the app is closed.</p>
    <div class="d-flex gap-2 flex-wrap mb-3">
      <button class="btn btn-outline-success btn-sm" type="button" data-enable>Enable notifications</button>
      <button class="btn btn-outline-secondary btn-sm" type="button" data-disable>Disable on this device</button>
    </div>
    <div data-list aria-live="polite"></div>
    <div class="d-flex gap-2 mt-3">
      <button class="btn btn-outline-secondary btn-sm" type="button" data-prev>Previous</button>
      <button class="btn btn-outline-secondary btn-sm" type="button" data-next>Next</button>
    </div>`;
  const list = dialog.querySelector("[data-list]");
  const previous = dialog.querySelector("[data-prev]");
  const next = dialog.querySelector("[data-next]");
  let page = 1;

  async function load() {
    list.textContent = "Loading notifications…";
    previous.disabled = true;
    next.disabled = true;
    try {
      const { notifications, hasMore } = await apiGet(`/api/app-notifications?page=${page}`);
      list.innerHTML = notifications.length ? notifications.map((item) => `
        <article class="border rounded-3 p-3 mb-2">
          <strong>${escapeHtml(item.title)}</strong>
          <div class="small text-secondary">${escapeHtml(dateTime(item.sentAt))}</div>
          <p class="mb-1">${escapeHtml(item.message)}</p>
          ${item.readAt ? "" : `<button class="btn btn-link btn-sm p-0" type="button" data-read="${Number(item.id)}">Mark as read</button>`}
        </article>`).join("") : '<p class="text-secondary">No notifications yet.</p>';
      previous.disabled = page === 1;
      next.disabled = !hasMore;
    } catch (error) {
      list.textContent = error instanceof Error ? error.message : "Could not load notifications.";
    }
  }
  trigger.addEventListener("click", () => { dialog.showModal(); dialog.classList.add("is-open"); load(); });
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
  dialog.querySelector("[data-enable]").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        throw new Error("Push notifications are not supported here. On iPhone, install the app to your home screen first.");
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
      showToast("Notifications enabled on this device.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not enable notifications.");
    } finally {
      button.disabled = false;
    }
  });
  dialog.querySelector("[data-disable]").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw new Error("Push notifications are not supported here.");
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await apiRequest("/api/app-notifications/unsubscribe", { method: "POST", body: { endpoint: subscription.endpoint } });
        if (!await subscription.unsubscribe()) throw new Error("The browser could not remove this subscription.");
      }
      showToast("Notifications disabled on this device.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not disable notifications.");
    } finally {
      button.disabled = false;
    }
  });
}

import { ApiError, apiGet, apiRequest } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, icon, showToast } from "../dom.js";
import { isValidNewPassword } from "./auth.js";
import { startPaystackCheckout } from "./payment.js";
import { mountProfileDetails, renderProfileDetails } from "./profileDetails.js";
import { getOfflineProfile, saveOfflineProfile } from "../questionCache.js";

const SUPPORT_EMAIL = "support@goodscores.com.ng";
const WHATSAPP_URL = "https://wa.me/2347041184519";

function describeDevice(label) {
  const value = label.trim();
  if (!value) return "Device details unavailable";
  if (!/^(Mozilla|Opera)\//i.test(value)) return value;
  const browser = /SamsungBrowser\//i.test(value) ? "Samsung Internet"
    : /(?:Edg|EdgA|EdgiOS)\//i.test(value) ? "Microsoft Edge"
      : /(?:OPR|OPiOS|Opera)\//i.test(value) ? "Opera"
        : /(?:Firefox|FxiOS)\//i.test(value) ? "Firefox"
          : /(?:Chrome|CriOS)\//i.test(value) ? "Chrome"
            : /Version\/.*Safari\//i.test(value) ? "Safari" : "Browser";
  let device = /iPhone/i.test(value) ? "iPhone"
    : /iPad/i.test(value) ? "iPad"
      : /Android/i.test(value) ? "Android device"
        : /Windows/i.test(value) ? "Windows computer"
          : /Macintosh/i.test(value) ? "Mac computer"
            : /Linux/i.test(value) ? "Linux computer" : "device";
  if (device === "Android device") {
    const model = value.match(/Android\s*[\d.]*\s*;\s*([^;)]+)/i)?.[1].replace(/\s+Build\/.*/i, "").trim();
    if (model && !/^(?:K|wv|Mobile|[a-z]{2}[-_][a-z]{2})$/i.test(model)) device += ` (${model})`;
  }
  return `${browser} on ${device}`;
}

function renderOfflineAccount(root, profile) {
  const content = root.querySelector("#account-content");
  const loading = root.querySelector("#account-loading");
  const user = profile?.user;
  if (!user || !user.name || !user.email) {
    loading.hidden = true;
    content.hidden = false;
    content.innerHTML = `<div class="alert alert-info" role="status">
      <h1 class="h4">Account details unavailable offline</h1>
      <p class="mb-0">Connect to the internet once to save your account details on this device. Your saved mocks and study content remain available from their navigation pages.</p>
    </div>`;
    return;
  }
  const expiry = user.accessExpiresAt
    ? new Date(`${user.accessExpiresAt.replace(" ", "T")}Z`) : null;
  const active = expiry && !Number.isNaN(expiry.getTime()) && expiry > new Date();
  const savedAt = Number.isSafeInteger(profile.updatedAt)
    ? new Date(profile.updatedAt).toLocaleString() : "previously";
  loading.hidden = true;
  content.hidden = false;
  content.innerHTML = `
    <div class="alert alert-info" role="status">
      <strong>You are offline.</strong> Showing account details last saved ${escapeHtml(savedAt)}.
      Changes, payments, device management and support submissions need an internet connection.
    </div>
    <h1 class="h2 fw-bold">Account</h1>
    <section class="card border-0 shadow-sm mb-3"><div class="card-body p-4">
      <h2 class="h5 fw-bold">Profile</h2>
      <dl class="row mb-0">
        <dt class="col-sm-4">Name</dt><dd class="col-sm-8">${escapeHtml(user.name)}</dd>
        <dt class="col-sm-4">Email</dt><dd class="col-sm-8 text-break">${escapeHtml(user.email)}</dd>
        <dt class="col-sm-4">WhatsApp</dt><dd class="col-sm-8">${escapeHtml(user.whatsappPhone || "Not added")}</dd>
        <dt class="col-sm-4">Email status</dt><dd class="col-sm-8">${user.emailVerified ? "Verified" : "Not verified"}</dd>
      </dl>
    </div></section>
    <section class="card border-0 shadow-sm mb-3"><div class="card-body p-4">
      <h2 class="h5 fw-bold">Selected subjects</h2>
      <div class="d-flex flex-wrap gap-2">${profile.subjects.map(subject =>
        `<span class="badge rounded-pill text-bg-light border">${escapeHtml(subject.name)}</span>`).join("")}</div>
    </div></section>
    <section class="card border-0 shadow-sm mb-3"><div class="card-body p-4">
      <h2 class="h5 fw-bold">Subscription</h2>
      <p class="mb-0">${active
        ? `Active until ${escapeHtml(expiry.toLocaleDateString())}`
        : "No active full-mock subscription in the last saved account details."}</p>
    </div></section>
    <section class="card border-0 shadow-sm"><div class="card-body p-4">
      <h2 class="h5 fw-bold">Support</h2>
      <p>Support links open when an internet connection is available.</p>
      <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>
    </div></section>`;
}

export async function mountAccount(root, navigate, initialTab = null) {
  root.innerHTML = `
    <section class="container pt-0 pb-4 pb-lg-5">
      <div id="account-loading" role="status">Loading your account…</div>
      <div id="account-content" hidden></div>
    </section>
  `;
  const loading = root.querySelector("#account-loading");
  const content = root.querySelector("#account-content");
  const reportError = (error) => {
    if (error instanceof ApiError && error.status === 401) {
      navigate("/login");
      return;
    }
    showToast(error instanceof Error ? error.message : "The request could not be completed.");
  };

  try {
    let profile;
    if (!navigator.onLine) {
      profile = await getOfflineProfile();
      renderOfflineAccount(root, profile);
      return;
    }
    try {
      profile = await apiGet("/api/auth/me");
      await saveOfflineProfile(profile);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 0)) throw error;
      profile = await getOfflineProfile();
      if (!profile) throw error;
      renderOfflineAccount(root, profile);
      return;
    }
    if (!profile.user || !Array.isArray(profile.subjects)) {
      throw new Error("Could not load your account details.");
    }
    if (!profile.onboardingComplete) {
      navigate("/onboarding");
      return;
    }
    const expiry = profile.user.accessExpiresAt
      ? new Date(`${profile.user.accessExpiresAt.replace(" ", "T")}Z`) : null;
    const active = expiry && !Number.isNaN(expiry.getTime()) && expiry > new Date();
    const basePrice = Number(profile.user.activationBasePriceNaira);
    const purchasePrice = Number(profile.user.activationPriceNaira);
    let quotedPrice = purchasePrice;
    let appliedCode = "";
    const purchaseLabel = active ? "Renew 1-year access" : "Buy 1-year access";
    const priceNote = profile.user.hasReferralPromo
      ? "Your account referral unlocks the promo price."
      : `Apply a valid referral code before your first subscription payment for ₦${Number(profile.user.activationReferralPriceNaira).toLocaleString()}.`;

    content.innerHTML = `
      <h1 class="visually-hidden">Account</h1>
      <div class="account-tabs mb-3" role="tablist" aria-label="Account sections">
        <button class="account-tab" type="button" role="tab" id="account-tab-profile" aria-controls="account-panel-profile" aria-selected="true">Profile</button>
        <button class="account-tab" type="button" role="tab" id="account-tab-subscription" aria-controls="account-panel-subscription" aria-selected="false" tabindex="-1">Subscription</button>
        <button class="account-tab" type="button" role="tab" id="account-tab-support" aria-controls="account-panel-support" aria-selected="false" tabindex="-1">Support</button>
      </div>
      <div id="account-panel-profile" role="tabpanel" aria-labelledby="account-tab-profile" tabindex="0">
          ${renderProfileDetails(profile.user)}
          <section class="card border-0 shadow-sm mb-3"><div class="card-body p-4">
            <h2 class="h6 fw-bold">Selected subjects</h2>
            <div class="d-flex flex-wrap gap-2">${profile.subjects.map((subject) =>
              `<span class="badge rounded-pill text-bg-light border">${escapeHtml(subject.name)}</span>`).join("")}</div>
          </div></section>
          <section class="card border-0 shadow-sm mb-3" aria-labelledby="security-title">
            <div class="card-body p-4">
              <h2 class="h5 fw-bold" id="security-title">Change password</h2>
              <p class="small text-secondary">You will remain signed in here; other sessions will need to sign in again when online.</p>
              <form id="password-form">
                <div class="mb-3"><label class="form-label" for="current-password">Current password</label>
                  <input class="form-control" id="current-password" name="currentPassword" type="password" maxlength="1024" autocomplete="current-password" required></div>
                <div class="mb-3"><label class="form-label" for="new-password">New password</label>
                  <input class="form-control" id="new-password" name="newPassword" type="password" minlength="6" maxlength="1024" autocomplete="new-password" aria-describedby="account-password-help" required>
                  <div class="form-text" id="account-password-help">At least 6 characters, including a number and a special character.</div></div>
                <div class="mb-3"><label class="form-label" for="confirm-password">Confirm new password</label>
                  <input class="form-control" id="confirm-password" type="password" minlength="6" maxlength="1024" autocomplete="new-password" required></div>
                <button class="btn btn-outline-success" type="submit">Update password</button>
              </form>
            </div>
          </section>
      </div>
      <div id="account-panel-subscription" role="tabpanel" aria-labelledby="account-tab-subscription" tabindex="0" hidden>
          <section class="card border-0 shadow-sm mb-3" aria-labelledby="subscription-title">
            <div class="card-body p-4">
              <h2 class="h5 fw-bold" id="subscription-title">Subscription</h2>
              ${active
                ? `<p class="text-success fw-semibold">${icon("badge-check")} Active until ${escapeHtml(expiry.toLocaleDateString())}</p>`
                : `<p class="text-secondary">${icon("circle-alert")} No active full-mock subscription.</p>`}
              <p class="text-secondary">One year of full-mock access covers up to two registered browser devices. Renewing early adds one year to your current expiry.</p>
              <p class="small text-secondary">${priceNote}</p>
              ${!profile.user.hasReferralPromo ? `<form id="referral-form" class="mb-3">
                <label class="form-label" for="checkout-referral">Referral code <span class="text-secondary">(optional)</span></label>
                <p class="form-text">The agent can see your name, email, registration date and subscription payment status and date.</p>
                <div class="input-group">
                  <input class="form-control" id="checkout-referral" name="referralCode" maxlength="24" pattern="[A-Za-z0-9-]{4,24}" autocomplete="off">
                  <button class="btn btn-outline-success" type="submit">Apply code</button>
                </div>
                <p id="referral-status" class="small text-secondary mt-2 mb-0" role="status"></p>
              </form>` : ""}
              <p id="payment-verification-note" class="small text-secondary" ${profile.user.emailVerified ? "hidden" : ""}>Verify your email in the Profile tab before paying so Paystack can send your receipt.</p>
              <button class="btn btn-primary" id="purchase-access" type="button" ${profile.user.emailVerified ? "" : "disabled"}>${icon("credit-card")} ${purchaseLabel} · ₦${purchasePrice.toLocaleString()}</button>
            </div>
          </section>
          <section class="card border-0 shadow-sm mb-3" aria-labelledby="devices-title">
            <div class="card-body p-4">
              <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                <h2 class="h5 fw-bold mb-0" id="devices-title">Registered devices</h2>
                <button class="btn btn-outline-secondary btn-sm" id="refresh-devices" type="button">${icon("refresh-cw")} Refresh</button>
              </div>
              <p class="small text-secondary">Your first two browsers used for paid mocks are registered. Different browsers or profiles on the same device may count separately. Device details are based on browser information and may not show the exact model. Contact support to replace one.</p>
              <div id="account-devices" role="status">Loading devices…</div>
            </div>
          </section>
      </div>
      <div id="account-panel-support" role="tabpanel" aria-labelledby="account-tab-support" tabindex="0" hidden>
          <section class="card border-0 shadow-sm mb-3" aria-labelledby="support-title">
            <div class="card-body p-4">
              <h2 class="h5 fw-bold" id="support-title">UTME GoodScores support</h2>
              <p class="text-secondary">Need help with your account, subscription or a device? Contact our team.</p>
              <p><strong>Email</strong><br><a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></p>
              <a class="btn btn-success" href="${WHATSAPP_URL}" target="_blank" rel="noopener noreferrer">Chat on WhatsApp</a>
            </div>
          </section>
          <section class="card border-0 shadow-sm mb-3" aria-labelledby="feedback-title">
            <div class="card-body p-4">
              <h2 class="h5 fw-bold" id="feedback-title">Share app feedback</h2>
              <p class="text-secondary">Tell us what works well or what would improve your experience.</p>
              <form id="feedback-form">
                <label class="form-label" for="feedback-message">Your feedback</label>
                <textarea class="form-control" id="feedback-message" name="message" rows="5" minlength="10" maxlength="2000" required></textarea>
                <p class="form-text">Your message, name and account email will be sent to UTME GoodScores support by email. Please avoid sharing passwords or other sensitive information.</p>
                <button class="btn btn-outline-success" type="submit">Send feedback</button>
              </form>
            </div>
          </section>
          <section class="card border-0 shadow-sm mb-3" aria-labelledby="about-title">
            <div class="card-body p-4">
              <h2 class="h5 fw-bold" id="about-title">About UTME GoodScores</h2>
              <p class="text-secondary">UTME GoodScores helps students prepare for UTME with practice and mock exams.</p>
              <p class="small text-secondary mb-0">Independent exam preparation. Not affiliated with JAMB.</p>
            </div>
          </section>
      </div>
      <button class="btn btn-outline-secondary w-100 mt-3" id="logout" type="button">${icon("log-out")} Sign out</button>
    `;
    loading.hidden = true;
    content.hidden = false;

    const tabs = Array.from(content.querySelectorAll('[role="tab"]'));
    function selectTab(selected) {
      for (const tab of tabs) {
        const activeTab = tab === selected;
        tab.setAttribute("aria-selected", String(activeTab));
        tab.tabIndex = activeTab ? 0 : -1;
        content.querySelector(`#${tab.getAttribute("aria-controls")}`).hidden = !activeTab;
      }
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => selectTab(tab));
      tab.addEventListener("keydown", (event) => {
        let next;
        if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft") next = (index + tabs.length - 1) % tabs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = tabs.length - 1;
        else return;
        event.preventDefault();
        selectTab(tabs[next]);
        tabs[next].focus();
      });
    });
    if (initialTab === "subscription") {
      const tab = content.querySelector("#account-tab-subscription");
      selectTab(tab);
      tab.focus({ preventScroll: true });
    }

    const devicesElement = content.querySelector("#account-devices");
    const refreshDevices = content.querySelector("#refresh-devices");
    async function loadDevices(refresh = false) {
      refreshDevices.disabled = true;
      setButtonLoading(refreshDevices, true);
      try {
        const data = await apiGet("/api/account/devices", { refresh });
        if (!Array.isArray(data.devices) || data.devices.some((device) =>
          !Number.isSafeInteger(device.id) || typeof device.label !== "string"
          || typeof device.registeredAt !== "string" || typeof device.current !== "boolean")) {
          throw new Error("The server returned an invalid device list.");
        }
        devicesElement.innerHTML = data.devices.length
          ? `<p class="small fw-semibold">${data.devices.length} of 2 slots used</p><ul class="list-group list-group-flush">${data.devices.map((device, index) => `
            <li class="list-group-item px-0">
              <strong>Device ${index + 1}${device.current ? " · This browser" : ""}</strong>
              <span class="small text-secondary d-block text-break">${escapeHtml(describeDevice(device.label))}</span>
              <span class="small text-secondary">Registered ${escapeHtml(new Date(`${device.registeredAt.replace(" ", "T")}Z`).toLocaleDateString())}</span>
            </li>`).join("")}</ul>`
          : '<p class="text-secondary mb-0">No paid devices registered yet.</p>';
      } catch (error) {
        devicesElement.textContent = "Could not load devices. Use Refresh to try again.";
        reportError(error);
      } finally {
        refreshDevices.disabled = false;
        setButtonLoading(refreshDevices, false);
      }
    }
    refreshDevices.addEventListener("click", () => loadDevices(true));

    mountProfileDetails(content, reportError);
    const purchaseButton = content.querySelector("#purchase-access");
    const referralForm = content.querySelector("#referral-form");
    let emailVerified = profile.user.emailVerified === true;
    let purchaseBusy = false;
    let referralBusy = false;
    function updatePurchase() {
      const needsApply = referralForm && referralForm.elements.referralCode.value.trim().toUpperCase() !== appliedCode;
      purchaseButton.disabled = !emailVerified || Boolean(needsApply) || purchaseBusy || referralBusy;
      purchaseButton.innerHTML = `${icon("credit-card")} ${purchaseLabel} · ₦${quotedPrice.toLocaleString()}`;
    }
    content.addEventListener("goodscores:email-verified", () => {
      emailVerified = true;
      content.querySelector("#payment-verification-note").hidden = true;
      updatePurchase();
    });
    if (referralForm) {
      const field = referralForm.elements.referralCode;
      const status = content.querySelector("#referral-status");
      field.addEventListener("input", () => {
        appliedCode = "";
        quotedPrice = purchasePrice;
        status.textContent = field.value.trim() ? "Apply the code to see your price." : "";
        updatePurchase();
      });
      referralForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!referralForm.reportValidity()) return;
        const code = field.value.trim().toUpperCase();
        const button = referralForm.querySelector('button[type="submit"]');
        button.disabled = true;
        setButtonLoading(button, true);
        referralBusy = true;
        updatePurchase();
        try {
          const quote = await apiRequest("/api/payments/activation/quote", { method: "POST", body: { referralCode: code } });
          if (!Number.isSafeInteger(quote?.priceNaira) || quote.priceNaira < 1) throw new Error("The server returned an invalid price.");
          if (field.value.trim().toUpperCase() !== code) return;
          appliedCode = code;
          quotedPrice = quote.priceNaira;
          status.textContent = code ? "Referral code applied. Review the price before paying." : "Base price selected.";
        } catch (error) {
          status.textContent = "Could not apply the referral code.";
          reportError(error);
        } finally {
          button.disabled = false;
          setButtonLoading(button, false);
          referralBusy = false;
          updatePurchase();
        }
      });
    }

    const passwordForm = content.querySelector("#password-form");
    const newPassword = passwordForm.querySelector("#new-password");
    const confirmation = passwordForm.querySelector("#confirm-password");
    function validatePasswords() {
      newPassword.setCustomValidity(!newPassword.value || isValidNewPassword(newPassword.value)
        ? "" : "Use at least 6 characters, including a number and a special character (maximum 1024 bytes).");
      confirmation.setCustomValidity(!confirmation.value || confirmation.value === newPassword.value
        ? "" : "The new passwords do not match.");
    }
    newPassword.addEventListener("input", validatePasswords);
    confirmation.addEventListener("input", validatePasswords);
    passwordForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      validatePasswords();
      if (!passwordForm.reportValidity()) return;
      const button = passwordForm.querySelector('button[type="submit"]');
      button.disabled = true;
      setButtonLoading(button, true);
      try {
        await apiRequest("/api/account/password", {
          method: "POST",
          body: { currentPassword: passwordForm.elements.currentPassword.value, newPassword: newPassword.value }
        });
        passwordForm.reset();
        validatePasswords();
        showToast("Password updated. Other sessions must sign in again.", "success");
      } catch (error) {
        reportError(error);
      } finally {
        button.disabled = false;
        setButtonLoading(button, false);
      }
    });

    content.querySelector("#feedback-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const field = form.elements.message;
      field.setCustomValidity(field.value.trim().length >= 10 ? "" : "Enter at least 10 characters of feedback.");
      if (!form.reportValidity()) return;
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      setButtonLoading(button, true);
      try {
        await apiRequest("/api/account/feedback", { method: "POST", body: { message: field.value.trim() } });
        form.reset();
        field.setCustomValidity("");
        showToast("Feedback was accepted for delivery. Thank you!", "success");
      } catch (error) {
        reportError(error);
      } finally {
        button.disabled = false;
        setButtonLoading(button, false);
      }
    });

    content.querySelector("#purchase-access").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      purchaseBusy = true;
      button.disabled = true;
      setButtonLoading(button, true);
      button.textContent = "Connecting to Paystack…";
      try {
        await startPaystackCheckout("/api/payments/activation/initialize", { referralCode: appliedCode, expectedPriceNaira: quotedPrice });
      } catch (error) {
        reportError(error);
        purchaseBusy = false;
        setButtonLoading(button, false);
        updatePurchase();
      }
    });

    content.querySelector("#logout").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      setButtonLoading(button, true);
      try {
        await apiRequest("/api/auth/logout", { method: "POST" });
        showToast("Signed out successfully.", "success");
        navigate("/login");
      } catch (error) {
        reportError(error);
        button.disabled = false;
        setButtonLoading(button, false);
      }
    });
    await loadDevices();
  } catch (error) {
    loading.textContent = "Could not load your account. Refresh the page to try again.";
    reportError(error);
  }
}

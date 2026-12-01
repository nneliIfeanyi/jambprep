import { apiRequest } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, showToast } from "../dom.js";

export function renderProfileDetails(user) {
  return `
    <section class="card border-0 shadow-sm mb-3" aria-labelledby="profile-title">
      <div class="card-body p-4">
        <h2 class="h5 fw-bold" id="profile-title">Profile</h2>
        <form id="profile-form">
          <label class="form-label" for="account-name">Full name</label>
          <input class="form-control" id="account-name" name="name" type="text" maxlength="120" autocomplete="name" value="${escapeHtml(user.name)}" required>
          <label class="form-label mt-3" for="account-phone">WhatsApp number <span class="text-secondary">(optional)</span></label>
          <input class="form-control" id="account-phone" name="whatsappPhone" type="tel" maxlength="30" autocomplete="tel" value="${escapeHtml(user.whatsappPhone ?? "")}">
          <button class="btn btn-outline-success mt-3" type="submit">Save profile</button>
        </form>
        <p class="small text-secondary mt-4 mb-1">Email address</p>
        <p class="fw-semibold text-break mb-1">${escapeHtml(user.email)}</p>
        <p id="email-verification-status" class="small text-secondary" role="status">${user.emailVerified ? "Email verified" : "Email not verified"}</p>
        <div id="email-verification-controls" ${user.emailVerified ? "hidden" : ""}>
          <button class="btn btn-outline-success btn-sm" id="send-verification-code" type="button">Send verification code</button>
          <form id="verification-code-form" class="mt-3" hidden>
            <label class="form-label" for="verification-code">Six-digit code</label>
            <input class="form-control" id="verification-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required>
            <button class="btn btn-primary btn-sm mt-2" type="submit">Verify email</button>
          </form>
        </div>
      </div>
    </section>`;
}

export function mountProfileDetails(root, reportError) {
  const form = root.querySelector("#profile-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = form.elements.name;
    name.setCustomValidity(name.value.trim() ? "" : "Enter your name.");
    if (!form.reportValidity()) return;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    setButtonLoading(button, true);
    try {
      const result = await apiRequest("/api/account/profile", {
        method: "PATCH", body: { name: name.value.trim(), whatsappPhone: form.elements.whatsappPhone.value.trim() }
      });
      name.value = result.name;
      form.elements.whatsappPhone.value = result.whatsappPhone;
      root.dispatchEvent(new CustomEvent("goodscores:profile-updated", { detail: { name: result.name } }));
      showToast("Your profile was updated.", "success");
    } catch (error) {
      reportError(error);
    } finally {
      button.disabled = false;
      setButtonLoading(button, false);
    }
  });

  const send = root.querySelector("#send-verification-code");
  const codeForm = root.querySelector("#verification-code-form");
  const status = root.querySelector("#email-verification-status");
  send.addEventListener("click", async () => {
    send.disabled = true;
    setButtonLoading(send, true);
    try {
      const result = await apiRequest("/api/account/email-code", { method: "POST" });
      if (result?.sent !== true) throw new Error("The server returned an invalid response.");
      codeForm.hidden = false;
      send.textContent = "Send a new code";
      status.textContent = "Code sent. Check your email and spam folder.";
      codeForm.elements.code.focus();
    } catch (error) {
      reportError(error);
    } finally {
      send.disabled = false;
      setButtonLoading(send, false);
    }
  });
  codeForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!codeForm.reportValidity()) return;
    const button = codeForm.querySelector('button[type="submit"]');
    button.disabled = true;
    setButtonLoading(button, true);
    try {
      const result = await apiRequest("/api/account/verify-email", { method: "POST", body: { code: codeForm.elements.code.value } });
      if (result?.verified !== true) throw new Error("The server returned an invalid response.");
      root.querySelector("#email-verification-controls").hidden = true;
      status.textContent = "Email verified";
      root.dispatchEvent(new CustomEvent("goodscores:email-verified"));
      showToast("Your email was verified.", "success");
    } catch (error) {
      reportError(error);
    } finally {
      button.disabled = false;
      setButtonLoading(button, false);
    }
  });
}

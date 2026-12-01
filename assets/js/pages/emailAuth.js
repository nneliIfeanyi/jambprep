import { apiRequest } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, showToast } from "../dom.js";
import { isValidNewPassword } from "./auth.js";

export function mountEmailAuth(root, mode) {
  const isVerify = mode === "verify-email";
  const isReset = mode === "reset-password";
  const hasToken = isVerify || isReset;
  const params = new URLSearchParams(window.location.hash.split("?")[1] ?? "");
  const token = hasToken ? params.get("token") : null;
  let account = ["student", "agent"].includes(params.get("account")) ? params.get("account") : null;
  const accountQuery = () => account ? `?account=${account}` : "";
  if (hasToken && token !== null) {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/${mode}${accountQuery()}`);
  }
  const isResend = mode === "resend-verification";
  if (isVerify || isResend) {
    root.innerHTML = `<section class="container py-5"><div class="row justify-content-center"><div class="col-sm-10 col-md-7 col-lg-5">
      <div class="card auth-card border-0 shadow-sm"><div class="card-body p-4 p-md-5">
        <h1 class="h2 fw-bold">Verify your email</h1>
        <p class="text-secondary">Sign in and request a six-digit verification code in your profile.</p>
        <a href="${account === "agent" ? "#/agent" : "#/account"}">Open profile</a>
        ${account ? `<p class="small mt-3 mb-0"><a href="${account === "agent" ? "#/agent/login" : "#/login"}">Sign in</a></p>` : ""}
      </div></div></div></div></section>`;
    return;
  }
  const title = isVerify ? "Verify your email" : isReset ? "Reset your password"
    : isResend ? "Resend verification" : "Forgot your password?";
  const intro = isVerify
    ? "Enter the password you chose when registering to complete your account."
    : isReset ? "Choose a new password. Your existing signed-in sessions will remain active."
      : isResend ? "Enter your email and we’ll send verification instructions if your account needs them."
        : "Enter your email and we’ll send password reset instructions if your account exists.";
  root.innerHTML = `
    <section class="container py-5"><div class="row justify-content-center"><div class="col-sm-10 col-md-7 col-lg-5">
      <div class="card auth-card border-0 shadow-sm"><div class="card-body p-4 p-md-5">
        <p class="eyebrow">${account === "agent" ? "Agent portal" : "Your account"}</p><h1 class="h2 fw-bold">${escapeHtml(title)}</h1>
        <p class="text-secondary">${escapeHtml(intro)}</p>
        ${hasToken && !token ? `<p class="alert alert-warning">This link is missing its token. Open the link in your email again, or request a new email.</p>
          <a href="${isVerify ? "#/resend-verification" : "#/forgot-password"}${accountQuery()}">Request a new email</a>` : `
          <form id="email-auth-form">
            ${hasToken ? `
              <div class="mb-3"><label class="form-label" for="email-auth-password">${isVerify ? "Registration password" : "New password"}</label>
                <input class="form-control" id="email-auth-password" type="password" maxlength="1024" autocomplete="${isVerify ? "current-password" : "new-password"}" required></div>
              ${isReset ? `<div class="mb-3"><label class="form-label" for="email-auth-confirm">Confirm new password</label>
                <input class="form-control" id="email-auth-confirm" type="password" maxlength="1024" autocomplete="new-password" required>
                <div class="form-text">Use at least 6 characters, including a number and a special character.</div></div>` : ""}
            ` : `<div class="mb-3"><label class="form-label" for="email-auth-email">Email address</label>
              <input class="form-control" id="email-auth-email" type="email" maxlength="254" autocomplete="email" required></div>`}
            <button class="btn btn-primary" type="submit">${isVerify ? "Verify email" : isReset ? "Reset password" : "Send email"}</button>
          </form>
          ${hasToken ? `<p class="small mt-3 mb-0"><a href="${isVerify ? "#/resend-verification" : "#/forgot-password"}${accountQuery()}">Request a new email</a></p>` : ""}`}
        <p id="email-auth-status" class="mt-3 mb-0" role="status" aria-live="polite"></p>
        <p id="email-auth-sign-in" class="small mt-4 mb-0">${account ? `<a href="${account === "agent" ? "#/agent/login" : "#/login"}">Back to sign in</a>` : ""}</p>
      </div></div>
    </div></div></section>`;
  const form = root.querySelector("#email-auth-form");
  if (!form) return;
  const button = form.querySelector('button[type="submit"]');
  const status = root.querySelector("#email-auth-status");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = {};
    if (hasToken) {
      body.token = token;
      body.password = root.querySelector("#email-auth-password").value;
      if (isReset) {
        if (!isValidNewPassword(body.password)) {
          showToast("Use at least 6 characters, including a number and a special character (maximum 1024 bytes).");
          return;
        }
        if (body.password !== root.querySelector("#email-auth-confirm").value) {
          showToast("The passwords do not match.");
          return;
        }
      }
    } else {
      body.email = root.querySelector("#email-auth-email").value.trim();
    }
    if (!form.reportValidity()) return;
    button.disabled = true;
    setButtonLoading(button, true);
    status.textContent = "Please wait…";
    try {
      const endpoint = isVerify ? "/api/auth/verify-email" : isReset ? "/api/auth/reset-password"
        : isResend ? "/api/auth/resend-verification" : "/api/auth/forgot-password";
      const result = await apiRequest(endpoint, { method: "POST", body });
      if (hasToken ? result?.completed !== true : result?.accepted !== true) {
        throw new Error("The server returned an invalid response.");
      }
      if (hasToken) {
        if (result.accountType === "student" || result.accountType === "agent") {
          account = result.accountType;
          window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/${mode}${accountQuery()}`);
          root.querySelector("#email-auth-sign-in").innerHTML = `<a href="${account === "agent" ? "#/agent/login" : "#/login"}">Back to sign in</a>`;
          window.dispatchEvent(new Event("goodscores:auth-navigation-change"));
        }
        form.remove();
        status.textContent = isVerify
          ? "Your email is verified. You can now sign in."
          : "Your password has been reset. You can sign in with your new password.";
      } else {
        status.textContent = "If the address is eligible, check your email for instructions. If nothing arrives, check spam or contact support.";
      }
    } catch (error) {
      status.textContent = "";
      showToast(error instanceof Error ? error.message : "The request could not be completed.");
    } finally {
      button.disabled = false;
      setButtonLoading(button, false);
    }
  });
}

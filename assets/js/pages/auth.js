import { apiRequest } from "../api.js";
import { escapeHtml, icon, showToast } from "../dom.js";

export function isValidNewPassword(value) {
  return Array.from(value).length >= 6
    && new TextEncoder().encode(value).length <= 1024
    && !value.includes("\0")
    && /[0-9]/.test(value)
    && /[\p{P}\p{S}]/u.test(value);
}

export function renderAuth(mode) {
  const isStudentRegister = mode === "register";
  const isAgentRegister = mode === "agent-register";
  const isAgentLogin = mode === "agent-login";
  const isRegister = isStudentRegister || isAgentRegister;
  const title = isAgentRegister
    ? "Become a sales agent"
    : isStudentRegister ? "Create your account" : isAgentLogin ? "Agent sign in" : "Welcome back";
  const intro = isAgentRegister
    ? "Create a separate agent account. Verify your email before signing in to access your referral code."
    : isStudentRegister
      ? "Create an account to save your subject combination and mock results, and receive 100 free AI credits after verifying your email."
      : isAgentLogin
        ? "Sign in to manage your referral performance."
        : "Sign in to continue your preparation.";
  const referralCode = isStudentRegister ? new URLSearchParams(window.location.search).get("ref") ?? "" : "";

  return `
    <section class="container py-5">
      <div class="row justify-content-center">
        <div class="col-sm-10 col-md-7 col-lg-5">
          <div class="card auth-card border-0 shadow-sm">
            <div class="card-body p-4 p-md-5">
              <p class="eyebrow">${isAgentRegister || isAgentLogin ? "Agent portal" : isStudentRegister ? "Get started" : "Your account"}</p>
              <h1 class="h2 fw-bold">${title}</h1>
              <p class="text-secondary">${intro}</p>
              <form id="auth-form">
                ${isRegister ? `
                  <div class="mb-3">
                    <label class="form-label" for="name">Full name</label>
                    <input class="form-control form-control-lg" id="name" name="name" type="text" maxlength="120" autocomplete="name" required>
                  </div>
                  ${isStudentRegister ? `<div class="mb-3">
                    <label class="form-label" for="referralCode">Referral code <span class="text-secondary">(optional)</span></label>
                    <input class="form-control" id="referralCode" name="referralCode" type="text" maxlength="24" pattern="[A-Za-z0-9-]{4,24}" value="${escapeHtml(referralCode)}" autocomplete="off">
                    <div class="form-text">Register with a valid agent code to get 1-year access for ₦2,500 instead of ₦4,500.</div>
                  </div>` : `<div class="alert alert-info py-2" role="note">Agent accounts are separate from student accounts. Use an email address not already registered on GoodScores Prep.</div>`}
                ` : ""}
                <div class="mb-3">
                  <label class="form-label" for="email">Email address</label>
                  <input class="form-control form-control-lg" id="email" name="email" type="email" maxlength="254" autocomplete="email" required>
                </div>
                <div class="mb-4">
                  <label class="form-label" for="password">Password</label>
                  <div class="input-group input-group-lg">
                    <input class="form-control" id="password" name="password" type="password" minlength="${isRegister ? "6" : "1"}" maxlength="1024" autocomplete="${isRegister ? "new-password" : "current-password"}" ${isRegister ? 'aria-describedby="password-help"' : ""} required>
                    <button class="btn btn-outline-secondary" id="toggle-password" type="button" aria-label="Show password" aria-controls="password" aria-pressed="false">
                      ${icon("eye")}
                    </button>
                  </div>
                  ${isRegister ? '<div class="form-text" id="password-help">Use at least 6 characters, including a number and a special character.</div>' : ""}
                </div>
                <button class="btn btn-primary btn-lg w-100" id="submit-auth" type="submit">${icon(isRegister ? "user-plus" : "log-in")} ${isAgentRegister ? "Register as an agent" : isStudentRegister ? "Create account" : isAgentLogin ? "Sign in as an agent" : "Sign in"}</button>
              </form>
              ${!isRegister ? `<p class="small text-center mt-3 mb-0"><a href="#/forgot-password?account=${isAgentLogin ? "agent" : "student"}">Forgot password?</a></p>` : ""}
              <p id="verification-recovery" class="small text-center mt-3 mb-0" hidden>
                <a href="#/resend-verification?account=${isAgentRegister || isAgentLogin ? "agent" : "student"}">Resend verification</a>
              </p>
              <p class="text-center small text-secondary mt-4 mb-0">
                ${isAgentRegister
                  ? 'Already have a separate agent account? <a href="#/agent/login">Sign in</a>'
                  : isStudentRegister
                    ? 'Already registered? <a href="#/login">Sign in</a>'
                    : isAgentLogin
                      ? 'New sales agent? <a href="#/agent/register">Register an agent account</a>'
                      : 'New to GoodScores Prep? <a href="#/register">Create a student account</a>'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
}

export function mountAuth(root, mode, navigate) {
  const form = root.querySelector("#auth-form");
  const submit = root.querySelector("#submit-auth");
  const password = root.querySelector("#password");
  const passwordToggle = root.querySelector("#toggle-password");
  const recovery = root.querySelector("#verification-recovery");
  const isStudentRegister = mode === "register";
  const isAgentRegister = mode === "agent-register";
  const isAgentLogin = mode === "agent-login";
  const isRegister = isStudentRegister || isAgentRegister;
  const isLogin = !isRegister;
  const submitLabel = isAgentRegister
    ? "Register as an agent"
    : isStudentRegister ? "Create account" : isAgentLogin ? "Sign in as an agent" : "Sign in";

  const validatePassword = () => {
    if (!isRegister) return;
    const value = password.value;
    const valid = isValidNewPassword(value);
    password.setCustomValidity(!value || valid
      ? ""
      : "Use at least 6 characters, including a number and a special character (maximum 1024 bytes).");
  };
  password.addEventListener("input", validatePassword);
  root.querySelector("#email").addEventListener("input", () => { recovery.hidden = true; });

  passwordToggle.addEventListener("click", () => {
    const showPassword = password.type === "password";
    password.type = showPassword ? "text" : "password";
    passwordToggle.setAttribute("aria-label", showPassword ? "Hide password" : "Show password");
    passwordToggle.setAttribute("aria-pressed", String(showPassword));
    passwordToggle.innerHTML = icon(showPassword ? "eye-off" : "eye");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    validatePassword();
    if (!form.reportValidity()) {
      return;
    }
    submit.disabled = true;
    recovery.hidden = true;
    submit.textContent = isRegister ? "Creating account…" : "Signing in…";

    const formData = new FormData(form);
    const body = {
      email: String(formData.get("email") ?? "").trim(),
      password: String(formData.get("password") ?? "")
    };
    if (isLogin) {
      body.accountType = isAgentLogin ? "agent" : "student";
    }
    if (isRegister) {
      body.name = String(formData.get("name") ?? "").trim();
    }
    if (isStudentRegister) {
      body.referralCode = String(formData.get("referralCode") ?? "").trim();
    }

    try {
      const endpoint = isAgentRegister
        ? "/api/agent/register"
        : isLogin ? "/api/auth/login" : "/api/auth/register";
      const result = await apiRequest(endpoint, { method: "POST", body });
      if (isRegister) {
        if (result?.verificationRequired !== true) throw new Error("The registration response was invalid.");
        root.querySelector(".auth-card .card-body").innerHTML = `
          <p class="eyebrow">Almost there</p>
          <h1 class="h2 fw-bold">Check your email</h1>
          <p class="text-secondary">Open the verification link and enter your registration password to complete your account.</p>
          <a class="btn btn-outline-success" href="#/resend-verification?account=${isAgentRegister ? "agent" : "student"}">Resend verification</a>
          <a class="btn btn-link" href="${isAgentRegister ? "#/agent/login" : "#/login"}">Back to sign in</a>`;
        return;
      }
      if (!result?.user) throw new Error("The sign-in response was invalid.");
      showToast("Signed in successfully.", "success");
      const callbackReference = new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("paymentReference");
      if (!isAgentLogin && callbackReference) {
        navigate(`/payment/return?reference=${encodeURIComponent(callbackReference)}`);
      } else if (result.user.role === "agent" || result.user.salesAgent) {
        navigate("/agent");
      } else {
        navigate(!result.user.hasSubjects ? "/onboarding" : "/dashboard");
      }
    } catch (error) {
      if (error?.code === "verification_required") {
        recovery.hidden = false;
      }
      showToast(error instanceof Error ? error.message : "The request could not be completed.");
    } finally {
      submit.disabled = false;
      submit.innerHTML = `${icon(isRegister ? "user-plus" : "log-in")} ${submitLabel}`;
    }
  });
}

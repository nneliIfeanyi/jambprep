import { ApiError, apiRequest } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, icon, showToast } from "../dom.js";

function paymentReference() {
  const query = new URLSearchParams(window.location.search);
  const hashQuery = new URLSearchParams(window.location.hash.split("?")[1] ?? "");
  return hashQuery.get("reference") || query.get("reference") || query.get("trxref") || "";
}

export async function startPaystackCheckout(path, body) {
  const checkout = await apiRequest(path, { method: "POST", ...(body ? { body } : {}) });
  let checkoutUrl;
  try {
    checkoutUrl = new URL(checkout.authorizationUrl);
  } catch {
    throw new Error("The payment provider returned an invalid checkout link.");
  }
  if (checkoutUrl.protocol !== "https:" || checkoutUrl.hostname !== "checkout.paystack.com"
    || checkoutUrl.port || checkoutUrl.username || checkoutUrl.password) {
    throw new Error("The payment provider returned an invalid checkout link.");
  }
  window.location.assign(checkoutUrl.href);
}

export async function mountPaymentReturn(root, navigate) {
  root.innerHTML = `
    <section class="container py-5">
      <div class="row justify-content-center">
        <div class="col-lg-7">
          <div class="card border-0 shadow-sm">
            <div class="card-body p-4 p-md-5">
              <p class="eyebrow">Payment confirmation</p>
              <h1 class="h2 fw-bold">Confirming your purchase</h1>
              <p class="text-secondary" id="payment-status" role="status">Checking the payment securely with Paystack…</p>
              <div id="payment-result"></div>
              <button class="btn btn-primary mt-3" id="verify-payment" type="button" hidden>${icon("refresh-cw")} Verify payment again</button>
              <a class="btn btn-outline-secondary mt-3" href="#/dashboard">${icon("arrow-left")} Return to dashboard</a>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;

  const status = root.querySelector("#payment-status");
  const resultElement = root.querySelector("#payment-result");
  const verifyButton = root.querySelector("#verify-payment");
  const reference = paymentReference();

  if (!reference) {
    status.textContent = "No payment reference was provided.";
    return;
  }

  async function verifyPayment(isRetry = false) {
    verifyButton.disabled = true;
    verifyButton.hidden = !isRetry;
    if (isRetry) setButtonLoading(verifyButton, true);
    resultElement.replaceChildren();
    status.textContent = "Checking the payment securely with Paystack…";

    try {
      const result = await apiRequest("/api/payments/verify", {
        method: "POST",
        body: { reference }
      });

      if (!result.paid) {
        status.textContent = "Paystack has not confirmed this payment yet. You can check again shortly.";
        verifyButton.hidden = false;
        return;
      }

      verifyButton.hidden = true;
      if (result.type === "ai_credits") {
        if (!Number.isSafeInteger(result.credits) || result.credits < 1) throw new Error("Invalid credit purchase confirmation.");
        status.textContent = `Payment confirmed. ${result.credits.toLocaleString()} AI credits were added to your account.`;
        showToast("AI credits added successfully.", "success");
        resultElement.innerHTML = '<a class="btn btn-outline-success mt-3" href="#/credits/activity">View AI credit activity</a>';
      } else if (result.type === "subscription") {
        if (typeof result.activationCode !== "string" || typeof result.accessExpiresAt !== "string"
          || Number.isNaN(new Date(result.accessExpiresAt).getTime())) throw new Error("Invalid subscription confirmation.");
        status.textContent = "Payment confirmed. Your account has been activated automatically.";
        showToast("Payment confirmed. Your account is active.", "success");
        resultElement.innerHTML = `
        <div class="alert alert-success mt-3" role="status">
          <div class="fw-semibold">Your activation code</div>
          <code class="d-block fs-5 mt-2 user-select-all">${escapeHtml(result.activationCode)}</code>
          <div class="small mt-2">Access valid until ${escapeHtml(new Date(result.accessExpiresAt).toLocaleDateString())}.</div>
          <div class="small mt-2">Save this code as your receipt. Your account is already active.</div>
        </div>
      `;
      } else {
        throw new Error("The payment provider returned an unknown purchase type.");
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        navigate(`/login?paymentReference=${encodeURIComponent(reference)}`);
        return;
      }
      status.textContent = "We could not confirm the payment right now.";
      showToast(error instanceof Error ? error.message : "Please try verifying again.");
      verifyButton.hidden = false;
    } finally {
      verifyButton.disabled = false;
      if (isRetry) setButtonLoading(verifyButton, false);
    }
  }

  verifyButton.addEventListener("click", () => verifyPayment(true));
  await verifyPayment();
}

import { ApiError, apiGet, apiRequest } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, icon, showToast } from "../dom.js";
import { mountProfileDetails, renderProfileDetails } from "./profileDetails.js";

const naira = (amount) => `₦${Number(amount).toLocaleString("en-NG", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})}`;

export async function mountAgentDashboard(root, navigate) {
  root.innerHTML = `
    <section class="container py-5">
      <div class="row justify-content-center">
        <div class="col-lg-9">
          <div class="text-secondary" id="agent-loading" role="status">Loading your referral performance…</div>
          <div id="agent-content" hidden></div>
        </div>
      </div>
    </section>
  `;

  const loading = root.querySelector("#agent-loading");
  const content = root.querySelector("#agent-content");

  try {
    const [data, profile] = await Promise.all([apiGet("/api/agent/performance"), apiGet("/api/auth/me")]);
    const { agent, summary } = data;
    content.innerHTML = `
      <div class="card border-0 shadow-sm">
        <div class="card-body p-4 p-md-5">
          <p class="eyebrow">Sales agent</p>
          <h1 class="h2 fw-bold" id="agent-dashboard-title">${escapeHtml(agent.name)}'s referral dashboard</h1>
          <p class="text-secondary">Share your personal link. The 20% commission applies to each referred student's first confirmed payment only.</p>
          <label class="form-label fw-semibold" for="referral-link">Your referral link</label>
          <div class="input-group">
            <input class="form-control" id="referral-link" type="url" readonly value="${escapeHtml(agent.referralUrl)}">
            <button class="btn btn-outline-success" id="copy-referral-link" type="button">${icon("copy")} Copy link</button>
          </div>
          <p class="small text-secondary mt-2 mb-0">Referral code: <code>${escapeHtml(agent.referralCode)}</code></p>
          <div class="row g-3 mt-3">
            <div class="col-sm-6 col-lg-4"><div class="border rounded-3 p-3 h-100"><div class="small text-secondary">Sign-ups</div><div class="h4 mb-0">${Number(summary.signups).toLocaleString()}</div></div></div>
            <div class="col-sm-6 col-lg-4"><div class="border rounded-3 p-3 h-100"><div class="small text-secondary">First payments</div><div class="h4 mb-0">${Number(summary.paidReferrals).toLocaleString()}</div></div></div>
            <div class="col-sm-6 col-lg-4"><div class="border rounded-3 p-3 h-100"><div class="small text-secondary">Referred sales</div><div class="h4 mb-0">${naira(summary.salesNaira)}</div></div></div>
            <div class="col-sm-6 col-lg-4"><div class="border rounded-3 p-3 h-100"><div class="small text-secondary">Commission earned</div><div class="h4 mb-0">${naira(summary.earnedNaira)}</div></div></div>
            <div class="col-sm-6 col-lg-4"><div class="border rounded-3 p-3 h-100"><div class="small text-secondary">Pending</div><div class="h4 mb-0">${naira(summary.pendingNaira)}</div></div></div>
            <div class="col-sm-6 col-lg-4"><div class="border rounded-3 p-3 h-100"><div class="small text-secondary">Paid out</div><div class="h4 mb-0">${naira(summary.paidNaira)}</div></div></div>
          </div>
          <div class="alert alert-info mt-4 mb-0" role="status">Commissions are recorded in the ledger. Payout approval and payment are handled separately.</div>
          <button class="btn btn-outline-secondary mt-4" id="agent-logout" type="button">${icon("log-out")} Sign out</button>
        </div>
      </div>
      <div class="mt-3">${renderProfileDetails(profile.user)}</div>
    `;
    loading.hidden = true;
    content.hidden = false;
    mountProfileDetails(content, (error) => {
      if (error instanceof ApiError && error.status === 401) navigate("/agent/login");
      else showToast(error instanceof Error ? error.message : "The request could not be completed.");
    });
    content.addEventListener("goodscores:profile-updated", (event) => {
      content.querySelector("#agent-dashboard-title").textContent = `${event.detail.name}'s referral dashboard`;
    });

    root.querySelector("#copy-referral-link").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      try {
        await navigator.clipboard.writeText(agent.referralUrl);
        button.innerHTML = `${icon("check")} Copied`;
        showToast("Referral link copied.", "success");
      } catch {
        showToast("Could not copy the link. Select and copy it manually.");
      }
    });

    root.querySelector("#agent-logout").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      setButtonLoading(button, true);
      try {
        await apiRequest("/api/auth/logout", { method: "POST" });
        showToast("Signed out successfully.", "success");
        navigate("/agent/login");
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not sign out.");
        button.disabled = false;
      } finally {
        setButtonLoading(button, false);
      }
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      navigate("/agent/login");
      return;
    }
    loading.hidden = true;
    showToast(error instanceof Error ? error.message : "Could not load agent performance.");
  }
}

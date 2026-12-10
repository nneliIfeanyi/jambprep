import { ApiError, apiGet, apiRequest } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, icon, showToast } from "../dom.js";
import { mountProfileDetails, renderProfileDetails } from "./profileDetails.js";

const formatNumber = (value) => Number(value).toLocaleString("en-NG");

const naira = (amount) => `₦${Number(amount).toLocaleString("en-NG", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})}`;

const dateTime = (value) => {
  if (!value) return "—";
  const timestamp = /(?:Z|[+-][0-9]{2}:[0-9]{2})$/i.test(String(value)) ? value : `${value}Z`;
  return new Date(timestamp).toLocaleString("en-NG", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos"
  });
};

export async function mountAgentDashboard(root, navigate, initialTab = "dashboard") {
  root.innerHTML = `
    <section class="container pt-0 pb-5">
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
    const [data, profile, payouts] = await Promise.all([
      apiGet("/api/agent/performance"),
      apiGet("/api/auth/me"),
      apiGet("/api/agent/payouts")
    ]);
    const { agent, summary, signups } = data;
    const { eligibility, destination, requests, notifications } = payouts;
    const requestOpen = requests.some((request) => ["submitted", "processing", "held"].includes(request.status));
    const destinationFormDisabled = requestOpen ? "disabled" : "";
    const destinationStatus = destination?.verificationStatus || "not submitted";
    const eligibilityMessage = !destination
      ? "Add your bank details. An admin must verify them before you can request payout."
      : destination.verificationStatus !== "verified"
        ? "Your bank details are awaiting admin verification. You can request payout after verification."
        : eligibility.commissionCount < eligibility.minimumCommissions
          ? `You need ${eligibility.minimumCommissions - eligibility.commissionCount} more earned commission${eligibility.minimumCommissions - eligibility.commissionCount === 1 ? "" : "s"} to meet the minimum.`
          : "All eligible unpaid commissions will be included in one request.";
    content.innerHTML = `
      <div class="account-tabs agent-tabs mb-3" role="tablist" aria-label="Agent sections">
        ${["dashboard", "signups", "payouts", "profile"].map((section) => `<button class="account-tab" type="button" role="tab" id="agent-tab-${section}" aria-controls="agent-panel-${section}" aria-selected="${section === initialTab}" ${section === initialTab ? "" : 'tabindex="-1"'}>${section[0].toUpperCase() + section.slice(1)}</button>`).join("")}
      </div>
      <div id="agent-panel-dashboard" role="tabpanel" aria-labelledby="agent-tab-dashboard" tabindex="0" ${initialTab === "dashboard" ? "" : "hidden"}>
      <div class="card border-0 shadow-sm">
        <div class="card-body p-4 p-md-5">
          <p class="eyebrow">Sales agent</p>
          <h1 class="h2 fw-bold" id="agent-dashboard-title">${escapeHtml(agent.name)}'s referral dashboard</h1>
          <p class="text-secondary">Share your personal link. Earn ₦700 when a referred student makes their first confirmed subscription payment at the ₦2,900 referral price.</p>
          <div class="row g-3 mt-3">
            <div class="col-sm-6 col-lg-4"><div class="border rounded-3 p-3 h-100"><div class="small text-secondary">Sign-ups</div><div class="h4 mb-0">${Number(summary.signups).toLocaleString()}</div></div></div>
            <div class="col-sm-6 col-lg-4"><div class="border rounded-3 p-3 h-100"><div class="small text-secondary">First payments</div><div class="h4 mb-0">${Number(summary.paidReferrals).toLocaleString()}</div></div></div>
            <div class="col-sm-6 col-lg-4"><div class="border rounded-3 p-3 h-100"><div class="small text-secondary">Referred sales</div><div class="h4 mb-0">${naira(summary.salesNaira)}</div></div></div>
            <div class="col-sm-6 col-lg-4"><div class="border rounded-3 p-3 h-100"><div class="small text-secondary">Commission earned</div><div class="h4 mb-0">${naira(summary.earnedNaira)}</div></div></div>
            <div class="col-sm-6 col-lg-4"><div class="border rounded-3 p-3 h-100"><div class="small text-secondary">Pending</div><div class="h4 mb-0">${naira(summary.pendingNaira)}</div></div></div>
            <div class="col-sm-6 col-lg-4"><div class="border rounded-3 p-3 h-100"><div class="small text-secondary">Paid out</div><div class="h4 mb-0">${naira(summary.paidNaira)}</div></div></div>
          </div>
        </div>
      </div>
      </div>
      <div id="agent-panel-signups" role="tabpanel" aria-labelledby="agent-tab-signups" tabindex="0" ${initialTab === "signups" ? "" : "hidden"}>
        <section class="card border-0 shadow-sm"><div class="card-body p-4">
          <h2 class="h4 fw-bold">Signups</h2>
          <p class="text-secondary">Users attributed to your referral, including those who applied your code at checkout. Payment status reflects confirmed subscription payments.</p>
          ${!Array.isArray(signups) ? '<p class="text-danger" role="alert">The signup list is unavailable. Please update the API or try again later.</p>'
            : signups.length ? `<div class="table-responsive"><table class="table align-middle"><thead><tr><th>Name</th><th>Email</th><th>Date registered</th><th>Date paid</th><th>Payment status</th></tr></thead><tbody>${signups.map((signup) => `<tr><td>${escapeHtml(signup.name)}</td><td>${escapeHtml(signup.email)}</td><td>${dateTime(signup.registeredAt)}</td><td>${dateTime(signup.paidAt)}</td><td><span class="badge text-bg-${signup.paymentStatus === "paid" ? "success" : "secondary"}">${escapeHtml(signup.paymentStatus)}</span></td></tr>`).join("")}</tbody></table></div>` : '<p class="text-secondary">No referred users yet.</p>'}
        </div></section>
      </div>
      <div id="agent-panel-payouts" role="tabpanel" aria-labelledby="agent-tab-payouts" tabindex="0" ${initialTab === "payouts" ? "" : "hidden"}>
      <div class="card border-0 shadow-sm"><div class="card-body p-4 p-md-5">
          <section class="border rounded-3 p-3 p-md-4 mt-4" aria-labelledby="agent-payout-title">
            <div class="d-flex flex-wrap justify-content-between align-items-start gap-2">
              <div><h2 class="h4 fw-bold mb-1" id="agent-payout-title">Payouts</h2>
                <p class="text-secondary mb-0">Earned, unpaid and unreserved commissions: <strong>${formatNumber(eligibility.commissionCount)}</strong> · <strong>${naira(eligibility.amountNaira)}</strong></p>
              </div>
              <span class="badge text-bg-${destinationStatus === "verified" ? "success" : destinationStatus === "rejected" ? "danger" : "secondary"}">Bank details: ${escapeHtml(destinationStatus)}</span>
            </div>
            ${destination ? `<p class="small text-secondary mt-3 mb-2">${escapeHtml(destination.bankName)} · ${escapeHtml(destination.accountName)} · account ending ${escapeHtml(destination.accountNumberLast4)}${destination.verificationNote ? `<br>${escapeHtml(destination.verificationNote)}` : ""}</p>` : '<p class="small text-secondary mt-3 mb-2">No payout bank details have been submitted.</p>'}
            <form id="agent-payout-destination-form" class="row g-2">
              <div class="col-md-4"><label class="form-label" for="agent-bank-name">Bank name</label><input class="form-control" id="agent-bank-name" name="bankName" maxlength="120" required ${destinationFormDisabled} value="${escapeHtml(destination?.bankName || "")}"></div>
              <div class="col-md-4"><label class="form-label" for="agent-account-name">Account name</label><input class="form-control" id="agent-account-name" name="accountName" maxlength="120" required ${destinationFormDisabled} value="${escapeHtml(destination?.accountName || "")}"></div>
              <div class="col-md-4"><label class="form-label" for="agent-account-number">10-digit account number</label><input class="form-control" id="agent-account-number" name="accountNumber" type="password" inputmode="numeric" pattern="[0-9]{10}" maxlength="10" autocomplete="off" required ${destinationFormDisabled}></div>
              <div class="col-12"><button class="btn btn-outline-success" type="submit" ${destinationFormDisabled}>${destination ? "Submit changed bank details" : "Submit bank details"}</button><span class="small text-secondary ms-2">Account number is encrypted and never shown again.</span></div>
            </form>
            <div class="alert alert-info mt-3 mb-2" role="status">${escapeHtml(eligibilityMessage)}</div>
            <button class="btn btn-success" id="agent-request-payout" type="button" ${eligibility.canRequest ? "" : "disabled"}>Request ${naira(eligibility.amountNaira)} (${formatNumber(eligibility.commissionCount)} commissions)</button>
            ${requestOpen ? '<p class="small text-secondary mt-2 mb-0">Bank details are locked while a payout request is open.</p>' : ""}
          </section>
          <section class="mt-4" aria-labelledby="agent-payout-history-title">
            <h2 class="h5 fw-bold" id="agent-payout-history-title">Payout request history</h2>
            ${requests.length ? `<div class="table-responsive"><table class="table align-middle"><thead><tr><th>Request</th><th>Status</th><th>Commissions</th><th>Amount</th><th>Submitted</th><th>Due / reference</th></tr></thead><tbody>${requests.map((request) => `<tr><td>#${formatNumber(request.id)}</td><td><span class="badge text-bg-${request.status === "paid" ? "success" : request.status === "rejected" ? "danger" : request.status === "held" ? "warning" : "secondary"}">${escapeHtml(request.status)}</span>${request.isOverdue ? '<div class="small text-danger">Overdue</div>' : ""}${request.rejectionReason ? `<div class="small text-danger">${escapeHtml(request.rejectionReason)}</div>` : ""}${request.holdReason ? `<div class="small text-warning-emphasis">${escapeHtml(request.holdReason)}</div>` : ""}</td><td>${formatNumber(request.commissionCount)}</td><td>${naira(request.amountNaira)}</td><td>${dateTime(request.submittedAt)}</td><td>${request.transferReference ? `Transfer: ${escapeHtml(request.transferReference)}` : dateTime(request.dueAt)}</td></tr>`).join("")}</tbody></table></div>` : '<p class="text-secondary">No payout requests yet.</p>'}
          </section>
          <section class="mt-4" aria-labelledby="agent-notifications-title">
            <h2 class="h5 fw-bold" id="agent-notifications-title">Payout notifications</h2>
            ${notifications.length ? `<div class="list-group">${notifications.map((notice) => `<div class="list-group-item ${notice.readAt ? "" : "border-success"}"><div class="d-flex justify-content-between gap-2"><strong>${escapeHtml(notice.title)}</strong><small class="text-secondary">${dateTime(notice.createdAt)}</small></div><p class="mb-1">${escapeHtml(notice.message)}</p>${notice.readAt ? "" : `<button class="btn btn-sm btn-link p-0" type="button" data-agent-notification-read="${Number(notice.id)}">Mark as read</button>`}</div>`).join("")}</div>` : '<p class="text-secondary">No payout notifications.</p>'}
          </section>
        </div>
      </div>
      </div>
      <div id="agent-panel-profile" role="tabpanel" aria-labelledby="agent-tab-profile" tabindex="0" ${initialTab === "profile" ? "" : "hidden"}>
        ${renderProfileDetails(profile.user)}
        <section class="card border-0 shadow-sm mb-3"><div class="card-body p-4">
          <h2 class="h5 fw-bold">Your referral</h2>
          <label class="form-label fw-semibold" for="referral-link">Your referral link</label>
          <div class="input-group">
            <input class="form-control" id="referral-link" type="url" readonly value="${escapeHtml(agent.referralUrl)}">
            <button class="btn btn-outline-success" id="copy-referral-link" type="button">${icon("copy")} Copy link</button>
          </div>
          <p class="small text-secondary mt-2 mb-0">Referral code: <code>${escapeHtml(agent.referralCode)}</code></p>
        </div></section>
      </div>
      <button class="btn btn-outline-danger mt-3" id="agent-logout" type="button">${icon("log-out")} Sign out</button>
    `;
    loading.hidden = true;
    content.hidden = false;
    const tabs = Array.from(content.querySelectorAll('[role="tab"]'));
    function selectTab(selected) {
      for (const tab of tabs) {
        const active = tab === selected;
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
        content.querySelector(`#${tab.getAttribute("aria-controls")}`).hidden = !active;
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
    mountProfileDetails(content, (error) => {
      if (error instanceof ApiError && error.status === 401) navigate("/agent/login");
      else showToast(error instanceof Error ? error.message : "The request could not be completed.");
    });
    content.addEventListener("goodscores:profile-updated", (event) => {
      content.querySelector("#agent-dashboard-title").textContent = `${event.detail.name}'s referral dashboard`;
    });

    content.querySelector("#agent-payout-destination-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector("[type='submit']");
      const body = Object.fromEntries(new FormData(form).entries());
      button.disabled = true;
      setButtonLoading(button, true);
      try {
        await apiRequest("/api/agent/payout-destination", { method: "POST", body });
        showToast("Bank details submitted for admin verification.", "success");
        await mountAgentDashboard(root, navigate, "payouts");
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not submit bank details.");
        button.disabled = false;
      } finally {
        setButtonLoading(button, false);
      }
    });

    content.querySelector("#agent-request-payout").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      if (!window.confirm(`Submit all ${eligibility.commissionCount} eligible commissions for ${naira(eligibility.amountNaira)}?`)) return;
      button.disabled = true;
      setButtonLoading(button, true);
      try {
        await apiRequest("/api/agent/payouts", { method: "POST", body: {} });
        showToast("Payout request submitted.", "success");
        await mountAgentDashboard(root, navigate, "payouts");
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not submit the payout request.");
        button.disabled = false;
      } finally {
        setButtonLoading(button, false);
      }
    });

    content.querySelectorAll("[data-agent-notification-read]").forEach((button) => {
      button.addEventListener("click", async () => {
        try {
          await apiRequest(`/api/agent/notifications/${Number(button.dataset.agentNotificationRead)}/read`, { method: "POST", body: {} });
          await mountAgentDashboard(root, navigate, "payouts");
        } catch (error) {
          showToast(error instanceof Error ? error.message : "Could not mark notification as read.");
        }
      });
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

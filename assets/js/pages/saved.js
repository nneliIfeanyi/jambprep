import { apiGet, ApiError } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, formatQuestionText, questionImage, showToast, watchQuestionImages } from "../dom.js";
import { getSavedItems, toggleSavedItem } from "../savedItems.js";
import { startPaystackCheckout } from "./payment.js";

export async function mountSaved(root, kind) {
  const labels = { slides: "Saved slides", audio: "Saved audio", questions: "Bookmarked questions" };
  root.innerHTML = `<section class="container py-4 py-lg-5"><h1 class="h2 fw-bold">${labels[kind]}</h1>
    <p class="text-secondary">Saved on this device for your account.</p><div id="saved-content" role="status">Loading…</div></section>`;
  const content = root.querySelector("#saved-content");
  watchQuestionImages(content);
  function render() {
    const items = getSavedItems(kind);
    if (kind === "questions") {
      content.innerHTML = items.length ? items.map((item, index) => {
        return `
        <article class="card border-0 shadow-sm mb-3"><div class="card-body">
          <h2 class="h6 fw-bold">${escapeHtml(item.question.subjectName || item.question.subjectSlug || "UTME")}</h2>
          <div class="question-text mb-3">${formatQuestionText(item.question.question)}</div>
          ${questionImage(item.question)}
          <ul>${Object.entries(item.question.options).filter(([key, value]) => key !== "e" || value.trim()).map(([key, value]) => `<li class="question-text">${escapeHtml(key.toUpperCase())}. ${formatQuestionText(value)}</li>`).join("")}</ul>
          <div class="question-text mb-3"><strong>Correct answer:</strong> ${escapeHtml(String(item.question.answer).toUpperCase())}. ${formatQuestionText(item.question.options[item.question.answer] || "")}</div>
          ${item.question.solution ? `<div class="question-text mb-3">${formatQuestionText(item.question.solution)}</div>` : ""}
          <button type="button" class="btn btn-outline-secondary btn-sm" data-remove="${index}">Remove bookmark</button>
        </div></article>`;
      }).join("") : '<p class="text-secondary">No bookmarked questions yet. Bookmark questions while reviewing a mock result.</p>';
    } else {
      content.innerHTML = items.length ? `<div class="list-group mb-4">${items.map((item, index) => `
        <div class="list-group-item d-flex justify-content-between align-items-center gap-3">
          <a href="#/practice?lesson=${encodeURIComponent(item.key)}">${escapeHtml(item.title)}</a>
          <button type="button" class="btn btn-outline-secondary btn-sm" data-remove="${index}">Remove</button>
        </div>`).join("")}</div>` : `<p class="text-secondary">No ${kind === "slides" ? "slides" : "audio"} saved yet.</p>`;
    }
    content.querySelectorAll("[data-remove]").forEach((button) => button.addEventListener("click", () => {
      try {
        toggleSavedItem(kind, items[Number(button.dataset.remove)]);
        render();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not remove the saved item.");
      }
    }));
  }
  try {
    render();
  } catch (error) {
    content.textContent = "Could not load saved items.";
    showToast(error instanceof Error ? error.message : "Could not load saved items.");
  }
}

export async function mountCredits(root, purchase, navigate) {
  root.innerHTML = `<section class="container py-4 py-lg-5"><div class="card border-0 shadow-sm"><div class="card-body p-4">
    <h1 class="h2 fw-bold">${purchase ? "Buy AI credits" : "AI credit activity"}</h1>
    <div id="credits-content" role="status">${purchase ? "Loading credit packages…" : "Loading credit activity…"}</div>
  </div></div></section>`;
  const content = root.querySelector("#credits-content");
  try {
    if (purchase) {
      const [data, profile] = await Promise.all([apiGet("/api/payments/credits/packages"), apiGet("/api/auth/me")]);
      if (!Array.isArray(data.packages) || !data.packages.length || data.packages.some((item) =>
        typeof item.id !== "string" || !Number.isSafeInteger(item.credits) || item.credits < 1
        || !Number.isSafeInteger(item.priceNaira) || item.priceNaira < 1)) {
        throw new Error("Invalid AI credit packages.");
      }
      content.innerHTML = `<p class="text-secondary">Choose a package. Credits are added after Paystack confirms payment.</p>
        ${profile.user?.emailVerified !== true ? '<p class="alert alert-warning">Verify your email in your <a href="#/account">profile</a> before making a payment so Paystack can send your receipt.</p>' : ""}
        <div class="row g-3">${data.packages.map((item) => `<div class="col-md-4"><div class="border rounded-3 p-3 h-100">
          <h2 class="h5">${item.credits.toLocaleString()} credits</h2><p class="fw-bold">₦${item.priceNaira.toLocaleString()}</p>
          <button type="button" class="btn btn-primary" data-package="${escapeHtml(item.id)}" ${profile.user?.emailVerified === true ? "" : "disabled"}>Buy ${item.credits.toLocaleString()} credits</button>
        </div></div>`).join("")}</div>`;
      content.querySelectorAll("[data-package]").forEach((button) => button.addEventListener("click", async () => {
        const buttons = content.querySelectorAll("[data-package]");
        buttons.forEach((item) => { item.disabled = true; });
        setButtonLoading(button, true);
        const label = button.textContent;
        button.textContent = "Connecting to Paystack…";
        try {
          await startPaystackCheckout("/api/payments/credits/initialize", { packageId: button.dataset.package });
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) navigate("/login");
          else showToast(error instanceof Error ? error.message : "Could not start checkout.");
          buttons.forEach((item) => { item.disabled = false; });
          button.textContent = label;
          setButtonLoading(button, false);
        }
      }));
      return;
    }
    const data = await apiGet("/api/tutor/credits");
    if (!Array.isArray(data.transactions)) throw new Error("Invalid credit activity.");
    content.innerHTML = `<p>Balance: <strong>${escapeHtml(data.balance)} credits</strong></p>` + (data.transactions.length
      ? `<ul class="list-group list-group-flush">${data.transactions.map((item) => `<li class="list-group-item">${escapeHtml(item.reason)}: <strong>${Number(item.amount) > 0 ? "+" : ""}${escapeHtml(item.amount)}</strong> <span class="text-secondary">· Balance ${escapeHtml(item.balanceAfter)}</span></li>`).join("")}</ul>`
      : '<p class="text-secondary mb-0">No credit activity yet.</p>');
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) navigate("/login");
    else {
      content.textContent = purchase ? "Could not load credit packages." : "Could not load credit activity.";
      showToast(error instanceof Error ? error.message : "Could not load AI credits.");
    }
  }
}

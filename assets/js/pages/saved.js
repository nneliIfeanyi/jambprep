import { apiGet, ApiError } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, formatQuestionText, icon, questionImage, showToast, watchQuestionImages } from "../dom.js";
import { backButton, goBack } from "../navigation.js";
import { getSavedItems, toggleSavedItem } from "../savedItems.js";
import { getSavedLessonAudio } from "../questionCache.js";
import { startPaystackCheckout } from "./payment.js";

export async function mountSaved(root, kind, navigate) {
  const labels = { slides: "Saved lessons", audio: "Saved audio", questions: "Bookmarked questions" };
  const description = kind === "slides"
    ? "Choose a syllabus topic to open and read its saved lesson."
    : "Saved on this device for your account.";
  root.innerHTML = `<section class="container py-4 py-lg-5">
    ${backButton("Go back from saved items")}
    <div class="study-page-heading"><p class="eyebrow mb-2">Your library</p><h1 class="h2 fw-bold">${labels[kind]}</h1>
    <p class="text-secondary mb-0">${description}</p></div><div id="saved-content" role="status">Loading…</div></section>`;
  root.querySelector("[data-page-back]").addEventListener("click", () => goBack("/dashboard", navigate));
  const content = root.querySelector("#saved-content");
  const audioUrls = new Set();
  let selectedLessonKey = null;
  watchQuestionImages(content);
  async function render() {
    audioUrls.forEach(url => URL.revokeObjectURL(url));
    audioUrls.clear();
    const items = getSavedItems(kind);
    if (kind === "questions") {
      content.innerHTML = items.length ? items.map((item, index) => {
        return `
        <article class="card border-0 shadow-sm bookmarked-card"><div class="card-body p-3 p-sm-4">
          <div class="bookmarked-heading">
            <div class="d-flex align-items-center gap-3"><span class="study-item-icon">${icon("bookmark")}</span><div class="study-item-content">
              <p class="eyebrow mb-1">Bookmarked question</p>
              <h2 class="h6 fw-bold mb-0">${escapeHtml(item.question.subjectName || item.question.subjectSlug || "UTME")}</h2>
            </div></div>
            <button type="button" class="btn btn-outline-secondary btn-sm" data-remove="${index}">Remove bookmark</button>
          </div>
          <div class="question-text bookmarked-question">${formatQuestionText(item.question.question)}</div>
          ${questionImage(item.question)}
          <ul class="bookmarked-options">${Object.entries(item.question.options).filter(([key, value]) => key !== "e" || value.trim()).map(([key, value]) => `<li><span class="bookmarked-option-letter">${escapeHtml(key.toUpperCase())}</span><div class="question-text">${formatQuestionText(value)}</div></li>`).join("")}</ul>
          <div class="bookmarked-answer"><p class="eyebrow mb-2">Correct answer</p><div class="question-text"><strong>${escapeHtml(String(item.question.answer).toUpperCase())}.</strong> ${formatQuestionText(item.question.options[item.question.answer] || "")}</div></div>
          ${item.question.solution ? `<div class="bookmarked-solution"><p class="eyebrow mb-2">Explanation</p><div class="question-text">${formatQuestionText(item.question.solution)}</div></div>` : ""}
        </div></article>`;
      }).join("") : `<div class="study-empty">${icon("bookmark")}<p class="mb-1 fw-semibold">No bookmarked questions yet</p><p class="text-secondary mb-0">Bookmark questions during a mock or while reviewing a result.</p></div>`;
    } else if (kind === "slides") {
      const selectedIndex = items.findIndex((item) => item.key === selectedLessonKey);
      if (selectedIndex === -1) selectedLessonKey = null;
      if (selectedIndex === -1) {
        const entries = items.map((item, index) => {
          const lessonTitle = typeof item.title === "string" && item.title.trim() ? item.title : "Saved lesson";
          return {
            item,
            index,
            lessonTitle,
            topicTitle: typeof item.topicTitle === "string" && item.topicTitle.trim()
              ? item.topicTitle
              : lessonTitle
          };
        }).sort((left, right) => left.topicTitle.localeCompare(right.topicTitle)
          || left.lessonTitle.localeCompare(right.lessonTitle));
        content.innerHTML = entries.length ? `
          <div class="study-list">
            ${entries.map(({ index, lessonTitle, topicTitle }) => `
              <button type="button" class="study-list-item" data-open="${index}"
                aria-label="Open saved lesson for ${escapeHtml(topicTitle)}">
                <span class="study-item-icon">${icon("book-open")}</span>
                <span class="study-item-content"><span class="d-block fw-semibold">${escapeHtml(topicTitle)}</span>
                ${lessonTitle !== topicTitle ? `<span class="small text-secondary">${escapeHtml(lessonTitle)}</span>` : '<span class="small text-secondary">Saved for offline reading</span>'}</span>
                <span class="study-item-action">Open ${icon("arrow-right")}</span>
              </button>`).join("")}
          </div>` : `<div class="study-empty">${icon("book-open")}<p class="mb-1 fw-semibold">No saved lessons yet</p><p class="text-secondary mb-0">Save a lesson while online to read it offline.</p></div>`;
      } else {
        const item = items[selectedIndex];
        const slides = Array.isArray(item.slides) ? item.slides : [];
        const lessonTitle = typeof item.title === "string" && item.title.trim() ? item.title : "Saved lesson";
        const topicTitle = typeof item.topicTitle === "string" && item.topicTitle.trim()
          ? item.topicTitle
          : lessonTitle;
        content.innerHTML = `<article class="card border-0 shadow-sm study-reader"><div class="card-body p-3 p-sm-4">
          <button type="button" class="page-back mb-3" data-back>${icon("chevron-left")}<span>Saved lessons</span></button>
          <div class="d-flex justify-content-between align-items-start gap-3">
            <div>
              <h2 class="h5 fw-bold mb-1">${escapeHtml(topicTitle)}</h2>
              ${lessonTitle !== topicTitle ? `<p class="text-secondary mb-0">${escapeHtml(lessonTitle)}</p>` : ""}
            </div>
            <button type="button" class="btn btn-outline-secondary btn-sm flex-shrink-0" data-remove="${selectedIndex}">Remove</button>
          </div>
          ${item.format === "dig-deeper" ? `
            <p class="small text-secondary mt-2 mb-1">Dig deeper</p>
            <p class="small text-secondary mb-3"><strong>Section:</strong> ${escapeHtml(item.sectionTitle)}</p>
            <div class="text-break" style="white-space: pre-wrap">${escapeHtml(item.explanation)}</div>`
            : item.format === "continuous" && Array.isArray(item.sections) && item.sections.length
            ? item.sections.map((section) => `
            <section class="border-top pt-3 mt-3">
              <h3 class="h6 fw-bold">${escapeHtml(section.title)}</h3>
              <div class="text-break" style="white-space: pre-wrap">${escapeHtml(section.text)}</div>
            </section>`).join("")
            : slides.length ? slides.map((slide, slideIndex) => `
            <section class="border-top pt-3 mt-3">
              <p class="small text-secondary mb-1">Slide ${slideIndex + 1} of ${slides.length}</p>
              <h3 class="h6 fw-bold">${escapeHtml(slide.title || "Lesson slide")}</h3>
              ${Array.isArray(slide.points) ? `<ul>${slide.points.map(point => `<li>${escapeHtml(point)}</li>`).join("")}</ul>` : ""}
              ${slide.narration ? `<p class="text-secondary">${escapeHtml(slide.narration)}</p>` : ""}
              ${slide.diagram && Array.isArray(slide.diagram.steps) && slide.diagram.steps.length
                ? `<div class="alert alert-secondary mb-0"><strong>${escapeHtml(slide.diagram.caption || "How it works")}</strong><ol class="mb-0 mt-2">${slide.diagram.steps.map(step => `<li>${escapeHtml(step)}</li>`).join("")}</ol></div>`
                : ""}
            </section>`).join("") : `<p class="text-secondary mb-0">These slides were saved before offline reading was available. Connect online, open the lesson, and save its slides again.</p>`}
        </div></article>`;
      }
    } else {
      content.innerHTML = items.length ? items.map((item, index) => `
        <article class="card border-0 shadow-sm study-audio-card"><div class="card-body p-3 p-sm-4">
          <div class="d-flex justify-content-between align-items-center gap-3">
            <div class="d-flex align-items-center gap-3"><span class="study-item-icon">${icon("circle-play")}</span><div>
              <p class="eyebrow mb-1">Voiceover</p><h2 class="h6 fw-bold mb-0">${escapeHtml(item.title)}</h2>
            </div></div>
            <button type="button" class="btn btn-outline-secondary btn-sm" data-remove="${index}">Remove</button>
          </div>
          <audio class="w-100 mt-3" controls preload="metadata" data-saved-audio="${index}" aria-label="Saved voiceover: ${escapeHtml(item.title)}"></audio>
          <p class="small text-secondary mt-2 mb-0" data-audio-status="${index}" role="status">Loading saved voiceover…</p>
        </div></article>`).join("") : `<div class="study-empty">${icon("circle-play")}<p class="mb-1 fw-semibold">No saved voiceovers yet</p><p class="text-secondary mb-0">Save a generated voiceover while online to listen offline.</p></div>`;
      await Promise.all(items.map(async (item, index) => {
        const player = content.querySelector(`[data-saved-audio="${index}"]`);
        const status = content.querySelector(`[data-audio-status="${index}"]`);
        try {
          const audio = await getSavedLessonAudio(item.key);
          if (audio) {
            const url = URL.createObjectURL(audio);
            audioUrls.add(url);
            player.src = url;
            status.textContent = "Available offline on this device.";
          } else {
            player.hidden = true;
            status.textContent = "This voiceover is not downloaded on this device. Connect online, open the lesson, then save its voiceover for offline listening.";
          }
        } catch (error) {
          player.hidden = true;
          status.textContent = error instanceof Error ? error.message : "Could not load the saved voiceover.";
        }
      }));
    }
    content.querySelectorAll("[data-open]").forEach((button) => button.addEventListener("click", () => {
      const item = items[Number(button.dataset.open)];
      if (!item) return;
      selectedLessonKey = item.key;
      void render().catch(error => showToast(error instanceof Error ? error.message : "Could not open the saved lesson."));
    }));
    content.querySelectorAll("[data-back]").forEach((button) => button.addEventListener("click", () => {
      selectedLessonKey = null;
      void render().catch(error => showToast(error instanceof Error ? error.message : "Could not return to saved lessons."));
    }));
    content.querySelectorAll("[data-remove]").forEach((button) => button.addEventListener("click", () => {
      try {
        toggleSavedItem(kind, items[Number(button.dataset.remove)]);
        if (kind === "slides" && items[Number(button.dataset.remove)]?.key === selectedLessonKey) {
          selectedLessonKey = null;
        }
        void render().catch(error => showToast(error instanceof Error ? error.message : "Could not reload saved items."));
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not remove the saved item.");
      }
    }));
  }
  try {
    await render();
  } catch (error) {
    content.textContent = "Could not load saved items.";
    showToast(error instanceof Error ? error.message : "Could not load saved items.");
  }
  return () => audioUrls.forEach(url => URL.revokeObjectURL(url));
}

export async function mountCredits(root, purchase, navigate) {
  root.innerHTML = `<section class="container py-4 py-lg-5">
    ${backButton("Go back from AI credits")}
    <div class="study-page-heading"><p class="eyebrow mb-2">AI tutor</p><h1 class="h2 fw-bold">${purchase ? "Buy AI credits" : "AI credit activity"}</h1>
    <p class="text-secondary mb-0">${purchase ? "Choose credits for your next study session." : "Track your balance and recent credit transactions."}</p></div>
    <div id="credits-content" role="status">${purchase ? "Loading credit packages…" : "Loading credit activity…"}</div>
  </section>`;
  root.querySelector("[data-page-back]").addEventListener("click", () => goBack("/dashboard", navigate));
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
    content.innerHTML = `<section class="credits-balance">
      <div><p class="mb-1">Available balance</p><strong class="credits-balance-value">${escapeHtml(data.balance)}</strong><span> credits</span></div>
      <a class="btn btn-primary" href="#/credits/purchase">Buy credits</a>
    </section>
    <section class="credit-history" aria-labelledby="credit-history-title">
      <div class="credit-history-heading"><div><p class="eyebrow mb-1">Your activity</p><h2 class="h5 fw-bold mb-0" id="credit-history-title">Recent transactions</h2></div></div>
      ${data.transactions.length ? `<ul class="credit-transactions">${data.transactions.map((item) => `
        <li class="credit-transaction"><span class="study-item-icon">${icon("credit-card")}</span>
          <div class="study-item-content"><strong class="d-block">${escapeHtml(item.reason)}</strong>
            ${item.createdAt ? `<span class="small text-secondary">${escapeHtml(item.createdAt)}</span>` : ""}</div>
          <div class="credit-amount"><strong class="${Number(item.amount) > 0 ? "credit-added" : ""}">${Number(item.amount) > 0 ? "+" : ""}${escapeHtml(item.amount)}</strong>
            <span class="small text-secondary d-block">Balance ${escapeHtml(item.balanceAfter)}</span></div>
        </li>`).join("")}</ul>`
      : `<div class="study-empty">${icon("credit-card")}<p class="mb-1 fw-semibold">No credit activity yet</p><p class="text-secondary mb-0">Your transactions will appear here.</p></div>`}
    </section>`;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) navigate("/login");
    else {
      content.textContent = purchase ? "Could not load credit packages." : "Could not load credit activity.";
      showToast(error instanceof Error ? error.message : "Could not load AI credits.");
    }
  }
}

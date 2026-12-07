import { apiGet, ApiError } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, formatQuestionText, questionImage, showToast, watchQuestionImages } from "../dom.js";
import { getSavedItems, toggleSavedItem } from "../savedItems.js";
import { getSavedLessonAudio } from "../questionCache.js";
import { startPaystackCheckout } from "./payment.js";

export async function mountSaved(root, kind) {
  const labels = { slides: "Saved lessons", audio: "Saved audio", questions: "Bookmarked questions" };
  const description = kind === "slides"
    ? "Choose a syllabus topic to open and read its saved lesson."
    : "Saved on this device for your account.";
  root.innerHTML = `<section class="container py-4 py-lg-5"><h1 class="h2 fw-bold">${labels[kind]}</h1>
    <p class="text-secondary">${description}</p><div id="saved-content" role="status">Loading…</div></section>`;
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
        <article class="card border-0 shadow-sm mb-3"><div class="card-body">
          <h2 class="h6 fw-bold">${escapeHtml(item.question.subjectName || item.question.subjectSlug || "UTME")}</h2>
          <div class="question-text mb-3">${formatQuestionText(item.question.question)}</div>
          ${questionImage(item.question)}
          <ul>${Object.entries(item.question.options).filter(([key, value]) => key !== "e" || value.trim()).map(([key, value]) => `<li class="question-text">${escapeHtml(key.toUpperCase())}. ${formatQuestionText(value)}</li>`).join("")}</ul>
          <div class="question-text mb-3"><strong>Correct answer:</strong> ${escapeHtml(String(item.question.answer).toUpperCase())}. ${formatQuestionText(item.question.options[item.question.answer] || "")}</div>
          ${item.question.solution ? `<div class="question-text mb-3">${formatQuestionText(item.question.solution)}</div>` : ""}
          <button type="button" class="btn btn-outline-secondary btn-sm" data-remove="${index}">Remove bookmark</button>
        </div></article>`;
      }).join("") : '<p class="text-secondary">No bookmarked questions yet. Bookmark questions during a mock or while reviewing a result.</p>';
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
          <div class="list-group">
            ${entries.map(({ index, lessonTitle, topicTitle }) => `
              <button type="button" class="list-group-item list-group-item-action text-start" data-open="${index}"
                aria-label="Open saved lesson for ${escapeHtml(topicTitle)}">
                <span class="d-block fw-semibold">${escapeHtml(topicTitle)}</span>
                ${lessonTitle !== topicTitle ? `<span class="small text-secondary">${escapeHtml(lessonTitle)}</span>` : ""}
              </button>`).join("")}
          </div>` : '<p class="text-secondary">No lessons saved yet. Save a lesson while online to read it offline.</p>';
      } else {
        const item = items[selectedIndex];
        const slides = Array.isArray(item.slides) ? item.slides : [];
        const lessonTitle = typeof item.title === "string" && item.title.trim() ? item.title : "Saved lesson";
        const topicTitle = typeof item.topicTitle === "string" && item.topicTitle.trim()
          ? item.topicTitle
          : lessonTitle;
        content.innerHTML = `<article class="card border-0 shadow-sm"><div class="card-body">
          <button type="button" class="btn btn-link px-0 pt-0 mb-3" data-back>Back to saved lessons</button>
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
        <article class="card border-0 shadow-sm mb-3"><div class="card-body">
          <div class="d-flex justify-content-between align-items-center gap-3">
            <h2 class="h6 fw-bold mb-0">${escapeHtml(item.title)}</h2>
            <button type="button" class="btn btn-outline-secondary btn-sm" data-remove="${index}">Remove</button>
          </div>
          <audio class="w-100 mt-3" controls preload="metadata" data-saved-audio="${index}" aria-label="Saved voiceover: ${escapeHtml(item.title)}"></audio>
          <p class="small text-secondary mt-2 mb-0" data-audio-status="${index}" role="status">Loading saved voiceover…</p>
        </div></article>`).join("") : '<p class="text-secondary">No voiceovers saved yet. Save a generated voiceover while online to listen offline.</p>';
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

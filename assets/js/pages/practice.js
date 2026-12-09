import { apiGet, apiGetAudioBlob, apiRequest, ApiError, getApiBaseUrl } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, icon, showToast } from "../dom.js";
import { getSavedItems, toggleSavedItem } from "../savedItems.js";
import { saveLessonAudio } from "../questionCache.js";
import { startGenerationModal } from "../generationProgress.js";
import Choices from "../vendor/choices.js";
import { mountPracticeCbt } from "./practiceCbt.js";

function wrapText(ctx, text, width) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawSlide(canvas, slide, number, total) {
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser cannot render lesson slides.");
  ctx.fillStyle = "#f6f7f3";
  ctx.fillRect(0, 0, 1280, 720);
  ctx.fillStyle = "#153a32";
  ctx.fillRect(0, 0, 1280, 105);
  ctx.fillStyle = "#c6f36a";
  ctx.font = "bold 23px sans-serif";
  ctx.fillText("GOODSCORES PREP", 64, 64);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "right";
  ctx.fillText(`${number} / ${total}`, 1216, 64);
  ctx.textAlign = "left";
  ctx.fillStyle = "#153a32";
  let titleSize = 42;
  do {
    ctx.font = `bold ${titleSize}px sans-serif`;
    if (wrapText(ctx, slide.title, 1140).length <= 2) break;
    titleSize -= 2;
  } while (titleSize > 24);
  const titleLines = wrapText(ctx, slide.title, 1140);
  titleLines.forEach((line, index) => ctx.fillText(line, 64, 165 + index * (titleSize + 5)));
  const hasDiagram = slide.diagram.steps.length > 1;
  const pointWidth = hasDiagram ? 640 : 1100;
  let fontSize = 31;
  let points;
  do {
    ctx.font = `${fontSize}px sans-serif`;
    points = slide.points.map((point) => wrapText(ctx, point, pointWidth - 35));
    if (points.reduce((sum, lines) => sum + lines.length * (fontSize + 8) + 22, 0) <= 400) break;
    fontSize -= 2;
  } while (fontSize > 17);
  let y = 225 + (titleLines.length - 1) * (titleSize + 5);
  for (const lines of points) {
    ctx.fillStyle = "#23594b";
    ctx.fillText("•", 64, y);
    ctx.fillStyle = "#172a26";
    for (const line of lines) {
      ctx.fillText(line, 96, y);
      y += fontSize + 8;
    }
    y += 22;
  }
  if (hasDiagram) {
    const x = 760;
    ctx.fillStyle = "#e8f1df";
    ctx.fillRect(x, 215, 450, 425);
    ctx.fillStyle = "#153a32";
    ctx.font = "bold 22px sans-serif";
    const captions = wrapText(ctx, slide.diagram.caption || "How it works", 400);
    captions.slice(0, 2).forEach((line, index) => ctx.fillText(line, x + 24, 250 + index * 26));
    const stepHeight = 65;
    const startY = 295;
    slide.diagram.steps.forEach((step, index) => {
      const stepY = startY + index * 77;
      ctx.fillStyle = "#153a32";
      ctx.fillRect(x + 24, stepY, 400, stepHeight);
      ctx.fillStyle = "#ffffff";
      ctx.font = "20px sans-serif";
      wrapText(ctx, step, 370).slice(0, 2).forEach((line, row) => ctx.fillText(line, x + 38, stepY + 27 + row * 22));
      if (index < slide.diagram.steps.length - 1) {
        ctx.fillStyle = "#23594b";
        ctx.fillRect(x + 220, stepY + stepHeight, 4, 12);
      }
    });
  }
}

function showPracticeOffline(root) {
  root.innerHTML = `<section class="container py-4 py-lg-5">
    <div class="card border-0 shadow-sm"><div class="card-body p-4 p-md-5">
      <h1 class="h2 fw-bold">Practice needs an internet connection</h1>
      <p class="text-secondary">AI lessons, new voice generation and subject practice are online features. Your saved study materials are still available on this device.</p>
      <div class="d-flex flex-wrap gap-2">
        <a class="btn btn-primary" href="#/saved/slides">Open saved lessons</a>
        <a class="btn btn-outline-success" href="#/saved/audio">Listen to saved voiceovers</a>
        <a class="btn btn-outline-success" href="#/saved/questions">View bookmarked questions</a>
        <a class="btn btn-outline-secondary" href="#/mock">Go to offline mocks</a>
      </div>
      <p class="small text-secondary mt-3 mb-0">Saved audio and lessons are available only if they were saved on this device before going offline.</p>
    </div></div>
  </section>`;
}

export async function mountPractice(root, navigate) {
  if (!navigator.onLine) {
    showPracticeOffline(root);
    return;
  }
  root.innerHTML = `
    <section class="container py-4 py-lg-5">
      <div id="practice-loading" class="practice-loading" role="status" aria-label="Loading practice">
        <img src="./assets/icons/app.svg" alt="" width="64" height="64">
      </div>
      <div id="practice-content" hidden>
        <div id="practice-main">
        <div class="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-4">
          <div><h1 class="h2 fw-bold">Practice and AI tutor</h1>
            <p class="text-secondary mb-2">Take a subject CBT or choose a syllabus topic to create a lesson.</p>
            <a class="btn btn-outline-success btn-sm" href="#/saved/slides">${icon("book-open")} Saved lessons</a></div>
          <div class="card border-0 shadow-sm d-none d-lg-block"><div class="card-body py-2 px-3"><span class="small text-secondary">AI credits</span><strong class="d-block" id="credit-balance">Loading…</strong></div></div>
        </div>
        <div id="practice-catalog-warning" class="alert alert-warning" role="status" hidden>
          Syllabus subjects and topics are not available right now. Please contact support.
        </div>
        <div id="practice-cbt"></div>
        <details class="card border-0 shadow-sm practice-section" id="lesson-section">
        <summary class="practice-section-toggle"><span class="h5 fw-bold mb-0">Create a lesson</span></summary>
        <div class="card-body px-2 px-sm-4 pb-3 pb-sm-4 pt-0">
        <div class="row g-3">
          <div class="col-lg-6">
            <section class="card border-0 shadow-sm mb-3 practice-lesson-card"><div class="card-body p-0 p-sm-4">
              <form id="lesson-form">
                <label class="form-label" id="subject-label" for="practice-subject">Subject</label><select class="form-select" id="practice-subject" required></select>
                <label class="form-label" id="topic-label" for="practice-topic">Syllabus topic</label><select class="form-select" id="practice-topic" required></select>
                <label class="form-label" for="lesson-tier">Lesson depth</label>
                <select class="form-select" id="lesson-tier">
                  <option value="standard">Standard lesson · 25 credits</option>
                  <option value="comprehensive">Comprehensive lesson · 40 credits</option>
                </select>
                <p class="small text-secondary mt-2">Standard covers the essentials; comprehensive adds more depth, examples and exam pitfalls.</p>
                <button class="btn btn-primary w-100" type="submit">Generate lesson · 25 credits</button>
              </form>
              <p class="small text-secondary mt-3 mb-0">AI can make mistakes; check facts against your syllabus and textbooks.</p>
            </div></section>
          </div>
        </div>
        </div></details>
        </div>
        <section id="lesson-screen" hidden>
          <button class="btn btn-link px-0 mb-3" id="back-to-practice" type="button">${icon("arrow-left")} Back to practise</button>
          <section class="card border-0 shadow-sm"><div class="card-body p-3 p-sm-4 p-md-5">
              <div id="lesson-view" hidden>
                <h1 class="h4 fw-bold mb-3" id="lesson-title" tabindex="-1"></h1>
                <div id="lesson-continuous" hidden></div>
                <div id="slide-presentation">
                <canvas id="lesson-slide" class="practice-slide" role="img"></canvas>
                <div id="lesson-slide-mobile" class="practice-slide-mobile"></div>
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-3">
                  <button class="btn btn-outline-success" id="slide-prev" type="button">Previous</button>
                  <span id="slide-position" role="status"></span>
                  <button class="btn btn-outline-success" id="slide-next" type="button">Next</button>
                </div>
                <section class="mt-4" aria-labelledby="slide-notes-title">
                  <h3 class="h6 fw-bold" id="slide-notes-title">Explanation</h3>
                  <p id="slide-notes" class="text-secondary"></p>
                </section>
                </div>
                <section class="border-top pt-3 mt-3">
                  <div id="slide-clarification">
                  <h3 class="h6 fw-bold" id="clarification-title">Explore this slide</h3>
                  <p class="small text-secondary" id="clarification-help">Expand the slide or ask a question. Each response costs 10 credits.</p>
                  <button class="btn btn-outline-success btn-sm" id="expand-slide" type="button" disabled>Explain this slide further · 10 credits</button>
                  <form id="clarification-form" class="mt-3">
                    <label class="form-label" id="clarification-question-label" for="clarification-question">Ask about this slide</label>
                    <textarea class="form-control" id="clarification-question" rows="2" maxlength="600" required></textarea>
                    <button class="btn btn-outline-success btn-sm mt-2" id="ask-clarification" type="submit" disabled>Ask AI · 10 credits</button>
                  </form>
                  </div>
                  <p id="clarification-status" class="small text-secondary mt-2 mb-0" role="status"></p>
                  <button class="btn btn-link btn-sm px-0" id="retry-explanations" type="button" hidden>Retry loading explanations</button>
                  <div id="clarification-results" aria-live="polite"></div>
                </section>
                <div class="d-flex flex-wrap gap-2 mt-3">
                  <button class="btn btn-outline-success" id="save-slides" type="button">Save slides</button>
                  <button class="btn btn-primary" id="export-pptx" type="button">Download PowerPoint</button>
                  <button class="btn btn-primary" id="export-lesson-text" type="button" hidden>Download text</button>
                  <button class="btn btn-outline-success" id="generate-voice" type="button">Generate voiceover · 45 credits</button>
                  <button class="btn btn-outline-secondary" id="save-audio" type="button" hidden>Save audio</button>
                </div>
                <div id="voice-player" class="mt-3" hidden>
                  <p class="small text-secondary mb-2">This voice is AI-generated.</p>
                  <audio controls preload="none" class="w-100"></audio>
                  <a class="btn btn-outline-secondary btn-sm mt-2">Download voiceover</a>
                </div>
              </div>
          </div></section>
        </section>
      </div>
      <dialog class="generation-dialog" id="generation-dialog" aria-labelledby="generation-dialog-title">
        <div class="generation-dialog-content">
          <p class="eyebrow mb-2">AI tutor</p>
          <h2 class="h4 fw-bold" id="generation-dialog-title" tabindex="-1" autofocus>Preparing your content</h2>
          <div class="ai-generation-status mt-3" data-generation-status role="status" aria-live="polite" hidden></div>
          <p class="small text-secondary mt-4 mb-2">Leaving will not cancel the request; credits may still be charged.</p>
          <a class="btn btn-outline-secondary btn-sm" href="#/dashboard">Leave practise</a>
        </div>
      </dialog>
    </section>`;

  const content = root.querySelector("#practice-content");
  const loading = root.querySelector("#practice-loading");
  const practiceMain = root.querySelector("#practice-main");
  const lessonScreen = root.querySelector("#lesson-screen");
  const generationDialog = root.querySelector("#generation-dialog");
  const subject = root.querySelector("#practice-subject");
  const topic = root.querySelector("#practice-topic");
  const tier = root.querySelector("#lesson-tier");
  const form = root.querySelector("#lesson-form");
  const lessonView = root.querySelector("#lesson-view");
  const canvas = root.querySelector("#lesson-slide");
  const mobileSlide = root.querySelector("#lesson-slide-mobile");
  const continuousView = root.querySelector("#lesson-continuous");
  const prev = root.querySelector("#slide-prev");
  const next = root.querySelector("#slide-next");
  const voice = root.querySelector("#generate-voice");
  const player = root.querySelector("#voice-player");
  const expand = root.querySelector("#expand-slide");
  const clarificationForm = root.querySelector("#clarification-form");
  const clarificationQuestion = root.querySelector("#clarification-question");
  const ask = root.querySelector("#ask-clarification");
  const clarificationStatus = root.querySelector("#clarification-status");
  const clarificationResults = root.querySelector("#clarification-results");
  const retryExplanations = root.querySelector("#retry-explanations");
  let catalog;
  let lesson = null;
  let index = 0;
  let pendingLesson = null;
  let pendingVoice = null;
  let explanations = [];
  let explanationsReady = false;
  let explanationsLoading = false;
  let explanationBusy = false;
  let lessonBusy = false;
  let voiceBusy = false;
  let subjectChoices;
  let topicChoices;
  let disposeCbt;
  let stopLessonProgress;
  let stopVoiceProgress;
  let stopClarificationProgress;
  let mounted = true;
  let explanationLoadGeneration = 0;
  const pendingExplanations = new Map();

  const report = (error) => {
    if (error instanceof ApiError && error.status === 401) navigate("/login");
    else showToast(error instanceof Error ? error.message : "The request could not be completed.");
  };
  async function refreshCredits() {
    const data = await apiGet("/api/tutor/credits");
    root.querySelector("#credit-balance").textContent = `${data.balance} credits`;
  }
  function renderExplanationResults(container, partIndex) {
    container.replaceChildren();
    for (const item of explanations.filter((entry) => Number(entry.slideIndex) === partIndex)) {
      const section = document.createElement("section");
      section.className = "border rounded p-3 mt-3";
      const heading = document.createElement("p");
      heading.className = "fw-semibold mb-2";
      heading.textContent = item.mode === "question" ? `Your question: ${item.question}` : "Further explanation";
      const text = document.createElement("p");
      text.className = "mb-0 text-break";
      text.style.whiteSpace = "pre-wrap";
      text.textContent = item.explanation;
      section.append(heading, text);
      if (lesson.format === "continuous" && item.mode === "question") {
        const key = `explanation:${lesson.id}:${item.id}`;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn-outline-success btn-sm mt-2";
        const updateButton = () => {
          const saved = getSavedItems("slides").some((entry) => entry.key === key);
          button.disabled = saved;
          button.textContent = saved ? "Saved to this device" : "Save Dig deeper";
        };
        button.textContent = "Save Dig deeper";
        try {
          updateButton();
        } catch (error) {
          report(error);
        }
        button.addEventListener("click", () => {
          try {
            const topicEntry = catalog.topics.find((entry) => String(entry.id) === String(lesson.topicId));
            if (!topicEntry || typeof topicEntry.title !== "string" || !topicEntry.title.trim()) {
              throw new Error("The lesson topic is unavailable. Could not save this answer.");
            }
            if (!Number.isSafeInteger(Number(item.id)) || Number(item.id) < 1 || typeof item.question !== "string" || !item.question.trim()) {
              throw new Error("The answer is invalid and could not be saved.");
            }
            if (!getSavedItems("slides").some((entry) => entry.key === key)) {
              toggleSavedItem("slides", {
                key,
                format: "dig-deeper",
                title: item.question,
                topicTitle: topicEntry.title,
                sectionTitle: lesson.sections[partIndex].title,
                explanation: item.explanation
              });
            }
            updateButton();
            showToast("Dig deeper saved on this device.", "success");
          } catch (error) {
            report(error);
          }
        });
        section.append(button);
      }
      container.append(section);
    }
  }
  function renderContinuousResults() {
    continuousView.querySelectorAll("[data-section-results]").forEach((container) => {
      renderExplanationResults(container, Number(container.dataset.sectionResults));
    });
  }
  function showSlide() {
    if (lesson.format === "continuous") {
      continuousView.innerHTML = lesson.sections.map((section, sectionIndex) => `
        <section class="border-bottom pb-3 mb-3">
          <h3 class="h5 fw-bold">${escapeHtml(section.title)}</h3>
          <div class="text-break" style="white-space: pre-wrap">${escapeHtml(section.text)}</div>
          <button class="btn btn-outline-success btn-sm mt-2" type="button" data-lesson-section="${sectionIndex}" aria-expanded="false" aria-controls="section-question-form-${sectionIndex}">Dig deeper · 25 credits</button>
          <form id="section-question-form-${sectionIndex}" data-section-form="${sectionIndex}" class="mt-3" hidden>
            <label class="form-label" for="section-question-${sectionIndex}">Ask about this section</label>
            <textarea class="form-control" id="section-question-${sectionIndex}" rows="2" maxlength="600" required></textarea>
            <button class="btn btn-outline-success btn-sm mt-2" type="submit" data-section-submit disabled>Ask AI · 25 credits</button>
            <p class="small text-secondary mt-2 mb-0" data-section-status role="status"></p>
          </form>
          <div data-section-results="${sectionIndex}" aria-live="polite"></div>
        </section>`).join("");
      continuousView.querySelectorAll("[data-lesson-section]").forEach((button) => {
        button.addEventListener("click", () => {
          const sectionForm = continuousView.querySelector(`[data-section-form="${button.dataset.lessonSection}"]`);
          sectionForm.hidden = !sectionForm.hidden;
          button.setAttribute("aria-expanded", String(!sectionForm.hidden));
          if (!sectionForm.hidden) sectionForm.querySelector("textarea").focus();
        });
      });
      continuousView.querySelectorAll("[data-section-form]").forEach((sectionForm) => {
        const input = sectionForm.querySelector("textarea");
        sectionForm.addEventListener("submit", (event) => {
          event.preventDefault();
          const question = input.value.trim();
          if (!question) {
            input.setCustomValidity("Enter a question.");
            input.reportValidity();
            return;
          }
          input.setCustomValidity("");
          const partIndex = Number(sectionForm.dataset.sectionForm);
          void requestExplanation("question", question, partIndex, {
            button: sectionForm.querySelector("[data-section-submit]"),
            input,
            status: sectionForm.querySelector("[data-section-status]"),
            results: continuousView.querySelector(`[data-section-results="${partIndex}"]`)
          });
        });
        input.addEventListener("input", () => input.setCustomValidity(""));
      });
      renderContinuousResults();
      return;
    } else {
      const slide = lesson.slides[index];
      drawSlide(canvas, slide, index + 1, lesson.slides.length);
      canvas.setAttribute("aria-label", `${slide.title}: ${slide.points.join(". ")}${slide.diagram.steps.length ? `. Diagram: ${slide.diagram.steps.join(", then ")}` : ""}`);
      mobileSlide.innerHTML = `
        <h3>${escapeHtml(slide.title)}</h3>
        <ul>${slide.points.map((point) => `<li>${escapeHtml(point)}</li>`).join("")}</ul>
        ${slide.diagram.steps.length > 1 ? `<div class="practice-slide-diagram">
          <h4>${escapeHtml(slide.diagram.caption || "How it works")}</h4>
          <ol>${slide.diagram.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>
        </div>` : ""}`;
      root.querySelector("#slide-position").textContent = `Slide ${index + 1} of ${lesson.slides.length}`;
      root.querySelector("#slide-notes").textContent = slide.narration;
      prev.disabled = explanationBusy || index === 0;
      next.disabled = explanationBusy || index === lesson.slides.length - 1;
    }
    renderExplanationResults(clarificationResults, index);
  }
  function updateExplanationControls() {
    if (!mounted) return;
    expand.disabled = !explanationsReady || explanationBusy || lessonBusy || voiceBusy;
    ask.disabled = !explanationsReady || explanationBusy || lessonBusy || voiceBusy;
    clarificationQuestion.disabled = explanationBusy;
    tier.disabled = explanationBusy || lessonBusy;
    form.querySelector('button[type="submit"]').disabled = explanationBusy || lessonBusy || !subject.value || !topic.value;
    for (const choices of [subjectChoices, topicChoices]) {
      if (!choices) continue;
      if (explanationBusy || lessonBusy) choices.disable();
      else choices.enable();
    }
    voice.disabled = explanationBusy || voiceBusy;
    continuousView.querySelectorAll("[data-section-submit]").forEach((button) => {
      button.disabled = !explanationsReady || explanationBusy || lessonBusy || voiceBusy;
    });
    continuousView.querySelectorAll("[data-section-form] textarea").forEach((input) => { input.disabled = explanationBusy; });
    if (lesson && lesson.format !== "continuous") {
      prev.disabled = explanationBusy || index === 0;
      next.disabled = explanationBusy || index === lesson.slides.length - 1;
    }
  }
  async function loadExplanations(isRetry = false) {
    const lessonId = lesson.id;
    const generation = ++explanationLoadGeneration;
    explanationsReady = false;
    explanationsLoading = true;
    retryExplanations.hidden = !isRetry;
    if (isRetry) {
      retryExplanations.disabled = true;
      setButtonLoading(retryExplanations, true);
    }
    clarificationStatus.textContent = "Loading saved explanations…";
    updateExplanationControls();
    try {
      const data = await apiGet(`/api/tutor/lessons/${lessonId}/explanations`);
      if (generation !== explanationLoadGeneration) return;
      if (!Array.isArray(data.explanations)) throw new Error("Could not load saved explanations.");
      explanations = data.explanations;
      explanationsReady = true;
      retryExplanations.hidden = true;
      clarificationStatus.textContent = "";
      if (lesson.format === "continuous") renderContinuousResults();
      else showSlide();
    } catch (error) {
      if (generation !== explanationLoadGeneration) return;
      clarificationStatus.textContent = "Could not load saved explanations.";
      retryExplanations.hidden = false;
      report(error);
    } finally {
      if (isRetry) {
        retryExplanations.disabled = false;
        setButtonLoading(retryExplanations, false);
      }
      if (generation === explanationLoadGeneration) {
        explanationsLoading = false;
        updateExplanationControls();
      }
    }
  }
  function showLesson(value) {
    explanationLoadGeneration++;
    lesson = value;
    index = 0;
    explanations = [];
    explanationsReady = false;
    clarificationQuestion.value = "";
    pendingVoice = null;
    root.querySelector("#lesson-title").textContent = lesson.title;
    practiceMain.hidden = true;
    lessonScreen.hidden = false;
    lessonView.hidden = false;
    const continuous = lesson.format === "continuous";
    continuousView.hidden = !continuous;
    root.querySelector("#slide-presentation").hidden = continuous;
    root.querySelector("#slide-clarification").hidden = continuous;
    clarificationResults.hidden = continuous;
    root.querySelector("#export-pptx").hidden = continuous;
    root.querySelector("#export-lesson-text").hidden = !continuous;
    voice.hidden = continuous || lesson.hasAudio;
    player.hidden = continuous || !lesson.hasAudio;
    const audioUrl = `${getApiBaseUrl()}/api/tutor/lessons/${lesson.id}/audio`;
    player.querySelector("audio").src = lesson.hasAudio ? audioUrl : "";
    player.querySelector("a").href = `${audioUrl}?download=1`;
    showSlide();
    void loadExplanations();
    try {
      updateSaveButtons();
    } catch (error) {
      report(error);
    }
  }
  function updateSaveButtons() {
    for (const kind of ["slides", "audio"]) {
      const button = root.querySelector(`#save-${kind}`);
      const saved = getSavedItems(kind).some((item) => item.key === String(lesson.id));
      button.textContent = kind === "audio"
        ? saved ? "Download voiceover again" : "Save voiceover offline"
        : saved ? (lesson.format === "continuous" ? "Saved lesson" : "Saved slides") : (lesson.format === "continuous" ? "Save lesson" : "Save slides");
      button.disabled = saved && kind === "slides";
      if (kind === "audio") button.hidden = lesson.format === "continuous" || !lesson.hasAudio;
    }
  }
  function populateTopics() {
    const previousTopic = topic.value;
    const filtered = catalog.topics.filter((item) => String(item.document_id) === subject.value);
    const selected = filtered.some((item) => String(item.id) === previousTopic)
      ? previousTopic : String(filtered[0]?.id ?? "");
    const options = filtered.length
      ? filtered.map((item) => ({
        value: String(item.id), label: `${item.section} · ${item.title}`, selected: String(item.id) === selected
      }))
      : [{ value: "", label: "No topics available", selected: true, placeholder: true }];
    topicChoices.setChoices(options, "value", "label", true, true, true);
    if (topic.value !== previousTopic) pendingLesson = null;
    updateExplanationControls();
  }

  async function requestExplanation(mode, question, partIndex = index, controls = null) {
    if (explanationBusy || !explanationsReady || lessonBusy || voiceBusy) return;
    const request = { lessonId: lesson.id, slideIndex: partIndex, mode, question };
    const key = JSON.stringify(request);
    if (!pendingExplanations.has(key)) pendingExplanations.set(key, crypto.randomUUID());
    explanationBusy = true;
    const button = controls?.button ?? (mode === "expand" ? expand : ask);
    const status = controls?.status ?? clarificationStatus;
    setButtonLoading(button, true);
    status.textContent = "";
    updateExplanationControls();
    let completed = false;
    try {
      stopClarificationProgress = startGenerationModal(generationDialog, "Creating your explanation. Please keep this page open; this may take a few minutes.", 30);
      const data = await apiRequest("/api/tutor/explanations", {
        method: "POST",
        body: {
          ...request,
          ...(lesson.format === "continuous" ? { expectedCost: 25 } : {}),
          requestId: pendingExplanations.get(key)
        }
      });
      if (!mounted) return;
      if (!data.explanation || typeof data.explanation.explanation !== "string") {
        throw new Error("The server returned an invalid explanation.");
      }
      pendingExplanations.delete(key);
      if (!explanations.some((item) => Number(item.id) === Number(data.explanation.id))) {
        explanations.push(data.explanation);
      }
      if (mode === "question") (controls?.input ?? clarificationQuestion).value = "";
      status.textContent = "Explanation ready.";
      if (controls) renderExplanationResults(controls.results, partIndex);
      else showSlide();
      completed = true;
      await refreshCredits();
    } catch (error) {
      if (!mounted) return;
      status.textContent = completed
        ? "Explanation ready, but the credit balance could not be refreshed."
        : "Could not complete the request. Retry the same request to check its result.";
      report(error);
    } finally {
      stopClarificationProgress?.();
      stopClarificationProgress = null;
      explanationBusy = false;
      setButtonLoading(button, false);
      updateExplanationControls();
    }
  }

  try {
    [catalog] = await Promise.all([apiGet("/api/tutor/catalog"), refreshCredits()]);
    if (!catalog || !Array.isArray(catalog.documents) || !Array.isArray(catalog.topics)) {
      throw new Error("The server returned an invalid syllabus catalog.");
    }
    if (!catalog.documents.length || !catalog.topics.length) {
      root.querySelector("#practice-catalog-warning").hidden = false;
      console.error("Syllabus catalog is empty: check the server database imports.");
    }
    const choicesOptions = {
      allowHTML: false,
      shouldSort: false,
      searchResultLimit: -1,
      searchFields: ["label"],
      itemSelectText: "",
      noResultsText: "No matches found"
    };
    const createSearchableChoices = (select, options) => new Choices(select, { ...choicesOptions, ...options });
    disposeCbt = mountPracticeCbt(root.querySelector("#practice-cbt"), catalog, navigate, createSearchableChoices, generationDialog);
    subject.innerHTML = catalog.documents.length
      ? catalog.documents.map((item) => `<option value="${Number(item.id)}">${escapeHtml(item.name)}</option>`).join("")
      : '<option value="">No subjects available</option>';
    subjectChoices = createSearchableChoices(subject, { labelId: "subject-label", searchPlaceholderValue: "Search subjects" });
    topicChoices = createSearchableChoices(topic, { labelId: "topic-label", searchPlaceholderValue: "Search topics or sections" });
    populateTopics();
    form.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.target.matches(".choices__input")) event.preventDefault();
    });
    subject.addEventListener("change", populateTopics);
    topic.addEventListener("change", () => { pendingLesson = null; });
    tier.addEventListener("change", () => {
      pendingLesson = null;
      form.querySelector('button[type="submit"]').textContent = `Generate lesson · ${tier.value === "comprehensive" ? 40 : 25} credits`;
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      lessonBusy = true;
      updateExplanationControls();
      setButtonLoading(button, true);
      button.textContent = "Generating lesson…";
      try {
        stopLessonProgress = startGenerationModal(generationDialog, "Creating your lesson. Please keep this page open; this may take a few minutes.", 60);
        pendingLesson ??= crypto.randomUUID();
        const data = await apiRequest("/api/tutor/lessons", { method: "POST", body: { topicId: Number(topic.value), lessonTier: tier.value, requestId: pendingLesson } });
        if (!mounted) return;
        pendingLesson = null;
        showLesson(data.lesson);
        window.history.replaceState(null, "", `#/practice?lesson=${encodeURIComponent(data.lesson.id)}`);
        await refreshCredits();
      } catch (error) {
        report(error);
      } finally {
        lessonBusy = false;
        updateExplanationControls();
        setButtonLoading(button, false);
        button.textContent = `Generate lesson · ${tier.value === "comprehensive" ? 40 : 25} credits`;
        stopLessonProgress?.();
        stopLessonProgress = null;
        if (mounted && !lessonScreen.hidden) root.querySelector("#lesson-title").focus();
      }
    });
    prev.addEventListener("click", () => { index--; showSlide(); });
    next.addEventListener("click", () => { index++; showSlide(); });
    root.querySelector("#back-to-practice").addEventListener("click", () => {
      player.querySelector("audio").pause();
      lessonScreen.hidden = true;
      practiceMain.hidden = false;
      window.history.replaceState(null, "", "#/practice");
      root.querySelector("#lesson-section").open = true;
      root.querySelector("#lesson-section").querySelector("summary").focus();
    });
    retryExplanations.addEventListener("click", () => {
      if (!explanationsLoading) void loadExplanations(true);
    });
    expand.addEventListener("click", () => { void requestExplanation("expand", ""); });
    clarificationForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const question = clarificationQuestion.value.trim();
      if (!question) {
        clarificationQuestion.setCustomValidity("Enter a question.");
        clarificationQuestion.reportValidity();
        return;
      }
      clarificationQuestion.setCustomValidity("");
      void requestExplanation("question", question);
    });
    clarificationQuestion.addEventListener("input", () => clarificationQuestion.setCustomValidity(""));
    for (const kind of ["slides", "audio"]) {
      root.querySelector(`#save-${kind}`).addEventListener("click", async (event) => {
        const button = event.currentTarget;
        const selectedLesson = lesson;
        if (kind === "audio") {
          button.disabled = true;
          setButtonLoading(button, true);
        }
        try {
          const existing = getSavedItems(kind).find((item) => item.key === String(selectedLesson.id));
          if (existing && kind === "slides" && ((Array.isArray(existing.slides) && existing.slides.length)
            || (Array.isArray(existing.sections) && existing.sections.length))) {
            updateSaveButtons();
            return;
          }
          if (kind === "audio") {
            const audio = await apiGetAudioBlob(`/api/tutor/lessons/${encodeURIComponent(selectedLesson.id)}/audio`);
            await saveLessonAudio(selectedLesson.id, audio);
            if (!existing) toggleSavedItem(kind, { key: String(selectedLesson.id), title: selectedLesson.title });
          } else {
            const topicEntry = catalog.topics.find((entry) => String(entry.id) === String(selectedLesson.topicId));
            const savedSlides = {
              key: String(selectedLesson.id),
              topicTitle: topicEntry?.title || selectedLesson.title,
              title: selectedLesson.title,
              ...(selectedLesson.format === "continuous"
                ? { format: "continuous", sections: selectedLesson.sections }
                : { slides: selectedLesson.slides })
            };
            if (existing) toggleSavedItem(kind, existing);
            toggleSavedItem(kind, savedSlides);
          }
          updateSaveButtons();
          showToast(`${kind === "slides" ? (selectedLesson.format === "continuous" ? "Lesson" : "Slides") : "Voiceover"} saved on this device.`, "success");
        } catch (error) {
          if (mounted) report(error);
        } finally {
          if (kind === "audio") {
            button.disabled = false;
            setButtonLoading(button, false);
          }
        }
      });
    }
    root.querySelector("#export-pptx").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const { default: PptxGenJS } = await import("../vendor/pptx.js");
        const deck = new PptxGenJS();
        deck.layout = "LAYOUT_WIDE";
        deck.title = lesson.title;
        const exportCanvas = document.createElement("canvas");
        lesson.slides.forEach((slide, slideIndex) => {
          drawSlide(exportCanvas, slide, slideIndex + 1, lesson.slides.length);
          deck.addSlide().addImage({ data: exportCanvas.toDataURL("image/png"), x: 0, y: 0, w: 13.333333, h: 7.5 });
        });
        await deck.writeFile({ fileName: "goodscores-lesson.pptx" });
      } catch (error) {
        report(error);
      } finally {
        button.disabled = false;
      }
    });
    root.querySelector("#export-lesson-text").addEventListener("click", () => {
      const text = `${lesson.title}\n\n${lesson.sections.map((section) => `${section.title}\n${section.text}`).join("\n\n")}\n`;
      const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "goodscores-lesson.txt";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    voice.addEventListener("click", async () => {
      voiceBusy = true;
      updateExplanationControls();
      setButtonLoading(voice, true);
      voice.textContent = "Generating voiceover…";
      try {
        stopVoiceProgress = startGenerationModal(generationDialog, "Creating your voiceover. Please keep this page open; this may take a few minutes.", 60);
        pendingVoice ??= crypto.randomUUID();
        const data = await apiRequest("/api/tutor/voice", { method: "POST", body: { lessonId: lesson.id, requestId: pendingVoice } });
        if (!mounted) return;
        showLesson(data.lesson);
        await refreshCredits();
      } catch (error) {
        if (mounted) report(error);
      } finally {
        voiceBusy = false;
        updateExplanationControls();
        setButtonLoading(voice, false);
        voice.textContent = "Generate voiceover · 45 credits";
        stopVoiceProgress?.();
        stopVoiceProgress = null;
      }
    });
    const lessonId = new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("lesson");
    if (lessonId) {
      if (!/^[1-9]\d*$/.test(lessonId)) throw new Error("Invalid lesson identifier.");
      const data = await apiGet(`/api/tutor/lessons/${lessonId}`);
      showLesson(data.lesson);
      root.querySelector("#lesson-section").open = true;
    }
    loading.hidden = true;
    content.hidden = false;
    if (lessonId) root.querySelector("#lesson-title").focus();
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) {
      showPracticeOffline(root);
      return;
    }
    loading.textContent = "Could not load practice. Refresh the page to try again.";
    loading.removeAttribute("aria-label");
    report(error);
  }
  return () => {
    mounted = false;
    stopLessonProgress?.();
    stopVoiceProgress?.();
    stopClarificationProgress?.();
    disposeCbt?.();
    explanationLoadGeneration++;
    subjectChoices?.destroy();
    topicChoices?.destroy();
  };
}

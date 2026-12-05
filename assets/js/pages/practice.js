import { apiGet, apiGetAudioBlob, apiRequest, ApiError, getApiBaseUrl } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, icon, showToast } from "../dom.js";
import { getSavedItems, toggleSavedItem } from "../savedItems.js";
import { saveLessonAudio } from "../questionCache.js";
import { startGenerationProgress } from "../generationProgress.js";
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
      <p class="eyebrow">Offline mode</p>
      <h1 class="h2 fw-bold">Practice needs an internet connection</h1>
      <p class="text-secondary">AI lessons, new voice generation and subject practice are online features. Your saved study materials are still available on this device.</p>
      <div class="d-flex flex-wrap gap-2">
        <a class="btn btn-primary" href="#/saved/slides">Open saved slides</a>
        <a class="btn btn-outline-success" href="#/saved/audio">Listen to saved voiceovers</a>
        <a class="btn btn-outline-success" href="#/saved/questions">View bookmarked questions</a>
        <a class="btn btn-outline-secondary" href="#/mock">Go to offline mocks</a>
      </div>
      <p class="small text-secondary mt-3 mb-0">Saved audio and slides are available only if they were saved on this device before going offline.</p>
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
      <div id="practice-loading" role="status">Loading practice and AI tutor…</div>
      <div id="practice-content" hidden>
        <div class="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-4">
          <div><h1 class="h2 fw-bold">Practice and AI tutor</h1>
            <p class="text-secondary mb-2">Take a subject CBT or choose a syllabus topic to create a lesson.</p>
            <a class="btn btn-outline-success btn-sm" href="#/saved/slides">${icon("book-open")} Saved slides</a></div>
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
          <div class="col-lg-4">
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
              <div id="lesson-generation-status" class="ai-generation-status mt-3" role="status" hidden></div>
              <p class="small text-secondary mt-3 mb-0">AI can make mistakes; check facts against your syllabus and textbooks.</p>
            </div></section>
          </div>
          <div class="col-lg-8">
            <section class="card border-0 shadow-sm practice-lesson-card"><div class="card-body p-0 p-sm-4">
              <div id="lesson-empty" class="text-secondary">Your lesson slides will appear here.</div>
              <div id="lesson-view" hidden>
                <h2 class="h5 fw-bold mb-3" id="lesson-title"></h2>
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
                <section class="border-top pt-3 mt-3" aria-labelledby="clarification-title">
                  <h3 class="h6 fw-bold" id="clarification-title">Explore this slide</h3>
                  <p class="small text-secondary">Expand the slide or ask a question. Each response costs 10 credits.</p>
                  <button class="btn btn-outline-success btn-sm" id="expand-slide" type="button" disabled>Explain this slide further · 10 credits</button>
                  <form id="clarification-form" class="mt-3">
                    <label class="form-label" for="clarification-question">Ask about this slide</label>
                    <textarea class="form-control" id="clarification-question" rows="2" maxlength="600" required></textarea>
                    <button class="btn btn-outline-success btn-sm mt-2" id="ask-clarification" type="submit" disabled>Ask AI · 10 credits</button>
                  </form>
                  <p id="clarification-status" class="small text-secondary mt-2 mb-0" role="status"></p>
                  <div id="clarification-generation-status" class="ai-generation-status mt-2" role="status" hidden></div>
                  <button class="btn btn-link btn-sm px-0" id="retry-explanations" type="button" hidden>Retry loading explanations</button>
                  <div id="clarification-results" aria-live="polite"></div>
                </section>
                <div class="d-flex flex-wrap gap-2 mt-3">
                  <button class="btn btn-outline-success" id="save-slides" type="button">Save slides</button>
                  <button class="btn btn-primary" id="export-pptx" type="button">Download PowerPoint</button>
                  <button class="btn btn-outline-success" id="generate-voice" type="button">Generate voiceover · 45 credits</button>
                  <button class="btn btn-outline-secondary" id="save-audio" type="button" hidden>Save audio</button>
                </div>
                <div id="voice-generation-status" class="ai-generation-status mt-3" role="status" hidden></div>
                <div id="voice-player" class="mt-3" hidden>
                  <p class="small text-secondary mb-2">This voice is AI-generated.</p>
                  <audio controls preload="none" class="w-100"></audio>
                  <a class="btn btn-outline-secondary btn-sm mt-2">Download voiceover</a>
                </div>
              </div>
            </div></section>
          </div>
        </div>
        </div></details>
      </div>
    </section>`;

  const content = root.querySelector("#practice-content");
  const loading = root.querySelector("#practice-loading");
  const subject = root.querySelector("#practice-subject");
  const topic = root.querySelector("#practice-topic");
  const tier = root.querySelector("#lesson-tier");
  const form = root.querySelector("#lesson-form");
  const lessonView = root.querySelector("#lesson-view");
  const canvas = root.querySelector("#lesson-slide");
  const mobileSlide = root.querySelector("#lesson-slide-mobile");
  const prev = root.querySelector("#slide-prev");
  const next = root.querySelector("#slide-next");
  const voice = root.querySelector("#generate-voice");
  const lessonStatus = root.querySelector("#lesson-generation-status");
  const voiceStatus = root.querySelector("#voice-generation-status");
  const player = root.querySelector("#voice-player");
  const expand = root.querySelector("#expand-slide");
  const clarificationForm = root.querySelector("#clarification-form");
  const clarificationQuestion = root.querySelector("#clarification-question");
  const ask = root.querySelector("#ask-clarification");
  const clarificationStatus = root.querySelector("#clarification-status");
  const clarificationProgress = root.querySelector("#clarification-generation-status");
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
  function showSlide() {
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
    clarificationResults.replaceChildren();
    for (const item of explanations.filter((entry) => Number(entry.slideIndex) === index)) {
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
      clarificationResults.append(section);
    }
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
    if (lesson) {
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
      showSlide();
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
    root.querySelector("#lesson-empty").hidden = true;
    lessonView.hidden = false;
    voice.hidden = lesson.hasAudio;
    player.hidden = !lesson.hasAudio;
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
        : saved ? "Saved slides" : "Save slides";
      button.disabled = saved && kind === "slides";
      if (kind === "audio") button.hidden = !lesson.hasAudio;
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

  try {
    [catalog] = await Promise.all([apiGet("/api/tutor/catalog"), refreshCredits()]);
    if (!catalog || !Array.isArray(catalog.documents) || !Array.isArray(catalog.topics)) {
      throw new Error("The server returned an invalid syllabus catalog.");
    }
    if (!catalog.documents.length || !catalog.topics.length) {
      root.querySelector("#practice-catalog-warning").hidden = false;
      console.error("Syllabus catalog is empty: check the server database imports.");
    }
    disposeCbt = mountPracticeCbt(root.querySelector("#practice-cbt"), catalog, navigate);
    subject.innerHTML = catalog.documents.length
      ? catalog.documents.map((item) => `<option value="${Number(item.id)}">${escapeHtml(item.name)}</option>`).join("")
      : '<option value="">No subjects available</option>';
    const choicesOptions = {
      allowHTML: false,
      shouldSort: false,
      searchResultLimit: -1,
      searchFields: ["label"],
      itemSelectText: "",
      noResultsText: "No matches found"
    };
    subjectChoices = new Choices(subject, { ...choicesOptions, labelId: "subject-label", searchPlaceholderValue: "Search subjects" });
    topicChoices = new Choices(topic, { ...choicesOptions, labelId: "topic-label", searchPlaceholderValue: "Search topics or sections" });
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
      stopLessonProgress = startGenerationProgress(lessonStatus, "Creating your lesson. Please keep this page open.", 60);
      try {
        pendingLesson ??= crypto.randomUUID();
        const data = await apiRequest("/api/tutor/lessons", { method: "POST", body: { topicId: Number(topic.value), lessonTier: tier.value, requestId: pendingLesson } });
        pendingLesson = null;
        showLesson(data.lesson);
        await refreshCredits();
      } catch (error) {
        report(error);
      } finally {
        lessonBusy = false;
        updateExplanationControls();
        setButtonLoading(button, false);
        button.textContent = `Generate lesson · ${tier.value === "comprehensive" ? 40 : 25} credits`;
        stopLessonProgress();
        stopLessonProgress = null;
      }
    });
    prev.addEventListener("click", () => { index--; showSlide(); });
    next.addEventListener("click", () => { index++; showSlide(); });
    retryExplanations.addEventListener("click", () => {
      if (!explanationsLoading) void loadExplanations(true);
    });
    async function requestExplanation(mode, question) {
      if (explanationBusy || !explanationsReady) return;
      const request = { lessonId: lesson.id, slideIndex: index, mode, question };
      const key = JSON.stringify(request);
      if (!pendingExplanations.has(key)) pendingExplanations.set(key, crypto.randomUUID());
      explanationBusy = true;
      const button = mode === "expand" ? expand : ask;
      setButtonLoading(button, true);
      clarificationStatus.textContent = "";
      stopClarificationProgress = startGenerationProgress(clarificationProgress, "Creating your explanation…", 30);
      updateExplanationControls();
      let completed = false;
      try {
        const data = await apiRequest("/api/tutor/explanations", {
          method: "POST",
          body: { ...request, requestId: pendingExplanations.get(key) }
        });
        if (!data.explanation || typeof data.explanation.explanation !== "string") {
          throw new Error("The server returned an invalid explanation.");
        }
        pendingExplanations.delete(key);
        if (!explanations.some((item) => Number(item.id) === Number(data.explanation.id))) {
          explanations.push(data.explanation);
        }
        if (mode === "question") clarificationQuestion.value = "";
        clarificationStatus.textContent = "Explanation ready.";
        showSlide();
        completed = true;
        await refreshCredits();
      } catch (error) {
        clarificationStatus.textContent = completed
          ? "Explanation ready, but the credit balance could not be refreshed."
          : "Could not complete the request. Retry the same request to check its result.";
        report(error);
      } finally {
        stopClarificationProgress();
        stopClarificationProgress = null;
        explanationBusy = false;
        setButtonLoading(button, false);
        updateExplanationControls();
      }
    }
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
          if (existing && kind === "slides" && Array.isArray(existing.slides) && existing.slides.length) {
            updateSaveButtons();
            return;
          }
          if (kind === "audio") {
            const audio = await apiGetAudioBlob(`/api/tutor/lessons/${encodeURIComponent(selectedLesson.id)}/audio`);
            await saveLessonAudio(selectedLesson.id, audio);
            if (!existing) toggleSavedItem(kind, { key: String(selectedLesson.id), title: selectedLesson.title });
          } else {
            const savedSlides = {
              key: String(selectedLesson.id),
              title: selectedLesson.title,
              slides: selectedLesson.slides
            };
            if (existing) toggleSavedItem(kind, existing);
            toggleSavedItem(kind, savedSlides);
          }
          updateSaveButtons();
          showToast(`${kind === "slides" ? "Slides" : "Voiceover"} saved on this device.`, "success");
        } catch (error) {
          report(error);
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
    voice.addEventListener("click", async () => {
      voiceBusy = true;
      updateExplanationControls();
      setButtonLoading(voice, true);
      voice.textContent = "Generating voiceover…";
      stopVoiceProgress = startGenerationProgress(voiceStatus, "Creating your voiceover. Please keep this page open.", 60);
      try {
        pendingVoice ??= crypto.randomUUID();
        const data = await apiRequest("/api/tutor/voice", { method: "POST", body: { lessonId: lesson.id, requestId: pendingVoice } });
        showLesson(data.lesson);
        await refreshCredits();
      } catch (error) {
        report(error);
      } finally {
        voiceBusy = false;
        updateExplanationControls();
        setButtonLoading(voice, false);
        voice.textContent = "Generate voiceover · 45 credits";
        stopVoiceProgress();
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
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) {
      showPracticeOffline(root);
      return;
    }
    loading.textContent = "Could not load practice. Refresh the page to try again.";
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

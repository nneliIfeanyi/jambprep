import { ApiError, apiGet, apiRequest } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, showToast } from "../dom.js";
import { createActiveExam, getActiveExam } from "../questionCache.js";
import { startGenerationProgress } from "../generationProgress.js";

export function mountPracticeCbt(root, catalog, navigate, createSearchableChoices) {
  root.innerHTML = `
    <details class="card border-0 shadow-sm mb-4 practice-section">
      <summary class="practice-section-toggle"><span class="h5 fw-bold mb-0">CBT Practise</span></summary>
      <div class="card-body px-4 pb-4 pt-0">
      <p class="text-secondary">Generation is free while your AI credit balance is at least 50; no credits are deducted.</p>
      <form id="cbt-form">
        <div class="row g-3">
          <div class="col-md-6"><label class="form-label" id="cbt-subject-label" for="cbt-subject">Subject</label><select class="form-select" id="cbt-subject" required></select></div>
          <div class="col-md-6"><label class="form-label" id="cbt-topic-label" for="cbt-topic">Syllabus topic</label><select class="form-select" id="cbt-topic" required></select></div>
          <div class="col-md-6"><label class="form-label" id="cbt-subtopic-label" for="cbt-subtopic">Subtopic (optional)</label><select class="form-select" id="cbt-subtopic" disabled></select></div>
          <div class="col-sm-3"><label class="form-label" for="cbt-count">Questions</label><input class="form-control" id="cbt-count" type="number" min="20" max="60" step="1" value="20" required></div>
          <div class="col-sm-3"><label class="form-label" for="cbt-duration">Minutes</label><input class="form-control" id="cbt-duration" type="number" min="10" max="60" step="1" value="30" required></div>
        </div>
        <button class="btn btn-primary mt-3" type="submit">Generate and start practice</button>
        <button class="btn btn-link mt-3" id="cbt-retry-subtopics" type="button" hidden>Retry loading subtopics</button>
        <p class="small text-secondary mt-2 mb-0">The timer starts after generation. You can leave and resume, but the timer keeps running.</p>
        <p id="cbt-status" class="small text-secondary mt-2 mb-0" role="status" aria-live="polite"></p>
        <div id="cbt-generation-status" class="ai-generation-status mt-2" role="status" hidden></div>
      </form>
    </div></details>`;
  const form = root.querySelector("#cbt-form");
  const subject = root.querySelector("#cbt-subject");
  const topic = root.querySelector("#cbt-topic");
  const subtopic = root.querySelector("#cbt-subtopic");
  const count = root.querySelector("#cbt-count");
  const duration = root.querySelector("#cbt-duration");
  const status = root.querySelector("#cbt-status");
  const progress = root.querySelector("#cbt-generation-status");
  const submit = form.querySelector('button[type="submit"]');
  const retrySubtopics = root.querySelector("#cbt-retry-subtopics");
  const subjectChoices = createSearchableChoices(subject, { labelId: "cbt-subject-label", searchPlaceholderValue: "Search subjects" });
  const topicChoices = createSearchableChoices(topic, { labelId: "cbt-topic-label", searchPlaceholderValue: "Search topics or sections" });
  const subtopicChoices = createSearchableChoices(subtopic, { labelId: "cbt-subtopic-label", searchPlaceholderValue: "Search subtopics" });
  let mounted = true;
  let subtopicGeneration = 0;
  let pendingRequest = null;
  let generating = false;
  let stopProgress;

  const report = (error) => {
    if (error instanceof ApiError && error.status === 401) navigate("/login");
    else showToast(error instanceof Error ? error.message : "Could not prepare practice.");
  };
  subject.innerHTML = catalog.documents.length
    ? catalog.documents.map((item) => `<option value="${Number(item.id)}">${escapeHtml(item.name)}</option>`).join("")
    : '<option value="">No subjects available</option>';

  async function loadSubtopics(isRetry = false) {
    const generation = ++subtopicGeneration;
    subtopic.disabled = true;
    subtopicChoices.disable();
    submit.disabled = true;
    retrySubtopics.hidden = !isRetry;
    subtopicChoices.setChoices(
      [{ value: "", label: "Loading subtopics…", selected: true, placeholder: true }],
      "value", "label", true, true, true
    );
    if (!topic.value) {
      subtopicChoices.setChoices(
        [{ value: "", label: "No topic selected", selected: true, placeholder: true }],
        "value", "label", true, true, true
      );
      return;
    }
    try {
      const data = await apiGet(`/api/tutor/topics/${encodeURIComponent(topic.value)}/subtopics`);
      if (!mounted || generation !== subtopicGeneration) return;
      if (!Array.isArray(data.subtopics)) throw new Error("Could not load syllabus subtopics.");
      subtopicChoices.setChoices([
        { value: "", label: "All subtopics in this topic", selected: true, placeholder: true },
        ...data.subtopics.map((item) => ({ value: String(Number(item.id)), label: item.text }))
      ], "value", "label", true, true, true);
      subtopic.disabled = false;
      subtopicChoices.enable();
      submit.disabled = generating;
      retrySubtopics.hidden = true;
      status.textContent = "";
    } catch (error) {
      if (!mounted || generation !== subtopicGeneration) return;
      subtopicChoices.setChoices(
        [{ value: "", label: "Subtopics unavailable", selected: true, placeholder: true }],
        "value", "label", true, true, true
      );
      status.textContent = "Could not load subtopics. Retry or choose another topic.";
      retrySubtopics.hidden = false;
      report(error);
    }
  }

  function populateTopics() {
    pendingRequest = null;
    const topics = catalog.topics.filter((item) => String(item.document_id) === subject.value);
    topicChoices.setChoices(topics.length
      ? topics.map((item) => ({
        value: String(Number(item.id)),
        label: `${item.section} · ${item.title}`
      }))
      : [{ value: "", label: "No topics available", selected: true, placeholder: true }],
    "value", "label", true, true, true);
    void loadSubtopics();
  }
  subject.addEventListener("change", populateTopics);
  retrySubtopics.addEventListener("click", async () => {
    retrySubtopics.disabled = true;
    setButtonLoading(retrySubtopics, true);
    try {
      await loadSubtopics(true);
    } finally {
      retrySubtopics.disabled = false;
      setButtonLoading(retrySubtopics, false);
    }
  });
  topic.addEventListener("change", () => { pendingRequest = null; void loadSubtopics(); });
  subtopic.addEventListener("change", () => { pendingRequest = null; });
  count.addEventListener("input", () => { pendingRequest = null; });
  form.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.matches(".choices__input")) event.preventDefault();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (generating || !form.reportValidity()) return;
    const questionCount = Number(count.value);
    const durationMinutes = Number(duration.value);
    if (!Number.isInteger(questionCount) || questionCount < 20 || questionCount > 60
      || !Number.isInteger(durationMinutes) || durationMinutes < 10 || durationMinutes > 60) {
      showToast("Choose 20–60 questions and 10–60 minutes.");
      return;
    }
    generating = true;
    for (const control of form.elements) control.disabled = true;
    subjectChoices.disable();
    topicChoices.disable();
    subtopicChoices.disable();
    setButtonLoading(submit, true);
    status.textContent = "";
    try {
      const activeExam = await getActiveExam();
      if (!mounted) return;
      if (activeExam) {
        showToast("Resume your active exam before starting another.");
        window.GOODSCORES_EXAM_LOCKED = true;
        navigate("/mock/exam");
        return;
      }
      pendingRequest ??= crypto.randomUUID();
      stopProgress = startGenerationProgress(progress, "Generating your questions. Please keep this page open; this may take a few minutes.", 60 + questionCount * 2);
      const response = await apiRequest("/api/tutor/practice", {
        method: "POST",
        body: { topicId: Number(topic.value), subtopicId: subtopic.value ? Number(subtopic.value) : null, questionCount, requestId: pendingRequest }
      });
      if (!mounted) return;
      if (!Array.isArray(response.questions) || response.questions.length !== questionCount) {
        throw new Error("The generated practice set has an invalid question count.");
      }
      await createActiveExam({ mode: "practice", questions: response.questions, durationMinutes });
      pendingRequest = null;
      window.GOODSCORES_EXAM_LOCKED = true;
      navigate("/mock/exam");
    } catch (error) {
      if (mounted) report(error);
    } finally {
      stopProgress?.();
      stopProgress = null;
      generating = false;
      setButtonLoading(submit, false);
      if (mounted) {
        for (const control of form.elements) control.disabled = false;
        subjectChoices.enable();
        topicChoices.enable();
        subtopicChoices.enable();
        status.textContent = "";
      }
    }
  });
  populateTopics();
  return () => {
    mounted = false;
    subtopicGeneration++;
    stopProgress?.();
    subjectChoices.destroy();
    topicChoices.destroy();
    subtopicChoices.destroy();
  };
}

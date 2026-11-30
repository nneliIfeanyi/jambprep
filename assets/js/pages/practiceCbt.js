import { ApiError, apiGet, apiRequest } from "../api.js";
import { escapeHtml, showToast } from "../dom.js";
import { createActiveExam, getActiveExam } from "../questionCache.js";

export function mountPracticeCbt(root, catalog, navigate) {
  root.innerHTML = `
    <section class="card border-0 shadow-sm mb-4"><div class="card-body p-4">
      <h2 class="h5 fw-bold">AI subject CBT practice</h2>
      <p class="text-secondary">Generate original UTME-style questions for one subject and topic. Generation is free while your AI credit balance is at least 50; no credits are deducted.</p>
      <p class="small text-secondary">AI can make mistakes. Imported syllabus material may need review; check questions and explanations against trusted sources.</p>
      <form id="cbt-form">
        <div class="row g-3">
          <div class="col-md-6"><label class="form-label" for="cbt-subject">Subject</label><select class="form-select" id="cbt-subject" required></select></div>
          <div class="col-md-6"><label class="form-label" for="cbt-topic">Syllabus topic</label><select class="form-select" id="cbt-topic" required></select></div>
          <div class="col-md-6"><label class="form-label" for="cbt-subtopic">Subtopic (optional)</label><select class="form-select" id="cbt-subtopic" disabled></select></div>
          <div class="col-sm-3"><label class="form-label" for="cbt-count">Questions</label><input class="form-control" id="cbt-count" type="number" min="20" max="60" step="1" value="20" required></div>
          <div class="col-sm-3"><label class="form-label" for="cbt-duration">Minutes</label><input class="form-control" id="cbt-duration" type="number" min="10" max="60" step="1" value="30" required></div>
        </div>
        <button class="btn btn-primary mt-3" type="submit">Generate and start practice</button>
        <button class="btn btn-link mt-3" id="cbt-retry-subtopics" type="button" hidden>Retry loading subtopics</button>
        <p class="small text-secondary mt-2 mb-0">The timer starts after generation. You can leave and resume, but the timer keeps running.</p>
        <p id="cbt-status" class="small text-secondary mt-2 mb-0" role="status" aria-live="polite"></p>
      </form>
    </div></section>`;
  const form = root.querySelector("#cbt-form");
  const subject = root.querySelector("#cbt-subject");
  const topic = root.querySelector("#cbt-topic");
  const subtopic = root.querySelector("#cbt-subtopic");
  const count = root.querySelector("#cbt-count");
  const duration = root.querySelector("#cbt-duration");
  const status = root.querySelector("#cbt-status");
  const submit = form.querySelector('button[type="submit"]');
  const retrySubtopics = root.querySelector("#cbt-retry-subtopics");
  let mounted = true;
  let subtopicGeneration = 0;
  let pendingRequest = null;
  let generating = false;

  const report = (error) => {
    if (error instanceof ApiError && error.status === 401) navigate("/login");
    else showToast(error instanceof Error ? error.message : "Could not prepare practice.");
  };
  subject.innerHTML = catalog.documents.length
    ? catalog.documents.map((item) => `<option value="${Number(item.id)}">${escapeHtml(item.name)}</option>`).join("")
    : '<option value="">No subjects available</option>';

  async function loadSubtopics() {
    const generation = ++subtopicGeneration;
    subtopic.disabled = true;
    submit.disabled = true;
    retrySubtopics.hidden = true;
    subtopic.innerHTML = '<option value="">Loading subtopics…</option>';
    if (!topic.value) {
      subtopic.innerHTML = '<option value="">No topic selected</option>';
      return;
    }
    try {
      const data = await apiGet(`/api/tutor/topics/${encodeURIComponent(topic.value)}/subtopics`);
      if (!mounted || generation !== subtopicGeneration) return;
      if (!Array.isArray(data.subtopics)) throw new Error("Could not load syllabus subtopics.");
      subtopic.innerHTML = '<option value="">All subtopics in this topic</option>'
        + data.subtopics.map((item) => `<option value="${Number(item.id)}">${escapeHtml(item.text)}</option>`).join("");
      subtopic.disabled = false;
      submit.disabled = generating;
      status.textContent = "";
    } catch (error) {
      if (!mounted || generation !== subtopicGeneration) return;
      subtopic.innerHTML = '<option value="">Subtopics unavailable</option>';
      status.textContent = "Could not load subtopics. Retry or choose another topic.";
      retrySubtopics.hidden = false;
      report(error);
    }
  }

  function populateTopics() {
    pendingRequest = null;
    const topics = catalog.topics.filter((item) => String(item.document_id) === subject.value);
    topic.innerHTML = topics.length
      ? topics.map((item) => `<option value="${Number(item.id)}">${escapeHtml(item.section)} · ${escapeHtml(item.title)}</option>`).join("")
      : '<option value="">No topics available</option>';
    void loadSubtopics();
  }
  subject.addEventListener("change", populateTopics);
  retrySubtopics.addEventListener("click", () => { void loadSubtopics(); });
  topic.addEventListener("change", () => { pendingRequest = null; void loadSubtopics(); });
  subtopic.addEventListener("change", () => { pendingRequest = null; });
  count.addEventListener("input", () => { pendingRequest = null; });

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
    status.textContent = "Generating your questions. Please keep this page open; this may take a few minutes.";
    try {
      const activeExam = await getActiveExam();
      if (activeExam) {
        showToast("Resume your active exam before starting another.");
        window.GOODSCORES_EXAM_LOCKED = true;
        navigate("/mock/exam");
        return;
      }
      pendingRequest ??= crypto.randomUUID();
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
      generating = false;
      if (mounted) {
        for (const control of form.elements) control.disabled = false;
        status.textContent = "";
      }
    }
  });
  populateTopics();
  return () => { mounted = false; subtopicGeneration++; };
}

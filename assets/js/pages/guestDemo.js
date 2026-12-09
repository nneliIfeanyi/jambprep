import { apiGet } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { clearLegacyGuestDemo, createActiveExam, getActiveExam } from "../questionCache.js";
import { escapeHtml, icon, showToast } from "../dom.js";

export async function mountGuestDemo(root, navigate) {
  root.innerHTML = `
    <section class="container py-5">
      <div class="row justify-content-center"><div class="col-lg-8">
        <div class="card border-0 shadow-sm"><div class="card-body p-4 p-md-5">
          <h1 class="h2 fw-bold">Try a 7-question demo</h1>
          <p class="text-secondary">Choose a subject and try 7 past UTME questions</p>
          <div id="guest-demo-loading" role="status">Loading available subjects…</div>
          <div id="guest-demo-content" hidden>
            <label class="form-label fw-semibold w-100" for="guest-demo-subject">Subject
              <select class="form-select mt-1" id="guest-demo-subject"></select>
            </label>
            <div class="d-flex flex-wrap gap-2 mt-3">
              <button class="btn btn-primary" id="start-guest-demo" type="button">${icon("circle-play")} Start free demo</button>
              <a class="btn btn-outline-secondary" href="#/">${icon("arrow-left")} Back to home</a>
            </div>
          </div>
          <div id="guest-demo-error" class="text-danger" role="alert" hidden></div>
          <button class="btn btn-outline-secondary mt-3" id="retry-guest-demo" type="button" hidden>Try again</button>
        </div></div>
      </div></div>
    </section>`;

  const loading = root.querySelector("#guest-demo-loading");
  const content = root.querySelector("#guest-demo-content");
  const errorMessage = root.querySelector("#guest-demo-error");
  const retry = root.querySelector("#retry-guest-demo");
  const select = root.querySelector("#guest-demo-subject");
  const button = root.querySelector("#start-guest-demo");
  let subjects = [];

  const loadSubjects = async () => {
    loading.hidden = false;
    content.hidden = true;
    errorMessage.hidden = true;
    retry.hidden = true;
    try {
      try {
        await clearLegacyGuestDemo();
      } catch (error) {
        console.error("Could not clear previous guest demo data.", error);
        showToast("Previous demo data could not be cleared from this browser.", "warning");
      }
      const response = await apiGet("/api/questions/guest-demo/subjects");
      if (!Array.isArray(response?.subjects) || response.subjects.some((subject) =>
        !/^[a-z0-9-]{1,50}$/.test(subject?.slug) || typeof subject.name !== "string" || !subject.name.trim())
        || new Set(response.subjects.map((subject) => subject.slug)).size !== response.subjects.length) {
        throw new Error("The server returned an invalid subject list.");
      }
      subjects = response.subjects;
      if (!subjects.length) throw new Error("No guest demo subjects are available yet. Please try again later.");
      select.innerHTML = subjects.map((subject) => `<option value="${escapeHtml(subject.slug)}">${escapeHtml(subject.name)}</option>`).join("");
      content.hidden = false;
    } catch (error) {
      errorMessage.textContent = error instanceof Error ? error.message : "Could not load demo subjects.";
      errorMessage.hidden = false;
      retry.hidden = false;
    } finally {
      loading.hidden = true;
    }
  };
  retry.addEventListener("click", loadSubjects);
  button.addEventListener("click", async () => {
    button.disabled = true;
    setButtonLoading(button, true);
    try {
      const active = await getActiveExam({ guest: true });
      if (!active) {
        const subject = subjects.find((item) => item.slug === select.value);
        if (!subject) throw new Error("Choose an available subject.");
        const response = await apiGet(`/api/questions/guest-demo?subject=${encodeURIComponent(subject.slug)}`);
        if (response?.subjectSlug !== subject.slug || response.subjectName !== subject.name
          || !Number.isInteger(response.year) || response.year < 1988 || response.year > new Date().getFullYear() + 1
          || !Array.isArray(response.questions) || response.questions.length !== 7
          || new Set(response.questions.map((question) => question.id)).size !== 7) {
          throw new Error("The server returned an invalid demo.");
        }
        const questions = response.questions.map((question) => ({
          ...question, subjectSlug: subject.slug, subjectName: subject.name
        }));
        await createActiveExam({ mode: "demo", year: response.year, questions, guest: true });
      }
      window.GOODSCORES_EXAM_LOCKED = true;
      window.GOODSCORES_EXAM_ROUTE = "/demo/exam";
      navigate("/demo/exam");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not start the demo.");
    } finally {
      button.disabled = false;
      setButtonLoading(button, false);
    }
  });
  await loadSubjects();
}

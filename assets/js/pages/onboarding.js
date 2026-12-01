import { ApiError, apiGet, apiRequest } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, icon, showToast } from "../dom.js";

export async function mountOnboarding(root, navigate) {
  root.innerHTML = `
    <section class="container py-5">
      <div class="row justify-content-center">
        <div class="col-lg-9">
          <div class="card border-0 shadow-sm">
            <div class="card-body p-4 p-md-5">
              <p class="eyebrow">Your UTME setup</p>
              <h1 class="h2 fw-bold">Choose your four subjects</h1>
              <p class="text-secondary">Use of English is required. Your choices are saved to your account and used for each year-specific mock.</p>
              <div class="text-secondary" id="subjects-loading" role="status">Loading subjects…</div>
              <form id="subjects-form" hidden>
                <fieldset>
                  <legend class="fs-6 fw-semibold">Select exactly four subjects</legend>
                  <div class="row g-3 mt-1" id="subject-list"></div>
                </fieldset>
                <div class="d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-3 mt-4">
                  <span class="small text-secondary" id="selection-count" aria-live="polite">0 of 4 selected</span>
                  <button class="btn btn-primary btn-lg" id="save-subjects" type="submit" disabled>${icon("save")} Save subjects</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;

  const loading = root.querySelector("#subjects-loading");
  const form = root.querySelector("#subjects-form");
  const list = root.querySelector("#subject-list");
  const count = root.querySelector("#selection-count");
  const saveButton = root.querySelector("#save-subjects");

  try {
    const [catalog, profile] = await Promise.all([
      apiGet("/api/catalog/subjects"),
      apiGet("/api/auth/me")
    ]);

    if (!profile.user || !Array.isArray(profile.subjects)) {
      throw new Error("Could not load your account details.");
    }

    const subjects = catalog.subjects;
    if (!Array.isArray(subjects) || !subjects.some((subject) => subject.slug === "english")) {
      throw new Error("The subject list is missing Use of English.");
    }

    const selected = new Set(profile.subjects.map((subject) => subject.slug));
    if (selected.size === 0) {
      selected.add("english");
    }

    list.innerHTML = subjects.map((subject) => {
      const slug = escapeHtml(subject.slug);
      const name = escapeHtml(subject.name);
      const checked = selected.has(subject.slug);
      const required = subject.slug === "english";
      return `
        <div class="col-sm-6 col-lg-4">
          <label class="subject-choice d-flex align-items-center gap-3 p-3 rounded-3 h-100 ${checked ? "is-selected" : ""}" for="subject-${slug}">
            <input class="form-check-input m-0" id="subject-${slug}" type="checkbox" value="${slug}" ${checked ? "checked" : ""} ${required ? "disabled" : ""}>
            <span class="fw-medium">${name}${required ? '<span class="d-block small text-secondary">Required</span>' : ""}</span>
          </label>
        </div>
      `;
    }).join("");

    loading.hidden = true;
    form.hidden = false;

    const updateSelectionState = () => {
      const checked = [...form.querySelectorAll('input[type="checkbox"]:checked')];
      count.textContent = `${checked.length} of 4 selected`;
      saveButton.disabled = checked.length !== 4;

      for (const input of form.querySelectorAll('input[type="checkbox"]:not(:disabled)')) {
        input.disabled = checked.length >= 4 && !input.checked;
      }
      for (const input of form.querySelectorAll('input[type="checkbox"]')) {
        input.closest(".subject-choice").classList.toggle("is-selected", input.checked);
      }
    };

    form.addEventListener("change", (event) => {
      if (event.target.matches('input[type="checkbox"]')) {
        updateSelectionState();
      }
    });

    updateSelectionState();

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const subjectSlugs = [...form.querySelectorAll('input[type="checkbox"]:checked')]
        .map((input) => input.value);
      if (subjectSlugs.length !== 4) {
        showToast("Choose exactly four subjects, including Use of English.");
        return;
      }

      saveButton.disabled = true;
      setButtonLoading(saveButton, true);
      saveButton.textContent = "Saving…";
      try {
        await apiRequest("/api/onboarding/subjects", {
          method: "PUT",
          body: { subjectSlugs }
        });
        showToast("Your subject combination is saved.", "success");
        navigate("/dashboard");
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not save your subjects.");
      } finally {
        setButtonLoading(saveButton, false);
        saveButton.innerHTML = `${icon("save")} Save subjects`;
        updateSelectionState();
      }
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      navigate("/login");
      return;
    }
    loading.hidden = true;
    showToast(error instanceof Error ? error.message : "Could not load the subject list.");
  }
}

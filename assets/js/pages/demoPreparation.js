import { ApiError, apiGet, apiRequest } from "../api.js";
import { createActiveExam, getActiveExam } from "../questionCache.js";
import {
  canPromptPwaInstall,
  clearPwaInstallationConfirmation,
  confirmPwaInstallation,
  hasPwaInstallationConfirmation,
  isInstalledPwa,
  openInstalledPwa,
  onPwaInstallStateChange,
  promptPwaInstall
} from "../pwa.js";
import { escapeHtml, icon, showToast } from "../dom.js";

export async function mountDemoPreparation(root, navigate) {
  root.innerHTML = `
    <section class="container py-5">
      <div class="row justify-content-center">
        <div class="col-lg-8">
          <div class="text-secondary" id="demo-loading" role="status">Loading your saved subjects…</div>
          <div id="demo-content" hidden></div>
        </div>
      </div>
    </section>
  `;

  const loading = root.querySelector("#demo-loading");
  const content = root.querySelector("#demo-content");

  try {
    const profile = await apiGet("/api/auth/me", { refresh: true });
    if (!profile.user || !Array.isArray(profile.subjects)) {
      throw new Error("Could not load your account details.");
    }
    if (!profile.onboardingComplete) {
      navigate("/onboarding");
      return;
    }
    if (profile.user.accessExpiresAt !== null && typeof profile.user.accessExpiresAt !== "string") {
      throw new Error("Could not load your subscription status.");
    }
    if (profile.user.accessExpiresAt !== null) {
      showToast("The free demo is available only before your first mock subscription.", "warning");
      navigate("/mock");
      return;
    }

    content.innerHTML = `
      <div class="card border-0 shadow-sm">
        <div class="card-body p-4 p-md-5">
          <p class="eyebrow">Free mock demo</p>
          <h1 class="h2 fw-bold">Try a 7-question demo</h1>
          <p class="text-secondary">Choose one of your saved subjects. Each demo attempt contains no more than 7 questions, and you can start another attempt later.</p>
          <div class="alert alert-info" role="note">
            Timed and demo exam screens open only in the installed app. Leaving or hiding an active exam submits that attempt.
          </div>
          <div class="d-flex flex-column flex-sm-row gap-2 mb-3">
            <label class="form-label fw-semibold flex-grow-1" for="demo-subject">
              Subject
              <select class="form-select mt-1" id="demo-subject">
                ${profile.subjects.map((subject) => `<option value="${escapeHtml(subject.slug)}">${escapeHtml(subject.name)}</option>`).join("")}
              </select>
            </label>
            <button class="btn btn-primary align-self-sm-end" id="start-demo" type="button">${icon("circle-play")} Start free demo</button>
          </div>
          <button class="btn btn-outline-success btn-sm" id="install-demo-app" type="button">${icon("download")} Install GoodScores Prep</button>
          <button class="btn btn-link btn-sm" id="confirm-demo-app-installed" type="button">I’ve already installed it</button>
          <button class="btn btn-link btn-sm" id="reset-demo-app-installed" type="button" hidden>Show install help</button>
          <p class="small text-secondary mt-2" id="demo-pwa-status" role="status" aria-live="polite"></p>
          <a class="btn btn-outline-secondary mt-3" href="#/mock">${icon("arrow-left")} Back to mock</a>
        </div>
      </div>
    `;

    const startButton = content.querySelector("#start-demo");
    const installButton = content.querySelector("#install-demo-app");
    const confirmInstallButton = content.querySelector("#confirm-demo-app-installed");
    const resetInstallButton = content.querySelector("#reset-demo-app-installed");
    const pwaStatus = content.querySelector("#demo-pwa-status");
    const updateInstallState = () => {
      const standalone = isInstalledPwa();
      const installed = hasPwaInstallationConfirmation();
      const startLabel = standalone
        ? "Start free demo"
        : installed ? "Open installed app to start" : "Install app to start";
      startButton.innerHTML = `${icon(standalone || installed ? "circle-play" : "download")} ${startLabel}`;
      pwaStatus.textContent = standalone
        ? "Installed app detected. Your demo can start here."
        : installed
          ? "Installation recorded. Open GoodScores Prep from its app icon to start the demo."
          : "Install the app, then reopen it from your home screen or app launcher. On iPhone or iPad, use Share > Add to Home Screen.";
      installButton.hidden = installed;
      confirmInstallButton.hidden = installed;
      resetInstallButton.hidden = !installed || standalone;
    };
    updateInstallState();
    const unsubscribePwa = onPwaInstallStateChange(updateInstallState);
    window.addEventListener("hashchange", unsubscribePwa, { once: true });

    confirmInstallButton.addEventListener("click", () => {
      try {
        confirmPwaInstallation();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not save the installation confirmation.");
      }
    });
    resetInstallButton.addEventListener("click", () => {
      try {
        clearPwaInstallationConfirmation();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not reset the installation status.");
      }
    });

    installButton.addEventListener("click", async () => {
      if (!canPromptPwaInstall()) {
        pwaStatus.textContent = "Use your browser’s Install app or Add to Home Screen option, then reopen GoodScores Prep from its app icon.";
        return;
      }
      try {
        const outcome = await promptPwaInstall();
        if (outcome === "accepted") {
          confirmPwaInstallation();
          pwaStatus.textContent = "Installation accepted. Reopen GoodScores Prep from its app icon before starting the demo.";
        } else {
          pwaStatus.textContent = "Installation was dismissed. Install the app before starting the demo.";
        }
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not open the installation prompt.");
      }
    });

    startButton.addEventListener("click", async () => {
      if (!isInstalledPwa()) {
        if (hasPwaInstallationConfirmation()) {
          pwaStatus.textContent = "If the app does not open, launch GoodScores Prep from its app icon. Your browser may ask for permission.";
          try {
            openInstalledPwa("demo");
          } catch (error) {
            showToast(error instanceof Error ? error.message : "Could not open the installed app.");
          }
        } else {
          showToast("Install and open GoodScores Prep as an app before starting the demo.");
        }
        return;
      }

      startButton.disabled = true;
      try {
        const activeExam = await getActiveExam();
        if (activeExam) {
          window.GOODSCORES_EXAM_LOCKED = true;
          navigate("/mock/exam");
          return;
        }

        const subjectSlug = content.querySelector("#demo-subject").value;
        const response = await apiRequest("/api/questions/demo", {
          method: "POST",
          body: { subjectSlug }
        });
        if (response.subjectSlug !== subjectSlug || !Number.isInteger(response.year)
          || !Array.isArray(response.questions) || response.questions.length < 1
          || response.questions.length > 7
          || new Set(response.questions.map((question) => question.id)).size !== response.questions.length) {
          throw new Error("The demo response did not contain a valid set of up to 7 unique questions.");
        }

        const questions = response.questions.map((question) => ({
          ...question,
          subjectName: response.subjectName
        }));
        await createActiveExam({ mode: "demo", year: response.year, questions });
        window.GOODSCORES_EXAM_LOCKED = true;
        navigate("/mock/exam");
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          navigate("/login");
          return;
        }
        showToast(error instanceof Error ? error.message : "Could not start the free demo.");
      } finally {
        startButton.disabled = false;
      }
    });

    loading.hidden = true;
    content.hidden = false;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      navigate("/login");
      return;
    }
    loading.hidden = true;
    showToast(error instanceof Error ? error.message : "Could not load the free demo.");
  }
}

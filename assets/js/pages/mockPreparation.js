import { ApiError, apiGet, apiRequest } from "../api.js";
import {
  FULL_MOCK_MAX_MISSING,
  FULL_MOCK_TARGET,
  createActiveExam,
  getActiveExam,
  getAvailableYears,
  getPreparedMock,
  getQuestionSet,
  mergeQuestionSet,
  saveAvailableYears,
  savePreparedMock
} from "../questionCache.js";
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

const QUESTION_TARGETS = { english: 60, default: 40 };
const MAX_FETCH_ATTEMPTS = 6;

function hasActiveAccess(expiry) {
  if (typeof expiry !== "string") {
    return false;
  }
  const parsed = new Date(`${expiry.replace(" ", "T")}Z`);
  return Number.isFinite(parsed.getTime()) && parsed > new Date();
}

function shuffled(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function yearOptions(years, selectedYear) {
  return years.map((year) => `
    <option value="${year}" ${year === selectedYear ? "selected" : ""}>${year}</option>
  `).join("");
}

function preparationSummary(year, questions, subjects) {
  const counts = subjects.map((subject) => {
    const target = QUESTION_TARGETS[subject.slug] ?? QUESTION_TARGETS.default;
    const count = questions.filter((question) => question.subjectSlug === subject.slug).length;
    return `${subject.name}: ${count}/${target}`;
  });
  const missing = FULL_MOCK_TARGET - questions.length;
  return `${year}: ${questions.length}/${FULL_MOCK_TARGET} questions gathered. ${counts.join("; ")}. `
    + (missing > 0
      ? `${missing} missing. Repeated fetches may return duplicates; try again or choose another year. `
      : "")
    + "The two-hour timer has not started.";
}

export async function mountMockPreparation(root, navigate) {
  root.innerHTML = `
    <section class="container py-5">
      <div class="row justify-content-center">
        <div class="col-lg-10">
          <div class="text-secondary" id="mock-loading" role="status">Loading your mock setup…</div>
          <div id="mock-content" hidden></div>
        </div>
      </div>
    </section>
  `;

  const loading = root.querySelector("#mock-loading");
  const content = root.querySelector("#mock-content");
  const reportActionError = (error) => {
    if (error instanceof ApiError && error.status === 401) {
      navigate("/login");
      return;
    }
    showToast(error instanceof Error ? error.message : "The request could not be completed.");
  };

  try {
    const profile = await apiGet("/api/auth/me");
    if (!profile.user || !Array.isArray(profile.subjects)) {
      throw new Error("Could not load your account details.");
    }
    if (!profile.onboardingComplete) {
      navigate("/onboarding");
      return;
    }
    if (!hasActiveAccess(profile.user.accessExpiresAt)) {
      navigate("/dashboard");
      return;
    }

    await apiRequest("/api/devices/authorize", {
      method: "POST",
      body: { label: navigator.userAgent.slice(0, 160) || "Browser" }
    });

    let years = await getAvailableYears();
    if (!years) {
      const response = await apiGet("/api/questions/years");
      if (!Array.isArray(response.years) || response.years.length === 0) {
        throw new Error("No UTME exam years are currently available.");
      }
      years = response.years;
      await saveAvailableYears(years);
    }

    if (years.some((year) => !Number.isInteger(year))) {
      throw new Error("The saved exam-year list is invalid. Refresh the page to try again.");
    }

    const latestYear = years[0];
    content.innerHTML = `
      <div class="card border-0 shadow-sm">
        <div class="card-body p-4 p-md-5">
          <p class="eyebrow">Mock preparation</p>
          <h1 class="h2 fw-bold">Prepare a full UTME mock</h1>
          <p class="text-secondary">A mock uses one year across all four subjects, aiming for 60 Use of English questions and 40 for each other subject. You can start with up to 5 questions missing; the two-hour timer starts only when you begin the exam.</p>

          <div class="border rounded-3 p-3 p-md-4 mb-4" id="mock-year-step">
            <label class="form-label fw-semibold" for="full-mock-year">Full mock exam year</label>
            <div class="d-flex flex-column flex-sm-row gap-2">
              <select class="form-select" id="full-mock-year">${yearOptions(years, latestYear)}</select>
              <button class="btn btn-primary text-nowrap" id="prepare-full-mock" type="button">${icon("clipboard-list")} Prepare 180 questions</button>
            </div>
            <div class="mt-3 d-flex flex-wrap gap-2">
              <button class="btn btn-outline-success" id="resume-active-mock" type="button" hidden>${icon("rotate-ccw")} Resume active exam</button>
            </div>
          </div>

          <div id="mock-cache-step" hidden>
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
              <h2 class="h5 fw-bold mb-0" id="cache-title" tabindex="-1"></h2>
              <button class="btn btn-outline-secondary btn-sm" id="change-mock-year" type="button">Change year</button>
            </div>
            <p class="small text-secondary">Questions are cached for your selected year. Retry a subject if more questions are needed.</p>
            <div class="row g-3" id="subject-cache-list"></div>
            <div class="small text-secondary mt-3" id="mock-progress" role="status" aria-live="polite"></div>
            <button class="btn btn-success mt-3" id="start-full-mock" type="button" disabled>${icon("circle-play")} Start 2-hour exam</button>
          </div>

          <div class="alert alert-info" role="note">
            Exam screens require the installed app. You can leave and return, but the timer keeps running. If time expires while the app is closed, the attempt is submitted when you return.
            <button class="btn btn-outline-success btn-sm ms-2" id="install-mock-app" type="button">${icon("download")} Install app</button>
            <button class="btn btn-link btn-sm" id="confirm-mock-app-installed" type="button">I’ve already installed it</button>
            <button class="btn btn-link btn-sm" id="reset-mock-app-installed" type="button" hidden>Show install help</button>
            <span class="small d-block mt-2" id="mock-pwa-status" role="status" aria-live="polite"></span>
          </div>

          <a class="btn btn-outline-secondary mt-4" href="#/dashboard">${icon("arrow-left")} Back to dashboard</a>
        </div>
      </div>
    `;

    const progress = content.querySelector("#mock-progress");
    const prepareButton = content.querySelector("#prepare-full-mock");
    const startButton = content.querySelector("#start-full-mock");
    const resumeButton = content.querySelector("#resume-active-mock");
    const installButton = content.querySelector("#install-mock-app");
    const confirmInstallButton = content.querySelector("#confirm-mock-app-installed");
    const resetInstallButton = content.querySelector("#reset-mock-app-installed");
    const pwaStatus = content.querySelector("#mock-pwa-status");
    const subjectList = content.querySelector("#subject-cache-list");
    const yearStep = content.querySelector("#mock-year-step");
    const cacheStep = content.querySelector("#mock-cache-step");
    const fullMockYear = content.querySelector("#full-mock-year");
    let selectedYear = null;
    let ready = false;
    const completedSubjects = new Set();

    const updateInstallState = () => {
      const standalone = isInstalledPwa();
      const installed = hasPwaInstallationConfirmation();
      pwaStatus.textContent = standalone
        ? "Installed app detected. You can start the exam here."
        : installed
          ? "Installation recorded. Open GoodScores Prep from its app icon to start the exam."
          : "Install the app, then reopen it from its app icon. On iPhone or iPad, use Share > Add to Home Screen.";
      installButton.hidden = installed;
      confirmInstallButton.hidden = installed;
      resetInstallButton.hidden = !installed || standalone;
      const startLabel = standalone
        ? "Start 2-hour exam"
        : installed ? "Open installed app to start" : "Install app to start exam";
      startButton.innerHTML = `${icon(standalone || installed ? "circle-play" : "download")} ${startLabel}`;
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
          pwaStatus.textContent = "Installation accepted. Reopen GoodScores Prep from its app icon before starting the exam.";
        } else {
          pwaStatus.textContent = "Installation was dismissed. Install the app before starting the exam.";
        }
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not open the installation prompt.");
      }
    });

    let preparing = false;
    const existingExam = await getActiveExam();
    resumeButton.hidden = !existingExam;
    resumeButton.addEventListener("click", () => {
      if (!isInstalledPwa()) {
        showToast("Install and open GoodScores Prep as an app before resuming the exam.");
        return;
      }
      window.GOODSCORES_EXAM_LOCKED = true;
      navigate("/mock/exam");
    });

    startButton.addEventListener("click", async () => {
      if (!isInstalledPwa()) {
        if (hasPwaInstallationConfirmation()) {
          pwaStatus.textContent = "If the app does not open, launch GoodScores Prep from its app icon. Your browser may ask for permission.";
          try {
            openInstalledPwa("mock");
          } catch (error) {
            showToast(error instanceof Error ? error.message : "Could not open the installed app.");
          }
        } else {
          showToast("Install and open GoodScores Prep as an app before starting the exam.");
        }
        return;
      }
      if (!hasActiveAccess(profile.user.accessExpiresAt)) {
        navigate("/dashboard");
        return;
      }
      startButton.disabled = true;
      try {
        await apiRequest("/api/devices/authorize", {
          method: "POST",
          body: { label: navigator.userAgent.slice(0, 160) || "Browser" }
        });
        const activeExam = await getActiveExam();
        if (activeExam) {
          window.GOODSCORES_EXAM_LOCKED = true;
          navigate("/mock/exam");
          return;
        }
        const questions = await getPreparedMock(selectedYear);
        if (!questions) {
          throw new Error("Prepare the mock before starting the exam.");
        }
        await createActiveExam({ mode: "full", year: selectedYear, questions });
        window.GOODSCORES_EXAM_LOCKED = true;
        navigate("/mock/exam");
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not start the exam.");
      } finally {
        startButton.disabled = !ready || preparing;
      }
    });

    subjectList.innerHTML = profile.subjects.map((subject) => {
      const slug = escapeHtml(subject.slug);
      const name = escapeHtml(subject.name);
      const target = QUESTION_TARGETS[subject.slug] ?? QUESTION_TARGETS.default;
      return `
        <div class="col-md-6">
          <article class="border rounded-3 p-3 h-100">
            <h3 class="h6 fw-semibold">${name}</h3>
            <p class="small text-secondary mt-2 mb-2" id="cache-count-${slug}" role="status">Waiting to prepare…</p>
            <button class="btn btn-outline-success btn-sm" type="button" data-fetch-subject="${slug}" disabled>${icon("rotate-ccw")} Retry subject</button>
            <span class="small text-secondary ms-2">Target: ${target} questions.</span>
          </article>
        </div>
      `;
    }).join("");

    const updateCacheCount = async (subjectSlug) => {
      const label = content.querySelector(`#cache-count-${subjectSlug}`);
      const record = await getQuestionSet(subjectSlug, selectedYear);
      const target = QUESTION_TARGETS[subjectSlug] ?? QUESTION_TARGETS.default;
      label.textContent = `${Math.min(record.questions.length, target)}/${target} questions cached for ${selectedYear}.`;
    };

    async function prepareSubjects(subjectsToFetch) {
      const year = selectedYear;
      preparing = true;
      ready = false;
      startButton.disabled = true;
      content.querySelector("#change-mock-year").disabled = true;
      subjectList.querySelectorAll("[data-fetch-subject]").forEach((button) => { button.disabled = true; });
      progress.textContent = `Preparing the ${year} mock…`;

      try {
        for (const subject of subjectsToFetch) {
          progress.textContent = `Preparing ${subject.name} for ${year}…`;
          await ensureQuestionCount(subject.slug, year, QUESTION_TARGETS[subject.slug] ?? QUESTION_TARGETS.default, new Set());
          completedSubjects.add(subject.slug);
          await updateCacheCount(subject.slug);
        }
        const preparedQuestions = [];
        const usedIds = new Set();

        for (const subject of profile.subjects) {
          const target = QUESTION_TARGETS[subject.slug] ?? QUESTION_TARGETS.default;
          const record = await getQuestionSet(subject.slug, year);
          const candidates = shuffled(record.questions);
          let selectedCount = 0;

          for (const question of candidates) {
            if (usedIds.has(question.id)) {
              continue;
            }
            usedIds.add(question.id);
            preparedQuestions.push({
              ...question,
              subjectName: subject.name,
              questionNumber: preparedQuestions.length + 1
            });
            selectedCount += 1;
            if (selectedCount === target) {
              break;
            }
          }
          await updateCacheCount(subject.slug);
        }

        const missing = FULL_MOCK_TARGET - preparedQuestions.length;
        if (missing > FULL_MOCK_MAX_MISSING || profile.subjects.some((subject) =>
          !preparedQuestions.some((question) => question.subjectSlug === subject.slug))) {
          throw new Error(`${preparationSummary(year, preparedQuestions, profile.subjects)} A mock cannot start with more than ${FULL_MOCK_MAX_MISSING} questions missing.`);
        }

        await savePreparedMock(year, preparedQuestions);
        ready = true;
        progress.textContent = preparationSummary(year, preparedQuestions, profile.subjects);
      } catch (error) {
        reportActionError(error);
        progress.textContent = error instanceof Error
          ? `Preparation stopped: ${error.message}`
          : "Preparation stopped; the timer has not started.";
      } finally {
        preparing = false;
        startButton.disabled = !ready;
        content.querySelector("#change-mock-year").disabled = false;
        subjectList.querySelectorAll("[data-fetch-subject]").forEach((button) => { button.disabled = false; });
      }
    }

    subjectList.querySelectorAll("[data-fetch-subject]").forEach((button) => {
      button.addEventListener("click", () => {
        const subject = profile.subjects.find((item) => item.slug === button.dataset.fetchSubject);
        if (subject) prepareSubjects([subject, ...profile.subjects.filter((item) =>
          item.slug !== subject.slug && !completedSubjects.has(item.slug))]);
      });
    });

    prepareButton.addEventListener("click", () => {
      selectedYear = Number(fullMockYear.value);
      completedSubjects.clear();
      yearStep.hidden = true;
      cacheStep.hidden = false;
      content.querySelector("#cache-title").textContent = `Question cache by subject · ${selectedYear}`;
      subjectList.querySelectorAll("[id^='cache-count-']").forEach((label) => {
        label.textContent = `Waiting to prepare ${selectedYear}…`;
      });
      content.querySelector("#cache-title").focus();
      prepareSubjects(profile.subjects);
    });
    content.querySelector("#change-mock-year").addEventListener("click", () => {
      ready = false;
      cacheStep.hidden = true;
      yearStep.hidden = false;
      fullMockYear.focus();
    });

    loading.hidden = true;
    content.hidden = false;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      navigate("/login");
      return;
    }
    loading.hidden = true;
    showToast(error instanceof Error ? error.message : "Could not load mock preparation.");
  }
}

async function ensureQuestionCount(subjectSlug, year, target, usedIds) {
  let record = await getQuestionSet(subjectSlug, year);
  let consecutiveNoGrowth = 0;
  const uniqueCount = () => record.questions.filter((question) => !usedIds.has(question.id)).length;

  for (let attempt = 0; uniqueCount() < target && attempt < MAX_FETCH_ATTEMPTS; attempt += 1) {
    const missing = Math.min(50, target - uniqueCount());
    let response;
    try {
      response = await apiRequest("/api/questions/fetch", {
        method: "POST",
        body: { subjectSlug, year, limit: missing }
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404 && [
        "No UTME data matched the requested filters.",
        "No UTME questions were found for that subject and year."
      ].includes(error.message)) break;
      throw error;
    }
    const previousCount = uniqueCount();
    const merged = await mergeQuestionSet(subjectSlug, year, response.questions);
    record = merged.record;
    consecutiveNoGrowth = uniqueCount() === previousCount ? consecutiveNoGrowth + 1 : 0;
    if (consecutiveNoGrowth >= 2 || response.returnedCount === 0) {
      break;
    }
  }

  return record;
}

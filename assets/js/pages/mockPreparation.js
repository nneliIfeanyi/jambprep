import { ApiError, apiGet, apiRequest } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import {
  FULL_MOCK_MAX_MISSING,
  FULL_MOCK_TARGET,
  createActiveExam,
  getActiveExam,
  getAvailableYears,
  getOfflineProfile,
  getPreparedMock,
  getQuestionSet,
  mergeQuestionSet,
  saveMockForOffline,
  saveAvailableYears,
  saveOfflineProfile,
  savePreparedMock
} from "../questionCache.js";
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

  let offlineMode = !navigator.onLine;
  try {
    let profile = offlineMode ? await getOfflineProfile() : null;
    if (!offlineMode) {
      try {
        profile = await apiGet("/api/auth/me");
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 0)) throw error;
        profile = await getOfflineProfile();
        if (!profile) throw error;
        offlineMode = true;
      }
    }
    if (!profile?.user || !Array.isArray(profile.subjects)) {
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

    if (!offlineMode) {
      try {
        await apiRequest("/api/devices/authorize", {
          method: "POST",
          body: { label: navigator.userAgent.slice(0, 160) || "Browser" }
        });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 0)) throw error;
        profile = await getOfflineProfile();
        if (!profile) throw error;
        offlineMode = true;
      }
    }
    if (!offlineMode) await saveOfflineProfile(profile);

    const subjectSlugs = profile.subjects.map(subject => subject.slug);
    let years = await getAvailableYears({ allowStale: offlineMode, subjectSlugs });
    if (!years) {
      if (offlineMode) {
        throw new Error("No saved exam years are available on this device. Connect online to prepare a mock.");
      }
      try {
        const response = await apiGet("/api/questions/years");
        if (!Array.isArray(response.years) || response.years.length === 0) {
          throw new Error("No UTME exam years are currently available.");
        }
        years = response.years;
        await saveAvailableYears(years, subjectSlugs);
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 0)) throw error;
        years = await getAvailableYears({ allowStale: true, subjectSlugs });
        if (!years) throw error;
        offlineMode = true;
      }
    }

    if (years.some((year) => !Number.isInteger(year))) {
      throw new Error("The saved exam-year list is invalid. Refresh the page to try again.");
    }
    if (!offlineMode) {
      const currentYear = new Date().getUTCFullYear();
      years = [...new Set([...years, ...Array.from({ length: currentYear - 1988 + 1 }, (_, index) => currentYear - index)])]
        .sort((a, b) => b - a);
      await saveAvailableYears(years, subjectSlugs);
    }

    const latestYear = years[0];
    content.innerHTML = `
      <div class="card border-0 shadow-sm">
        <div class="card-body p-4 p-md-5">
          <p class="eyebrow">Mock preparation</p>
          <h1 class="h2 fw-bold">Prepare a full UTME mock</h1>
          <p class="text-secondary">A mock uses 60 Use of English questions and 40 for each other subject, the two-hour timer starts only when you begin the exam.</p>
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
            <div class="d-flex flex-wrap gap-2 mt-3">
              <button class="btn btn-success" id="start-full-mock" type="button" disabled>${icon("circle-play")} Start 2-hour exam</button>
              <button class="btn btn-outline-primary" id="save-mock-offline" type="button" disabled>Save offline</button>
            </div>
            <div class="small mt-2" id="mock-offline-status" role="status" aria-live="polite"></div>
          </div>

          <a class="btn btn-outline-secondary mt-4" href="#/dashboard">${icon("arrow-left")} Back to dashboard</a>
        </div>
      </div>
    `;

    const progress = content.querySelector("#mock-progress");
    const prepareButton = content.querySelector("#prepare-full-mock");
    const startButton = content.querySelector("#start-full-mock");
    const saveOfflineButton = content.querySelector("#save-mock-offline");
    const offlineStatus = content.querySelector("#mock-offline-status");
    const resumeButton = content.querySelector("#resume-active-mock");
    const subjectList = content.querySelector("#subject-cache-list");
    const yearStep = content.querySelector("#mock-year-step");
    const cacheStep = content.querySelector("#mock-cache-step");
    const fullMockYear = content.querySelector("#full-mock-year");
    let selectedYear = null;
    let ready = false;
    const completedSubjects = new Set();

    let preparing = false;
    let savingOffline = false;
    saveOfflineButton.addEventListener("click", async () => {
      if (!ready || preparing || savingOffline) return;
      savingOffline = true;
      saveOfflineButton.disabled = true;
      startButton.disabled = true;
      content.querySelector("#change-mock-year").disabled = true;
      subjectList.querySelectorAll("[data-fetch-subject]").forEach((button) => { button.disabled = true; });
      setButtonLoading(saveOfflineButton, true);
      offlineStatus.textContent = "Checking offline exam and images…";
      try {
        await saveMockForOffline(selectedYear);
        offlineStatus.textContent = "Saved for offline use on this device. You can start or resume the exam without a connection.";
      } catch (error) {
        offlineStatus.textContent = error instanceof Error ? error.message : "Could not save this mock for offline use.";
      } finally {
        savingOffline = false;
        setButtonLoading(saveOfflineButton, false);
        saveOfflineButton.disabled = !ready;
        startButton.disabled = !ready;
        content.querySelector("#change-mock-year").disabled = false;
        subjectList.querySelectorAll("[data-fetch-subject]").forEach((button) => { button.disabled = false; });
      }
    });
    const existingExam = await getActiveExam();
    resumeButton.hidden = !existingExam;
    resumeButton.addEventListener("click", () => {
      window.GOODSCORES_EXAM_LOCKED = true;
      navigate("/mock/exam");
    });

    startButton.addEventListener("click", async () => {
      if (!hasActiveAccess(profile.user.accessExpiresAt)) {
        navigate("/dashboard");
        return;
      }
      startButton.disabled = true;
      setButtonLoading(startButton, true);
      try {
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
        setButtonLoading(startButton, false);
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
            <p class="mock-subject-status small mt-2 mb-2" id="cache-count-${slug}" role="status" aria-live="polite" data-state="waiting">Waiting to prepare…</p>
            <button class="btn btn-outline-success btn-sm" type="button" data-fetch-subject="${slug}" disabled>${icon("rotate-ccw")} Retry subject</button>
            <span class="small text-secondary ms-2">Target: ${target} questions.</span>
          </article>
        </div>
      `;
    }).join("");

    const updateCacheCount = async (subjectSlug, state = "complete") => {
      const label = content.querySelector(`#cache-count-${subjectSlug}`);
      const record = await getQuestionSet(subjectSlug, selectedYear);
      const target = QUESTION_TARGETS[subjectSlug] ?? QUESTION_TARGETS.default;
      const count = Math.min(record.questions.length, target);
      label.setAttribute("data-state", state === "complete" && count < target ? "partial" : state);
      label.textContent = state === "loading"
        ? `Preparing… ${count}/${target} questions gathered.`
        : count < target
          ? `Prepared: ${count}/${target} questions. You can retry for more.`
          : `Ready: ${count}/${target} questions.`;
    };

    async function prepareSubjects(subjectsToFetch, activeButton, refreshSubject = null) {
      const year = selectedYear;
      preparing = true;
      setButtonLoading(activeButton, true);
      progress.classList.add("is-loading");
      progress.setAttribute("aria-busy", "true");
      ready = false;
      startButton.disabled = true;
      saveOfflineButton.disabled = true;
      offlineStatus.textContent = "";
      content.querySelector("#change-mock-year").disabled = true;
      subjectList.querySelectorAll("[data-fetch-subject]").forEach((button) => { button.disabled = true; });
      progress.textContent = `Preparing the ${year} mock…`;

      let activeSubject = null;
      try {
        for (const subject of subjectsToFetch) {
          activeSubject = subject;
          progress.textContent = `Preparing ${subject.name} for ${year}…`;
          const label = content.querySelector(`#cache-count-${subject.slug}`);
          label.setAttribute("data-state", "loading");
          label.textContent = "Preparing questions…";
          await updateCacheCount(subject.slug, "loading");
          await ensureQuestionCount(subject.slug, year, QUESTION_TARGETS[subject.slug] ?? QUESTION_TARGETS.default, new Set(), subject.slug === refreshSubject,
            () => updateCacheCount(subject.slug, "loading"));
          completedSubjects.add(subject.slug);
          await updateCacheCount(subject.slug);
          activeSubject = null;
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
        progress.textContent = `${preparationSummary(year, preparedQuestions, profile.subjects)} Click Start 2-hour exam when you are ready.`;
      } catch (error) {
        if (activeSubject) {
          const label = content.querySelector(`#cache-count-${activeSubject.slug}`);
          label.setAttribute("data-state", "error");
          label.textContent = "Preparation stopped. Retry this subject.";
        }
        reportActionError(error);
        progress.textContent = error instanceof Error
          ? `Preparation stopped: ${error.message}`
          : "Preparation stopped; the timer has not started.";
      } finally {
        preparing = false;
        setButtonLoading(activeButton, false);
        progress.classList.remove("is-loading");
        progress.removeAttribute("aria-busy");
        startButton.disabled = !ready;
        saveOfflineButton.disabled = !ready;
        content.querySelector("#change-mock-year").disabled = false;
        subjectList.querySelectorAll("[data-fetch-subject]").forEach((button) => { button.disabled = false; });
      }
    }

    subjectList.querySelectorAll("[data-fetch-subject]").forEach((button) => {
      button.addEventListener("click", async () => {
        const subject = profile.subjects.find((item) => item.slug === button.dataset.fetchSubject);
        if (subject) await prepareSubjects([subject, ...profile.subjects.filter((item) =>
          item.slug !== subject.slug && !completedSubjects.has(item.slug))], button, subject.slug);
      });
    });

    prepareButton.addEventListener("click", async () => {
      selectedYear = Number(fullMockYear.value);
      completedSubjects.clear();
      yearStep.hidden = true;
      cacheStep.hidden = false;
      content.querySelector("#cache-title").textContent = `Question cache by subject · ${selectedYear}`;
      subjectList.querySelectorAll("[id^='cache-count-']").forEach((label) => {
        label.setAttribute("data-state", "waiting");
        label.textContent = `Waiting to prepare ${selectedYear}…`;
      });
      content.querySelector("#cache-title").focus();
      await prepareSubjects(profile.subjects, prepareButton);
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
    if (offlineMode || !navigator.onLine) {
      content.innerHTML = `<div class="card border-0 shadow-sm"><div class="card-body p-4">
        <p class="eyebrow">Offline mock</p><h1 class="h3 fw-bold">This mock is not ready on this device</h1>
        <p class="text-secondary">${escapeHtml(error instanceof Error ? error.message : "No downloaded question pack is available.")}</p>
        <p>Offline mocks need a prepared year saved on this device before you disconnect.</p>
        <a class="btn btn-primary" href="#/mock">Back to mocks</a>
        <a class="btn btn-outline-secondary ms-2" href="#/dashboard">Back to home</a>
      </div></div>`;
      content.hidden = false;
    } else {
      showToast(error instanceof Error ? error.message : "Could not load mock preparation.");
    }
  }
}

async function ensureQuestionCount(subjectSlug, year, target, usedIds, refresh = false, onProgress = () => {}) {
  let record = await getQuestionSet(subjectSlug, year);
  let consecutiveNoGrowth = 0;
  const uniqueCount = () => record.questions.filter((question) => !usedIds.has(question.id)).length;

  for (let attempt = 0; (uniqueCount() < target || (refresh && attempt === 0)) && attempt < MAX_FETCH_ATTEMPTS; attempt += 1) {
    if (!navigator.onLine) break;
    let response;
    try {
      response = await apiRequest("/api/questions/fetch", {
        method: "POST",
        body: { subjectSlug, year, limit: target }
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
    await onProgress();
    consecutiveNoGrowth = uniqueCount() === previousCount ? consecutiveNoGrowth + 1 : 0;
    if (consecutiveNoGrowth >= 2 || response.returnedCount === 0
      || (response.archiveComplete && consecutiveNoGrowth > 0)) {
      break;
    }
  }

  return record;
}

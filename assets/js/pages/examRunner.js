import {
  clearGuestDemo,
  completeActiveExam,
  getActiveExam,
  getExamResult,
  getMockProgress,
  queueQuestionReport,
  syncQuestionReports,
  saveExamAnswer
} from "../questionCache.js";
import { escapeHtml, formatQuestionText, icon, questionImage, showToast, watchQuestionImages } from "../dom.js";
import { getSavedItems, toggleSavedItem } from "../savedItems.js";

const EXIT_MARKER = "goodscores-prep:exam-exit";
const SUBJECT_TAB_LABELS = {
  english: "English", arabic: "Arabic", civiledu: "Civic Edu.", computer: "Computer",
  currentaffairs: "Curr. Aff.", englishlit: "English Lit.", gscience: "Gen. Sci.",
  homeeconomics: "Home Econ.", mathematics: "Maths", government: "Govt.",
  agriculture: "Agric.", accounting: "Accounting"
};

function subjectTabLabel(subject) {
  if (SUBJECT_TAB_LABELS[subject.key]) return SUBJECT_TAB_LABELS[subject.key];
  const words = subject.name.trim().split(/\s+/);
  return subject.name.length > 12 && words.length > 1
    ? words.map((word) => word[0]).join("").toUpperCase()
    : subject.name;
}

export async function mountExamRunner(root, { guest = false } = {}) {
  const exitMarkerKey = EXIT_MARKER;
  root.innerHTML = `
    <section class="container-fluid py-3 py-lg-4">
      <div class="mx-auto exam-container">
        <div class="text-secondary" id="exam-loading" role="status">Loading your exam…</div>
        <div id="exam-content" hidden></div>
      </div>
    </section>
  `;

  const loading = root.querySelector("#exam-loading");
  const content = root.querySelector("#exam-content");
  watchQuestionImages(content);

  try {
    const activeExam = await getActiveExam({ guest });
    if (!activeExam) {
      window.GOODSCORES_EXAM_LOCKED = false;
      window.GOODSCORES_EXAM_ROUTE = null;
      loading.hidden = true;
      showToast(guest ? "There is no active demo to resume. Start a new demo." : "There is no active exam to resume. Visit Mock to prepare an exam.");
      if (guest) {
        content.innerHTML = `<a class="btn btn-primary" href="#/demo">Start a new demo</a>`;
        content.hidden = false;
      }
      return;
    }

    window.GOODSCORES_EXAM_LOCKED = true;
    window.GOODSCORES_EXAM_ROUTE = guest ? "/demo/exam" : "/mock/exam";
    const shellHeader = document.querySelector(".site-header");
    const shellFooter = document.querySelector(".site-footer");
    if (shellHeader) shellHeader.hidden = true;
    if (shellFooter) shellFooter.hidden = true;

    content.innerHTML = `
      <div class="exam-toolbar card border-0 shadow-sm mb-3">
        <div class="card-body d-flex ${activeExam.mode === "full" ? "flex-nowrap" : "flex-wrap"} justify-content-between align-items-center gap-2">
          ${activeExam.mode === "full" ? `<h1 class="exam-toolbar-title fw-bold mb-0">Full UTME mock · ${activeExam.year}</h1>` : `<div>
            <p class="eyebrow mb-1">${activeExam.mode === "practice" ? "AI subject practice" : "Free demo practice"}</p>
            <h1 class="h6 fw-bold mb-0">${activeExam.mode === "practice" ? escapeHtml(activeExam.questions[0].subjectName) : activeExam.year} · ${activeExam.questions.length} questions</h1>
          </div>`}
          <div class="d-flex align-items-center gap-2 ms-auto">
            <div class="text-end">
              <span class="small text-secondary d-block">${activeExam.mode !== "demo" ? "Time remaining" : "Time limit"}</span>
              <strong class="fs-5 font-monospace" id="exam-timer" role="timer" aria-live="off"></strong>
            </div>
          </div>
        </div>
      </div>

      ${activeExam.mode === "full" ? '<div class="exam-subject-tabs mb-3" id="subject-tabs" role="group" aria-label="Choose a subject"></div>' : ""}
      <div class="row g-3">
        <div class="col-lg-8">
          <section class="card border-0 shadow-sm h-100" aria-labelledby="question-title">
            <div class="card-body p-3 p-md-4">
              <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <p class="small text-secondary mb-0" id="question-progress" role="status"></p>
                <div class="d-flex align-items-center gap-2">
                  <button class="btn btn-sm btn-outline-secondary" id="open-calculator" type="button" aria-haspopup="dialog" aria-controls="exam-calculator" aria-label="Open calculator" title="Calculator">${icon("calculator")}</button>
                  ${!guest ? `<button class="btn btn-sm btn-outline-secondary" id="bookmark-question" type="button" aria-label="Bookmark question" title="Bookmark question" aria-pressed="false">${icon("bookmark")}</button>` : ""}
                  ${!guest && activeExam.mode !== "practice" ? `<button class="btn btn-sm btn-outline-secondary" id="report-question" type="button" aria-label="Report question" title="Report question" aria-haspopup="dialog" aria-controls="question-report-dialog">${icon("flag")}</button>` : ""}
                  <button class="btn btn-sm btn-outline-secondary" id="clear-answer" type="button">${icon("x")} Clear answer</button>
                </div>
              </div>
              <div id="question-panel"></div>
              <div class="d-flex justify-content-between gap-2 mt-4">
                <button class="btn btn-sm btn-outline-secondary" id="previous-question" type="button">${icon("arrow-left")} Previous</button>
                <button class="btn btn-sm btn-primary" id="next-question" type="button">Next ${icon("arrow-right")}</button>
              </div>
            </div>
          </section>
        </div>
        <div class="col-lg-4">
          <section class="card border-0 shadow-sm" aria-labelledby="question-map-title">
            <div class="card-body p-3">
              <details id="question-map-container" open>
                <summary class="exam-map-summary">
                  <span class="h6 fw-bold mb-0" id="question-map-title">Question map</span>
                  <span class="small text-secondary" id="answered-count"></span>
                </summary>
                <div class="question-map mt-3" id="question-map" role="group" aria-label="Go to question"></div>
              </details>
              <button class="btn btn-danger w-100 mt-3" id="finish-exam" type="button">${icon("file-check-2")} Submit exam</button>
              ${activeExam.mode === "full" ? '<button class="btn btn-outline-secondary w-100 mt-2" id="cancel-exam" type="button">Cancel mock</button>' : ""}
              <p class="small text-secondary mt-2 mb-0">${activeExam.mode !== "demo"
                ? "You can leave and return, but the timer keeps running."
                : "Leaving or hiding the app submits this demo."}</p>
            </div>
          </section>
        </div>
      </div>

      <dialog class="exam-calculator" id="exam-calculator" aria-labelledby="calculator-title">
        <div class="p-3">
          <div class="d-flex justify-content-between align-items-center mb-3">
            <h2 class="h5 fw-bold mb-0" id="calculator-title">Simple calculator</h2>
            <button class="btn-close" id="close-calculator" type="button" aria-label="Close calculator"></button>
          </div>
          <output class="calculator-display" id="calculator-display" aria-live="polite">0</output>
          <div class="calculator-keys mt-3">
            <button class="btn btn-outline-secondary" data-calc-action="clear" type="button">AC</button>
            <button class="btn btn-outline-secondary" data-calc-action="backspace" type="button">⌫</button>
            <button class="btn btn-outline-success" data-calc-operator="/" type="button">÷</button>
            <button class="btn btn-outline-success" data-calc-operator="*" type="button">×</button>
            <button class="btn btn-light" data-calc-digit="7" type="button">7</button>
            <button class="btn btn-light" data-calc-digit="8" type="button">8</button>
            <button class="btn btn-light" data-calc-digit="9" type="button">9</button>
            <button class="btn btn-outline-success" data-calc-operator="-" type="button">−</button>
            <button class="btn btn-light" data-calc-digit="4" type="button">4</button>
            <button class="btn btn-light" data-calc-digit="5" type="button">5</button>
            <button class="btn btn-light" data-calc-digit="6" type="button">6</button>
            <button class="btn btn-outline-success" data-calc-operator="+" type="button">+</button>
            <button class="btn btn-light" data-calc-digit="1" type="button">1</button>
            <button class="btn btn-light" data-calc-digit="2" type="button">2</button>
            <button class="btn btn-light" data-calc-digit="3" type="button">3</button>
            <button class="btn btn-primary" data-calc-action="equals" type="button">=</button>
            <button class="btn btn-light calculator-zero" data-calc-digit="0" type="button">0</button>
            <button class="btn btn-light" data-calc-action="decimal" type="button">.</button>
          </div>
        </div>
      </dialog>

      ${!guest && activeExam.mode !== "practice" ? `<dialog class="exam-confirm" id="question-report-dialog" aria-labelledby="question-report-title">
        <form id="question-report-form" class="p-4">
          <div class="d-flex justify-content-between align-items-center gap-2 mb-3">
            <h2 class="h5 fw-bold mb-0" id="question-report-title">Report question</h2>
            <button class="btn-close" id="close-question-report" type="button" aria-label="Close report"></button>
          </div>
          <p class="small text-secondary" id="question-report-context"></p>
          <label class="form-label" for="question-report-reason">What is wrong with this question?</label>
          <textarea class="form-control" id="question-report-reason" name="reason" rows="4" minlength="5" maxlength="1000" required placeholder="For example, a spelling mistake or incorrect answer"></textarea>
          <p class="form-text">Reports are saved on this device if offline and sent when you reconnect while signed in.</p>
          <div class="d-flex justify-content-end gap-2 mt-3">
            <button class="btn btn-outline-secondary" id="cancel-question-report" type="button">Cancel</button>
            <button class="btn btn-primary" id="submit-question-report" type="submit">Send report</button>
          </div>
        </form>
      </dialog>` : ""}

      <dialog class="exam-confirm" id="finish-confirmation" aria-labelledby="finish-confirmation-title" aria-describedby="finish-confirmation-message">
        <div class="p-4">
          <h2 class="h5 fw-bold" id="finish-confirmation-title">${activeExam.mode !== "demo" ? "Submit exam?" : "Finish demo?"}</h2>
          <p class="text-secondary" id="finish-confirmation-message">${activeExam.mode !== "demo"
            ? "Submit this exam now? You cannot return to it after submission."
            : "Finish this demo attempt?"}</p>
          <div class="d-flex justify-content-end gap-2">
            <button class="btn btn-outline-secondary" id="cancel-finish" type="button" autofocus>${icon("arrow-left")} Keep practicing</button>
            <button class="btn btn-danger" id="confirm-finish" type="button">${icon("file-check-2")} ${activeExam.mode !== "demo" ? "Submit exam" : "Finish demo"}</button>
          </div>
        </div>
      </dialog>
      ${activeExam.mode === "full" ? `
      <dialog class="exam-confirm" id="cancel-confirmation" aria-labelledby="cancel-confirmation-title" aria-describedby="cancel-confirmation-message">
        <div class="p-4">
          <h2 class="h5 fw-bold" id="cancel-confirmation-title">Cancel mock?</h2>
          <p class="text-secondary" id="cancel-confirmation-message">This attempt will not be scored. You can retake the mock from this device.</p>
          <div class="d-flex justify-content-end gap-2">
            <button class="btn btn-outline-secondary" id="keep-exam" type="button" autofocus>Keep practicing</button>
            <button class="btn btn-danger" id="confirm-cancel-exam" type="button">Cancel mock</button>
          </div>
        </div>
      </dialog>` : ""}
    `;

    const timer = content.querySelector("#exam-timer");
    const timerLabel = timer.parentElement.querySelector("span");
    const questionPanel = content.querySelector("#question-panel");
    const questionMap = content.querySelector("#question-map");
    const progress = content.querySelector("#question-progress");
    const answeredCount = content.querySelector("#answered-count");
    const finishButton = content.querySelector("#finish-exam");
    const cancelButton = content.querySelector("#cancel-exam");
    let exam = activeExam;
    const subjects = [];
    if (exam.mode === "full") {
      exam.questions.forEach((question, index) => {
        const key = question.subjectSlug || question.subjectName || "other";
        let subject = subjects.find((item) => item.key === key);
        if (!subject) {
          subject = { key, name: question.subjectName || question.subjectSlug || "Other", indices: [] };
          subjects.push(subject);
        }
        subject.indices.push(index);
      });
      subjects.sort((a, b) => Number(b.key === "english") - Number(a.key === "english"));
    }
    let currentIndex = subjects.length ? subjects[0].indices[0] : 0;
    const navigationOrder = subjects.length ? subjects.flatMap((subject) => subject.indices) : exam.questions.map((_, index) => index);
    let renderedSubject = null;
    let finishPromise = null;
    let timerInterval = null;
    let calculatorValue = "0";
    let calculatorAccumulator = null;
    let calculatorOperator = null;
    let replaceCalculatorValue = false;

    const updateTimer = () => {
      if (exam.mode === "demo") {
        timerLabel.textContent = "Practice mode";
        timer.textContent = "00:00";
        return;
      }
      timerLabel.textContent = "Time remaining";
      const remaining = Math.max(0, exam.expiresAt - Date.now());
      const seconds = Math.ceil(remaining / 1000);
      timer.textContent = [
        Math.floor(seconds / 3600),
        Math.floor((seconds % 3600) / 60),
        seconds % 60
      ].map((part) => String(part).padStart(2, "0")).join(":");
      if (remaining === 0) {
        saveAndFinish("time_expired");
      }
    };

    const renderQuestionMap = () => {
      const answered = new Set(Object.keys(exam.answers));
      const currentSubject = subjects.find((subject) => subject.indices.includes(currentIndex));
      const indices = currentSubject ? currentSubject.indices : exam.questions.map((_, index) => index);
      const answeredInSubject = indices.filter((index) => answered.has(String(exam.questions[index].id))).length;
      answeredCount.textContent = currentSubject ? `${answeredInSubject}/${indices.length} answered` : `${answered.size} answered`;
      if (currentSubject && currentSubject !== renderedSubject) {
        const tabs = content.querySelector("#subject-tabs");
        renderedSubject = currentSubject;
        tabs.innerHTML = subjects.map((subject, index) => `
          <button class="exam-subject-tab" type="button" data-subject-index="${index}" aria-pressed="${subject === currentSubject}" aria-label="${escapeHtml(subject.name)}" title="${escapeHtml(subject.name)}">${escapeHtml(subjectTabLabel(subject))}</button>
        `).join("");
        tabs.querySelectorAll("[data-subject-index]").forEach((button) => {
          button.addEventListener("click", () => {
            const index = Number(button.dataset.subjectIndex);
            currentIndex = subjects[index].indices[0];
            renderQuestion();
            tabs.querySelector(`[data-subject-index="${index}"]`).focus({ preventScroll: true });
          });
        });
      }
      questionMap.innerHTML = indices.map((index, subjectIndex) => {
        const question = exam.questions[index];
        const isCurrent = index === currentIndex;
        const isAnswered = answered.has(String(question.id));
        const classes = isCurrent
          ? "btn btn-primary"
          : isAnswered ? "btn btn-success" : "btn btn-outline-secondary";
        const status = isCurrent ? ", current" : isAnswered ? ", answered" : ", unanswered";
        const number = currentSubject ? subjectIndex + 1 : index + 1;
        return `<button class="${classes}" type="button" data-question-index="${index}" aria-label="Question ${number}${status}" ${isCurrent ? 'aria-current="true"' : ""}>${number}</button>`;
      }).join("");
      questionMap.querySelectorAll("[data-question-index]").forEach((button) => {
        button.addEventListener("click", () => {
          currentIndex = Number(button.dataset.questionIndex);
          renderQuestion();
        });
      });
    };

    const renderQuestion = () => {
      const question = exam.questions[currentIndex];
      const options = Object.entries(question.options)
        .filter(([key, value]) => key !== "e" || value.trim() !== "");
      const selectedAnswer = exam.answers[String(question.id)] ?? "";
      const subjectName = question.subjectName || question.subjectSlug || "UTME";
      const currentSubject = subjects.find((subject) => subject.indices.includes(currentIndex));
      const number = currentSubject ? currentSubject.indices.indexOf(currentIndex) + 1 : currentIndex + 1;
      const total = currentSubject ? currentSubject.indices.length : exam.questions.length;
      progress.textContent = `${subjectName} · Question ${number} of ${total}`;
      const bookmark = content.querySelector("#bookmark-question");
      if (bookmark) {
        try {
          const saved = getSavedItems("questions").some((item) => item.key === String(question.id));
          bookmark.disabled = false;
          bookmark.setAttribute("aria-pressed", String(saved));
          bookmark.setAttribute("aria-label", saved ? "Remove question bookmark" : "Bookmark question");
          bookmark.title = saved ? "Remove bookmark" : "Bookmark question";
        } catch (error) {
          bookmark.disabled = true;
          showToast(error instanceof Error ? error.message : "Could not read bookmarks.");
        }
      }
      questionPanel.innerHTML = `
        <h2 class="h5 fw-bold mb-3" id="question-title">Question ${number}</h2>
        <div class="question-text mb-3">${formatQuestionText(question.question)}</div>
        ${questionImage(question)}
        <fieldset class="border-0 p-0 m-0">
          <legend class="visually-hidden">Choose an answer</legend>
          <div class="d-grid gap-2">
            ${options.map(([key, value]) => `
              <label class="answer-choice ${selectedAnswer === key ? "is-selected" : ""}">
                <input class="form-check-input" type="radio" name="exam-answer" value="${escapeHtml(key)}" ${selectedAnswer === key ? "checked" : ""}>
                <div class="question-text"><strong class="text-uppercase me-2">${escapeHtml(key)}.</strong>${formatQuestionText(value)}</div>
              </label>
            `).join("")}
          </div>
        </fieldset>
      `;
      questionPanel.querySelectorAll('input[name="exam-answer"]').forEach((input) => {
        input.addEventListener("change", async () => {
          questionPanel.querySelectorAll(".answer-choice").forEach((choice) => choice.classList.remove("is-selected"));
          input.closest(".answer-choice").classList.add("is-selected");
          try {
            exam = await saveExamAnswer(exam.id, question.id, input.value, { guest });
            renderQuestionMap();
          } catch (error) {
            showToast(error instanceof Error ? error.message : "Could not save your answer.");
          }
        });
      });
      const position = navigationOrder.indexOf(currentIndex);
      content.querySelector("#previous-question").disabled = position === 0;
      content.querySelector("#next-question").disabled = position === navigationOrder.length - 1;
      renderQuestionMap();
    };

    const saveAndFinish = async (reason) => {
      if (finishPromise) {
        return finishPromise;
      }
      finishPromise = (async () => {
        if (timerInterval !== null) {
          clearInterval(timerInterval);
        }
        const savedExam = await getActiveExam({ guest });
        if (!savedExam || savedExam.id !== exam.id) {
          throw new Error("The active exam changed before it could be submitted.");
        }
        exam = savedExam;
        const finishReason = exam.mode !== "demo" && Date.now() >= exam.expiresAt ? "time_expired" : reason;
        const result = createResult(exam, finishReason);
        await completeActiveExam(exam.id, result, { guest });
        document.removeEventListener("visibilitychange", onVisibilityChange);
        window.removeEventListener("pagehide", onPageHide);
        window.removeEventListener("pageshow", onPageShow);
        if (!guest) {
          try {
            localStorage.removeItem(exitMarkerKey);
          } catch (error) {
            showToast(error instanceof Error ? error.message : "Could not clear the exam exit marker.");
          }
        }
        window.GOODSCORES_EXAM_LOCKED = false;
        window.GOODSCORES_EXAM_ROUTE = null;
        window.location.hash = finishReason === "cancelled" ? "#/mock" : `#${guest ? "/demo/results" : "/mock/results"}?id=${encodeURIComponent(exam.id)}`;
        if (result.mode === "full" && finishReason !== "cancelled" && Number.isSafeInteger(exam.userId)) {
          getMockProgress(exam.userId).catch((error) => {
            showToast(`Result saved on this device. Sync failed: ${error instanceof Error ? error.message : "try refreshing Home when online."}`);
          });
        }
      })();
      try {
        await finishPromise;
      } catch (error) {
        finishPromise = null;
        showToast(error instanceof Error ? error.message : "Could not finish the exam.");
        finishButton.disabled = false;
        if (cancelButton) cancelButton.disabled = false;
        if (exam.mode !== "demo") {
          timerInterval = window.setInterval(updateTimer, 1000);
        }
      }
    };

    const recordDetectedExit = () => {
      if (!guest) {
        try {
          localStorage.setItem(exitMarkerKey, exam.id);
        } catch (error) {
          showToast(error instanceof Error ? error.message : "Could not record the exam exit.");
        }
      }
      saveAndFinish("left_screen");
    };

    content.querySelector("#previous-question").addEventListener("click", () => {
      const position = navigationOrder.indexOf(currentIndex);
      if (position > 0) {
        currentIndex = navigationOrder[position - 1];
        renderQuestion();
      }
    });
    content.querySelector("#next-question").addEventListener("click", () => {
      const position = navigationOrder.indexOf(currentIndex);
      if (position < navigationOrder.length - 1) {
        currentIndex = navigationOrder[position + 1];
        renderQuestion();
      }
    });
    content.querySelector("#clear-answer").addEventListener("click", async () => {
      try {
        exam = await saveExamAnswer(exam.id, exam.questions[currentIndex].id, null, { guest });
        renderQuestion();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not clear the answer.");
      }
    });
    content.querySelector("#bookmark-question")?.addEventListener("click", (event) => {
      try {
        const question = exam.questions[currentIndex];
        const saved = toggleSavedItem("questions", { key: String(question.id), question });
        event.currentTarget.setAttribute("aria-pressed", String(saved));
        event.currentTarget.setAttribute("aria-label", saved ? "Remove question bookmark" : "Bookmark question");
        event.currentTarget.title = saved ? "Remove bookmark" : "Bookmark question";
        showToast(saved ? "Question bookmarked on this device." : "Bookmark removed.", "success");
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not save the bookmark.");
      }
    });
    if (!guest && exam.mode !== "practice") {
      const reportDialog = content.querySelector("#question-report-dialog");
      const reportForm = content.querySelector("#question-report-form");
      const reportButton = content.querySelector("#submit-question-report");
      let reportQuestion = null;
      content.querySelector("#report-question").addEventListener("click", () => {
        reportQuestion = exam.questions[currentIndex];
        reportForm.reset();
        content.querySelector("#question-report-context").textContent = progress.textContent;
        reportDialog.showModal();
      });
      content.querySelector("#close-question-report").addEventListener("click", () => reportDialog.close());
      content.querySelector("#cancel-question-report").addEventListener("click", () => reportDialog.close());
      reportForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!reportForm.reportValidity() || reportButton.disabled) return;
        reportButton.disabled = true;
        try {
          const queued = await queueQuestionReport({
            questionId: reportQuestion.id, subjectSlug: reportQuestion.subjectSlug,
            year: exam.year, reason: reportForm.elements.reason.value
          });
          reportDialog.close();
          if (!navigator.onLine) {
            showToast("Report saved on this device. It will be sent when you reconnect.", "success");
          } else {
            showToast("Report saved on this device; sending for review.", "success");
            syncQuestionReports(queued.userId).then(() => {
              showToast("Question report sent for review.", "success");
            }).catch((error) => {
              console.error("Could not send question report.", error);
              showToast("Some reports could not be sent and remain saved on this device. They will be retried while the app is online.", "warning");
            });
          }
        } catch (error) {
          showToast(error instanceof Error ? error.message : "Could not save the question report.");
        } finally {
          reportButton.disabled = false;
        }
      });
    }
    finishButton.innerHTML = `${icon("file-check-2")} ${exam.mode !== "demo" ? "Submit exam" : "Finish demo"}`;
    const finishConfirmation = content.querySelector("#finish-confirmation");
    finishButton.addEventListener("click", () => finishConfirmation.showModal());
    content.querySelector("#cancel-finish").addEventListener("click", () => finishConfirmation.close());
    finishConfirmation.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finishConfirmation.close();
      }
    });
    content.querySelector("#confirm-finish").addEventListener("click", () => {
      finishConfirmation.close();
      finishButton.disabled = true;
      if (cancelButton) cancelButton.disabled = true;
      saveAndFinish("submitted");
    });
    if (cancelButton) {
      const cancelConfirmation = content.querySelector("#cancel-confirmation");
      cancelButton.addEventListener("click", () => cancelConfirmation.showModal());
      content.querySelector("#keep-exam").addEventListener("click", () => cancelConfirmation.close());
      content.querySelector("#confirm-cancel-exam").addEventListener("click", () => {
        cancelConfirmation.close();
        finishButton.disabled = true;
        cancelButton.disabled = true;
        saveAndFinish("cancelled");
      });
    }

    const calculator = content.querySelector("#exam-calculator");
    const calculatorDisplay = content.querySelector("#calculator-display");
    content.querySelector("#open-calculator").addEventListener("click", () => calculator.showModal());
    content.querySelector("#close-calculator").addEventListener("click", () => calculator.close());
    calculator.addEventListener("click", (event) => {
      if (event.target === calculator) calculator.close();
    });
    calculator.querySelectorAll("[data-calc-digit]").forEach((button) => {
      button.addEventListener("click", () => {
        calculatorValue = replaceCalculatorValue || calculatorValue === "0"
          ? button.dataset.calcDigit
          : `${calculatorValue}${button.dataset.calcDigit}`;
        replaceCalculatorValue = false;
        calculatorDisplay.textContent = calculatorValue;
      });
    });
    calculator.querySelectorAll("[data-calc-operator]").forEach((button) => {
      button.addEventListener("click", () => {
        if (calculatorOperator !== null && !replaceCalculatorValue) calculate();
        calculatorAccumulator = Number(calculatorValue);
        calculatorOperator = button.dataset.calcOperator;
        replaceCalculatorValue = true;
      });
    });
    calculator.querySelector('[data-calc-action="decimal"]').addEventListener("click", () => {
      if (replaceCalculatorValue) {
        calculatorValue = "0";
        replaceCalculatorValue = false;
      }
      if (!calculatorValue.includes(".")) calculatorValue += ".";
      calculatorDisplay.textContent = calculatorValue;
    });
    calculator.querySelector('[data-calc-action="clear"]').addEventListener("click", clearCalculator);
    calculator.querySelector('[data-calc-action="backspace"]').addEventListener("click", () => {
      if (replaceCalculatorValue) return;
      calculatorValue = calculatorValue.length > 1 ? calculatorValue.slice(0, -1) : "0";
      calculatorDisplay.textContent = calculatorValue;
    });
    calculator.querySelector('[data-calc-action="equals"]').addEventListener("click", calculate);

    function clearCalculator() {
      calculatorValue = "0";
      calculatorAccumulator = null;
      calculatorOperator = null;
      replaceCalculatorValue = false;
      calculatorDisplay.textContent = calculatorValue;
    }

    function calculate() {
      if (calculatorOperator === null || calculatorAccumulator === null) return;
      const right = Number(calculatorValue);
      let result;
      if (calculatorOperator === "+") result = calculatorAccumulator + right;
      if (calculatorOperator === "-") result = calculatorAccumulator - right;
      if (calculatorOperator === "*") result = calculatorAccumulator * right;
      if (calculatorOperator === "/") result = right === 0 ? NaN : calculatorAccumulator / right;
      calculatorValue = Number.isFinite(result) ? String(Number(result.toPrecision(10))) : "Error";
      calculatorDisplay.textContent = calculatorValue;
      calculatorAccumulator = null;
      calculatorOperator = null;
      replaceCalculatorValue = true;
    }

    const onVisibilityChange = () => {
      if (exam.mode === "demo" && document.visibilityState === "hidden") {
        recordDetectedExit();
      } else if (exam.mode !== "demo" && document.visibilityState === "visible") {
        updateTimer();
      }
    };
    const onPageHide = () => {
      if (exam.mode === "demo") recordDetectedExit();
    };
    const onPageShow = () => {
      if (exam.mode !== "demo") updateTimer();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);

    renderQuestion();
    if (exam.mode !== "demo") {
      timerInterval = window.setInterval(updateTimer, 1000);
    }
    updateTimer();

    let exitMarker = null;
    if (!guest) {
      try {
        exitMarker = localStorage.getItem(exitMarkerKey);
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not check the previous exam state.");
      }
    }
    loading.hidden = true;
    content.hidden = false;
    if (exitMarker === exam.id && exam.mode === "demo") {
      await saveAndFinish("left_screen");
    } else if (exitMarker) {
      try {
        localStorage.removeItem(exitMarkerKey);
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not clear the previous exam exit marker.");
      }
    }
  } catch (error) {
    window.GOODSCORES_EXAM_LOCKED = false;
    window.GOODSCORES_EXAM_ROUTE = null;
    loading.hidden = true;
    showToast(error instanceof Error ? error.message : "Could not load the exam.");
  }
}

export async function mountExamResult(root, resultId, { guest = false } = {}) {
  root.innerHTML = `
    <section class="container py-5">
      <div class="row justify-content-center">
        <div class="col-lg-10">
          <div class="text-secondary" id="result-loading" role="status">Loading your result…</div>
          <div id="result-content" hidden></div>
        </div>
      </div>
    </section>
  `;
  const loading = root.querySelector("#result-loading");
  const content = root.querySelector("#result-content");
  watchQuestionImages(content);
  try {
    const result = await getExamResult(resultId, { guest });
    if (!result) {
      throw new Error(guest ? "This demo result is no longer available. Start a new demo." : "This exam result is not available on this device.");
    }
    const reason = result.finishReason === "left_screen"
      ? "This attempt was submitted when the app was left or hidden."
      : result.finishReason === "time_expired"
        ? "The time limit ended."
        : "Your attempt was submitted.";
    const subjectScores = Object.values(result.subjectScores)
      .map((subject) => `<li class="list-group-item d-flex justify-content-between"><span>${escapeHtml(subject.name)}</span><strong>${subject.score} / ${subject.total}</strong></li>`)
      .join("");
    let savedQuestions = [];
    if (!guest) {
      try {
        savedQuestions = getSavedItems("questions");
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not read bookmarks.");
      }
    }
    const subjectQuestionCounts = new Map();
    const review = result.questions.map((question, index) => {
      const subjectKey = question.subjectSlug || question.subjectName || "other";
      const subjectNumber = (subjectQuestionCounts.get(subjectKey) || 0) + 1;
      subjectQuestionCounts.set(subjectKey, subjectNumber);
      const given = result.answers[String(question.id)] ?? null;
      const correct = given === question.answer;
      const answerLabel = (key) => key
        ? `${escapeHtml(String(key).toUpperCase())}. ${formatQuestionText(question.options[key] ?? "")}`
        : "Not answered";
      return `
        <article class="border rounded-3 p-3 mb-3">
          <h3 class="h6 fw-bold">Question ${result.mode === "full" ? subjectNumber : index + 1} · ${escapeHtml(question.subjectName || question.subjectSlug || "UTME")}</h3>
          <div class="question-text mb-3">${formatQuestionText(question.question)}</div>
          ${questionImage(question)}
          <div class="question-text mb-1 ${correct ? "text-success" : "text-danger"}"><strong>Your answer:</strong> ${answerLabel(given)}</div>
          <div class="question-text mb-1 text-success"><strong>Correct answer:</strong> ${answerLabel(question.answer)}</div>
          ${question.solution ? `<div class="question-text small text-secondary mb-0"><strong>Explanation:</strong> ${formatQuestionText(question.solution)}</div>` : ""}
          ${!guest ? `<button class="btn btn-outline-secondary btn-sm mt-3" type="button" data-bookmark-index="${index}" aria-pressed="${savedQuestions.some((item) => item.key === String(question.id))}">${savedQuestions.some((item) => item.key === String(question.id)) ? "Remove bookmark" : "Bookmark question"}</button>` : ""}
        </article>
      `;
    }).join("");

    content.innerHTML = `
      <div class="card border-0 shadow-sm">
        <div class="card-body p-4 p-md-5">
          <p class="eyebrow">${result.mode === "full" ? "Full mock result" : result.mode === "practice" ? "AI subject practice result" : "Free demo result"}</p>
          <h1 class="h2 fw-bold">${result.score} / ${result.questions.length}</h1>
          <p class="text-secondary">${Math.round((result.score / result.questions.length) * 100)}% correct · ${escapeHtml(reason)}</p>
          <h2 class="h5 fw-bold mt-4">Subject breakdown</h2>
          <ul class="list-group mb-4">${subjectScores}</ul>
          <details ${guest ? "open" : ""}>
            <summary class="btn btn-outline-secondary mb-3">Review answers and explanations</summary>
            ${review}
          </details>
          <div class="d-flex flex-wrap gap-2 mt-4">
            ${guest ? `<a class="btn btn-outline-success" href="#/demo">${icon("arrow-left")} Try another demo</a><a class="btn btn-primary" href="#/register">${icon("user-plus")} Create account</a>` : result.mode === "demo" ? `<a class="btn btn-outline-success" href="#/mock">${icon("arrow-left")} Back to mock</a>` : ""}
            ${result.mode === "practice" ? `<a class="btn btn-outline-success" href="#/practice">${icon("arrow-left")} Back to practice</a>` : ""}
            ${!guest ? `<a class="btn btn-primary" href="#/dashboard">${icon("layout-dashboard")} Back to dashboard</a>` : ""}
          </div>
        </div>
      </div>
    `;
    content.querySelectorAll("[data-bookmark-index]").forEach((button) => {
      button.addEventListener("click", () => {
        try {
          const question = result.questions[Number(button.dataset.bookmarkIndex)];
          const saved = toggleSavedItem("questions", { key: String(question.id), question });
          button.setAttribute("aria-pressed", String(saved));
          button.textContent = saved ? "Remove bookmark" : "Bookmark question";
        } catch (error) {
          showToast(error instanceof Error ? error.message : "Could not save the bookmark.");
        }
      });
    });
    loading.hidden = true;
    content.hidden = false;
  } catch (error) {
    loading.hidden = true;
    showToast(error instanceof Error ? error.message : "Could not load the result.");
    if (guest) {
      content.innerHTML = `<p class="text-secondary">This demo result is no longer available.</p><a class="btn btn-primary" href="#/demo">Start a new demo</a>`;
      content.hidden = false;
    }
  }
  if (guest) return clearGuestDemo;
}

function createResult(exam, finishReason) {
  const subjectScores = {};
  let score = 0;
  for (const question of exam.questions) {
    const slug = question.subjectSlug || "other";
    const name = question.subjectName || question.subjectSlug || "Other";
    subjectScores[slug] ??= { name, score: 0, total: 0 };
    subjectScores[slug].total += 1;
    if (exam.answers[String(question.id)] === question.answer) {
      subjectScores[slug].score += 1;
      score += 1;
    }
  }
  return {
    id: exam.id,
    mode: exam.mode,
    year: exam.year,
    questions: exam.questions,
    answers: exam.answers,
    startedAt: exam.startedAt,
    submittedAt: Date.now(),
    finishReason,
    score,
    subjectScores
  };
}


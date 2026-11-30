import {
  completeActiveExam,
  getActiveExam,
  getExamResult,
  getMockProgress,
  saveExamAnswer
} from "../questionCache.js";
import { isInstalledPwa } from "../pwa.js";
import { escapeHtml, formatQuestionText, icon, questionImage, showToast, watchQuestionImages } from "../dom.js";
import { getSavedItems, toggleSavedItem } from "../savedItems.js";

const EXIT_MARKER = "goodscores-prep:exam-exit";

export async function mountExamRunner(root) {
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
    if (!isInstalledPwa()) {
      window.GOODSCORES_EXAM_LOCKED = false;
      loading.hidden = true;
      content.innerHTML = `
        <div class="card border-0 shadow-sm">
          <div class="card-body p-4 p-md-5">
            <p class="eyebrow">Install required</p>
            <h1 class="h2 fw-bold">Open your exam in the GoodScores app</h1>
            <p class="text-secondary">Install GoodScores Prep and open it from your home screen or app launcher before starting an exam.</p>
            <a class="btn btn-primary" href="#/dashboard">${icon("arrow-left")} Back to dashboard</a>
          </div>
        </div>
      `;
      content.hidden = false;
      return;
    }

    const activeExam = await getActiveExam();
    if (!activeExam) {
      window.GOODSCORES_EXAM_LOCKED = false;
      loading.hidden = true;
      showToast("There is no active exam to resume. Visit Mock to prepare an exam.");
      return;
    }

    window.GOODSCORES_EXAM_LOCKED = true;
    const shellHeader = document.querySelector(".site-header");
    const shellFooter = document.querySelector(".site-footer");
    if (shellHeader) shellHeader.hidden = true;
    if (shellFooter) shellFooter.hidden = true;

    content.innerHTML = `
      <div class="exam-toolbar card border-0 shadow-sm mb-3">
        <div class="card-body d-flex flex-wrap justify-content-between align-items-center gap-3">
          <div>
            <p class="eyebrow mb-1">${activeExam.mode === "full" ? "Full UTME mock" : "Free demo practice"}</p>
            <h1 class="h5 fw-bold mb-0">${activeExam.year} · ${activeExam.questions.length} questions</h1>
          </div>
          <div class="d-flex align-items-center gap-2 ms-auto">
            <div class="text-end">
              <span class="small text-secondary d-block">${activeExam.mode === "full" ? "Time remaining" : "Time limit"}</span>
              <strong class="fs-4 font-monospace" id="exam-timer" role="timer" aria-live="off"></strong>
            </div>
            <button class="btn btn-outline-success" id="open-calculator" type="button" aria-haspopup="dialog" aria-controls="exam-calculator">${icon("calculator")} Calculator</button>
          </div>
        </div>
      </div>

      <div class="row g-3">
        <div class="col-lg-8">
          <section class="card border-0 shadow-sm h-100" aria-labelledby="question-title">
            <div class="card-body p-3 p-md-4">
              <div class="d-flex justify-content-between align-items-center gap-3 mb-3">
                <p class="small text-secondary mb-0" id="question-progress" role="status"></p>
                <button class="btn btn-sm btn-outline-secondary" id="clear-answer" type="button">${icon("x")} Clear answer</button>
              </div>
              <div id="question-panel"></div>
              <div class="d-flex justify-content-between gap-2 mt-4">
                <button class="btn btn-outline-secondary" id="previous-question" type="button">${icon("arrow-left")} Previous</button>
                <button class="btn btn-primary" id="next-question" type="button">Next ${icon("arrow-right")}</button>
              </div>
            </div>
          </section>
        </div>
        <div class="col-lg-4">
          <section class="card border-0 shadow-sm" aria-labelledby="question-map-title">
            <div class="card-body p-3">
              <div class="d-flex justify-content-between align-items-center mb-3">
                <h2 class="h6 fw-bold mb-0" id="question-map-title">Question map</h2>
                <span class="small text-secondary" id="answered-count"></span>
              </div>
              <div class="question-map" id="question-map" role="group" aria-label="Go to question"></div>
              <button class="btn btn-danger w-100 mt-3" id="finish-exam" type="button">${icon("file-check-2")} Submit exam</button>
              <p class="small text-secondary mt-2 mb-0">${activeExam.mode === "full"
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

      <dialog class="exam-confirm" id="finish-confirmation" aria-labelledby="finish-confirmation-title" aria-describedby="finish-confirmation-message">
        <div class="p-4">
          <h2 class="h5 fw-bold" id="finish-confirmation-title">${activeExam.mode === "full" ? "Submit exam?" : "Finish demo?"}</h2>
          <p class="text-secondary" id="finish-confirmation-message">${activeExam.mode === "full"
            ? "Submit this exam now? You cannot return to it after submission."
            : "Finish this demo attempt?"}</p>
          <div class="d-flex justify-content-end gap-2">
            <button class="btn btn-outline-secondary" id="cancel-finish" type="button" autofocus>${icon("arrow-left")} Keep practicing</button>
            <button class="btn btn-danger" id="confirm-finish" type="button">${icon("file-check-2")} ${activeExam.mode === "full" ? "Submit exam" : "Finish demo"}</button>
          </div>
        </div>
      </dialog>
    `;

    const timer = content.querySelector("#exam-timer");
    const timerLabel = timer.parentElement.querySelector("span");
    const questionPanel = content.querySelector("#question-panel");
    const questionMap = content.querySelector("#question-map");
    const progress = content.querySelector("#question-progress");
    const answeredCount = content.querySelector("#answered-count");
    const finishButton = content.querySelector("#finish-exam");
    let exam = activeExam;
    let currentIndex = 0;
    let finishPromise = null;
    let timerInterval = null;
    let calculatorValue = "0";
    let calculatorAccumulator = null;
    let calculatorOperator = null;
    let replaceCalculatorValue = false;

    const updateTimer = () => {
      if (exam.mode === "demo") {
        timerLabel.textContent = "Practice mode";
        timer.textContent = "Untimed";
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
      answeredCount.textContent = `${answered.size} answered`;
      questionMap.innerHTML = exam.questions.map((question, index) => {
        const isCurrent = index === currentIndex;
        const isAnswered = answered.has(String(question.id));
        const classes = isCurrent
          ? "btn btn-primary"
          : isAnswered ? "btn btn-success" : "btn btn-outline-secondary";
        const status = isCurrent ? ", current" : isAnswered ? ", answered" : ", unanswered";
        return `<button class="${classes}" type="button" data-question-index="${index}" aria-label="Question ${index + 1}${status}" ${isCurrent ? 'aria-current="true"' : ""}>${index + 1}</button>`;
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
      progress.textContent = `${subjectName} · Question ${currentIndex + 1} of ${exam.questions.length}`;
      questionPanel.innerHTML = `
        <h2 class="h5 fw-bold mb-3" id="question-title">Question ${currentIndex + 1}</h2>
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
            exam = await saveExamAnswer(exam.id, question.id, input.value);
            renderQuestionMap();
          } catch (error) {
            showToast(error instanceof Error ? error.message : "Could not save your answer.");
          }
        });
      });
      content.querySelector("#previous-question").disabled = currentIndex === 0;
      content.querySelector("#next-question").disabled = currentIndex === exam.questions.length - 1;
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
        const savedExam = await getActiveExam();
        if (!savedExam || savedExam.id !== exam.id) {
          throw new Error("The active exam changed before it could be submitted.");
        }
        exam = savedExam;
        const finishReason = exam.mode === "full" && Date.now() >= exam.expiresAt ? "time_expired" : reason;
        const result = createResult(exam, finishReason);
        await completeActiveExam(exam.id, result);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        window.removeEventListener("pagehide", onPageHide);
        window.removeEventListener("pageshow", onPageShow);
        try {
          localStorage.removeItem(EXIT_MARKER);
        } catch (error) {
          showToast(error instanceof Error ? error.message : "Could not clear the exam exit marker.");
        }
        window.GOODSCORES_EXAM_LOCKED = false;
        window.location.hash = `#/mock/results?id=${encodeURIComponent(exam.id)}`;
        if (result.mode === "full" && Number.isSafeInteger(exam.userId)) {
          getMockProgress(exam.userId).catch((error) => {
            showToast(`Result saved on this device. Sync failed: ${error instanceof Error ? error.message : "try refreshing Home when online."}`);
          });
        }
      })();
      try {
        await finishPromise;
      } catch (error) {
        finishPromise = null;
        showToast(error instanceof Error ? error.message : "Could not submit the exam.");
        finishButton.disabled = false;
        if (exam.mode === "full") {
          timerInterval = window.setInterval(updateTimer, 1000);
        }
      }
    };

    const recordDetectedExit = () => {
      try {
        localStorage.setItem(EXIT_MARKER, exam.id);
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not record the exam exit.");
      }
      saveAndFinish("left_screen");
    };

    content.querySelector("#previous-question").addEventListener("click", () => {
      if (currentIndex > 0) {
        currentIndex -= 1;
        renderQuestion();
      }
    });
    content.querySelector("#next-question").addEventListener("click", () => {
      if (currentIndex < exam.questions.length - 1) {
        currentIndex += 1;
        renderQuestion();
      }
    });
    content.querySelector("#clear-answer").addEventListener("click", async () => {
      try {
        exam = await saveExamAnswer(exam.id, exam.questions[currentIndex].id, null);
        renderQuestion();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not clear the answer.");
      }
    });
    finishButton.innerHTML = `${icon("file-check-2")} ${exam.mode === "full" ? "Submit exam" : "Finish demo"}`;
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
      saveAndFinish("submitted");
    });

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
      } else if (exam.mode === "full" && document.visibilityState === "visible") {
        updateTimer();
      }
    };
    const onPageHide = () => {
      if (exam.mode === "demo") recordDetectedExit();
    };
    const onPageShow = () => {
      if (exam.mode === "full") updateTimer();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);

    renderQuestion();
    if (exam.mode === "full") {
      timerInterval = window.setInterval(updateTimer, 1000);
    }
    updateTimer();

    let exitMarker = null;
    try {
      exitMarker = localStorage.getItem(EXIT_MARKER);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not check the previous exam state.");
    }
    loading.hidden = true;
    content.hidden = false;
    if (exitMarker === exam.id && exam.mode === "demo") {
      await saveAndFinish("left_screen");
    } else if (exitMarker) {
      try {
        localStorage.removeItem(EXIT_MARKER);
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not clear the previous exam exit marker.");
      }
    }
  } catch (error) {
    window.GOODSCORES_EXAM_LOCKED = false;
    loading.hidden = true;
    showToast(error instanceof Error ? error.message : "Could not load the exam.");
  }
}

export async function mountExamResult(root, resultId) {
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
    const result = await getExamResult(resultId);
    if (!result) {
      throw new Error("This exam result is not available on this device.");
    }
    const reason = result.finishReason === "left_screen"
      ? "This attempt was submitted when the app was left or hidden."
      : result.finishReason === "time_expired"
        ? "The two-hour time limit ended."
        : "Your attempt was submitted.";
    const subjectScores = Object.values(result.subjectScores)
      .map((subject) => `<li class="list-group-item d-flex justify-content-between"><span>${escapeHtml(subject.name)}</span><strong>${subject.score} / ${subject.total}</strong></li>`)
      .join("");
    let savedQuestions = [];
    try {
      savedQuestions = getSavedItems("questions");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not read bookmarks.");
    }
    const review = result.questions.map((question, index) => {
      const given = result.answers[String(question.id)] ?? null;
      const correct = given === question.answer;
      const answerLabel = (key) => key
        ? `${escapeHtml(String(key).toUpperCase())}. ${formatQuestionText(question.options[key] ?? "")}`
        : "Not answered";
      return `
        <article class="border rounded-3 p-3 mb-3">
          <h3 class="h6 fw-bold">Question ${index + 1} · ${escapeHtml(question.subjectName || question.subjectSlug || "UTME")}</h3>
          <div class="question-text mb-3">${formatQuestionText(question.question)}</div>
          ${questionImage(question)}
          <div class="question-text mb-1 ${correct ? "text-success" : "text-danger"}"><strong>Your answer:</strong> ${answerLabel(given)}</div>
          <div class="question-text mb-1 text-success"><strong>Correct answer:</strong> ${answerLabel(question.answer)}</div>
          ${question.solution ? `<div class="question-text small text-secondary mb-0"><strong>Explanation:</strong> ${formatQuestionText(question.solution)}</div>` : ""}
          <button class="btn btn-outline-secondary btn-sm mt-3" type="button" data-bookmark-index="${index}" aria-pressed="${savedQuestions.some((item) => item.key === String(question.id))}">${savedQuestions.some((item) => item.key === String(question.id)) ? "Remove bookmark" : "Bookmark question"}</button>
        </article>
      `;
    }).join("");

    content.innerHTML = `
      <div class="card border-0 shadow-sm">
        <div class="card-body p-4 p-md-5">
          <p class="eyebrow">${result.mode === "full" ? "Full mock result" : "Free demo result"}</p>
          <h1 class="h2 fw-bold">${result.score} / ${result.questions.length}</h1>
          <p class="text-secondary">${Math.round((result.score / result.questions.length) * 100)}% correct · ${escapeHtml(reason)}</p>
          <h2 class="h5 fw-bold mt-4">Subject breakdown</h2>
          <ul class="list-group mb-4">${subjectScores}</ul>
          <details>
            <summary class="btn btn-outline-secondary mb-3">Review answers and explanations</summary>
            ${review}
          </details>
          <div class="d-flex flex-wrap gap-2 mt-4">
            ${result.mode === "demo" ? `<a class="btn btn-outline-success" href="#/mock">${icon("arrow-left")} Back to mock</a>` : ""}
            <a class="btn btn-primary" href="#/dashboard">${icon("layout-dashboard")} Back to dashboard</a>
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
  }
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


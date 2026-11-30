import { apiGet, apiRequest, getStoredUserId } from "./api.js";

const DATABASE_NAME = "goodscores-prep-question-cache";
const STORE_NAME = "records";
const YEAR_LIST_KEY = "meta:available-years";
const ACTIVE_EXAM_KEY = "exam:active";
const YEAR_LIST_MAX_AGE = 24 * 60 * 60 * 1000;
export const FULL_MOCK_TARGET = 180;
export const FULL_MOCK_MAX_MISSING = 5;
let databasePromise;

function isValidFullMockCount(questions) {
  return Array.isArray(questions)
    && questions.length >= FULL_MOCK_TARGET - FULL_MOCK_MAX_MISSING
    && questions.length <= FULL_MOCK_TARGET;
}

function isValidPracticeCount(questions) {
  return Array.isArray(questions) && questions.length >= 20 && questions.length <= 60;
}

function openDatabase() {
  if (!("indexedDB" in window)) {
    throw new Error("This browser does not support local question storage.");
  }
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error || new Error("Could not open local question storage."));
      request.onblocked = () => reject(new Error("Close other GoodScores Prep tabs to update local question storage."));
    });
  }
  return databasePromise;
}

async function readRecord(key) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Could not read local question storage."));
    transaction.onabort = () => reject(transaction.error || new Error("Could not read local question storage."));
  });
}

export async function getQuestionSet(subjectSlug, year) {
  const record = await readRecord(`questions:${year}:${subjectSlug}`);
  if (record === null) {
    return { questions: [] };
  }
  if (record.version !== 1 || record.subjectSlug !== subjectSlug || record.year !== year
    || !Array.isArray(record.questions)
    || record.questions.some((question) => !Number.isSafeInteger(question?.id))) {
    throw new Error("The saved question cache is invalid. Clear this browser’s GoodScores Prep site data and retry.");
  }
  return record;
}

export async function mergeQuestionSet(subjectSlug, year, questions) {
  if (!Array.isArray(questions) || questions.some((question) => !Number.isSafeInteger(question?.id))) {
    throw new Error("The question response cannot be saved because its data is invalid.");
  }

  const database = await openDatabase();
  const key = `questions:${year}:${subjectSlug}`;

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(key);
    let result;
    let validationError = null;

    request.onsuccess = () => {
      const current = request.result;
      if (current && (current.version !== 1 || current.subjectSlug !== subjectSlug
        || current.year !== year || !Array.isArray(current.questions)
        || current.questions.some((question) => !Number.isSafeInteger(question?.id)))) {
        validationError = new Error("The saved question cache is invalid. Clear this browser’s GoodScores Prep site data and retry.");
        transaction.abort();
        return;
      }

      const existing = current?.questions ?? [];
      const byId = new Map(existing.map((question) => [question.id, question]));
      let addedCount = 0;
      for (const question of questions) {
        if (!byId.has(question.id)) {
          byId.set(question.id, question);
          addedCount += 1;
        }
      }

      result = {
        addedCount,
        record: {
          key,
          version: 1,
          subjectSlug,
          year,
          questions: [...byId.values()],
          updatedAt: Date.now()
        }
      };
      store.put(result.record);
    };
    request.onerror = () => reject(request.error || new Error("Could not merge fetched questions."));
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(validationError || transaction.error || new Error("Could not save fetched questions."));
    transaction.onabort = () => reject(validationError || transaction.error || new Error("Could not save fetched questions."));
  });
}

export async function getAvailableYears() {
  const record = await readRecord(YEAR_LIST_KEY);
  if (record === null) {
    return null;
  }
  if (record.version !== 1 || !Array.isArray(record.years)
    || !Number.isSafeInteger(record.updatedAt)
    || record.years.some((year) => !Number.isInteger(year))) {
    throw new Error("The saved exam-year cache is invalid. Clear this browser’s GoodScores Prep site data and retry.");
  }
  if (Date.now() - record.updatedAt > YEAR_LIST_MAX_AGE) {
    return null;
  }
  return record.years;
}

export async function saveAvailableYears(years) {
  await writeRecord({
    key: YEAR_LIST_KEY,
    version: 1,
    years,
    updatedAt: Date.now()
  });
}

export async function savePreparedMock(year, questions) {
  await writeRecord({
    key: `prepared:${year}`,
    version: 1,
    year,
    questions,
    updatedAt: Date.now()
  });
}

export async function getPreparedMock(year) {
  const record = await readRecord(`prepared:${year}`);
  if (record === null) {
    return null;
  }
  if (record.version !== 1 || record.year !== year || !isValidFullMockCount(record.questions)
    || new Set(record.questions.map((question) => question?.id)).size !== record.questions.length) {
    throw new Error("The saved mock is invalid. Prepare it again before starting the exam.");
  }
  return record.questions;
}

export async function getActiveExam() {
  const record = await readRecord(ACTIVE_EXAM_KEY);
  if (record === null) {
    return null;
  }
  if (record.userId && record.userId !== getStoredUserId()) {
    throw new Error("The active exam belongs to a different account. Sign in to that account to resume it.");
  }
  const validCount = record.mode === "full" ? isValidFullMockCount(record.questions)
    : record.mode === "practice" ? isValidPracticeCount(record.questions)
      : Array.isArray(record.questions) && record.questions.length > 0 && record.questions.length <= 7;
  if (record.version !== 1 || typeof record.id !== "string"
    || !["full", "demo", "practice"].includes(record.mode) || !validCount
    || (record.mode === "practice" ? record.year !== null : !Number.isInteger(record.year)) || !Number.isSafeInteger(record.startedAt)
    || (record.mode !== "demo" && (!Number.isSafeInteger(record.expiresAt) || record.expiresAt <= record.startedAt))
    || (record.mode === "practice" && (record.expiresAt - record.startedAt < 10 * 60000 || record.expiresAt - record.startedAt > 60 * 60000))
    || (record.mode === "demo" && record.expiresAt !== null)
    || !Array.isArray(record.questions)
    || record.questions.some((question) => !isValidExamQuestion(question))
    || new Set(record.questions.map((question) => question.id)).size !== record.questions.length
    || !isValidAnswerMap(record.answers, record.questions)) {
    throw new Error("The saved exam session is invalid. Do not start another attempt until it is cleared.");
  }
  return record;
}

export async function createActiveExam({ mode, year = null, questions, durationMinutes }) {
  const validCount = mode === "full"
    ? isValidFullMockCount(questions)
    : mode === "practice" ? isValidPracticeCount(questions)
      : mode === "demo" && Array.isArray(questions) && questions.length > 0 && questions.length <= 7;
  if (!["full", "demo", "practice"].includes(mode)
    || (mode === "practice" ? year !== null || !Number.isInteger(durationMinutes) || durationMinutes < 10 || durationMinutes > 60 : !Number.isInteger(year)) || !validCount
    || !Array.isArray(questions) || questions.some((question) => !isValidExamQuestion(question))
    || new Set(questions.map((question) => question.id)).size !== questions.length) {
    throw new Error("This exam does not contain a valid set of unique questions.");
  }

  const userId = getStoredUserId();
  if (!userId) {
    throw new Error("Sign in before starting an exam.");
  }
  const startedAt = Date.now();
  const record = {
    key: ACTIVE_EXAM_KEY,
    version: 1,
    userId,
    id: createExamId(),
    mode,
    year,
    questions,
    answers: {},
    startedAt,
    expiresAt: mode === "full" ? startedAt + 2 * 60 * 60 * 1000
      : mode === "practice" ? startedAt + durationMinutes * 60 * 1000 : null
  };
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const request = transaction.objectStore(STORE_NAME).add(record);
    let validationError = null;
    request.onerror = () => {
      if (request.error?.name === "ConstraintError") {
        validationError = new Error("An exam attempt is already active. Resume it before starting another.");
      }
    };
    transaction.oncomplete = () => resolve(record);
    transaction.onerror = () => reject(validationError || transaction.error || new Error("Could not save the exam session."));
    transaction.onabort = () => reject(validationError || transaction.error || new Error("Could not save the exam session."));
  });
}

export async function saveExamAnswer(examId, questionId, answer) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(ACTIVE_EXAM_KEY);
    let result;
    let validationError = null;

    request.onsuccess = () => {
      const activeExam = request.result;
      const question = activeExam?.questions?.find((item) => item.id === questionId);
      if (!activeExam || activeExam.id !== examId || !question) {
        validationError = new Error("The active exam changed. Reload the exam before answering.");
        transaction.abort();
        return;
      }
      if (activeExam.expiresAt !== null && Date.now() >= activeExam.expiresAt) {
        validationError = new Error("The exam time has ended.");
        transaction.abort();
        return;
      }
      if (answer !== null && (typeof answer !== "string" || !Object.prototype.hasOwnProperty.call(question.options, answer))) {
        validationError = new Error("Choose one of the listed answer options.");
        transaction.abort();
        return;
      }

      const answers = { ...activeExam.answers };
      if (answer === null) {
        delete answers[String(questionId)];
      } else {
        answers[String(questionId)] = answer;
      }
      result = { ...activeExam, answers };
      store.put(result);
    };
    request.onerror = () => reject(request.error || new Error("Could not load the active exam."));
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(validationError || transaction.error || new Error("Could not save the answer."));
    transaction.onabort = () => reject(validationError || transaction.error || new Error("Could not save the answer."));
  });
}

export async function completeActiveExam(examId, result) {
  if (!result || result.id !== examId || !Array.isArray(result.questions)
    || result.questions.length < 1
    || result.questions.some((question) => !isValidExamQuestion(question))
    || new Set(result.questions.map((question) => question.id)).size !== result.questions.length
    || !isValidAnswerMap(result.answers, result.questions)
    || !result.subjectScores || typeof result.subjectScores !== "object" || Array.isArray(result.subjectScores)
    || !Number.isInteger(result.score) || result.score < 0 || result.score > result.questions.length) {
    throw new Error("The exam result is invalid and could not be saved.");
  }

  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(ACTIVE_EXAM_KEY);
    let validationError = null;

    request.onsuccess = () => {
      if (!request.result || request.result.id !== examId) {
        validationError = new Error("The active exam changed before it could be submitted.");
        transaction.abort();
        return;
      }
      store.put({
        key: `result:${examId}`,
        version: 1,
        ...result,
        userId: request.result.userId,
        pendingSync: result.mode === "full" && Number.isSafeInteger(request.result.userId)
      });
      store.delete(ACTIVE_EXAM_KEY);
    };
    request.onerror = () => reject(request.error || new Error("Could not load the active exam."));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(validationError || transaction.error || new Error("Could not save the exam result."));
    transaction.onabort = () => reject(validationError || transaction.error || new Error("Could not save the exam result."));
  });
}

export async function getExamResult(examId) {
  if (typeof examId !== "string" || examId === "") {
    return null;
  }
  const record = await readRecord(`result:${examId}`);
  if (record === null) {
    return null;
  }
  if (record.userId && record.userId !== getStoredUserId()) {
    throw new Error("This exam result belongs to a different account.");
  }
  if (record.version !== 1 || record.id !== examId || !Array.isArray(record.questions)
    || record.questions.length < 1
    || !["full", "demo", "practice"].includes(record.mode)
    || record.questions.some((question) => !isValidExamQuestion(question))
    || new Set(record.questions.map((question) => question.id)).size !== record.questions.length
    || !isValidAnswerMap(record.answers, record.questions)
    || !record.subjectScores || typeof record.subjectScores !== "object" || Array.isArray(record.subjectScores)
    || !Number.isInteger(record.score) || record.score < 0 || record.score > record.questions.length) {
    throw new Error("The saved exam result is invalid.");
  }
  return record;
}

function getLocalResults(userId) {
  return openDatabase().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).getAll(
      IDBKeyRange.bound("result:", "result:\uffff")
    );
    request.onsuccess = () => resolve(request.result.filter((record) => record.userId === userId));
    request.onerror = () => reject(request.error || new Error("Could not read local results."));
    transaction.onabort = () => reject(transaction.error || new Error("Could not read local results."));
  }));
}

const syncRequests = new Map();
const initializedProgress = new Set();
window.addEventListener("goodscores:signin", () => initializedProgress.clear());

export async function getCachedMockProgress(userId) {
  if (!Number.isSafeInteger(userId) || userId < 1 || userId !== getStoredUserId()) {
    throw new Error("Sign in to view your progress.");
  }
  const cache = await readRecord(`progress:${userId}`);
  const localResults = await getLocalResults(userId);
  if (!cache && !localResults.some((result) => result.mode === "full")) return null;
  if (cache && (cache.version !== 1 || !Array.isArray(cache.results))) {
    throw new Error("The saved progress cache is invalid.");
  }
  const results = [...(cache?.results ?? [])];
  const ids = new Set(results.map((result) => result.id));
  for (const result of localResults) {
    if (result.mode === "full" && !ids.has(result.id)) {
      results.push({
        id: result.id, year: result.year, startedAt: result.startedAt,
        submittedAt: result.submittedAt, score: result.score,
        total: result.questions.length, subjectScores: result.subjectScores
      });
    }
  }
  return { results, localIds: new Set(localResults.map((result) => result.id)) };
}

export async function getMockProgress(userId, { refresh = false } = {}) {
  if (!Number.isSafeInteger(userId) || userId < 1 || userId !== getStoredUserId()) {
    throw new Error("Sign in to view your progress.");
  }
  if (syncRequests.has(userId)) {
    const result = await syncRequests.get(userId);
    return refresh ? getMockProgress(userId, { refresh: true }) : result;
  }
  const promise = syncMockProgress(userId, refresh || !initializedProgress.has(userId))
    .then((result) => {
      initializedProgress.add(userId);
      return result;
    })
    .finally(() => syncRequests.delete(userId));
  syncRequests.set(userId, promise);
  return promise;
}

async function syncMockProgress(userId, refresh) {
  const key = `progress:${userId}`;
  let cache = await readRecord(key);
  if (cache && (cache.version !== 1 || !Array.isArray(cache.results) || !Number.isSafeInteger(cache.cursor))) {
    throw new Error("The saved progress cache is invalid.");
  }
  const localResults = await getLocalResults(userId);
  const pending = localResults.filter((result) => result.pendingSync);
  for (const result of pending) {
    await apiRequest("/api/mock/results", {
      method: "POST",
      body: {
        userId,
        id: result.id, year: result.year, startedAt: result.startedAt,
        submittedAt: result.submittedAt, score: result.score,
        total: result.questions.length, subjectScores: result.subjectScores
      }
    });
  }
  if (!cache || refresh || pending.length > 0) {
    cache = cache || { key, version: 1, cursor: 0, results: [] };
    let hasMore;
    do {
      const data = await apiGet(`/api/mock/results?after=${cache.cursor}`);
      if (data.userId !== userId || !Array.isArray(data.results) || typeof data.hasMore !== "boolean") {
        throw new Error("The server returned invalid progress data.");
      }
      for (const result of data.results) {
        if (!Number.isSafeInteger(result.cursor) || result.cursor <= cache.cursor) {
          throw new Error("The server returned an invalid progress cursor.");
        }
        cache.results.push(result);
        cache.cursor = result.cursor;
      }
      hasMore = data.hasMore;
      if (hasMore && data.results.length === 0) throw new Error("The progress response is incomplete.");
      await writeRecord(cache);
    } while (hasMore);
  }
  for (const result of pending) {
    await writeRecord({ ...result, pendingSync: false });
  }
  return { results: cache.results, localIds: new Set(localResults.map((result) => result.id)) };
}

function isValidExamQuestion(question) {
  return Number.isSafeInteger(question?.id) && typeof question.question === "string"
    && typeof question.answer === "string" && question.options !== null
    && typeof question.options === "object" && !Array.isArray(question.options)
    && Object.prototype.hasOwnProperty.call(question.options, question.answer)
    && Object.values(question.options).every((option) => typeof option === "string");
}

function isValidAnswerMap(answers, questions) {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    return false;
  }
  return Object.entries(answers).every(([questionId, answer]) => {
    const question = questions.find((item) => String(item.id) === questionId);
    return question && typeof answer === "string"
      && Object.prototype.hasOwnProperty.call(question.options, answer);
  });
}

function createExamId() {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const values = new Uint32Array(2);
  crypto.getRandomValues(values);
  return `${Date.now()}-${values[0]}-${values[1]}`;
}

async function writeRecord(record) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(record);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Could not save local question data."));
    transaction.onabort = () => reject(transaction.error || new Error("Could not save local question data."));
  });
}

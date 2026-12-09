import { apiGet, apiGetBlob, apiRequest, getStoredUserId } from "./api.js";

const DATABASE_NAME = "goodscores-prep-question-cache";
const STORE_NAME = "records";
const YEAR_LIST_KEY = "meta:available-years";
const OFFLINE_PROFILE_KEY = "meta:offline-profile";
const OFFLINE_ARCHIVE_MANIFEST_KEY = "meta:offline-archive-manifest";
const ACTIVE_EXAM_KEY = "exam:active";
const YEAR_LIST_MAX_AGE = 24 * 60 * 60 * 1000;
const IMAGE_CACHE_NAME = "goodscores-question-images-v1";
export const FULL_MOCK_TARGET = 180;
export const FULL_MOCK_MAX_MISSING = 5;
let databasePromise;
let guestExam = null;
let guestResult = null;

export function clearGuestDemo() {
  guestExam = null;
  guestResult = null;
}

export async function clearLegacyGuestDemo() {
  if (!("indexedDB" in window)) return;
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    store.delete("guest-exam:active");
    const request = store.openCursor(IDBKeyRange.bound("guest-result:", "guest-result:\uffff"));
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Could not clear previous guest demo data."));
    transaction.onabort = () => reject(transaction.error || new Error("Could not clear previous guest demo data."));
  });
}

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
      request.onblocked = () => reject(new Error("Close other UTME GoodScores tabs to update local question storage."));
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
    throw new Error("The saved question cache is invalid. Clear this browser’s UTME GoodScores site data and retry.");
  }
  return record;
}

export async function mergeQuestionSet(subjectSlug, year, questions) {
  if (!Array.isArray(questions) || questions.some((question) => !Number.isSafeInteger(question?.id))) {
    throw new Error("The question response cannot be saved because its data is invalid.");
  }
  questions = await cacheQuestionImages(questions);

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
        validationError = new Error("The saved question cache is invalid. Clear this browser’s UTME GoodScores site data and retry.");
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
        } else if (!question.imageUnavailable) {
          byId.set(question.id, question);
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

export async function getAvailableYears({ allowStale = false, subjectSlugs = [] } = {}) {
  const record = await readYearList(subjectSlugs);
  if (record === null) {
    return null;
  }
  if (!allowStale && Date.now() - record.updatedAt > YEAR_LIST_MAX_AGE) {
    return null;
  }
  if (!allowStale && !record.hasOfflineYearMetadata) return null;
  return record.years;
}

export async function getOfflineReadyYears({ subjectSlugs = [] } = {}) {
  const record = await readYearList(subjectSlugs);
  return record?.offlineYears ?? [];
}

export async function saveOfflineProfile(profile) {
  if (!profile?.user || !Number.isSafeInteger(profile.user.id)
    || profile.user.id !== getStoredUserId()
    || typeof profile.user.name !== "string" || typeof profile.user.email !== "string"
    || (profile.user.accessExpiresAt !== null && typeof profile.user.accessExpiresAt !== "string")
    || typeof profile.user.emailVerified !== "boolean"
    || typeof profile.onboardingComplete !== "boolean" || !Array.isArray(profile.subjects)
    || profile.subjects.some(subject => typeof subject?.slug !== "string" || typeof subject?.name !== "string")) {
    throw new Error("The account profile cannot be saved for offline use.");
  }
  await writeRecord({
    key: OFFLINE_PROFILE_KEY,
    version: 1,
    userId: profile.user.id,
    user: {
      id: profile.user.id,
      name: profile.user.name,
      email: profile.user.email,
      whatsappPhone: typeof profile.user.whatsappPhone === "string" ? profile.user.whatsappPhone : "",
      emailVerified: profile.user.emailVerified,
      accessExpiresAt: profile.user.accessExpiresAt
    },
    onboardingComplete: profile.onboardingComplete,
    subjects: profile.subjects.map(({ slug, name }) => ({ slug, name })),
    updatedAt: Date.now()
  });
}

export async function getOfflineProfile() {
  const record = await readRecord(OFFLINE_PROFILE_KEY);
  if (record === null) return null;
  const subjectsValid = Array.isArray(record.subjects) && record.subjects.every(subject =>
    typeof subject?.slug === "string" && /^[a-z0-9-]{1,50}$/.test(subject.slug)
    && typeof subject.name === "string");
  if (record.version !== 1 || record.userId !== getStoredUserId()
    || !record.user || record.user.id !== record.userId
    || (record.user.accessExpiresAt !== null && typeof record.user.accessExpiresAt !== "string")
    || typeof record.onboardingComplete !== "boolean" || !subjectsValid
    || !Number.isSafeInteger(record.updatedAt)) {
    throw new Error("The saved offline account profile is invalid. Sign in online to refresh it.");
  }
  return {
    user: {
      ...record.user,
      name: typeof record.user.name === "string" ? record.user.name : "",
      email: typeof record.user.email === "string" ? record.user.email : "",
      whatsappPhone: typeof record.user.whatsappPhone === "string" ? record.user.whatsappPhone : "",
      emailVerified: record.user.emailVerified === true
    },
    onboardingComplete: record.onboardingComplete,
    subjects: record.subjects,
    updatedAt: record.updatedAt
  };
}

export async function saveLessonAudio(lessonId, blob) {
  if ((!Number.isSafeInteger(lessonId) && typeof lessonId !== "string")
    || String(lessonId).length === 0 || !(blob instanceof Blob)
    || !blob.type.startsWith("audio/") || blob.size === 0 || blob.size > 30 * 1024 * 1024) {
    throw new Error("The voiceover cannot be saved because its audio data is invalid.");
  }
  await writeRecord({
    key: `saved-audio:${lessonId}`,
    version: 1,
    lessonId: String(lessonId),
    audio: blob,
    updatedAt: Date.now()
  });
}

export async function getSavedLessonAudio(lessonId) {
  const record = await readRecord(`saved-audio:${lessonId}`);
  if (record === null) return null;
  if (record.version !== 1 || record.lessonId !== String(lessonId)
    || !(record.audio instanceof Blob) || !record.audio.type.startsWith("audio/")
    || record.audio.size === 0 || record.audio.size > 30 * 1024 * 1024
    || !Number.isSafeInteger(record.updatedAt)) {
    throw new Error("The saved voiceover is invalid. Connect online and save it again.");
  }
  return record.audio;
}

export async function saveAvailableYears(years, subjectSlugs, offlineYears = []) {
  const subjectSignature = [...new Set(subjectSlugs)].sort().join("|");
  if (!subjectSignature || !Array.isArray(years) || years.some(year => !Number.isInteger(year))
    || !Array.isArray(offlineYears)
    || offlineYears.some(year => !Number.isInteger(year) || !years.includes(year))) {
    throw new Error("The exam-year list cannot be saved because its data is invalid.");
  }
  await writeRecord({
    key: YEAR_LIST_KEY,
    version: 1,
    years,
    offlineYears,
    subjectSignature,
    updatedAt: Date.now()
  });
}

async function readYearList(subjectSlugs) {
  const record = await readRecord(YEAR_LIST_KEY);
  if (record === null) return null;
  const subjectSignature = [...new Set(subjectSlugs)].sort().join("|");
  if (record.version !== 1 || !Array.isArray(record.years)
    || !Number.isSafeInteger(record.updatedAt)
    || record.years.some(year => !Number.isInteger(year))) {
    throw new Error("The saved exam-year cache is invalid. Clear this browser’s UTME GoodScores site data and retry.");
  }
  if (!subjectSignature || record.subjectSignature !== subjectSignature) return null;
  const offlineYears = record.offlineYears ?? [];
  if (!Array.isArray(offlineYears)
    || offlineYears.some(year => !Number.isInteger(year) || !record.years.includes(year))) {
    throw new Error("The saved offline-year list is invalid. Connect online to refresh it.");
  }
  return { ...record, offlineYears, hasOfflineYearMetadata: Array.isArray(record.offlineYears) };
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

export async function saveMockForOffline(year) {
  const questions = await getPreparedMock(year);
  if (!questions) throw new Error("Prepare the mock before saving it offline.");
  if (!navigator.serviceWorker?.controller || !("caches" in window)) {
    throw new Error("Offline app files are not ready. Connect online and reload the app before saving.");
  }
  const root = new URL("./", window.location.href);
  for (const path of ["./", "assets/js/main.js", "assets/js/questionCache.js", "assets/js/pages/examRunner.js"]) {
    if (!(await caches.match(new URL(path, root).href))) {
      throw new Error("Offline app files are incomplete. Connect online and reload the app before saving.");
    }
  }

  const saved = await cacheQuestionImages(questions);
  const imageCache = await caches.open(IMAGE_CACHE_NAME);
  for (const question of saved) {
    for (const field of ["image", "explanationImage"]) {
      const unavailable = field === "image" ? "imageUnavailable" : "explanationImageUnavailable";
      if (question[unavailable]
        || (question[field] && !(await imageCache.match(question[field])))) {
        throw new Error("Some question images could not be saved. Reconnect, retry the affected subject and save again before going offline.");
      }
    }
  }
  for (const subjectSlug of new Set(saved.map(question => question.subjectSlug))) {
    await mergeQuestionSet(subjectSlug, year, saved.filter(question => question.subjectSlug === subjectSlug));
  }
  await savePreparedMock(year, saved);
}

export async function getActiveExam({ guest = false } = {}) {
  if (guest) return guestExam;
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

export async function createActiveExam({ mode, year = null, questions, durationMinutes, guest = false }) {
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

  const userId = guest ? null : getStoredUserId();
  if (guest && mode !== "demo") {
    throw new Error("Guest access is limited to the demo.");
  }
  if (!guest && !userId) {
    throw new Error("Sign in before starting an exam.");
  }
  if (!guest) questions = await cacheQuestionImages(questions);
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
  if (guest) {
    if (guestExam) throw new Error("A demo attempt is already active. Resume it before starting another.");
    guestResult = null;
    guestExam = record;
    return record;
  }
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

export async function cacheQuestionImages(questions) {
  if (!Array.isArray(questions) || questions.length === 0) return questions;
  const result = [];
  for (const question of questions) {
    let cached = { ...question };
    for (const field of ["image", "explanationImage"]) {
      let imagePath = cached[field];
      const source = cached[`${field}Source`];
      if (typeof imagePath === "string" && !imagePath.startsWith("/api/questions/assets/") && source) {
        const cache = await caches.open(IMAGE_CACHE_NAME);
        if (!(await cache.match(imagePath))) imagePath = source;
      }
      imagePath = imagePath || source;
      if (typeof imagePath !== "string" || !imagePath.startsWith("/api/questions/assets/")) continue;
      if (!navigator.onLine) {
        cached[field] = null;
        cached[`${field}Source`] = imagePath;
        cached[field === "image" ? "imageUnavailable" : "explanationImageUnavailable"] = true;
        continue;
      }
      try {
        const key = await imageCacheKey(imagePath);
        const localUrl = new URL(`offline-question-assets/${key}`, new URL("./", window.location.href)).href;
        const cache = await caches.open(IMAGE_CACHE_NAME);
        if (!(await cache.match(localUrl))) {
          const blob = await apiGetBlob(imagePath);
          await cache.put(localUrl, new Response(blob, {
            headers: {
              "Content-Type": blob.type,
              "Cache-Control": "public, max-age=31536000, immutable"
            }
          }));
        }
        cached[field] = localUrl;
        cached[`${field}Source`] = imagePath;
        cached[field === "image" ? "imageUnavailable" : "explanationImageUnavailable"] = false;
      } catch (error) {
        console.error("Question image was not cached for offline use.", error);
        cached[field] = null;
        cached[`${field}Source`] = imagePath;
        cached[field === "image" ? "imageUnavailable" : "explanationImageUnavailable"] = true;
      }
    }
    result.push(cached);
  }
  return result;
}

export async function downloadOfflineArchive(onProgress = () => {}, shouldPause = () => false) {
  const manifest = await apiGet("/api/questions/archive-manifest");
  if (!Array.isArray(manifest.archives)) {
    throw new Error("The offline archive manifest is invalid.");
  }
  const archives = manifest.archives;
  const archiveKeys = new Set();
  for (const archive of archives) {
    if (!/^[a-z0-9-]{1,50}$/.test(archive.subjectSlug) || !Number.isInteger(archive.year)
      || !Number.isInteger(archive.questionCount) || archive.questionCount < 1
      || typeof archive.updatedAt !== "string") {
      throw new Error("The offline archive contains invalid subject/year metadata.");
    }
    const key = `${archive.year}:${archive.subjectSlug}`;
    if (archiveKeys.has(key)) throw new Error("The offline archive contains duplicate subject/year metadata.");
    archiveKeys.add(key);
  }
  const cachedManifest = await readRecord(OFFLINE_ARCHIVE_MANIFEST_KEY);
  if (cachedManifest !== null) {
    if (cachedManifest.version !== 1 || !Array.isArray(cachedManifest.archives)) {
      throw new Error("The saved offline archive manifest is invalid.");
    }
    for (const cachedArchive of cachedManifest.archives) {
      if (!/^[a-z0-9-]{1,50}$/.test(cachedArchive?.subjectSlug) || !Number.isInteger(cachedArchive?.year)) {
        throw new Error("The saved offline archive manifest is invalid.");
      }
      if (!archiveKeys.has(`${cachedArchive.year}:${cachedArchive.subjectSlug}`)) {
        await removeRecord(`offline-download:${cachedArchive.year}:${cachedArchive.subjectSlug}`);
      }
    }
  }
  await writeRecord({
    key: OFFLINE_ARCHIVE_MANIFEST_KEY,
    version: 1,
    archives: archives.map(({ subjectSlug, year }) => ({ subjectSlug, year })),
    updatedAt: Date.now()
  });
  let downloadedQuestions = 0;
  let completedArchives = 0;
  let missingImages = 0;

  for (const archive of archives) {
    const progressKey = `offline-download:${archive.year}:${archive.subjectSlug}`;
    let progress = await readRecord(progressKey);
    let cached = await getQuestionSet(archive.subjectSlug, archive.year);
    if (progress?.version === 1 && progress.done && progress.updatedAt === archive.updatedAt
      && cached.questions.length === archive.questionCount) {
      const failedImages = cached.questions.filter(question =>
        question.imageUnavailable || question.explanationImageUnavailable);
      if (failedImages.length > 0) {
        await mergeQuestionSet(archive.subjectSlug, archive.year, failedImages);
      }
      cached = await getQuestionSet(archive.subjectSlug, archive.year);
      downloadedQuestions += cached.questions.length;
      missingImages += cached.questions.filter(question =>
        question.imageUnavailable || question.explanationImageUnavailable).length;
      completedArchives++;
      onProgress({
        completedArchives,
        totalArchives: archives.length,
        downloadedQuestions,
        missingImages,
        subjectSlug: archive.subjectSlug,
        year: archive.year,
        cachedCount: cached.questions.length
      });
      continue;
    }

    const progressConsistent = progress?.version === 1 && progress.updatedAt === archive.updatedAt
      && Number.isSafeInteger(progress.cursor) && Number.isSafeInteger(progress.cachedCount)
      && cached.questions.length === progress.cachedCount
      && !(progress.done && cached.questions.length !== archive.questionCount);
    let cursor = progressConsistent ? progress.cursor : 0;
    let resetArchiveCache = !progressConsistent;
    let cachedQuestionCount = progressConsistent ? cached.questions.length : 0;
    downloadedQuestions += cachedQuestionCount;
    let archiveFinished = false;
    while (!archiveFinished) {
      if (shouldPause()) {
        return { paused: true, completedArchives, totalArchives: archives.length, downloadedQuestions, missingImages };
      }
      const params = new URLSearchParams({
        subjectSlug: archive.subjectSlug,
        year: String(archive.year),
        afterId: String(cursor),
        limit: "50"
      });
      const page = await apiGet(`/api/questions/archive?${params}`);
      if (page.subjectSlug !== archive.subjectSlug || page.year !== archive.year
        || !Array.isArray(page.questions) || !Number.isSafeInteger(page.nextCursor)
        || typeof page.hasMore !== "boolean"
        || page.questions.some(question => !Number.isSafeInteger(question?.id))) {
        throw new Error("The offline archive page is invalid.");
      }
      const previousCursor = cursor;
      if (resetArchiveCache) {
        await writeRecord({
          key: `questions:${archive.year}:${archive.subjectSlug}`,
          version: 1,
          subjectSlug: archive.subjectSlug,
          year: archive.year,
          questions: [],
          updatedAt: Date.now()
        });
        resetArchiveCache = false;
        cachedQuestionCount = 0;
      }
      const merged = await mergeQuestionSet(archive.subjectSlug, archive.year, page.questions);
      cursor = page.nextCursor;
      archiveFinished = !page.hasMore;
      await writeRecord({
        key: progressKey,
        version: 1,
        cursor,
        done: archiveFinished,
        updatedAt: archive.updatedAt,
        cachedCount: merged.record.questions.length,
        updatedAtLocal: Date.now()
      });
      downloadedQuestions += merged.record.questions.length - cachedQuestionCount;
      cachedQuestionCount = merged.record.questions.length;
      onProgress({
        completedArchives,
        totalArchives: archives.length,
        downloadedQuestions,
        missingImages,
        subjectSlug: archive.subjectSlug,
        year: archive.year,
        cachedCount: merged.record.questions.length
      });
      if (page.hasMore && page.nextCursor <= previousCursor) {
        throw new Error("The offline archive cursor did not advance; the download was paused to avoid a loop.");
      }
      progress = { cursor, updatedAt: archive.updatedAt, version: 1 };
    }
    const savedSet = await getQuestionSet(archive.subjectSlug, archive.year);
    if (savedSet.questions.length !== archive.questionCount) {
      await writeRecord({
        key: progressKey,
        version: 1,
        cursor: 0,
        done: false,
        updatedAt: archive.updatedAt,
        cachedCount: savedSet.questions.length,
        updatedAtLocal: Date.now()
      });
      throw new Error(`The ${archive.subjectSlug} ${archive.year} archive changed during download. Retry while online.`);
    }
    missingImages += savedSet.questions.filter(question =>
      question.imageUnavailable || question.explanationImageUnavailable).length;
    completedArchives++;
    onProgress({
      completedArchives,
      totalArchives: archives.length,
      downloadedQuestions,
      missingImages,
      subjectSlug: archive.subjectSlug,
      year: archive.year,
      cachedCount: savedSet.questions.length
    });
  }
  return { paused: false, completedArchives, totalArchives: archives.length, downloadedQuestions, missingImages };
}

async function imageCacheKey(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function saveExamAnswer(examId, questionId, answer, { guest = false } = {}) {
  if (guest) {
    const question = guestExam?.questions.find((item) => item.id === questionId);
    if (!guestExam || guestExam.id !== examId || !question) {
      throw new Error("The active demo changed. Restart the demo before answering.");
    }
    if (answer !== null && (typeof answer !== "string" || !Object.prototype.hasOwnProperty.call(question.options, answer))) {
      throw new Error("Choose one of the listed answer options.");
    }
    const answers = { ...guestExam.answers };
    if (answer === null) delete answers[String(questionId)];
    else answers[String(questionId)] = answer;
    guestExam = { ...guestExam, answers };
    return guestExam;
  }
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

export async function completeActiveExam(examId, result, { guest = false } = {}) {
  if (!result || result.id !== examId || !Array.isArray(result.questions)
    || result.questions.length < 1
    || result.questions.some((question) => !isValidExamQuestion(question))
    || new Set(result.questions.map((question) => question.id)).size !== result.questions.length
    || !isValidAnswerMap(result.answers, result.questions)
    || !result.subjectScores || typeof result.subjectScores !== "object" || Array.isArray(result.subjectScores)
    || !Number.isInteger(result.score) || result.score < 0 || result.score > result.questions.length) {
    throw new Error("The exam result is invalid and could not be saved.");
  }

  if (guest) {
    if (!guestExam || guestExam.id !== examId || result.mode !== "demo") {
      throw new Error("The active demo changed before it could be submitted.");
    }
    guestResult = { ...result, userId: null };
    guestExam = null;
    return;
  }
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const activeKey = ACTIVE_EXAM_KEY;
    const request = store.get(activeKey);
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
        pendingSync: result.mode === "full" && result.finishReason !== "cancelled" && Number.isSafeInteger(request.result.userId)
      });
      store.delete(activeKey);
    };
    request.onerror = () => reject(request.error || new Error("Could not load the active exam."));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(validationError || transaction.error || new Error("Could not save the exam result."));
    transaction.onabort = () => reject(validationError || transaction.error || new Error("Could not save the exam result."));
  });
}

export async function getExamResult(examId, { guest = false } = {}) {
  if (typeof examId !== "string" || examId === "") {
    return null;
  }
  if (guest) return guestResult?.id === examId ? guestResult : null;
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

export async function getCachedMockProgress(userId, { includeCancelled = false } = {}) {
  if (!Number.isSafeInteger(userId) || userId < 1 || userId !== getStoredUserId()) {
    throw new Error("Sign in to view your progress.");
  }
  const cache = await readRecord(`progress:${userId}`);
  const localResults = await getLocalResults(userId);
  if (!cache && !localResults.some((result) => result.mode === "full" && (includeCancelled || result.finishReason !== "cancelled"))) return null;
  if (cache && (cache.version !== 1 || !Array.isArray(cache.results))) {
    throw new Error("The saved progress cache is invalid.");
  }
  const results = [...(cache?.results ?? [])];
  const ids = new Set(results.map((result) => result.id));
  for (const result of localResults) {
    if (result.mode === "full" && (includeCancelled || result.finishReason !== "cancelled") && !ids.has(result.id)) {
      results.push({
        id: result.id, year: result.year, startedAt: result.startedAt,
        submittedAt: result.submittedAt, score: result.score,
        total: result.questions.length, subjectScores: result.subjectScores,
        finishReason: result.finishReason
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

async function removeRecord(key) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Could not remove stale local question data."));
    transaction.onabort = () => reject(transaction.error || new Error("Could not remove stale local question data."));
  });
}

export async function queueQuestionReport({ questionId, subjectSlug, year, reason }) {
  const userId = getStoredUserId();
  if (!userId || !Number.isSafeInteger(questionId) || questionId === 0
    || !/^[a-z0-9-]{1,50}$/.test(subjectSlug) || !Number.isInteger(year)
    || typeof reason !== "string" || reason.trim().length < 5 || reason.length > 1000) {
    throw new Error("The question report is invalid. Check the reason and signed-in account.");
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const clientId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const report = { userId, clientId, questionId, subjectSlug, year, reason: reason.trim() };
  await writeRecord({ key: `question-report:${userId}:${clientId}`, version: 1, report });
  return report;
}

const questionReportSyncs = new Map();
export function syncQuestionReports(userId) {
  if (!Number.isSafeInteger(userId) || userId < 1 || userId !== getStoredUserId()) {
    return Promise.reject(new Error("Sign in to sync your question reports."));
  }
  if (questionReportSyncs.has(userId)) {
    return questionReportSyncs.get(userId).then(() => syncQuestionReports(userId));
  }
  const sync = (async () => {
    const database = await openDatabase();
    const prefix = `question-report:${userId}:`;
    let sent = 0;
    while (true) {
      if (userId !== getStoredUserId()) throw new Error("Your account changed before question reports could sync.");
      const records = await new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, "readonly");
        const request = transaction.objectStore(STORE_NAME).getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("Could not read saved question reports."));
        transaction.onabort = () => reject(transaction.error || new Error("Could not read saved question reports."));
      });
      if (records.length === 0) return sent;
      let firstError = null;
      for (const record of records) {
        if (record.version !== 1 || record.report?.userId !== userId
          || record.key !== `${prefix}${record.report.clientId}`) {
          throw new Error("A saved question report is invalid. Contact support.");
        }
        if (userId !== getStoredUserId()) throw new Error("Your account changed before question reports could sync.");
        try {
          const activeExam = await readRecord(ACTIVE_EXAM_KEY);
          const preserveExamAuth = !!activeExam && (!activeExam.userId || activeExam.userId === userId);
          const result = await apiRequest("/api/questions/reports", { method: "POST", body: record.report, preserveExamAuth });
          if (result?.submitted !== true) throw new Error("The server returned an invalid question report response.");
          await removeRecord(record.key);
          sent += 1;
        } catch (error) {
          if (![404, 409, 422].includes(error?.status)) throw error;
          firstError = firstError || error;
        }
      }
      if (firstError) throw firstError;
    }
  })().finally(() => questionReportSyncs.delete(userId));
  questionReportSyncs.set(userId, sync);
  return sync;
}

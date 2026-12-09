import { icon } from "./dom.js";

const HISTORY_KEY = "goodscoresNavigation";
let currentHash = window.location.hash;

export function recordNavigation() {
  const hash = window.location.hash;
  const state = window.history.state;
  if (!state?.[HISTORY_KEY] || state[HISTORY_KEY].hash !== hash) {
    window.history.replaceState({
      ...state,
      [HISTORY_KEY]: { hash, previous: hash !== currentHash ? currentHash : null }
    }, "", window.location.href);
  }
  currentHash = hash;
}

export function pushLessonView(lessonId) {
  const hash = `#/practice?lesson=${encodeURIComponent(lessonId)}`;
  window.history.pushState({
    ...window.history.state,
    [HISTORY_KEY]: { hash, previous: window.location.hash }
  }, "", hash);
  currentHash = hash;
}

export function goBack(fallback, navigate) {
  const entry = window.history.state?.[HISTORY_KEY];
  if (entry?.hash === window.location.hash && typeof entry.previous === "string") {
    window.history.back();
  } else {
    navigate(fallback);
  }
}

export function backButton(label = "Go back") {
  return `<button type="button" class="page-back" data-page-back aria-label="${label}">${icon("chevron-left")}<span>Back</span></button>`;
}

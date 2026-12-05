import DOMPurify from "./vendor/dompurify.js";

const iconSprite = new URL("../icons/lucide.svg", import.meta.url).href;

export function icon(name) {
  return `<svg class="ui-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="${iconSprite}#${name}"></use></svg>`;
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[character]);
}

export function safeImageUrl(value) {
  if (typeof value !== "string" || value === "") return null;
  try {
    const url = new URL(value, window.location.href);
    return url.protocol === "https:"
      || (url.origin === window.location.origin && url.pathname.includes("/offline-question-assets/"))
      ? url.href : null;
  } catch {
    return null;
  }
}

export function formatQuestionText(value) {
  return DOMPurify.sanitize(String(value), {
    ALLOWED_TAGS: ["p", "br", "strong", "b", "em", "i", "u", "s", "sup", "sub", "ul", "ol", "li", "blockquote"],
    ALLOWED_ATTR: [],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    FORBID_TAGS: ["style", "script", "iframe", "object", "embed", "template", "svg", "math"]
  });
}

export function questionImage(question) {
  const image = safeImageUrl(question.image);
  const message = "Diagram could not be loaded. Check your connection; it may be unavailable from the question provider.";
  if (!image) {
    return question.imageUnavailable || question.image
      ? `<p class="small text-danger" role="status">${message}</p>` : "";
  }
  return `<div class="mb-3"><img class="question-image" data-question-image src="${escapeHtml(image)}" alt="Question illustration" loading="lazy"><p class="small text-danger mb-0" role="status" hidden>${message}</p></div>`;
}

export function watchQuestionImages(container) {
  container.addEventListener("error", (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.hasAttribute("data-question-image")) return;
    const message = image.nextElementSibling;
    image.remove();
    message.hidden = false;
  }, true);
}

export function showToast(message, type = "danger") {
  const container = document.querySelector("#toast-container");
  const toast = document.createElement("div");
  toast.className = `app-toast app-toast-${type}`;
  toast.setAttribute("role", type === "danger" ? "alert" : "status");

  const text = document.createElement("span");
  text.innerHTML = icon(type === "danger" ? "circle-alert" : type === "warning" ? "triangle-alert" : "circle-check");
  text.append(" ", message);
  const close = document.createElement("button");
  close.type = "button";
  close.className = "app-toast-close";
  close.setAttribute("aria-label", "Dismiss notification");
  close.innerHTML = icon("x");
  close.addEventListener("click", () => toast.remove());

  toast.append(text, close);
  container.append(toast);
  if (type !== "danger") {
    window.setTimeout(() => toast.remove(), 6000);
  }
}

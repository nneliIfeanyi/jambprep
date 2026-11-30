import { getStoredUserId } from "./api.js";

function storageKey(kind) {
  const userId = getStoredUserId();
  if (!userId) throw new Error("Sign in to use saved items.");
  if (!["slides", "audio", "questions"].includes(kind)) throw new Error("Unknown saved item type.");
  return `goodscores-prep:saved:${userId}:${kind}`;
}

export function getSavedItems(kind) {
  const value = localStorage.getItem(storageKey(kind));
  if (value === null) return [];
  let items;
  try {
    items = JSON.parse(value);
  } catch {
    throw new Error("Saved items on this device are invalid.");
  }
  if (!Array.isArray(items) || items.some((item) => !item || typeof item.key !== "string")) {
    throw new Error("Saved items on this device are invalid.");
  }
  return items;
}

export function toggleSavedItem(kind, item) {
  const items = getSavedItems(kind);
  const exists = items.some((saved) => saved.key === item.key);
  const updated = exists ? items.filter((saved) => saved.key !== item.key) : [item, ...items];
  localStorage.setItem(storageKey(kind), JSON.stringify(updated));
  window.dispatchEvent(new Event("goodscores:saved-items-change"));
  return !exists;
}

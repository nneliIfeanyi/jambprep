const INSTALLATION_KEY = "goodscores-prep:pwa-installed";
let installPrompt = null;

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  notifyInstallStateChange();
});

window.addEventListener("appinstalled", () => {
  installPrompt = null;
  try {
    localStorage.setItem(INSTALLATION_KEY, "confirmed");
  } catch (error) {
    console.error("Could not save the PWA installation state.", error);
  }
  notifyInstallStateChange();
});

export function isInstalledPwa() {
  return (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches)
    || navigator.standalone === true;
}

export function hasPwaInstallationConfirmation() {
  if (isInstalledPwa()) {
    try {
      localStorage.setItem(INSTALLATION_KEY, "confirmed");
    } catch (error) {
      console.error("Could not save the PWA installation state.", error);
    }
    return true;
  }
  try {
    return localStorage.getItem(INSTALLATION_KEY) === "confirmed";
  } catch (error) {
    console.error("Could not read the PWA installation state.", error);
    return false;
  }
}

export function confirmPwaInstallation() {
  localStorage.setItem(INSTALLATION_KEY, "confirmed");
  notifyInstallStateChange();
}

export function clearPwaInstallationConfirmation() {
  localStorage.removeItem(INSTALLATION_KEY);
  notifyInstallStateChange();
}

export function canPromptPwaInstall() {
  return installPrompt !== null;
}

export function openInstalledPwa(screen) {
  if (screen !== "demo" && screen !== "mock") {
    throw new Error("Unknown app launch destination.");
  }
  window.location.href = `web+goodscores:${screen}`;
}

export function onPwaInstallStateChange(handler) {
  window.addEventListener("goodscores:pwa-install-state-change", handler);
  return () => window.removeEventListener("goodscores:pwa-install-state-change", handler);
}

export async function promptPwaInstall() {
  if (!installPrompt) {
    return "unavailable";
  }

  const prompt = installPrompt;
  installPrompt = null;
  await prompt.prompt();
  const choice = await prompt.userChoice;
  return choice.outcome;
}

function notifyInstallStateChange() {
  window.dispatchEvent(new Event("goodscores:pwa-install-state-change"));
}

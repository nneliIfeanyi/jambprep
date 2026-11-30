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

const BANNER_DISMISSED_KEY = "goodscores-prep:install-banner-dismissed";
let removeBannerListener = null;

function bannerDismissed() {
  try {
    return localStorage.getItem(BANNER_DISMISSED_KEY) === "1";
  } catch (error) {
    return false;
  }
}

export function mountInstallBanner(header) {
  removeBannerListener?.();
  removeBannerListener = null;
  if (!header) return;

  const banner = document.createElement("div");
  banner.className = "install-banner";
  banner.id = "install-banner";
  banner.hidden = true;
  banner.innerHTML = `
    <div class="container install-banner-inner">
      <button class="btn btn-primary btn-sm" type="button" data-install>Install app</button>
      <button class="btn-close install-banner-close" type="button" data-dismiss aria-label="Dismiss"></button>
    </div>
  `;
  header.after(banner);

  const update = () => {
    banner.hidden = !canPromptPwaInstall() || isInstalledPwa() || bannerDismissed();
  };
  banner.querySelector("[data-install]").addEventListener("click", async () => {
    try {
      await promptPwaInstall();
    } catch (error) {
      console.error("Could not open the installation prompt.", error);
    }
  });
  banner.querySelector("[data-dismiss]").addEventListener("click", () => {
    try {
      localStorage.setItem(BANNER_DISMISSED_KEY, "1");
    } catch (error) {
      console.error("Could not save the banner dismissal.", error);
    }
    banner.hidden = true;
  });
  update();
  removeBannerListener = onPwaInstallStateChange(update);
}

function notifyInstallStateChange() {
  window.dispatchEvent(new Event("goodscores:pwa-install-state-change"));
}

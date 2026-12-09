export function startGenerationProgress(element, message, estimatedSeconds) {
  element.innerHTML = `
    <span class="ai-generation-spinner" aria-hidden="true"></span>
    <span>
      <span data-generation-message></span>
      <span class="ai-generation-metrics" data-generation-metrics aria-live="off"></span>
    </span>`;
  element.querySelector("[data-generation-message]").textContent = message;
  const metrics = element.querySelector("[data-generation-metrics]");
  const startedAt = performance.now();
  function update() {
    const seconds = Math.max(0, Math.floor((performance.now() - startedAt) / 1000));
    const percent = Math.min(95, Math.floor(seconds * 90 / estimatedSeconds));
    const minutes = Math.floor(seconds / 60);
    const remainder = String(seconds % 60).padStart(2, "0");
    metrics.textContent = `Estimated progress: ${percent}% · Elapsed: ${minutes}:${remainder}`;
  }

  element.hidden = false;
  update();
  const timer = setInterval(update, 1000);
  return () => {
    clearInterval(timer);
    element.hidden = true;
  };
}

export function startGenerationModal(dialog, message, estimatedSeconds) {
  const preventCancel = (event) => event.preventDefault();
  dialog.addEventListener("cancel", preventCancel);
  let stopProgress;
  try {
    dialog.showModal();
    stopProgress = startGenerationProgress(dialog.querySelector("[data-generation-status]"), message, estimatedSeconds);
  } catch (error) {
    dialog.removeEventListener("cancel", preventCancel);
    if (dialog.open) dialog.close();
    throw error;
  }
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    stopProgress();
    dialog.removeEventListener("cancel", preventCancel);
    if (dialog.open) dialog.close();
  };
}

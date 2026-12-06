import { ApiError, apiGet, apiRequest } from "../api.js";
import { setButtonLoading } from "../buttonLoading.js";
import { escapeHtml, showToast } from "../dom.js";
import {
  createActiveExam,
  getActiveExam,
  getCachedMockProgress,
  getExamResult,
  getOfflineProfile
} from "../questionCache.js";

function hasActiveAccess(expiry) {
  if (typeof expiry !== "string") return false;
  const date = new Date(`${expiry.replace(" ", "T")}Z`);
  return Number.isFinite(date.getTime()) && date > new Date();
}

export async function mountMock(root, navigate) {
  let profile;
  let offlineMode = !navigator.onLine;
  if (offlineMode) {
    profile = await getOfflineProfile();
  } else {
    try {
      profile = await apiGet("/api/auth/me");
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 0)) throw error;
      profile = await getOfflineProfile();
      if (!profile) throw error;
      offlineMode = true;
    }
  }
  if (!profile?.user) {
    root.innerHTML = `<section class="container py-5"><div class="alert alert-info" role="status">
      <h1 class="h4">Mock access needs an online sign-in first</h1>
      <p class="mb-0">Reconnect and open this app while signed in to save your account and prepare question packs for offline use.</p>
    </div></section>`;
    return;
  }
  if (!profile.user || (profile.user.accessExpiresAt !== null && typeof profile.user.accessExpiresAt !== "string")) {
    throw new Error("Could not load your subscription status.");
  }
  const active = hasActiveAccess(profile.user.accessExpiresAt);
  const demoEligible = profile.user.accessExpiresAt === null;
  root.innerHTML = `<section class="container py-5"><div class="card border-0 shadow-sm"><div class="card-body p-4 p-md-5">
    ${offlineMode ? '<div class="alert alert-info" role="status"><strong>Offline mode.</strong> Mocks run without a server only after their questions have been prepared and saved on this device.</div>' : ""}
    <p class="eyebrow">Mock exams</p><h1 class="h2 fw-bold">Simulate the real exam</h1>
    <p class="text-secondary">Prepare your four subjects and take a two-hour timed mock.</p>
    ${active ? '<a class="btn btn-primary" href="#/mock/prepare">Prepare a mock</a>' : '<p>Activate your subscription to prepare a full mock.</p><a class="btn btn-primary" href="#/account?tab=subscription">Manage subscription</a>'}
    ${demoEligible && !offlineMode ? '<a class="btn btn-outline-success ms-sm-2 mt-2 mt-sm-0" href="#/mock/demo">Try a 7-question demo</a>' : ""}
  </div></div>
  <section class="card border-0 shadow-sm mt-4" aria-labelledby="recent-mocks-heading"><div class="card-body p-4 p-md-5">
      <h2 class="h5 fw-bold" id="recent-mocks-heading">Recent mocks</h2>
      <p class="small text-secondary">Retake completed or cancelled mocks using questions saved on this device. A retake starts a new two-hour attempt.</p>
      <div id="recent-mocks"><span role="status">Loading recent mocks…</span></div>
  </div></section></section>`;

  const recentContainer = root.querySelector("#recent-mocks");
  try {
    const progress = await getCachedMockProgress(profile.user.id, { includeCancelled: true });
    const recent = (progress?.results ?? [])
      .filter((result) => progress.localIds.has(result.id))
      .sort((a, b) => b.submittedAt - a.submittedAt)
      .slice(0, 5);
    recentContainer.innerHTML = recent.length ? `<ul class="list-group list-group-flush">${recent.map((result) => `
      <li class="list-group-item d-flex flex-wrap justify-content-between align-items-center gap-2">
        <span>${escapeHtml(String(result.year))} mock · ${escapeHtml(new Date(result.submittedAt).toLocaleDateString())} · ${result.finishReason === "cancelled" ? "Attempted · Cancelled" : `${escapeHtml(String(result.score))}/${escapeHtml(String(result.total))}`}</span>
        ${active ? `<button class="btn btn-outline-success btn-sm" type="button" data-retake-id="${escapeHtml(result.id)}">Retake mock</button>` : '<span class="small text-secondary">Activate subscription to retake</span>'}
      </li>`).join("")}</ul>` : '<p class="text-secondary mb-0">No mocks saved on this device yet.</p>';

    recentContainer.querySelectorAll("[data-retake-id]").forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;
        setButtonLoading(button, true);
        try {
          if (!offlineMode) {
            const currentProfile = await apiGet("/api/auth/me", { refresh: true });
            if (!currentProfile.user || currentProfile.user.id !== profile.user.id) {
              throw new Error("Your account has changed. Reload the page before retaking a mock.");
            }
            if (!hasActiveAccess(currentProfile.user.accessExpiresAt)) {
              showToast("Activate your subscription to retake a mock.");
              navigate("/account?tab=subscription");
              return;
            }
            await apiRequest("/api/devices/authorize", {
              method: "POST",
              body: { label: navigator.userAgent.slice(0, 160) || "Browser" }
            });
          }
          const activeExam = await getActiveExam();
          if (activeExam) {
            showToast("Resume your active exam before starting another.");
          } else {
            const result = await getExamResult(button.dataset.retakeId);
            if (!result || result.mode !== "full" || result.userId !== profile.user.id) {
              throw new Error("This mock is no longer available on this device.");
            }
            await createActiveExam({ mode: "full", year: result.year, questions: result.questions });
          }
          window.GOODSCORES_EXAM_LOCKED = true;
          navigate("/mock/exam");
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) {
            navigate("/login");
            return;
          }
          showToast(error instanceof Error ? error.message : "Could not retake the mock.");
        } finally {
          button.disabled = false;
          setButtonLoading(button, false);
        }
      });
    });
  } catch (error) {
    recentContainer.textContent = error instanceof Error ? error.message : "Could not load recent mocks.";
  }
}

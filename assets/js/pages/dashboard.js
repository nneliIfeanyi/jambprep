import { ApiError, apiGet } from "../api.js";
import { escapeHtml, showToast } from "../dom.js";
import { getCachedMockProgress, getMockProgress, getOfflineProfile, saveOfflineProfile } from "../questionCache.js";

export async function mountDashboard(root, navigate) {
  root.innerHTML = `
    <section class="container py-4 py-lg-5">
      <div id="home-loading" role="status">Loading your home…</div>
      <div id="home-content" hidden></div>
    </section>
  `;
  const loading = root.querySelector("#home-loading");
  const content = root.querySelector("#home-content");

  let offlineMode = !navigator.onLine;
  try {
    let profile;
    if (offlineMode) {
      profile = await getOfflineProfile();
    } else {
      try {
        profile = await apiGet("/api/auth/me");
        await saveOfflineProfile(profile);
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 0)) throw error;
        profile = await getOfflineProfile();
        if (!profile) throw error;
        offlineMode = true;
      }
    }
    if (!profile?.user || !Array.isArray(profile.subjects)) {
      if (offlineMode) {
        loading.hidden = true;
        content.hidden = false;
        content.innerHTML = `<div class="card border-0 shadow-sm"><div class="card-body p-4">
          <h1 class="h3 fw-bold">Home is not saved on this device yet</h1>
          <p class="text-secondary">Connect and sign in once to save your dashboard for offline viewing. Your device-local study items can still be opened below.</p>
          <div class="d-flex flex-wrap gap-2">
            <a class="btn btn-outline-success" href="#/saved/slides">Saved lessons</a>
            <a class="btn btn-outline-success" href="#/saved/audio">Saved voiceovers</a>
            <a class="btn btn-outline-success" href="#/saved/questions">Bookmarked questions</a>
          </div>
        </div></div>`;
        return;
      }
      throw new Error("Could not load your account details.");
    }
    if (!profile.onboardingComplete) {
      navigate("/onboarding");
      return;
    }

    async function render(refresh = false) {
      let progress;
      let syncWarning = "";
      if (offlineMode) {
        progress = await getCachedMockProgress(profile.user.id);
        syncWarning = "Offline mode: showing progress saved on this device.";
      } else {
        try {
          progress = await getMockProgress(profile.user.id, { refresh });
        } catch (error) {
          if (refresh || (error instanceof ApiError && error.status === 401)) throw error;
          progress = await getCachedMockProgress(profile.user.id);
          if (!progress) throw error;
          syncWarning = error instanceof Error ? error.message : "The server is unavailable.";
        }
      }
      progress ??= { results: [], localIds: new Set() };
      const { results, localIds } = progress;
      const recent = [...results].sort((a, b) => b.submittedAt - a.submittedAt);
      const percentages = results.map((result) => 100 * result.score / result.total);
      const average = percentages.length ? Math.round(percentages.reduce((a, b) => a + b, 0) / percentages.length) : null;
      const best = percentages.length ? Math.round(Math.max(...percentages)) : null;
      const latest = recent[0];
      const subjectTotals = {};
      for (const result of results) {
        for (const [slug, value] of Object.entries(result.subjectScores)) {
          subjectTotals[slug] ??= { score: 0, total: 0 };
          subjectTotals[slug].score += value.score;
          subjectTotals[slug].total += value.total;
        }
      }
      const subjects = profile.subjects.map((subject) => {
        const total = subjectTotals[subject.slug];
        const score = total ? Math.round(total.score / total.total * 100) : null;
        return `<li class="list-group-item d-flex justify-content-between gap-3"><span>${escapeHtml(subject.name)}</span><strong>${score === null ? "Not yet" : `${score}%`}</strong></li>`;
      }).join("");
      const scoredSubjects = profile.subjects.filter((subject) => subjectTotals[subject.slug])
        .sort((a, b) => subjectTotals[a.slug].score / subjectTotals[a.slug].total
          - subjectTotals[b.slug].score / subjectTotals[b.slug].total);
      const focus = scoredSubjects.length ? `Focus next on ${escapeHtml(scoredSubjects[0].name)}.` : "Take your first mock to discover where to focus.";
      const recentRows = recent.slice(0, 5).map((result) => `
        <li class="list-group-item d-flex flex-wrap justify-content-between align-items-center gap-2">
          <span>${escapeHtml(String(result.year))} mock · ${escapeHtml(new Date(result.submittedAt).toLocaleDateString())}</span>
          <span><strong>${result.score}/${result.total}</strong>
            ${localIds.has(result.id) ? `<a class="ms-2" href="#/mock/results?id=${encodeURIComponent(result.id)}">Review</a>` : '<span class="small text-secondary ms-2">Review on original device</span>'}
          </span>
        </li>
      `).join("");
      const trend = recent.slice(0, 5).reverse().map((result) => {
        const percent = Math.round(result.score / result.total * 100);
        const date = escapeHtml(new Date(result.submittedAt).toLocaleDateString());
        return `<li><span>${date}</span><div class="home-trend-track" aria-hidden="true"><div style="width: ${percent}%"></div></div><strong>${percent}%</strong></li>`;
      }).join("");
      const expiry = profile.user.accessExpiresAt
        ? new Date(`${profile.user.accessExpiresAt.replace(" ", "T")}Z`) : null;
      const active = expiry && expiry > new Date();
      const stats = [
        ["Mocks completed", String(results.length)],
        ["Latest mock", latest ? `${Math.round(latest.score / latest.total * 100)}%` : "Not yet"],
        ["Average score", average === null ? "Not yet" : `${average}%`],
        ["Best score", best === null ? "Not yet" : `${best}%`]
      ];
      content.innerHTML = `
        <div class="d-flex flex-wrap align-items-start justify-content-between gap-3 mb-4">
          <div><p class="eyebrow mb-2">Your learning dashboard</p>
            <h1 class="h2 fw-bold">Welcome back, ${escapeHtml(profile.user.name)}</h1>
            <p class="text-secondary mb-0">Every step brings you closer to your goal.</p></div>
        </div>
        ${syncWarning ? `<div class="alert ${offlineMode ? "alert-info" : "alert-warning"}" role="status">${offlineMode ? escapeHtml(syncWarning) : `Showing saved progress. Sync failed: ${escapeHtml(syncWarning)} Use Refresh progress in the quick access menu to retry.`}</div>` : ""}
        <div class="home-welcome card border-0 shadow-sm mb-4">
          <div class="card-body p-4 d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div><h2 class="h4 fw-bold">Ready for your next session?</h2><p class="mb-0">Keep learning and put your knowledge to the test.</p></div>
            <div class="d-flex flex-wrap gap-2"><a class="btn btn-primary" href="#/practice">Continue practising</a>
              <a class="btn btn-light" href="#/mock">Prepare a mock</a></div>
          </div>
        </div>
        <div class="row g-3 mb-4">${stats.map(([label, value]) => `
          <div class="col-6 col-xl-3"><div class="card border-0 shadow-sm h-100"><div class="card-body">
            <p class="small text-secondary mb-2">${label}</p><strong class="h3 mb-0">${value}</strong>
          </div></div></div>`).join("")}</div>
        <div class="row g-3 mb-4">
          <div class="col-lg-6"><section class="card border-0 shadow-sm h-100"><div class="card-body p-4">
            <h2 class="h5 fw-bold">Your subjects</h2><p class="small text-secondary">Average across your completed mocks. ${focus}</p>
            <ul class="list-group list-group-flush">${subjects}</ul>
          </div></section></div>
          <div class="col-lg-6"><section class="card border-0 shadow-sm h-100"><div class="card-body p-4">
            <h2 class="h5 fw-bold">Recent activity</h2>
            ${recentRows ? `<ul class="list-group list-group-flush">${recentRows}</ul>` : '<p class="text-secondary mb-0">Complete your first mock to see your progress here.</p>'}
          </div></section></div>
        </div>
        <section class="card border-0 shadow-sm mb-4"><div class="card-body p-4">
          <h2 class="h5 fw-bold">Recent score trend</h2>
          ${trend ? `<ol class="home-trend mb-0">${trend}</ol>` : '<p class="text-secondary mb-0">Your mock scores will appear here as you progress.</p>'}
        </div></section>
        <section class="card border-0 shadow-sm mb-4"><div class="card-body p-4">
          <h2 class="h5 fw-bold">Quick actions</h2>
          <div class="d-flex flex-wrap gap-2">
            <a class="btn btn-outline-success" href="#/practice">AI tutor</a>
            <a class="btn btn-outline-success" href="#/mock">Prepare a mock</a>
            ${latest && localIds.has(latest.id) ? `<a class="btn btn-outline-success" href="#/mock/results?id=${encodeURIComponent(latest.id)}">Review latest result</a>` : ""}
          </div>
        </div></section>
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2">
          <p class="text-secondary mb-0">${active ? `Access active until ${escapeHtml(expiry.toLocaleDateString())}` : "Full mock access is not active."}</p>
          <a href="#/account?tab=subscription">Manage subscription and account</a>
        </div>
      `;
    }
    await render();
    loading.hidden = true;
    content.hidden = false;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      navigate("/login");
      return;
    }
    loading.textContent = "Could not load your dashboard. Refresh the page to try again.";
    showToast(error instanceof Error ? error.message : "Could not load your dashboard.");
  }
}

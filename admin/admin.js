const API_BASE = (window.GOODSCORES_CONFIG?.apiBaseUrl || "").replace(/\/+$/, "");
const loginScreen = document.querySelector("#login-screen");
const loginForm = document.querySelector("#login-form");
const loginError = document.querySelector("#login-error");
const adminApp = document.querySelector("#admin-app");
const viewRoot = document.querySelector("#view-root");
const pageTitle = document.querySelector("#page-title");
const adminName = document.querySelector("#admin-name");
const toastRegion = document.querySelector("#toast-region");
const dialog = document.querySelector("#form-dialog");
const dialogForm = document.querySelector("#dialog-form");
const dialogTitle = document.querySelector("#dialog-title");
const dialogFields = document.querySelector("#dialog-fields");
let csrfToken = "";
let currentAdmin = null;
let activeView = "overview";
let selectedDocumentId = null;
let userPage = 1;
let userSearch = "";
let searchTimer = null;
let syllabusDocuments = [];
let modelRates = [];
let questionBankFilters = { subject: "", year: "", status: "", search: "", page: 1 };
let questionBankSyncRunning = false;
let questionBankSyncPaused = false;
let questionAssetCacheRunning = false;
let questionAssetCachePaused = false;
let questionAssetCacheProgress = "Not started. Uncached images require active Sdash access.";
let questionReportsPage = 1;
let activeClickButton = null;
let appMessagePage = 1;
let appDevicePage = 1;
const buttonRequestStates = new WeakMap();
const visibleToasts = new Map();

const TITLES = {
  overview: "Platform overview",
  "question-bank": "Question bank",
  "question-reports": "Question reports",
  syllabus: "Syllabus review",
  users: "Platform users",
  revenue: "Revenue & agents",
  payouts: "Payout requests",
  notifications: "Notifications",
  "app-notifications": "App messages"
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function formatNaira(value) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency", currency: "NGN", maximumFractionDigits: 0
  }).format(Number(value) || 0);
}

function formatUsd(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD", minimumFractionDigits: 4, maximumFractionDigits: 4
  }).format(Number(value) || 0);
}

function formatNumber(value) {
  return new Intl.NumberFormat("en").format(Number(value) || 0);
}

function formatWAT(value) {
  const timestamp = /(?:Z|[+-][0-9]{2}:[0-9]{2})$/i.test(String(value)) ? value : `${value}Z`;
  return new Date(timestamp).toLocaleString("en-NG", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos"
  });
}

function formatBusinessTime(seconds) {
  const totalHours = Math.max(0, Math.floor(Number(seconds) / 3600));
  const days = Math.floor(totalHours / 8);
  const hours = totalHours % 8;
  const remainingMinutes = Math.floor((Math.max(0, Number(seconds)) % 3600) / 60);
  return `${days ? `${days} business day${days === 1 ? "" : "s"} ` : ""}${hours}h ${remainingMinutes}m`;
}

function showNotice(message, type = "success") {
  showToast(message, type);
}

function showToast(message, type = "success") {
  const key = `${type}:${message}`;
  const existing = visibleToasts.get(key);
  if (existing) {
    window.clearTimeout(existing.timer);
    existing.timer = window.setTimeout(() => removeToast(key, existing), 5500);
    return;
  }

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.setAttribute("role", type === "error" ? "alert" : "status");
  const text = document.createElement("span");
  text.textContent = message;
  const dismiss = document.createElement("button");
  dismiss.className = "toast-dismiss";
  dismiss.type = "button";
  dismiss.setAttribute("aria-label", "Dismiss notification");
  dismiss.textContent = "×";
  toast.append(text, dismiss);
  toastRegion.append(toast);
  const entry = {
    element: toast,
    timer: window.setTimeout(() => removeToast(key, entry), 5500)
  };
  visibleToasts.set(key, entry);
  dismiss.addEventListener("click", () => removeToast(key, entry));
}

function removeToast(key, entry) {
  window.clearTimeout(entry.timer);
  entry.element.remove();
  if (visibleToasts.get(key) === entry) visibleToasts.delete(key);
}

function beginButtonLoading(button) {
  if (!button?.isConnected) return null;
  let state = buttonRequestStates.get(button);
  if (!state) {
    state = { count: 0, wasDisabled: button.disabled };
    buttonRequestStates.set(button, state);
  }
  state.count += 1;
  button.classList.add("is-loading");
  button.setAttribute("aria-busy", "true");
  button.disabled = true;
  return button;
}

function endButtonLoading(button) {
  if (!button) return;
  const state = buttonRequestStates.get(button);
  if (!state) return;
  state.count -= 1;
  if (state.count > 0) return;
  button.classList.remove("is-loading");
  button.removeAttribute("aria-busy");
  button.disabled = state.wasDisabled;
  buttonRequestStates.delete(button);
  window.setTimeout(() => {
    if (activeClickButton === button && !buttonRequestStates.has(button)) activeClickButton = null;
  }, 250);
}

function trackClickButton(button) {
  if (!button || button.disabled) return;
  activeClickButton = button;
  window.setTimeout(() => {
    if (activeClickButton === button && !buttonRequestStates.has(button)) activeClickButton = null;
  }, 0);
}

async function refreshCsrf() {
  const response = await fetch(`${API_BASE}/api/admin/csrf-token`, {
    credentials: "include",
    headers: { Accept: "application/json" }
  });
  const payload = await response.json();
  if (!response.ok || payload.status !== "ok") {
    throw new Error(payload.message || "Could not start a secure admin session.");
  }
  csrfToken = payload.data.csrfToken;
}

async function request(path, options = {}) {
  const button = beginButtonLoading(activeClickButton);
  try {
    if (!API_BASE) throw new Error("The API URL is not configured for this application.");
    const method = options.method || "GET";
    const headers = { Accept: "application/json" };
    const fetchOptions = { method, credentials: "include", headers };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      fetchOptions.body = JSON.stringify(options.body);
    }
    if (method !== "GET") {
      if (!csrfToken) await refreshCsrf();
      headers["X-CSRF-Token"] = csrfToken;
    }
    const response = await fetch(`${API_BASE}${path}`, fetchOptions);
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error("The admin service returned an invalid response.");
    }
    if (!response.ok || payload.status !== "ok") {
      if (response.status === 401 && currentAdmin) showLogin();
      throw new Error(payload.message || "The admin request failed.");
    }
    if (payload.data?.csrfToken) csrfToken = payload.data.csrfToken;
    return payload.data;
  } catch (error) {
    if (currentAdmin) {
      showToast(error instanceof Error ? error.message : "The admin request failed.", "error");
    }
    throw error;
  } finally {
    endButtonLoading(button);
  }
}

document.addEventListener("click", event => {
  if (!(event.target instanceof Element)) return;
  trackClickButton(event.target.closest("button, input[type='submit'], input[type='button']"));
}, true);

document.addEventListener("submit", event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  trackClickButton(event.submitter || form.querySelector("button[type='submit'], input[type='submit']"));
}, true);

function showLogin() {
  currentAdmin = null;
  adminApp.hidden = true;
  loginScreen.hidden = false;
  loginError.hidden = true;
}

function showApp(admin) {
  currentAdmin = admin;
  loginScreen.hidden = true;
  adminApp.hidden = false;
  adminName.textContent = admin.name || admin.email;
}

async function start() {
  if (!API_BASE) {
    showLogin();
    loginError.textContent = "Admin API configuration is missing.";
    loginError.hidden = false;
    return;
  }
  try {
    await refreshCsrf();
    const data = await request("/api/admin/me");
    showApp(data.admin);
    await renderView(activeView);
  } catch (error) {
    showLogin();
    if (error.message !== "Admin sign-in is required.") {
      loginError.textContent = error.message;
      loginError.hidden = false;
    }
  }
}

loginForm.addEventListener("submit", async event => {
  event.preventDefault();
  loginError.hidden = true;
  const fields = new FormData(loginForm);
  try {
    const result = await request("/api/admin/login", {
      method: "POST",
      body: {
        email: fields.get("email"),
        password: fields.get("password"),
        authenticatorCode: fields.get("authenticatorCode")
      }
    });
    loginForm.reset();
    showApp(result.admin);
    await renderView("overview");
  } catch (error) {
    loginError.textContent = error.message;
    loginError.hidden = false;
  }
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  try {
    await request("/api/admin/logout", { method: "POST", body: {} });
  } catch (error) {
    showNotice(error.message, "error");
  }
  try {
    await refreshCsrf();
  } catch (error) {
    showNotice(error.message, "error");
  }
  showLogin();
});

const sidebarToggle = document.querySelector("#sidebar-toggle");
sidebarToggle.addEventListener("click", () => {
  const collapsed = adminApp.classList.toggle("sidebar-collapsed");
  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
  sidebarToggle.setAttribute("aria-expanded", String(!collapsed));
  sidebarToggle.setAttribute("aria-label", label);
  sidebarToggle.title = label;
  sidebarToggle.querySelector("span").textContent = collapsed ? "›" : "‹";
});

document.querySelector(".main-nav").addEventListener("click", async event => {
  const button = event.target.closest("[data-view]");
  if (!button) return;
  await renderView(button.dataset.view);
});

async function renderView(view) {
  if (!TITLES[view]) return;
  activeView = view;
  pageTitle.textContent = TITLES[view];
  document.querySelectorAll(".nav-link[data-view]").forEach(button => {
    button.classList.toggle("active", button.dataset.view === view);
  });
  viewRoot.innerHTML = '<div class="empty-state">Loading admin data…</div>';
  try {
    if (view === "overview") await renderOverview();
    if (view === "question-bank") await renderQuestionBank();
    if (view === "question-reports") await renderQuestionReports();
    if (view === "syllabus") await renderSyllabus();
    if (view === "users") await renderUsers();
    if (view === "revenue") await renderRevenue();
    if (view === "payouts") await renderPayouts();
    if (view === "notifications") await renderNotifications();
    if (view === "app-notifications") await renderAppNotifications();
  } catch (error) {
    viewRoot.innerHTML = `<div class="notice error">${escapeHtml(error.message)}</div>`;
  }
}

function metricCard(label, value, caption, icon) {
  return `<article class="metric-card"><div class="metric-label">${escapeHtml(label)}<span class="metric-icon">${icon}</span></div><strong class="metric-value">${value}</strong><span class="metric-caption">${escapeHtml(caption)}</span></article>`;
}

async function renderOverview() {
  const { summary, aiUsage } = await request("/api/admin/overview");
  viewRoot.innerHTML = `
    <div class="page-heading"><div><p>Live operational snapshot</p></div><button class="button secondary" data-refresh>↻ Refresh data</button></div>
    <div class="metric-grid">
      ${metricCard("Student accounts", formatNumber(summary.students), `${formatNumber(summary.subscribedStudents)} currently subscribed`, "♙")}
      ${metricCard("Mock access revenue", formatNaira(summary.mockRevenueNaira), "Confirmed subscription payments", "▣")}
      ${metricCard("AI credit revenue", formatNaira(summary.creditRevenueNaira), "Confirmed credit package purchases", "✦")}
      ${metricCard("Platform AI cost", aiUsage.unpricedEvents ? `${formatUsd(aiUsage.costUsd)}*` : formatUsd(aiUsage.costUsd), `${formatNumber(aiUsage.events)} calls · ${formatNumber(aiUsage.unpricedEvents)} without pricing`, "⌁")}
    </div>
    <div class="two-column">
      <section class="panel">
        <div class="panel-heading"><div><h2>Revenue and obligations</h2><p>Confirmed ledger totals in Nigerian naira.</p></div></div>
        <div class="quick-list">
          <div class="quick-row"><div><strong>Mock access subscriptions</strong><small>Paid access payments</small></div><span class="quick-value currency">${formatNaira(summary.mockRevenueNaira)}</span></div>
          <div class="quick-row"><div><strong>AI credit packages</strong><small>Paid credit purchases</small></div><span class="quick-value currency">${formatNaira(summary.creditRevenueNaira)}</span></div>
          <div class="quick-row"><div><strong>Unpaid agent commissions</strong><small>Pending or approved</small></div><span class="quick-value currency">${formatNaira(summary.unpaidCommissionsNaira)}</span></div>
          <div class="quick-row"><div><strong>Paid agent commissions</strong><small>Recorded as paid</small></div><span class="quick-value currency">${formatNaira(summary.paidCommissionsNaira)}</span></div>
        </div>
      </section>
      <section class="panel">
        <div class="panel-heading"><div><h2>Operations</h2><p>Shortcuts to common admin tasks.</p></div></div>
        <div class="quick-list">
          <div class="quick-row"><div><strong>Syllabus quality</strong><small>Review extracted documents and edit topics.</small></div><button class="button secondary small" data-go="syllabus">Review</button></div>
          <div class="quick-row"><div><strong>Student access</strong><small>Check mock subscription and credit balances.</small></div><button class="button secondary small" data-go="users">Manage</button></div>
          <div class="quick-row"><div><strong>Agents and payouts</strong><small>${formatNumber(summary.activeAgents)} active agents</small></div><button class="button secondary small" data-go="payouts">View</button></div>
          <div class="quick-row"><div><strong>AI usage reporting</strong><small>${formatNumber(aiUsage.unpricedEvents)} events still need model rates.</small></div><button class="button secondary small" data-go="revenue">Configure</button></div>
        </div>
        ${aiUsage.unpricedEvents ? '<p class="callout" style="margin:15px 0 0">*AI cost is partial until rates are configured for every model and token category used.</p>' : ""}
      </section>
    </div>`;
  viewRoot.querySelector("[data-refresh]").addEventListener("click", () => renderView("overview"));
  viewRoot.querySelectorAll("[data-go]").forEach(button => button.addEventListener("click", () => renderView(button.dataset.go)));
}

function statusBadge(status) {
  const label = status === "verified" ? "Verified" : status === "needs_review" ? "Needs review" : String(status || "Unknown");
  return `<span class="status ${escapeHtml(status)}">${escapeHtml(label)}</span>`;
}

async function renderSyllabus() {
  const query = new URLSearchParams();
  const search = viewRoot.querySelector("[data-syllabus-search]")?.value;
  if (search) query.set("search", search);
  const queryString = query.toString();
  const data = await request(`/api/admin/syllabus${queryString ? `?${queryString}` : ""}`);
  syllabusDocuments = data.documents;
  if (!selectedDocumentId && syllabusDocuments.length) selectedDocumentId = Number(syllabusDocuments[0].id);
  const selected = syllabusDocuments.find(document => Number(document.id) === selectedDocumentId);
  viewRoot.innerHTML = `
    <div class="page-heading"><div><p>Verify extracted syllabus content and maintain the topic catalog.</p></div><button class="button primary" data-action="new-document">＋ Add document</button></div>
    <div class="toolbar"><div class="search-box"><input data-syllabus-search type="search" placeholder="Search documents or subjects" value="${escapeHtml(search || "")}"></div><span class="muted">${formatNumber(syllabusDocuments.length)} documents</span></div>
    <div class="syllabus-layout">
      <div class="syllabus-list">${syllabusDocuments.length ? syllabusDocuments.map(document => `
        <button class="syllabus-card ${Number(document.id) === selectedDocumentId ? "selected" : ""}" data-document="${Number(document.id)}">
          <strong>${escapeHtml(document.name)}</strong><small>${escapeHtml(document.subject || "No linked subject")} · ${formatNumber(document.topicCount)} topics · ${formatNumber(document.pageCount)} pages</small>
          <span class="doc-summary">${statusBadge(document.reviewStatus)}<small>${escapeHtml(document.sourceFilename)}</small></span>
        </button>`).join("") : '<div class="empty-state">No syllabus documents match your search.</div>'}</div>
      <div class="table-panel" data-document-detail>${selected ? '<div class="empty-state">Loading document…</div>' : '<div class="empty-state"><strong>Select a document</strong>Open a syllabus document to review its content.</div>'}</div>
    </div>`;
  viewRoot.querySelector("[data-syllabus-search]").addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => renderSyllabus(), 250);
  });
  viewRoot.querySelector("[data-action='new-document']").addEventListener("click", () => {
    createDocument().catch(error => showNotice(error.message, "error"));
  });
  viewRoot.querySelectorAll("[data-document]").forEach(button => {
    button.addEventListener("click", async () => {
      selectedDocumentId = Number(button.dataset.document);
      await renderSyllabus();
    });
  });
  if (selected) await loadSyllabusDocument(selected.id);
}

async function loadSyllabusDocument(id) {
  const { document } = await request(`/api/admin/syllabus/${id}`);
  const container = viewRoot.querySelector("[data-document-detail]");
  if (!container) return;
  container.innerHTML = `
    <div class="panel">
      <div class="panel-heading"><div><p class="eyebrow">${escapeHtml(document.subject || "UNLINKED SUBJECT")} · ${formatNumber(document.pageCount)} PAGES</p><h2>${escapeHtml(document.name)}</h2><p>${escapeHtml(document.sourceFilename)} · SHA-256 ${escapeHtml(document.sourceSha256)}</p></div>${statusBadge(document.reviewStatus)}</div>
      <div class="inline-actions">
        <button class="button secondary small" data-doc-edit>Edit document</button>
        <button class="button ${document.reviewStatus === "verified" ? "secondary" : "primary"} small" data-doc-status>${document.reviewStatus === "verified" ? "Mark needs review" : "Mark verified"}</button>
        <button class="button danger small" data-doc-delete>Delete</button>
        <button class="button secondary small" data-section-create>＋ Section</button>
      </div>
      ${document.generalObjectives ? `<div class="document-objectives"><strong>General objectives</strong>${escapeHtml(document.generalObjectives)}</div>` : ""}
      <div class="syllabus-sections">${document.sections.map(section => `
        <section class="section-block">
          <div class="section-title"><strong>${escapeHtml(section.title)} <small>· page ${formatNumber(section.sourcePage)}</small></strong><span class="inline-actions"><button class="text-button" data-section-edit="${Number(section.id)}">Edit</button><button class="text-button danger-text" data-section-delete="${Number(section.id)}">Delete</button><button class="text-button" data-topic-create="${Number(section.id)}">＋ Topic</button></span></div>
          ${section.topics.map(topic => `
            <article class="topic-block">
              <div class="topic-title"><strong>${escapeHtml(topic.sourceNumber ? `${topic.sourceNumber} ` : "")}${escapeHtml(topic.title)} <small>· pages ${formatNumber(topic.sourcePageStart)}–${formatNumber(topic.sourcePageEnd)}</small></strong><span class="inline-actions"><button class="text-button" data-topic-edit="${Number(topic.id)}">Edit</button><button class="text-button danger-text" data-topic-delete="${Number(topic.id)}">Delete</button><button class="text-button" data-entry-create="${Number(topic.id)}">＋ Entry</button></span></div>
              ${topic.entries.length ? `<ul class="entry-list">${topic.entries.map(entry => `<li class="entry-item"><span><strong>${escapeHtml(entry.kind)}</strong> · ${escapeHtml(entry.text)} <small>(p. ${formatNumber(entry.sourcePage)}${entry.sourcePageEnd !== entry.sourcePage ? `–${formatNumber(entry.sourcePageEnd)}` : ""})</small></span><span class="entry-actions"><button class="text-button" data-entry-edit="${Number(entry.id)}">Edit</button><button class="text-button danger-text" data-entry-delete="${Number(entry.id)}">×</button></span></li>`).join("")}</ul>` : '<p class="metric-caption">No entries have been added to this topic.</p>'}
            </article>`).join("")}
        </section>`).join("") || '<div class="empty-state">No sections yet. Add a section to begin structuring this syllabus.</div>'}
    </div>`;
  bindSyllabusDetail(document);
}

function addReasonField(maxLength = 255) {
  return { name: "reason", label: "Reason for this change", required: true, minLength: 5, maxLength, help: "This reason is stored in the admin audit log." };
}

function fieldMarkup(field) {
  const required = field.required === false ? "" : "required";
  const help = field.help ? `<span class="help">${escapeHtml(field.help)}</span>` : "";
  let input;
  if (field.type === "textarea") {
    input = `<textarea name="${escapeHtml(field.name)}" maxlength="${field.maxLength || 65535}" ${field.minLength ? `minlength="${field.minLength}"` : ""} ${required}>${escapeHtml(field.value || "")}</textarea>`;
  } else if (field.type === "select") {
    input = `<select name="${escapeHtml(field.name)}" ${required}>${(field.options || []).map(option => `<option value="${escapeHtml(option.value)}" ${String(option.value) === String(field.value ?? "") ? "selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}</select>`;
  } else {
    input = `<input name="${escapeHtml(field.name)}" type="${escapeHtml(field.type || "text")}" value="${escapeHtml(field.value ?? "")}" ${field.min !== undefined ? `min="${field.min}"` : ""} ${field.max !== undefined ? `max="${field.max}"` : ""} ${field.minLength ? `minlength="${field.minLength}"` : ""} ${field.maxLength ? `maxlength="${field.maxLength}"` : ""} ${field.step ? `step="${field.step}"` : ""} ${field.pattern ? `pattern="${field.pattern}"` : ""} ${required}>`;
  }
  return `<label>${escapeHtml(field.label)}${input}${help}</label>`;
}

function openForm(title, fields, submitLabel = "Save changes") {
  dialogTitle.textContent = title;
  dialogFields.innerHTML = fields.map(fieldMarkup).join("");
  dialogForm.querySelector("[type='submit']").textContent = submitLabel;
  dialog.showModal();
  return new Promise(resolve => {
    const cleanup = () => {
      dialogForm.removeEventListener("submit", submit);
      dialog.removeEventListener("close", close);
    };
    const close = () => { cleanup(); resolve(null); };
    const submit = event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(dialogForm).entries());
      cleanup();
      dialog.close();
      resolve(values);
    };
    dialog.addEventListener("close", close, { once: true });
    dialogForm.addEventListener("submit", submit, { once: true });
  });
}

dialog.addEventListener("click", event => {
  if (event.target === dialog || event.target.closest("[data-dialog-cancel]")) dialog.close();
});

async function createDocument() {
  let subjects;
  try {
    subjects = (await request("/api/admin/subjects")).subjects;
  } catch (error) {
    showNotice(error.message, "error");
    return;
  }
  const form = await openForm("Add syllabus document", [
    { name: "name", label: "Document name", maxLength: 150 },
    { name: "sourceFilename", label: "Source filename", maxLength: 255 },
    { name: "sourceSha256", label: "Source SHA-256", maxLength: 64, pattern: "[a-fA-F0-9]{64}" },
    { name: "pageCount", label: "Page count", type: "number", min: 1, max: 65535 },
    { name: "subjectId", label: "Subject", required: false, type: "select", options: [{ value: "", label: "No linked subject" }, ...subjects.map(subject => ({ value: subject.id, label: subject.name }))] },
    { name: "generalObjectives", label: "General objectives", type: "textarea", required: false },
    addReasonField()
  ], "Create document");
  if (!form) return;
  await runAction(async () => {
    const body = { ...form, pageCount: Number(form.pageCount), subjectId: form.subjectId ? Number(form.subjectId) : null };
    const created = await request("/api/admin/syllabus", { method: "POST", body });
    selectedDocumentId = Number(created.id);
    showNotice("Syllabus document created. Add its sections and topics, then review it.");
    await renderSyllabus();
  });
}

function bindSyllabusDetail(document) {
  const container = viewRoot.querySelector("[data-document-detail]");
  container.querySelector("[data-doc-edit]").addEventListener("click", async () => {
    let subjects;
    try {
      subjects = (await request("/api/admin/subjects")).subjects;
    } catch (error) {
      showNotice(error.message, "error");
      return;
    }
    const values = await openForm("Edit syllabus document", [
      { name: "name", label: "Document name", value: document.name, maxLength: 150 },
      { name: "sourceFilename", label: "Source filename", value: document.sourceFilename, maxLength: 255 },
      { name: "subjectId", label: "Subject", value: document.subjectId || "", required: false, type: "select", options: [{ value: "", label: "No linked subject" }, ...subjects.map(subject => ({ value: subject.id, label: subject.name }))] },
      { name: "generalObjectives", label: "General objectives", value: document.generalObjectives, type: "textarea", required: false },
      { name: "reviewStatus", label: "Review status", type: "select", value: document.reviewStatus, options: [{ value: "needs_review", label: "Needs review" }, { value: "verified", label: "Verified" }] },
      addReasonField()
    ]);
    if (!values) return;
    await runAction(async () => {
      await request(`/api/admin/syllabus/${document.id}`, {
        method: "PATCH",
        body: { ...values, subjectId: values.subjectId ? Number(values.subjectId) : null }
      });
      showNotice("Syllabus document updated.");
      await loadSyllabusDocument(document.id);
      await renderSyllabusListOnly();
    });
  });
  container.querySelector("[data-doc-status]").addEventListener("click", async () => {
    const form = await openForm(document.reviewStatus === "verified" ? "Return document to review" : "Verify syllabus document", [addReasonField()], document.reviewStatus === "verified" ? "Mark needs review" : "Mark verified");
    if (!form) return;
    await runAction(async () => {
      await request(`/api/admin/syllabus/${document.id}`, {
        method: "PATCH",
        body: { reviewStatus: document.reviewStatus === "verified" ? "needs_review" : "verified", reason: form.reason }
      });
      showNotice("Syllabus review status updated.");
      await loadSyllabusDocument(document.id);
      await renderSyllabusListOnly();
    });
  });
  container.querySelector("[data-doc-delete]").addEventListener("click", async () => {
    const form = await openForm("Delete syllabus document", [
      { name: "confirmation", label: `Type DELETE to remove “${document.name}”`, pattern: "DELETE", maxLength: 6 },
      addReasonField()
    ], "Delete document");
    if (!form || form.confirmation !== "DELETE") {
      if (form) showNotice("Type DELETE exactly to confirm document removal.", "error");
      return;
    }
    await runAction(async () => {
      await request(`/api/admin/syllabus/${document.id}`, { method: "DELETE", body: form });
      selectedDocumentId = null;
      showNotice("Syllabus document deleted.");
      await renderSyllabus();
    });
  });
  container.querySelector("[data-section-create]").addEventListener("click", () => sectionForm(document.id));
  container.querySelectorAll("[data-section-edit]").forEach(button => button.addEventListener("click", () => sectionForm(document.id, document.sections.find(section => Number(section.id) === Number(button.dataset.sectionEdit)))));
  container.querySelectorAll("[data-section-delete]").forEach(button => button.addEventListener("click", () => deleteSyllabusRecord(`/api/admin/syllabus/sections/${button.dataset.sectionDelete}`, "Delete syllabus section")));
  container.querySelectorAll("[data-topic-create]").forEach(button => button.addEventListener("click", () => topicForm(document, Number(button.dataset.topicCreate))));
  container.querySelectorAll("[data-topic-edit]").forEach(button => {
    const topic = document.sections.flatMap(section => section.topics).find(item => Number(item.id) === Number(button.dataset.topicEdit));
    button.addEventListener("click", () => topicForm(document, Number(topic.sectionId || document.sections.find(section => section.topics.includes(topic))?.id), topic));
  });
  container.querySelectorAll("[data-topic-delete]").forEach(button => button.addEventListener("click", () => deleteSyllabusRecord(`/api/admin/syllabus/topics/${button.dataset.topicDelete}`, "Delete syllabus topic")));
  container.querySelectorAll("[data-entry-create]").forEach(button => button.addEventListener("click", () => entryForm(Number(button.dataset.entryCreate))));
  container.querySelectorAll("[data-entry-edit]").forEach(button => {
    const entry = document.sections.flatMap(section => section.topics.flatMap(topic => topic.entries)).find(item => Number(item.id) === Number(button.dataset.entryEdit));
    button.addEventListener("click", () => entryForm(Number(entry.topicId), entry));
  });
  container.querySelectorAll("[data-entry-delete]").forEach(button => button.addEventListener("click", () => deleteSyllabusRecord(`/api/admin/syllabus/entries/${button.dataset.entryDelete}`, "Delete syllabus entry")));
}

async function renderSyllabusListOnly() {
  const query = viewRoot.querySelector("[data-syllabus-search]")?.value || "";
  const result = await request(`/api/admin/syllabus${query ? `?search=${encodeURIComponent(query)}` : ""}`);
  syllabusDocuments = result.documents;
  const list = viewRoot.querySelector(".syllabus-list");
  if (list) {
    list.innerHTML = syllabusDocuments.map(item => `<button class="syllabus-card ${Number(item.id) === selectedDocumentId ? "selected" : ""}" data-document="${Number(item.id)}"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.subject || "No linked subject")} · ${formatNumber(item.topicCount)} topics · ${formatNumber(item.pageCount)} pages</small><span class="doc-summary">${statusBadge(item.reviewStatus)}<small>${escapeHtml(item.sourceFilename)}</small></span></button>`).join("");
    list.querySelectorAll("[data-document]").forEach(button => button.addEventListener("click", async () => {
      selectedDocumentId = Number(button.dataset.document);
      await renderSyllabus();
    }));
  }
}

async function sectionForm(documentId, section = null) {
  const form = await openForm(section ? "Edit section" : "Add section", [
    { name: "title", label: "Section title", value: section?.title || "", maxLength: 255 },
    { name: "sourcePage", label: "Source page", value: section?.sourcePage || 1, type: "number", min: 1, max: 65535 },
    addReasonField()
  ]);
  if (!form) return;
  await runAction(async () => {
    const path = section ? `/api/admin/syllabus/sections/${section.id}` : `/api/admin/syllabus/${documentId}/sections`;
    await request(path, { method: section ? "PATCH" : "POST", body: { ...form, sourcePage: Number(form.sourcePage) } });
    await reloadSyllabus(documentId, "Section saved.");
  });
}

async function topicForm(document, sectionId, topic = null) {
  const fields = topic ? [
    { name: "sourceNumber", label: "Source number", value: topic.sourceNumber, maxLength: 20, required: false },
    { name: "title", label: "Topic title", value: topic.title, type: "textarea", maxLength: 2000 },
    { name: "sourcePageStart", label: "First source page", value: topic.sourcePageStart, type: "number", min: 1, max: 65535 },
    { name: "sourcePageEnd", label: "Last source page", value: topic.sourcePageEnd, type: "number", min: 1, max: 65535 },
    addReasonField()
  ] : [
    { name: "sectionId", label: "Section", type: "select", value: sectionId, options: document.sections.map(section => ({ value: section.id, label: section.title })) },
    { name: "sourceNumber", label: "Source number", maxLength: 20, required: false },
    { name: "title", label: "Topic title", type: "textarea", maxLength: 2000 },
    { name: "sourcePageStart", label: "First source page", type: "number", min: 1, max: 65535 },
    { name: "sourcePageEnd", label: "Last source page", type: "number", min: 1, max: 65535 },
    addReasonField()
  ];
  const form = await openForm(topic ? "Edit syllabus topic" : "Add syllabus topic", fields);
  if (!form) return;
  await runAction(async () => {
    const body = { ...form, sourcePageStart: Number(form.sourcePageStart), sourcePageEnd: Number(form.sourcePageEnd) };
    const path = topic ? `/api/admin/syllabus/topics/${topic.id}` : `/api/admin/syllabus/${document.id}/topics`;
    if (!topic) body.sectionId = Number(form.sectionId);
    await request(path, { method: topic ? "PATCH" : "POST", body });
    await reloadSyllabus(document.id, "Topic saved.");
  });
}

async function entryForm(topicId, entry = null) {
  const form = await openForm(entry ? "Edit syllabus entry" : "Add syllabus entry", [
    { name: "kind", label: "Entry type", type: "select", value: entry?.kind || "content", options: [
      { value: "content", label: "Content" }, { value: "subtopic", label: "Subtopic" }, { value: "objective", label: "Objective" }
    ] },
    { name: "text", label: "Entry text", value: entry?.text || "", type: "textarea", maxLength: 65535 },
    { name: "sourcePage", label: "First source page", value: entry?.sourcePage || 1, type: "number", min: 1, max: 65535 },
    { name: "sourcePageEnd", label: "Last source page", value: entry?.sourcePageEnd || entry?.sourcePage || 1, type: "number", min: 1, max: 65535 },
    addReasonField()
  ]);
  if (!form) return;
  await runAction(async () => {
    const body = { ...form, sourcePage: Number(form.sourcePage), sourcePageEnd: Number(form.sourcePageEnd) };
    const path = entry ? `/api/admin/syllabus/entries/${entry.id}` : `/api/admin/syllabus/topics/${topicId}/entries`;
    await request(path, { method: entry ? "PATCH" : "POST", body });
    await reloadSyllabus(selectedDocumentId, "Syllabus entry saved.");
  });
}

async function deleteSyllabusRecord(path, title) {
  const form = await openForm(title, [addReasonField()], "Delete");
  if (!form) return;
  await runAction(async () => {
    await request(path, { method: "DELETE", body: form });
    await reloadSyllabus(selectedDocumentId, "Syllabus item deleted.");
  });
}

async function reloadSyllabus(documentId, message) {
  showNotice(message);
  await loadSyllabusDocument(documentId);
  await renderSyllabusListOnly();
}

async function renderUsers() {
  const params = new URLSearchParams({ page: String(userPage) });
  if (userSearch) params.set("search", userSearch);
  const { users, total, page, pageSize } = await request(`/api/admin/users?${params}`);
  const start = total ? (page - 1) * pageSize + 1 : 0;
  const end = Math.min(page * pageSize, total);
  viewRoot.innerHTML = `
    <div class="page-heading"><div><p>Paginated student accounts, AI balances, and current mock access.</p></div><button class="button secondary" data-refresh>↻ Refresh</button></div>
    <div class="toolbar"><div class="search-box"><input type="search" data-user-search placeholder="Search name or email" value="${escapeHtml(userSearch)}"></div><span class="muted">${formatNumber(total)} students</span></div>
    <section class="table-panel"><div class="table-wrap"><table><thead><tr><th>Student</th><th>Joined</th><th>AI credits</th><th>Mock simulation access</th><th>Actions</th></tr></thead><tbody>
      ${users.length ? users.map(user => `<tr><td><strong>${escapeHtml(user.name)}</strong><small>${escapeHtml(user.email)}</small></td><td>${escapeHtml(new Date(`${user.createdAt}Z`).toLocaleDateString())}</td><td><strong>${formatNumber(user.aiCredits)}</strong></td><td>${user.isSubscribed ? `<span class="status active">Subscribed</span><small>Expires ${escapeHtml(new Date(`${user.accessExpiresAt}Z`).toLocaleDateString())}</small>` : '<span class="status neutral">Not subscribed</span>'}</td><td><div class="table-actions">${user.isSubscribed ? "" : `<button class="button primary small" data-grant-subscription="${Number(user.id)}">Grant 1-year access</button>`}<button class="button secondary small" data-grant="${Number(user.id)}">＋ Allocate credits</button></div></td></tr>`).join("") : '<tr><td colspan="5" class="table-empty">No students found.</td></tr>'}
    </tbody></table></div><div class="pagination"><span>Showing ${formatNumber(start)}–${formatNumber(end)} of ${formatNumber(total)}</span><div class="pagination-buttons"><button class="button secondary small" data-page="${Math.max(1, page - 1)}" ${page <= 1 ? "disabled" : ""}>Previous</button><button class="button secondary small" data-page="${page + 1}" ${end >= total ? "disabled" : ""}>Next</button></div></div></section>`;
  viewRoot.querySelector("[data-refresh]").addEventListener("click", () => renderView("users"));
  const searchField = viewRoot.querySelector("[data-user-search]");
  searchField.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      userSearch = searchField.value.trim();
      userPage = 1;
      renderView("users");
    }, 250);
  });
  viewRoot.querySelectorAll("[data-page]").forEach(button => button.addEventListener("click", () => {
    userPage = Number(button.dataset.page);
    renderView("users");
  }));
  viewRoot.querySelectorAll("[data-grant]").forEach(button => button.addEventListener("click", () => grantCredits(Number(button.dataset.grant), users.find(user => Number(user.id) === Number(button.dataset.grant)))));
  viewRoot.querySelectorAll("[data-grant-subscription]").forEach(button => button.addEventListener("click", () => {
    grantSubscription(Number(button.dataset.grantSubscription), users.find(user => Number(user.id) === Number(button.dataset.grantSubscription)));
  }));
}

async function grantSubscription(userId, user) {
  const form = await openForm(`Grant one-year mock access to ${user?.name || "student"}`, [
    { ...addReasonField(240), help: "One-year manual access; no payment is recorded or revenue added." }
  ], "Grant access");
  if (!form) return;
  await runAction(async () => {
    const result = await request(`/api/admin/users/${userId}/subscription`, {
      method: "POST",
      body: { reason: form.reason }
    });
    const expiry = new Date(`${result.accessExpiresAt}Z`).toLocaleDateString();
    showNotice(`One-year mock access granted through ${expiry}. No payment was recorded.`);
    await renderView("users");
  });
}

async function grantCredits(userId, user) {
  const form = await openForm(`Allocate AI credits to ${user?.name || "student"}`, [
    { name: "amount", label: "Credits to add", type: "number", min: 1, max: 1000000 },
    addReasonField(240)
  ], "Allocate credits");
  if (!form) return;
  await runAction(async () => {
    const result = await request(`/api/admin/users/${userId}/credits`, { method: "POST", body: { amount: Number(form.amount), reason: form.reason } });
    showNotice(`Credits allocated. New balance: ${formatNumber(result.balance)}.`);
    await renderView("users");
  });
}

async function renderRevenue() {
  const [overview, revenue, pricing, audit] = await Promise.all([
    request("/api/admin/overview"),
    request("/api/admin/revenue"),
    request("/api/admin/pricing"),
    request("/api/admin/audit")
  ]);
  modelRates = pricing.rates;
  const summary = overview.summary;
  const usage = overview.aiUsage;
  const payments = Object.fromEntries(revenue.payments.map(payment => [payment.purchaseType, payment]));
  viewRoot.innerHTML = `
    <div class="page-heading"><div><p>Confirmed subscriptions, agent commissions and metered AI usage.</p></div><button class="button secondary" data-refresh>↻ Refresh</button></div>
    <div class="metric-grid">
      ${metricCard("Mock access", formatNaira(summary.mockRevenueNaira), `${formatNumber(payments.subscription?.payments || 0)} paid payments`, "▣")}
      ${metricCard("AI credit packages", formatNaira(summary.creditRevenueNaira), `${formatNumber(payments.ai_credits?.payments || 0)} paid purchases`, "✦")}
      ${metricCard("Commissions unpaid", formatNaira(summary.unpaidCommissionsNaira), "Pending or approved ledger", "↗")}
      ${metricCard("AI usage cost", formatUsd(usage.costUsd), `${formatNumber(usage.unpricedEvents)} unpriced events`, "⌁")}
    </div>
    <section class="panel" style="margin-bottom:16px">
      <div class="panel-heading"><div><h2>Agent commissions &amp; payouts</h2><p>Payment is recorded only against an agent-submitted request after destination verification.</p></div><button class="button secondary small" data-payouts-link>Open payout queue</button></div>
      <div class="table-wrap"><table><thead><tr><th>Agent</th><th>Referral code</th><th>Unpaid items</th><th>Unpaid balance</th><th>Paid to date</th><th></th></tr></thead><tbody>
        ${revenue.agents.length ? revenue.agents.map(agent => `<tr><td><strong>${escapeHtml(agent.name)}</strong></td><td>${escapeHtml(agent.referralCode)}</td><td>${formatNumber(agent.unpaidCount)}</td><td class="currency">${formatNaira(Number(agent.unpaidKobo) / 100)}</td><td class="currency">${formatNaira(Number(agent.paidKobo) / 100)}<small>${formatNumber(agent.paidCount)} commissions</small></td><td><button class="button secondary small" data-payouts-link>View requests</button></td></tr>`).join("") : '<tr><td colspan="6" class="table-empty">No agent commission records.</td></tr>'}
      </tbody></table></div>
    </section>
    <section class="panel" style="margin-bottom:16px">
      <div class="panel-heading"><div><h2>AI cost by platform user</h2><p>Calculated from provider-reported token counts and the model rates recorded below.</p></div></div>
      ${usage.unpricedEvents ? '<p class="callout">Some usage has no configured rate or token details. Those events are excluded from the dollar total; configure model pricing to calculate complete costs.</p>' : ""}
      <div class="table-wrap"><table><thead><tr><th>User</th><th>Successful calls</th><th>Input tokens</th><th>Output tokens</th><th>Unpriced</th><th>Calculated API cost</th></tr></thead><tbody>
        ${revenue.aiUsage.length ? revenue.aiUsage.map(user => `<tr><td><strong>${escapeHtml(user.name)}</strong><small>${escapeHtml(user.email)}</small></td><td>${formatNumber(user.events)}</td><td>${formatNumber(user.inputTokens)}</td><td>${formatNumber(user.outputTokens)}</td><td>${formatNumber(user.unpriced)}</td><td class="currency">${formatUsd(user.costUsd)}</td></tr>`).join("") : '<tr><td colspan="6" class="table-empty">No AI usage events have been recorded yet.</td></tr>'}
      </tbody></table></div>
      <details class="rate-details"><summary>Configure OpenAI model token rates (USD per 1 million tokens)</summary>
        <p class="muted">Use your actual model pricing. OpenAI usage responses provide tokens, not dollar cost. Rates are snapshotted for future calls; previously unpriced events are filled with the first saved rates.</p>
        ${modelRates.length ? `<div class="table-wrap"><table><thead><tr><th>Model</th><th>Input</th><th>Cached input</th><th>Output</th><th>Input audio</th><th>Output audio</th></tr></thead><tbody>${modelRates.map(rate => `<tr><td><strong>${escapeHtml(rate.model)}</strong></td><td>${rate.inputRate === null ? "—" : formatUsd(rate.inputRate)}</td><td>${rate.cachedInputRate === null ? "—" : formatUsd(rate.cachedInputRate)}</td><td>${rate.outputRate === null ? "—" : formatUsd(rate.outputRate)}</td><td>${rate.inputAudioRate === null ? "—" : formatUsd(rate.inputAudioRate)}</td><td>${rate.outputAudioRate === null ? "—" : formatUsd(rate.outputAudioRate)}</td></tr>`).join("")}</tbody></table></div>` : '<p class="metric-caption">No model pricing configured.</p>'}
        <form id="pricing-form"><div class="rate-grid">
          <label class="full">Model name<input name="model" list="known-models" required maxlength="120" placeholder="e.g. gpt-6-luna"><datalist id="known-models">${modelRates.map(rate => `<option value="${escapeHtml(rate.model)}">`).join("")}</datalist></label>
          <label>Input tokens<input name="inputRate" type="number" step="0.000001" min="0" required></label>
          <label>Cached input tokens<input name="cachedInputRate" type="number" step="0.000001" min="0"></label>
          <label>Output tokens<input name="outputRate" type="number" step="0.000001" min="0" required></label>
          <label>Input audio tokens<input name="inputAudioRate" type="number" step="0.000001" min="0"></label>
          <label>Output audio tokens<input name="outputAudioRate" type="number" step="0.000001" min="0"></label>
          <label class="full">Reason for rate update<input name="reason" minlength="5" maxlength="255" required></label>
        </div><button class="button primary" type="submit">Save model rates</button></form>
      </details>
    </section>
    <section class="panel">
      <div class="panel-heading"><div><h2>Recent admin audit log</h2><p>Privileged operations and their recorded reasons.</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Target</th><th>Reason</th></tr></thead><tbody>
        ${audit.events.length ? audit.events.slice(0, 25).map(event => `<tr><td>${escapeHtml(new Date(`${event.createdAt}Z`).toLocaleString())}</td><td>${escapeHtml(event.adminName || "System")}</td><td>${escapeHtml(event.action)}</td><td>${escapeHtml(`${event.targetType} ${event.targetId || ""}`)}</td><td>${escapeHtml(event.reason || "—")}</td></tr>`).join("") : '<tr><td colspan="5" class="table-empty">No admin actions have been recorded.</td></tr>'}
      </tbody></table></div>
      ${revenue.payouts.length ? `<h3 style="margin:18px 0 8px">Recent payout transfers</h3><div class="table-wrap"><table><thead><tr><th>Agent</th><th>Transfer reference</th><th>Commissions</th><th>Paid</th><th>Recorded</th></tr></thead><tbody>${revenue.payouts.map(payout => `<tr><td>${escapeHtml(payout.agentName)}</td><td>${escapeHtml(payout.transferReference)}</td><td>${formatNumber(payout.commissionCount)}</td><td>${formatNaira(Number(payout.amountKobo) / 100)}</td><td>${escapeHtml(new Date(`${payout.createdAt}Z`).toLocaleDateString())}</td></tr>`).join("")}</tbody></table></div>` : ""}
    </section>`;
  viewRoot.querySelector("[data-refresh]").addEventListener("click", () => renderView("revenue"));
    viewRoot.querySelectorAll("[data-payouts-link]").forEach(button => button.addEventListener("click", () => renderView("payouts")));
  viewRoot.querySelector("#pricing-form").addEventListener("submit", savePricing);
}

async function renderPayouts() {
  const [queue, destinationData, holidayData] = await Promise.all([
    request("/api/admin/payout-requests"),
    request("/api/admin/payout-destinations"),
    request("/api/admin/payout-holidays")
  ]);
  viewRoot.innerHTML = `
    <div class="page-heading"><div><p>Review agent requests, verify destinations, and record transfers only after payment.</p></div><button class="button secondary" data-refresh>↻ Refresh</button></div>
    <section class="panel" style="margin-bottom:16px">
      <div class="panel-heading"><div><h2>Payout request queue</h2><p>Minimum five commissions per request. Requests are due within 24 business hours (Mon–Fri, 09:00–17:00 WAT); holidays listed below pause the clock.</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>Agent</th><th>Status</th><th>Commissions</th><th>Amount</th><th>Destination</th><th>SLA</th><th>Actions</th></tr></thead><tbody>
        ${queue.requests.length ? queue.requests.map(item => `<tr><td><strong>${escapeHtml(item.agentName)}</strong><small>Request #${Number(item.id)} · ${escapeHtml(formatWAT(item.submittedAt))}</small></td><td><span class="status ${escapeHtml(item.status)}">${escapeHtml(item.status)}</span>${item.holdReason ? `<small>${escapeHtml(item.holdReason)}</small>` : ""}${item.rejectionReason ? `<small>${escapeHtml(item.rejectionReason)}</small>` : ""}</td><td>${formatNumber(item.commissionCount)}</td><td class="currency">${formatNaira(item.amountNaira)}</td><td>${escapeHtml(item.bankName)}<small>${escapeHtml(item.accountName)} · •••• ${escapeHtml(item.accountNumberLast4)}</small>${item.verificationStatus !== "verified" ? `<small class="status needs_review">${escapeHtml(item.verificationStatus)} destination</small>` : ""}</td><td>${["submitted", "processing", "held"].includes(item.status) ? (item.isOverdue ? '<strong class="status rejected">Overdue</strong>' : `${formatBusinessTime(item.businessSecondsRemaining)} remaining`) : "Closed"}<small>Due ${escapeHtml(formatWAT(item.dueAt))} WAT</small></td><td><div class="action-row"><button class="button secondary small" data-payout-detail="${Number(item.id)}">Details</button>${item.status === "submitted" ? `<button class="button primary small" data-payout-action="process" data-payout-id="${Number(item.id)}">Process</button><button class="button danger small" data-payout-action="reject" data-payout-id="${Number(item.id)}">Reject</button>` : ""}${item.status === "processing" ? `<button class="button primary small" data-payout-action="pay" data-payout-id="${Number(item.id)}">Record payment</button><button class="button danger small" data-payout-action="reject" data-payout-id="${Number(item.id)}">Reject</button>` : ""}${item.status === "held" ? `<button class="button primary small" data-payout-action="resolve" data-payout-id="${Number(item.id)}">Resolve hold</button><button class="button danger small" data-payout-action="reject" data-payout-id="${Number(item.id)}">Reject</button>` : ""}</div></td></tr>`).join("") : '<tr><td colspan="7" class="table-empty">No payout requests have been submitted.</td></tr>'}
      </tbody></table></div>
      <div id="payout-request-detail" class="callout" hidden></div>
    </section>
    <section class="panel" style="margin-bottom:16px">
      <div class="panel-heading"><div><h2>Agent bank destinations</h2><p>Account numbers are encrypted at rest and masked in the queue. Reveals require an audit reason.</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>Agent</th><th>Bank / account</th><th>Account number</th><th>Verification</th><th>Actions</th></tr></thead><tbody>
        ${destinationData.destinations.length ? destinationData.destinations.map(item => `<tr><td>${escapeHtml(item.agentName)}</td><td><strong>${escapeHtml(item.bankName)}</strong><small>${escapeHtml(item.accountName)}</small></td><td>•••• ${escapeHtml(item.accountNumberLast4)}</td><td><span class="status ${escapeHtml(item.verificationStatus === "verified" ? "verified" : item.verificationStatus === "rejected" ? "rejected" : "needs_review")}">${escapeHtml(item.verificationStatus)}</span>${item.verificationNote ? `<small>${escapeHtml(item.verificationNote)}</small>` : ""}</td><td><div class="action-row"><button class="button secondary small" data-destination-reveal="${Number(item.id)}">Reveal</button>${item.verificationStatus === "pending" ? `<button class="button primary small" data-destination-review="verify" data-destination-id="${Number(item.id)}">Verify</button><button class="button danger small" data-destination-review="reject" data-destination-id="${Number(item.id)}">Reject</button>` : ""}</div></td></tr>`).join("") : '<tr><td colspan="5" class="table-empty">No payout destinations have been submitted.</td></tr>'}
      </tbody></table></div>
      <div id="payout-destination-reveal" class="notice" hidden></div>
    </section>
    <section class="panel">
      <div class="panel-heading"><div><h2>Nigerian public holidays</h2><p>Operator-maintained calendar. Add official public holidays to pause business-hour SLA calculations.</p></div></div>
      <form id="payout-holiday-form" class="inline-form">
        <label>Date<input name="date" type="date" required></label>
        <label>Holiday name<input name="name" maxlength="120" required></label>
        <label>Reason<input name="reason" minlength="5" maxlength="255" required></label>
        <button class="button primary" type="submit">Add holiday</button>
      </form>
      <div class="table-wrap"><table><thead><tr><th>Date</th><th>Holiday</th><th></th></tr></thead><tbody>
        ${holidayData.holidays.length ? holidayData.holidays.map(holiday => `<tr><td>${escapeHtml(holiday.date)}</td><td>${escapeHtml(holiday.name)}</td><td><button class="button danger small" data-holiday-delete="${escapeHtml(holiday.date)}">Remove</button></td></tr>`).join("") : '<tr><td colspan="3" class="table-empty">No holidays are configured. Maintain this list using official Nigerian public-holiday announcements.</td></tr>'}
      </tbody></table></div>
    </section>`;

  viewRoot.querySelector("[data-refresh]").addEventListener("click", () => renderView("payouts"));
  viewRoot.querySelectorAll("[data-payout-detail]").forEach(button => button.addEventListener("click", () => showPayoutRequestDetail(Number(button.dataset.payoutDetail))));
  viewRoot.querySelectorAll("[data-payout-action]").forEach(button => button.addEventListener("click", () => runPayoutAction(Number(button.dataset.payoutId), button.dataset.payoutAction)));
  viewRoot.querySelectorAll("[data-destination-review]").forEach(button => button.addEventListener("click", () => reviewDestination(Number(button.dataset.destinationId), button.dataset.destinationReview)));
  viewRoot.querySelectorAll("[data-destination-reveal]").forEach(button => button.addEventListener("click", () => revealDestination(Number(button.dataset.destinationReveal))));
  viewRoot.querySelectorAll("[data-holiday-delete]").forEach(button => button.addEventListener("click", () => deleteHoliday(button.dataset.holidayDelete)));
  viewRoot.querySelector("#payout-holiday-form").addEventListener("submit", addHoliday);
}

async function showPayoutRequestDetail(requestId) {
  try {
    const { request: item } = await request(`/api/admin/payout-requests/${requestId}`);
    const target = viewRoot.querySelector("#payout-request-detail");
    target.hidden = false;
    target.innerHTML = `<div class="panel-heading"><div><h3>Request #${Number(item.id)} · ${escapeHtml(item.agentName)}</h3><p>${formatNumber(item.commissionCount)} commissions · ${formatNaira(item.amountNaira)} · ${escapeHtml(item.status)}</p><p>${escapeHtml(item.bankName)} · ${escapeHtml(item.accountName)} · •••• ${escapeHtml(item.accountNumberLast4)} · ${escapeHtml(item.verificationStatus)}</p></div><button class="button secondary small" data-detail-reveal="${Number(item.destinationId)}">Reveal account (audited)</button></div><div class="table-wrap"><table><thead><tr><th>Commission</th><th>Amount</th><th>Ledger status</th><th>Request item</th><th>Earned</th></tr></thead><tbody>${item.items.map(commission => `<tr><td>#${Number(commission.commissionId)}</td><td>${formatNaira(Number(commission.amountKobo) / 100)}</td><td>${escapeHtml(commission.commissionStatus)}</td><td>${commission.releasedAt ? `Released · ${escapeHtml(commission.releaseReason || "")}` : "Reserved"}</td><td>${escapeHtml(commission.earnedAt)}</td></tr>`).join("")}</tbody></table></div>`;
    target.querySelector("[data-detail-reveal]").addEventListener("click", () => revealDestination(Number(item.destinationId)));
    target.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (error) {
    showNotice(error.message, "error");
  }
}

async function runPayoutAction(requestId, action) {
  const title = action === "process" ? "Start payout processing"
    : action === "reject" ? "Reject payout request"
      : action === "resolve" ? "Resolve reversed commission hold"
        : "Record completed bank transfer";
  const fields = action === "pay"
    ? [
      { name: "transferReference", label: "Bank transfer reference", maxLength: 120 },
      addReasonField(),
      { name: "confirmation", label: "Type PAID to confirm the transfer was completed", pattern: "PAID", maxLength: 4 }
    ]
    : action === "resolve"
      ? [
        { name: "decision", label: "Resolution", type: "select", options: [{ value: "continue", label: "Exclude reversed commissions and resume (requires at least 5 remain)" }, { value: "reject", label: "Reject and release remaining eligible commissions" }] },
        addReasonField()
      ]
      : [addReasonField()];
  const values = await openForm(title, fields, action === "pay" ? "Record payment" : title);
  if (!values) return;
  if (action === "pay" && values.confirmation !== "PAID") {
    showNotice("Type PAID exactly after confirming the bank transfer.", "error");
    return;
  }
  await runAction(async () => {
    await request(`/api/admin/payout-requests/${requestId}/${action}`, { method: "POST", body: values });
    showNotice(action === "pay" ? "Payment recorded and commissions marked paid." : "Payout request updated.");
    await renderView("payouts");
  });
}

async function reviewDestination(destinationId, decision) {
  const values = await openForm(decision === "verify" ? "Verify payout destination" : "Reject payout destination", [
    { name: "reason", label: decision === "verify" ? "Confirm how these details were checked" : "Reason for rejecting these details", minLength: 5, maxLength: 255 }
  ], decision === "verify" ? "Verify destination" : "Reject destination");
  if (!values) return;
  await runAction(async () => {
    await request(`/api/admin/payout-destinations/${destinationId}/${decision}`, { method: "POST", body: values });
    showNotice(`Payout destination ${decision === "verify" ? "verified" : "rejected"}.`);
    await renderView("payouts");
  });
}

async function revealDestination(destinationId) {
  const values = await openForm("Reveal sensitive payout account details", [
    { name: "reason", label: "Reason for viewing the full account number", minLength: 5, maxLength: 255 }
  ], "Reveal account");
  if (!values) return;
  await runAction(async () => {
    const result = await request(`/api/admin/payout-destinations/${destinationId}/reveal`, { method: "POST", body: values });
    const target = viewRoot.querySelector("#payout-destination-reveal");
    if (!target) return;
    target.textContent = `${result.destination.bankName} · ${result.destination.accountName} · ${result.destination.accountNumber} (auto-hidden in 60 seconds)`;
    target.hidden = false;
    window.setTimeout(() => {
      if (target.isConnected) {
        target.textContent = "";
        target.hidden = true;
      }
    }, 60000);
  });
}

async function addHoliday(event) {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(event.currentTarget).entries());
  await runAction(async () => {
    await request("/api/admin/payout-holidays", { method: "POST", body });
    showNotice("Public holiday added to the SLA calendar.");
    await renderView("payouts");
  });
}

async function deleteHoliday(date) {
  const values = await openForm(`Remove holiday · ${date}`, [addReasonField()], "Remove holiday");
  if (!values) return;
  await runAction(async () => {
    await request(`/api/admin/payout-holidays/${encodeURIComponent(date)}`, { method: "DELETE", body: values });
    showNotice("Holiday removed from the SLA calendar.");
    await renderView("payouts");
  });
}

async function renderNotifications() {
  const { notifications } = await request("/api/admin/notifications");
  viewRoot.innerHTML = `
    <div class="page-heading"><div><p>In-app payout alerts for this provisioned admin account. Email delivery outcomes are tracked alongside each alert.</p></div><button class="button secondary" data-refresh>↻ Refresh</button></div>
    <section class="panel"><div class="table-wrap"><table><thead><tr><th>When</th><th>Alert</th><th>Message</th><th>Email</th><th></th></tr></thead><tbody>
      ${notifications.length ? notifications.map(item => `<tr><td>${escapeHtml(formatWAT(item.createdAt))}</td><td><strong>${escapeHtml(item.title)}</strong><small>${item.requestId ? `Request #${Number(item.requestId)}` : `Destination #${Number(item.destinationId)}`}</small></td><td>${escapeHtml(item.message)}</td><td>${escapeHtml(item.emailStatus || "not queued")}${item.emailAttempts >= 5 && item.emailStatus === "failed" ? `<button class="button secondary small" data-email-retry="${Number(item.id)}">Retry email</button>` : ""}${item.emailError ? `<small>${escapeHtml(item.emailError)}</small>` : ""}</td><td>${item.readAt ? "Read" : `<button class="button secondary small" data-notification-read="${Number(item.id)}">Mark read</button>`}</td></tr>`).join("") : '<tr><td colspan="5" class="table-empty">No payout notifications yet.</td></tr>'}
    </tbody></table></div></section>`;
  viewRoot.querySelector("[data-refresh]").addEventListener("click", () => renderView("notifications"));
  viewRoot.querySelectorAll("[data-notification-read]").forEach(button => button.addEventListener("click", async () => {
    await runAction(async () => {
      await request(`/api/admin/notifications/${Number(button.dataset.notificationRead)}/read`, { method: "POST", body: {} });
      await renderView("notifications");
    });
  }));
  viewRoot.querySelectorAll("[data-email-retry]").forEach(button => button.addEventListener("click", async () => {
    const values = await openForm("Retry failed email", [addReasonField()], "Queue retry");
    if (!values) return;
    await runAction(async () => {
      await request(`/api/admin/notifications/${Number(button.dataset.emailRetry)}/retry-email`, { method: "POST", body: values });
      showNotice("Email retry queued for the notification runner.");
      await renderView("notifications");
    });
  }));
}

async function renderAppNotifications() {
  const { notifications, subscriptions, totals } = await request(`/api/admin/app-notifications?messagePage=${appMessagePage}&devicePage=${appDevicePage}`);
  viewRoot.innerHTML = `
    <div class="page-heading"><div><p>Send app messages and track push subscriptions. Accepted pushes may still be delayed by the device.</p></div>
      <div class="inline-actions"><button class="button secondary" data-refresh>↻ Refresh</button><button class="button primary" data-create>＋ New message</button></div></div>
    <section class="panel"><div class="panel-heading"><div><h2>Messages</h2><p>Sent messages cannot be edited or recalled. Keep this page open while a broadcast sends. Failed attempts require a manual retry, up to five per click.</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>Date and time</th><th>Message</th><th>Audience</th><th>Status</th><th>Delivery</th><th>Actions</th></tr></thead><tbody>
      ${notifications.length ? notifications.map(item => `<tr>
        <td>${escapeHtml(formatWAT(item.sentAt || item.createdAt))}</td>
        <td><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.message)}</small></td>
        <td>${escapeHtml(item.audience)}</td><td>${escapeHtml(item.status)}</td>
        <td>${formatNumber(item.recipients)} recipients · ${formatNumber(item.accepted)} accepted · ${formatNumber(item.outstanding)} outstanding (${formatNumber(item.failed)} failed) · ${formatNumber(item.expired)} expired${item.lastError ? `<small>${escapeHtml(item.lastError)}</small>` : ""}</td>
        <td>${item.status === "draft"
          ? `<button class="button secondary small" data-edit="${Number(item.id)}">Edit</button> <button class="button primary small" data-send="${Number(item.id)}">Send</button> <button class="button danger small" data-delete="${Number(item.id)}">Delete</button>`
          : Number(item.outstanding) ? `<button class="button secondary small" data-retry="${Number(item.id)}">Retry / continue</button>` : "—"}</td>
      </tr>`).join("") : '<tr><td colspan="6" class="table-empty">No app messages on this page.</td></tr>'}</tbody></table></div>
      <div class="inline-actions"><button class="button secondary small" data-message-prev ${appMessagePage === 1 ? "disabled" : ""}>Previous</button><span>Page ${appMessagePage}</span><button class="button secondary small" data-message-next ${appMessagePage * 50 >= Number(totals.messages) ? "disabled" : ""}>Next</button></div></section>
    <section class="panel"><div class="panel-heading"><div><h2>Push subscriptions</h2>
      <p>${formatNumber(totals.users)} users · ${formatNumber(totals.devices)} active devices.</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>User</th><th>Role</th><th>Device</th><th>Status</th><th>Last updated</th></tr></thead><tbody>
      ${subscriptions.length ? subscriptions.map(item => `<tr><td>${escapeHtml(item.name)}<small>${escapeHtml(item.email)}</small></td>
        <td>${escapeHtml(item.role)}</td><td>${escapeHtml(item.deviceLabel)}</td><td>${Number(item.active) ? "Active" : "Inactive"}</td>
        <td>${escapeHtml(formatWAT(item.updatedAt))}</td></tr>`).join("") : '<tr><td colspan="5" class="table-empty">No subscriptions on this page.</td></tr>'}</tbody></table></div>
      <div class="inline-actions"><button class="button secondary small" data-device-prev ${appDevicePage === 1 ? "disabled" : ""}>Previous</button><span>Page ${appDevicePage}</span><button class="button secondary small" data-device-next ${appDevicePage * 50 >= Number(totals.allDevices) ? "disabled" : ""}>Next</button></div></section>`;
  viewRoot.querySelector("[data-refresh]").addEventListener("click", () => renderView("app-notifications"));
  viewRoot.querySelector("[data-message-prev]").addEventListener("click", () => { appMessagePage--; renderView("app-notifications"); });
  viewRoot.querySelector("[data-message-next]").addEventListener("click", () => { appMessagePage++; renderView("app-notifications"); });
  viewRoot.querySelector("[data-device-prev]").addEventListener("click", () => { appDevicePage--; renderView("app-notifications"); });
  viewRoot.querySelector("[data-device-next]").addEventListener("click", () => { appDevicePage++; renderView("app-notifications"); });
  const edit = async (item) => {
    const values = await openForm(item ? "Edit draft" : "New app message", [
      { name: "title", label: "Title", maxLength: 120, value: item?.title },
      { name: "message", label: "Message", type: "textarea", maxLength: 1000, value: item?.message },
      { name: "audience", label: "Audience", type: "select", value: item?.audience || "both", options: [
        { value: "both", label: "Students and agents" }, { value: "students", label: "Students" }, { value: "agents", label: "Sales agents" }
      ] }
    ], "Save draft");
    if (!values) return;
    await runAction(async () => {
      await request(item ? `/api/admin/app-notifications/${Number(item.id)}` : "/api/admin/app-notifications", {
        method: item ? "PATCH" : "POST", body: values
      });
      showNotice("Draft saved.");
      await renderView("app-notifications");
    });
  };
  viewRoot.querySelector("[data-create]").addEventListener("click", () => edit(null));
  viewRoot.querySelectorAll("[data-edit]").forEach(button => button.addEventListener("click", () =>
    edit(notifications.find(item => Number(item.id) === Number(button.dataset.edit)))));
  viewRoot.querySelectorAll("[data-send], [data-retry], [data-delete]").forEach(button => button.addEventListener("click", async () => {
    const action = button.dataset.send ? "send" : button.dataset.retry ? "retry" : "delete";
    const id = Number(button.dataset[action]);
    if (action !== "retry" && !window.confirm(action === "send" ? "Send this message? Sent messages cannot be changed." : "Delete this draft?")) return;
    await runAction(async () => {
      let result = await request(`/api/admin/app-notifications/${id}${action === "delete" ? "" : `/${action}`}`, {
        method: action === "delete" ? "DELETE" : "POST", body: {}
      });
      while (action !== "delete" && result.delivery?.some(entry => entry.status === "pending" && Number(entry.count) > 0)) {
        result = await request(`/api/admin/app-notifications/${id}/continue`, { method: "POST", body: {} });
      }
      showNotice(action === "delete" ? "Draft deleted." : "Delivery attempt completed. Check outstanding counts.");
      await renderView("app-notifications");
    });
  }));
}

async function renderQuestionBank() {
  const query = new URLSearchParams({ page: String(questionBankFilters.page), pageSize: "50" });
  if (questionBankFilters.subject) query.set("subject", questionBankFilters.subject);
  if (questionBankFilters.year) query.set("year", questionBankFilters.year);
  if (questionBankFilters.status) query.set("status", questionBankFilters.status);
  const data = await request(`/api/admin/question-bank?${query}`);
  const subjectOptions = data.subjects.map(subject => `<option value="${escapeHtml(subject.slug)}">${escapeHtml(subject.name)}</option>`).join("");
  const yearOptions = data.years.map(year => `<option value="${Number(year)}">${Number(year)}</option>`).join("");
  const start = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const end = Math.min(data.page * data.pageSize, data.total);
  viewRoot.innerHTML = `
    <div class="page-heading">
      <div><p>Import the complete UTME archive, inspect per-subject/year pagination progress, and maintain locally served questions. Each SdashAPI page contains up to 50 records and uses provider quota.</p></div>
      <button class="button secondary" data-question-refresh>↻ Refresh</button>
    </div>
    <div class="metric-grid">
      ${metricCard("Question records", formatNumber(data.summary.imported), "Imported from SdashAPI", "▦")}
      ${metricCard("Completed archives", formatNumber(data.summary.complete), `${formatNumber(data.summary.archives)} subject/year pairs`, "✓")}
      ${metricCard("Pending / running", formatNumber(data.summary.remaining), "Resumable archive pages", "↻")}
      ${metricCard("Failed archives", formatNumber(data.summary.failed), `${formatNumber(data.summary.empty)} with no UTME questions`, "!")}
    </div>
    <section class="panel question-bank-controls">
      <div class="panel-heading"><div><h2>Archive import</h2><p>Discover the live catalog, then run one provider page at a time.</p></div></div>
      <div class="inline-actions">
        <button class="button secondary" data-question-discover>Discover subjects &amp; years</button>
        <button class="button primary" data-question-sync-all ${questionBankSyncRunning ? "disabled" : ""}>${questionBankSyncRunning ? "Import running…" : "Start / resume full import"}</button>
        <button class="button danger" data-question-sync-pause ${questionBankSyncRunning ? "" : "disabled"}>Pause import</button>
        <button class="button secondary" data-question-sync-step>Import next page</button>
      </div>
      <p class="question-sync-progress" role="status" aria-live="polite">${questionBankSyncRunning ? "Import is running. Progress is saved after every provider page; a closed tab can be resumed later." : "Failed archives can be retried from their last saved page. Repeated pages do not create duplicate provider records."}</p>
    </section>
    <section class="panel question-bank-controls">
      <div class="panel-heading"><div><h2>Server image cache</h2><p>Counts cover image references in imported questions, including explanation images. Missing images may no longer be available from Sdash.</p></div></div>
      <div class="inline-actions">
        <button class="button primary" data-question-assets-cache ${questionAssetCacheRunning ? "disabled" : ""}>${questionAssetCacheRunning ? "Caching images…" : "Cache all question images"}</button>
        <button class="button danger" data-question-assets-pause ${questionAssetCacheRunning ? "" : "disabled"}>Pause after current image</button>
      </div>
      <p class="question-assets-progress" role="status" aria-live="polite">${escapeHtml(questionAssetCacheProgress)}</p>
      <div data-question-assets-details></div>
    </section>
    <section class="panel question-bank-archives">
      <div class="panel-heading"><div><h2>Subject/year archive status</h2><p>Complete means provider pagination ended and the imported unique count reconciled.</p></div></div>
      <div class="toolbar">
        <select class="filter-select" data-archive-subject><option value="">All subjects</option>${subjectOptions}</select>
        <select class="filter-select" data-archive-year><option value="">All years</option>${yearOptions}</select>
        <select class="filter-select" data-archive-status>
          <option value="">All statuses</option>
          ${["pending", "running", "complete", "empty", "failed"].map(status => `<option value="${status}">${status}</option>`).join("")}
        </select>
        <button class="button secondary small" data-archive-filter>Apply filters</button>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Subject</th><th>Year</th><th>Status</th><th>Imported / provider</th><th>Pages</th><th>Images: total / saved / missing</th><th>Last failed</th><th>Last sync / error</th><th>Actions</th></tr></thead><tbody>
        ${data.archives.length ? data.archives.map(archive => `<tr>
          <td><strong>${escapeHtml(archive.subjectName)}</strong><small>${escapeHtml(archive.subjectSlug)}</small></td>
          <td>${Number(archive.year)}</td>
          <td><span class="status ${escapeHtml(archive.status)}">${escapeHtml(archive.status)}</span></td>
          <td>${formatNumber(archive.importedCount)} / ${archive.providerTotal === null ? "—" : formatNumber(archive.providerTotal)}</td>
          <td>${formatNumber(archive.pagesFetched)} · next ${formatNumber(archive.nextPage)}</td>
          <td>${formatNumber(archive.images.total)} / ${formatNumber(archive.images.cached)} / ${formatNumber(archive.images.missing)}</td>
          <td>${formatNumber(archive.images.failed)}</td>
          <td>${archive.lastError ? `<small class="question-error">${escapeHtml(archive.lastError)}</small>` : escapeHtml(archive.lastSyncedAt ? formatWAT(archive.lastSyncedAt) : "Not started")}</td>
          <td><div class="table-actions">${archive.status === "failed"
            ? `<button class="button secondary small" data-archive-retry="${escapeHtml(archive.subjectSlug)}" data-archive-year="${Number(archive.year)}">Retry</button>`
            : ["pending", "running"].includes(archive.status)
              ? `<button class="button secondary small" data-archive-fetch="${escapeHtml(archive.subjectSlug)}" data-archive-year="${Number(archive.year)}">${archive.status === "pending" ? "Fetch" : "Fetch next"}</button>`
              : ""}
            <button class="button secondary small" data-assets-fetch="${escapeHtml(archive.subjectSlug)}" data-assets-year="${Number(archive.year)}" ${questionAssetCacheRunning || !archive.images.missing ? "disabled" : ""}>Fetch missing images</button>
            ${archive.images.failed ? `<button class="button secondary small" data-assets-failures="${escapeHtml(archive.subjectSlug)}" data-assets-year="${Number(archive.year)}">View failures</button>` : ""}
          </div></td>
        </tr>`).join("") : '<tr><td class="table-empty" colspan="9">No archive partitions found. Discover the SdashAPI catalog to begin.</td></tr>'}
      </tbody></table></div>
      <div class="pagination"><span>Showing ${formatNumber(start)}–${formatNumber(end)} of ${formatNumber(data.total)}</span><div class="pagination-buttons">
        <button class="button secondary small" data-archive-page="${Math.max(1, data.page - 1)}" ${data.page <= 1 ? "disabled" : ""}>Previous</button>
        <button class="button secondary small" data-archive-page="${data.page + 1}" ${end >= data.total ? "disabled" : ""}>Next</button>
      </div></div>
    </section>
    <section class="panel question-bank-questions">
      <div class="panel-heading"><div><h2>Question CRUD</h2><p>Edits and deletions are preserved when provider pages are retried.</p></div></div>
      <div class="toolbar">
        <select class="filter-select" data-question-subject><option value="">Select subject</option>${subjectOptions}</select>
        <select class="filter-select" data-question-year><option value="">Select year</option>${yearOptions}</select>
        <div class="search-box"><input type="search" data-question-search placeholder="Search question text" value="${escapeHtml(questionBankFilters.search)}"></div>
        <button class="button primary small" data-question-create>＋ Add question</button>
      </div>
      <div class="table-wrap"><table><thead><tr><th>ID / source</th><th>Question</th><th>Answer</th><th>Edited</th><th></th></tr></thead><tbody data-question-rows>
        <tr><td class="table-empty" colspan="5">${questionBankFilters.subject && questionBankFilters.year ? "Loading questions…" : "Choose a subject and year to browse or add questions."}</td></tr>
      </tbody></table></div>
      <div class="pagination"><span data-question-count></span><div class="pagination-buttons">
        <button class="button secondary small" data-question-page="-1">Previous</button><button class="button secondary small" data-question-page="1">Next</button>
      </div></div>
    </section>`;

  viewRoot.querySelector("[data-question-refresh]").addEventListener("click", () => renderView("question-bank"));
  viewRoot.querySelector("[data-question-discover]").addEventListener("click", () => runAction(async () => {
    const result = await request("/api/admin/question-bank/discover", { method: "POST", body: {} });
    showNotice(`Discovered ${formatNumber(result.subjects)} subjects and ${formatNumber(result.years)} years (${formatNumber(result.archives)} archive pairs).`);
    await renderView("question-bank");
  }));
  viewRoot.querySelector("[data-question-sync-step]").addEventListener("click", () => runQuestionBankStep());
  viewRoot.querySelector("[data-question-sync-all]").addEventListener("click", () => runQuestionBankSync());
  viewRoot.querySelector("[data-question-assets-cache]").addEventListener("click", () => runQuestionAssetCache());
  viewRoot.querySelector("[data-question-assets-pause]").addEventListener("click", () => {
    questionAssetCachePaused = true;
    setQuestionAssetCacheProgress("Pausing after the current image request…");
  });
  viewRoot.querySelector("[data-question-sync-pause]").addEventListener("click", () => {
    questionBankSyncPaused = true;
    showNotice("Import will pause after the current provider page.", "warning");
  });
  viewRoot.querySelector("[data-archive-filter]").addEventListener("click", () => {
    questionBankFilters.subject = viewRoot.querySelector("[data-archive-subject]").value;
    questionBankFilters.year = viewRoot.querySelector("[data-archive-year]").value;
    questionBankFilters.status = viewRoot.querySelector("[data-archive-status]").value;
    questionBankFilters.page = 1;
    renderView("question-bank");
  });
  viewRoot.querySelectorAll("[data-archive-page]").forEach(button => button.addEventListener("click", () => {
    questionBankFilters.page = Number(button.dataset.archivePage);
    renderView("question-bank");
  }));
  viewRoot.querySelectorAll("[data-archive-retry]").forEach(button => button.addEventListener("click", () => retryQuestionArchive(button.dataset.archiveRetry, Number(button.dataset.archiveYear))));
  viewRoot.querySelectorAll("[data-archive-fetch]").forEach(button => button.addEventListener("click", () => {
    fetchQuestionArchive(button, button.dataset.archiveFetch, Number(button.dataset.archiveYear));
  }));
  viewRoot.querySelectorAll("[data-assets-fetch]").forEach(button => button.addEventListener("click", () => {
    runQuestionAssetCache({ subjectSlug: button.dataset.assetsFetch, year: Number(button.dataset.assetsYear) });
  }));
  viewRoot.querySelectorAll("[data-assets-failures]").forEach(button => button.addEventListener("click", () => {
    showQuestionAssetFailures(button.dataset.assetsFailures, Number(button.dataset.assetsYear));
  }));
  const subjectSelect = viewRoot.querySelector("[data-question-subject]");
  const yearSelect = viewRoot.querySelector("[data-question-year]");
  subjectSelect.value = questionBankFilters.subject;
  yearSelect.value = questionBankFilters.year;
  subjectSelect.addEventListener("change", () => {
    questionBankFilters.subject = subjectSelect.value;
    questionBankFilters.page = 1;
    loadQuestionRows();
  });
  yearSelect.addEventListener("change", () => {
    questionBankFilters.year = yearSelect.value;
    questionBankFilters.page = 1;
    loadQuestionRows();
  });
  viewRoot.querySelector("[data-question-search]").addEventListener("input", event => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      questionBankFilters.search = event.target.value.trim();
      questionBankFilters.page = 1;
      loadQuestionRows();
    }, 250);
  });
  viewRoot.querySelector("[data-question-create]").addEventListener("click", () => createQuestion());
  viewRoot.querySelectorAll("[data-question-page]").forEach(button => button.addEventListener("click", () => {
    const nextPage = questionBankFilters.page + Number(button.dataset.questionPage);
    if (nextPage > 0) {
      questionBankFilters.page = nextPage;
      loadQuestionRows();
    }
  }));
  await loadQuestionRows();
}

async function loadQuestionRows() {
  const rows = viewRoot.querySelector("[data-question-rows]");
  const count = viewRoot.querySelector("[data-question-count]");
  if (!rows || !count) return;
  if (!questionBankFilters.subject || !questionBankFilters.year) {
    rows.innerHTML = '<tr><td class="table-empty" colspan="5">Choose a subject and year to browse or add questions.</td></tr>';
    count.textContent = "";
    return;
  }
  const params = new URLSearchParams({
    subject: questionBankFilters.subject,
    year: questionBankFilters.year,
    page: String(questionBankFilters.page),
    pageSize: "25"
  });
  if (questionBankFilters.search) params.set("search", questionBankFilters.search);
  const data = await request(`/api/admin/question-bank/questions?${params}`);
  rows.innerHTML = data.questions.length ? data.questions.map(item => `<tr>
    <td>${item.providerId === null ? `Local #${Number(item.id)}` : `Sdash #${Number(item.providerId)}`}<small>${escapeHtml(item.source)}</small></td>
    <td>${escapeHtml(item.question.question.slice(0, 180))}${item.question.question.length > 180 ? "…" : ""}</td>
    <td>${escapeHtml(item.question.answer.toUpperCase())}</td>
    <td>${item.editedAt ? escapeHtml(formatWAT(item.editedAt)) : "—"}</td>
    <td><div class="table-actions"><button class="button secondary small" data-question-edit="${Number(item.id)}">Edit</button><button class="button danger small" data-question-delete="${Number(item.id)}">Delete</button></div></td>
  </tr>`).join("") : '<tr><td class="table-empty" colspan="5">No questions match this subject, year, and search.</td></tr>';
  count.textContent = `Showing ${(data.page - 1) * data.pageSize + (data.total ? 1 : 0)}–${Math.min(data.page * data.pageSize, data.total)} of ${formatNumber(data.total)} questions`;
  viewRoot.querySelectorAll("[data-question-edit]").forEach(button => button.addEventListener("click", () => editQuestion(data.questions.find(item => Number(item.id) === Number(button.dataset.questionEdit)))));
  viewRoot.querySelectorAll("[data-question-delete]").forEach(button => button.addEventListener("click", () => deleteQuestion(Number(button.dataset.questionDelete))));
}

async function runQuestionBankStep() {
  await runAction(async () => {
    const result = await request("/api/admin/question-bank/sync-step", { method: "POST", body: {} });
    showNotice(result.complete ? "All discovered archive pages are complete." : `Imported ${formatNumber(result.returnedCount)} questions from ${result.subjectSlug} · ${result.year}, page ${result.page}.`);
    if (activeView === "question-bank") await renderView("question-bank");
  });
}

async function fetchQuestionArchive(button, subjectSlug, year) {
  button.disabled = true;
  button.textContent = "Fetching…";
  try {
    const result = await request("/api/admin/question-bank/sync-step", {
      method: "POST",
      body: { subjectSlug, year }
    });
    if (result.status === "failed") {
      showNotice(`Fetched ${subjectSlug} · ${year}, but the archive needs attention. Review the row error before retrying.`, "warning");
    } else if (result.complete) {
      showNotice(`${subjectSlug} · ${year} archive is complete.`);
    } else {
      showNotice(`Fetched ${subjectSlug} · ${year}, page ${result.page}. Use Fetch next to continue.`);
    }
  } catch (error) {
    showNotice(error instanceof Error ? error.message : "Could not fetch this archive page.", "error");
  } finally {
    if (activeView === "question-bank") await renderView("question-bank");
  }
}

async function runQuestionBankSync() {
  if (questionBankSyncRunning || !window.confirm("Import or resume every discovered UTME subject/year archive? This will consume SdashAPI requests and may use your account balance. Progress is saved after each page.")) return;
  questionBankSyncRunning = true;
  questionBankSyncPaused = false;
  if (activeView === "question-bank") await renderView("question-bank");
  try {
    const overview = await request("/api/admin/question-bank?page=1&pageSize=1");
    if (!Number.isInteger(overview.summary?.archives)) {
      throw new Error("Could not verify the discovered question archives.");
    }
    if (overview.summary.archives === 0) {
      await request("/api/admin/question-bank/discover", { method: "POST", body: {} });
    }
    let finished = false;
    let pages = 0;
    while (!finished && !questionBankSyncPaused) {
      const result = await request("/api/admin/question-bank/sync-step", { method: "POST", body: {} });
      finished = result.complete === true;
      pages++;
      if (activeView === "question-bank" && (pages % 5 === 0 || finished)) {
        const progress = viewRoot.querySelector(".question-sync-progress");
        if (progress) progress.textContent = finished
          ? `Import finished after ${formatNumber(pages - 1)} page requests. Review failed partitions below.`
          : `Imported ${formatNumber(pages)} provider pages. Current: ${result.subjectSlug || "checking"} · ${result.year || ""}. Progress is saved.`;
      }
      if (!finished && !questionBankSyncPaused) await new Promise(resolve => window.setTimeout(resolve, 1400));
    }
    if (questionBankSyncPaused) showNotice("Import paused. Use Start / resume to continue.", "warning");
    else showNotice("Archive import finished. Review failed partitions in the status list.");
  } catch (error) {
    showNotice(error.message, "error");
  } finally {
    questionBankSyncRunning = false;
    questionBankSyncPaused = false;
    if (activeView === "question-bank") await renderView("question-bank");
  }
}

function setQuestionAssetCacheProgress(message) {
  questionAssetCacheProgress = message;
  const progress = viewRoot.querySelector(".question-assets-progress");
  if (progress) progress.textContent = message;
}

function updateQuestionAssetCacheButtons() {
  const cacheButton = viewRoot.querySelector("[data-question-assets-cache]");
  const pauseButton = viewRoot.querySelector("[data-question-assets-pause]");
  if (cacheButton) {
    cacheButton.disabled = questionAssetCacheRunning;
    cacheButton.textContent = questionAssetCacheRunning ? "Caching images…" : "Cache all question images";
  }
  if (pauseButton) pauseButton.disabled = !questionAssetCacheRunning;
  viewRoot.querySelectorAll("[data-assets-fetch], [data-assets-retry-failures]").forEach(button => {
    button.disabled = questionAssetCacheRunning;
  });
}

async function showQuestionAssetFailures(subjectSlug, year) {
  const details = viewRoot.querySelector("[data-question-assets-details]");
  if (!details) return;
  details.textContent = "Loading image failures…";
  try {
    const params = new URLSearchParams({ subject: subjectSlug, year: String(year) });
    const summary = await request(`/api/admin/question-bank/assets?${params}`);
    if (!details.isConnected) return;
    details.innerHTML = `<h3>Image failures: ${escapeHtml(subjectSlug)} · ${Number(year)}</h3>
      ${summary.failures.length ? `<div class="table-wrap"><table><thead><tr><th>Question</th><th>Image</th><th>Last failure</th><th>Error</th></tr></thead><tbody>
        ${summary.failures.map(item => `<tr><td>#${Number(item.questionId)}</td><td>${item.field === "image" ? "Question" : "Explanation"}</td><td>${escapeHtml(formatWAT(item.failedAt))}</td><td>${escapeHtml(item.message)}</td></tr>`).join("")}
      </tbody></table></div>
      <button class="button secondary small" data-assets-retry-failures ${questionAssetCacheRunning ? "disabled" : ""}>Retry failed images</button>`
      : "<p>No current image failures. Refresh the archive list for updated counts.</p>"}`;
    const retry = details.querySelector("[data-assets-retry-failures]");
    if (retry) retry.addEventListener("click", () => runQuestionAssetCache({ subjectSlug, year }, true));
    details.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (error) {
    if (details.isConnected) details.textContent = `Could not load failures: ${error instanceof Error ? error.message : "Request failed."}`;
  }
}

async function runQuestionAssetCache(target = null, failedOnly = false) {
  if (questionAssetCacheRunning) return;
  questionAssetCacheRunning = true;
  questionAssetCachePaused = false;
  updateQuestionAssetCacheButtons();
  try {
    const params = target ? `?${new URLSearchParams({ subject: target.subjectSlug, year: String(target.year) })}` : "";
    const summary = await request(`/api/admin/question-bank/assets${params}`);
    const totalAssets = target ? (failedOnly ? summary.failed : summary.missing) : summary.totalAssets;
    const label = target ? `${target.subjectSlug} · ${target.year}` : "all subjects and years";
    if (totalAssets === 0) {
      setQuestionAssetCacheProgress(`No ${failedOnly ? "failed" : "missing"} images found for ${label}.`);
      return;
    }
    if (!window.confirm(`Cache up to ${formatNumber(totalAssets)} ${failedOnly ? "failed" : "question and explanation"} images for ${label}? This requires working Sdash access and may use provider quota.`)) {
      setQuestionAssetCacheProgress("Image caching was not started.");
      return;
    }

    let afterId = 0;
    let afterField = -1;
    let processed = 0;
    let cached = 0;
    let alreadyCached = 0;
    let failed = 0;
    let consecutiveFailures = 0;
    setQuestionAssetCacheProgress(`Starting image cache for ${label} · ${formatNumber(totalAssets)} ${target ? (failedOnly ? "failed" : "missing") : "total"} images.`);
    while (!questionAssetCachePaused) {
      const result = await request("/api/admin/question-bank/assets/cache-step", {
        method: "POST",
        body: { afterId, afterField, ...(target || {}), failedOnly }
      });
      afterId = result.afterId;
      afterField = result.afterField;
      processed += result.processed;
      cached += result.cached;
      alreadyCached += result.alreadyCached;
      failed += result.failures.length;
      consecutiveFailures = result.failures.length ? consecutiveFailures + 1 : 0;

      if (result.complete) {
        setQuestionAssetCacheProgress(`Finished ${label} · ${formatNumber(cached)} downloaded, ${formatNumber(alreadyCached)} already cached, ${formatNumber(failed)} failed (${formatNumber(processed)} image references checked).`);
        showNotice(`Image cache finished: ${formatNumber(cached)} downloaded, ${formatNumber(failed)} failed.`);
        break;
      }
      if (consecutiveFailures >= 3) {
        setQuestionAssetCacheProgress(`Paused ${label} after 3 consecutive image failures · ${formatNumber(processed)} image references checked. Check Sdash access and storage; saved images will be skipped on retry.`);
        showNotice("Image caching paused after repeated failures.", "warning");
        break;
      }
      if (processed % 10 === 0 || result.failures.length) {
        const latestFailure = result.failures[0];
        setQuestionAssetCacheProgress(latestFailure
          ? `${label}: ${formatNumber(processed)} checked · ${formatNumber(cached)} downloaded, ${formatNumber(alreadyCached)} already cached, ${formatNumber(failed)} failed. Latest failure: question ${Number(latestFailure.questionId)} (${latestFailure.field}).`
          : `${label}: ${formatNumber(processed)} checked · ${formatNumber(cached)} downloaded, ${formatNumber(alreadyCached)} already cached, ${formatNumber(failed)} failed.`);
      }
      await new Promise(resolve => window.setTimeout(resolve, 100));
    }
    if (questionAssetCachePaused) {
      setQuestionAssetCacheProgress(`Paused ${label} · ${formatNumber(processed)} image references checked. Saved images will be skipped on retry.`);
    }
  } catch (error) {
    setQuestionAssetCacheProgress(`Stopped: ${error instanceof Error ? error.message : "The image cache request failed."}`);
  } finally {
    questionAssetCacheRunning = false;
    questionAssetCachePaused = false;
    if (activeView === "question-bank") await renderView("question-bank");
  }
}

async function retryQuestionArchive(subjectSlug, year) {
  const values = await openForm(`Retry ${subjectSlug} · ${year}`, [addReasonField()], "Retry archive");
  if (!values) return;
  await runAction(async () => {
    await request("/api/admin/question-bank/retry", {
      method: "POST",
      body: { subjectSlug, year, reason: values.reason }
    });
    showNotice(`Retry queued for ${subjectSlug} · ${year}.`);
    await renderView("question-bank");
  });
}

function questionFormFields(question = {}) {
  const options = question.options || {};
  return [
    { name: "question", label: "Question text", type: "textarea", value: question.question, maxLength: 20000 },
    { name: "section", label: "Section / passage label", value: question.section || "", required: false, maxLength: 20000 },
    ...["a", "b", "c", "d", "e"].map(letter => ({ name: `option${letter}`, label: `Option ${letter.toUpperCase()}`, value: options[letter] || "", required: letter !== "e", maxLength: 5000 })),
    { name: "answer", label: "Correct answer", type: "select", value: question.answer || "a", options: ["a", "b", "c", "d", "e"].map(value => ({ value, label: value.toUpperCase() })) },
    { name: "solution", label: "Solution", type: "textarea", value: question.solution || "", required: false, maxLength: 20000 },
    { name: "image", label: "Question image URL (SdashAPI HTTPS)", value: question.image || "", required: false, maxLength: 2048 },
    { name: "explanationImage", label: "Explanation image URL (SdashAPI HTTPS)", value: question.explanationImage || "", required: false, maxLength: 2048 },
    addReasonField()
  ];
}

function questionFormBody(values) {
  const options = {};
  for (const letter of ["a", "b", "c", "d", "e"]) {
    const value = values[`option${letter}`].trim();
    if (value) options[letter] = value;
  }
  return {
    ...values,
    options,
    section: values.section || null,
    solution: values.solution || null,
    image: values.image || null,
    explanationImage: values.explanationImage || null
  };
}

async function createQuestion() {
  const subjectSlug = questionBankFilters.subject;
  const year = Number(questionBankFilters.year);
  if (!subjectSlug || !Number.isInteger(year)) {
    showNotice("Choose a subject and year before adding a question.", "error");
    return;
  }
  const values = await openForm(`Add local question · ${subjectSlug} · ${year}`, questionFormFields(), "Add question");
  if (!values) return;
  await runAction(async () => {
    await request("/api/admin/question-bank/questions", {
      method: "POST",
      body: { ...questionFormBody(values), subjectSlug, year }
    });
    showNotice("Local question added.");
    await loadQuestionRows();
  });
}

async function editQuestion(item, onSaved = loadQuestionRows) {
  if (!item) return;
  const values = await openForm(`Edit question #${item.providerId ?? item.id}`, questionFormFields(item.question), "Save question");
  if (!values) return;
  await runAction(async () => {
    await request(`/api/admin/question-bank/questions/${Number(item.id)}`, {
      method: "PATCH",
      body: questionFormBody(values)
    });
    showNotice("Question changes saved.");
    await onSaved();
  });
}

async function renderQuestionReports() {
  const data = await request(`/api/admin/question-bank/reports?page=${questionReportsPage}`);
  if (!data.reports.length && data.total && questionReportsPage > 1) {
    questionReportsPage = Math.max(1, Math.ceil(data.total / data.pageSize));
    return renderQuestionReports();
  }
  viewRoot.innerHTML = `<section class="panel">
    <div class="panel-heading"><div><h2>Pending question reports</h2><p>Review the reported issue, edit the question if needed, then mark the report reviewed.</p></div></div>
    <p>${formatNumber(data.total)} pending</p>
    <div class="table-wrap"><table><thead><tr><th>Question</th><th>Reported issue</th><th>Reported</th><th>Actions</th></tr></thead><tbody>
      ${data.reports.length ? data.reports.map(report => `<tr>
        <td><strong>${escapeHtml(report.subjectSlug)} · ${Number(report.year)}</strong><small>Question #${report.question.providerId ?? `local ${report.question.id}`}${report.isDeleted ? " · deleted" : ""}</small><div>${escapeHtml(report.question.question.question)}</div></td>
        <td>${escapeHtml(report.reason)}</td><td>${escapeHtml(formatWAT(report.createdAt))}</td>
        <td><div class="table-actions">${report.isDeleted ? "" : `<button class="button secondary small" data-report-edit="${Number(report.id)}">Edit question</button>`}<button class="button primary small" data-report-review="${Number(report.id)}">Mark reviewed</button></div></td>
      </tr>`).join("") : '<tr><td class="table-empty" colspan="4">No pending question reports.</td></tr>'}
    </tbody></table></div>
    <div class="table-actions"><button class="button secondary small" data-reports-page="-1" ${data.page <= 1 ? "disabled" : ""}>Previous</button><span>Page ${data.page}</span><button class="button secondary small" data-reports-page="1" ${data.page * data.pageSize >= data.total ? "disabled" : ""}>Next</button></div>
  </section>`;
  viewRoot.querySelectorAll("[data-report-edit]").forEach(button => button.addEventListener("click", () => {
    const report = data.reports.find(item => item.id === Number(button.dataset.reportEdit));
    if (report) editQuestion(report.question, renderQuestionReports);
  }));
  viewRoot.querySelectorAll("[data-report-review]").forEach(button => button.addEventListener("click", () => runAction(async () => {
    await request(`/api/admin/question-bank/reports/${Number(button.dataset.reportReview)}/review`, { method: "POST", body: {} });
    showNotice("Question report marked reviewed.");
    await renderQuestionReports();
  })));
  viewRoot.querySelectorAll("[data-reports-page]").forEach(button => button.addEventListener("click", () => {
    questionReportsPage += Number(button.dataset.reportsPage);
    renderView("question-reports");
  }));
}

async function deleteQuestion(id) {
  const values = await openForm("Remove question from the student bank", [addReasonField()], "Soft-delete question");
  if (!values) return;
  await runAction(async () => {
    await request(`/api/admin/question-bank/questions/${id}`, { method: "DELETE", body: values });
    showNotice("Question removed from student sets; the provider record remains in the archive count.");
    await loadQuestionRows();
  });
}

async function savePricing(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const body = Object.fromEntries(form.entries());
  for (const key of ["inputRate", "cachedInputRate", "outputRate", "inputAudioRate", "outputAudioRate"]) {
    body[key] = body[key] === "" ? null : Number(body[key]);
  }
  await runAction(async () => {
    await request("/api/admin/pricing", { method: "PUT", body });
    showNotice(`Rates saved for ${body.model}.`);
    await renderView("revenue");
  });
}

async function runAction(action) {
  try {
    await action();
  } catch (error) {
    showNotice(error.message, "error");
  }
}

start();

if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" })
      .then(registration => registration.update().catch(error => console.error("Admin app update check failed:", error)))
      .catch(error => console.error("Admin service worker registration failed:", error));
  });
}

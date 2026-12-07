const config = window.GOODSCORES_CONFIG ?? {};
const AUTH_ROLE_STORAGE_KEY = "goodscores-prep:account-role";
const AUTH_USER_STORAGE_KEY = "goodscores-prep:account-id";
const DEVICE_STORAGE_KEY = "goodscores-prep:device-token";
let csrfToken = null;
let authProfileRequest = null;
let cachedAuthProfile = null;
let cachedDevices = null;
let devicesRequest = null;
let devicesGeneration = 0;
let authGeneration = 0;
let authNavigation = {
  known: false,
  authenticated: false,
  role: null,
  userId: null,
  homeRoute: "/dashboard",
  homeLabel: "Dashboard"
};

export class ApiError extends Error {
  constructor(message, status, code = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function getStoredUserId() {
  try {
    const id = Number(localStorage.getItem(AUTH_USER_STORAGE_KEY));
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  } catch (error) {
    console.error("Could not read the saved account ID.", error);
    return null;
  }
}

function deviceToken() {
  let token = localStorage.getItem(DEVICE_STORAGE_KEY);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    token = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(DEVICE_STORAGE_KEY, token);
  }
  return token;
}

export function getAuthNavigation() {
  return { ...authNavigation };
}

export function getStoredAuthRole() {
  try {
    const role = localStorage.getItem(AUTH_ROLE_STORAGE_KEY);
    return role === "student" || role === "agent" ? role : null;
  } catch (error) {
    console.error("Could not read the saved account role.", error);
    return null;
  }
}

function storeAuthRole(role) {
  try {
    if (role) {
      localStorage.setItem(AUTH_ROLE_STORAGE_KEY, role);
    } else {
      localStorage.removeItem(AUTH_ROLE_STORAGE_KEY);
    }
  } catch (error) {
    console.error("Could not save the account role for offline exam recovery.", error);
  }
}

function updateAuthNavigation(user) {
  const authenticated = user !== null && typeof user === "object" && Number.isInteger(user.id);
  const role = authenticated ? user.role ?? (user.salesAgent ? "agent" : "student") : null;
  storeAuthRole(role);
  try {
    if (authenticated) localStorage.setItem(AUTH_USER_STORAGE_KEY, String(user.id));
    else localStorage.removeItem(AUTH_USER_STORAGE_KEY);
  } catch (error) {
    console.error("Could not save the account ID for offline exam recovery.", error);
  }
  authNavigation = {
    known: true,
    authenticated,
    role,
    userId: authenticated ? user.id : null,
    homeRoute: role === "agent" ? "/agent" : "/dashboard",
    homeLabel: role === "agent" ? "Agent dashboard" : "Dashboard"
  };
  window.dispatchEvent(new Event("goodscores:auth-navigation-change"));
}

function markAgentAuthenticated() {
  authNavigation = {
    known: true,
    authenticated: true,
    role: "agent",
    userId: getStoredUserId(),
    homeRoute: "/agent",
    homeLabel: "Agent dashboard"
  };
  storeAuthRole("agent");
  window.dispatchEvent(new Event("goodscores:auth-navigation-change"));
}

export function getApiBaseUrl() {
  const baseUrl = config.apiBaseUrl?.trim();
  if (!baseUrl) {
    console.error("The PHP API URL has not been configured.");
    throw new ApiError("Server not reachable", 0);
  }

  return baseUrl.replace(/\/+$/, "");
}

async function send(path, { method = "GET", body, csrf = false, preserveExamAuth = false } = {}) {
  if (["/api/auth/login", "/api/auth/register", "/api/agent/register", "/api/auth/logout"].includes(path)) {
    authGeneration += 1;
    cachedAuthProfile = null;
    authProfileRequest = null;
    cachedDevices = null;
    devicesRequest = null;
    devicesGeneration += 1;
  }
  const requestGeneration = authGeneration;
  const headers = { Accept: "application/json" };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (csrf) {
    if (!csrfToken) {
      await send("/api/csrf-token");
    }
    headers["X-CSRF-Token"] = csrfToken;
  }
  if (["/api/devices/authorize", "/api/account/devices", "/api/questions/years", "/api/questions/fetch"].includes(path)
    || path.startsWith("/api/questions/archive")
    || path.startsWith("/api/questions/assets/")) {
    headers["X-Device-Token"] = deviceToken();
  }

  const url = `${getApiBaseUrl()}${path}`;
  const requestBody = body === undefined ? undefined : JSON.stringify(body);
  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: requestBody,
      credentials: "include",
      cache: "no-store"
    });
  } catch (error) {
    if (!(error instanceof TypeError) && error?.name !== "AbortError" && error?.name !== "TimeoutError") throw error;
    console.error("API network request failed.", error);
    throw new ApiError("Network timed out", 0);
  }

  if (response.status === 408) {
    console.error("API request timed out.", response.status);
    throw new ApiError("Network timed out", response.status);
  }
  if (response.status >= 500) {
    console.error("API server request failed.", response.status);
  }

  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    if (error instanceof TypeError || error?.name === "AbortError" || error?.name === "TimeoutError") {
      console.error("API response was interrupted.", error);
      throw new ApiError("Network timed out", response.status);
    }
    if (!(error instanceof SyntaxError)) throw error;
    console.error("The API returned an invalid response.", response.status);
    throw new ApiError(
      response.status >= 500
        ? `The server returned an error (${response.status}). Please try again shortly.`
        : "Server not reachable",
      response.status
    );
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    console.error("The API returned an invalid response.", response.status);
    throw new ApiError(
      response.status >= 500
        ? `The server returned an error (${response.status}). Please try again shortly.`
        : "Server not reachable",
      response.status
    );
  }

  if (!response.ok) {
    if (response.status === 401 && requestGeneration === authGeneration
      && !(path === "/api/questions/reports" && (window.GOODSCORES_EXAM_LOCKED || preserveExamAuth))
      && !["/api/auth/login", "/api/auth/register", "/api/agent/register"].includes(path)) {
      authGeneration += 1;
      cachedAuthProfile = null;
      authProfileRequest = null;
      cachedDevices = null;
      devicesRequest = null;
      devicesGeneration += 1;
      csrfToken = null;
      updateAuthNavigation(null);
    }
    const fallbackMessage = response.status >= 500
      ? `The server returned an error (${response.status}). Please try again shortly.`
      : `The API request failed (${response.status}).`;
    throw new ApiError(payload.message || fallbackMessage, response.status, payload.code);
  }

  if (path === "/api/auth/me") {
    if (requestGeneration !== authGeneration) {
      throw new ApiError("Your account session changed. Please try again.", 409);
    }
    cachedAuthProfile = payload.data;
    updateAuthNavigation(payload.data?.user ?? null);
  } else if (path === "/api/auth/login") {
    cachedAuthProfile = null;
    updateAuthNavigation(payload.data?.user ?? null);
    window.dispatchEvent(new Event("goodscores:signin"));
  } else if (path === "/api/auth/logout") {
    cachedAuthProfile = null;
    updateAuthNavigation(null);
  } else if (path === "/api/agent/performance") {
    markAgentAuthenticated();
  }
  if (["/api/onboarding/subjects", "/api/payments/verify"].includes(path)) {
    cachedAuthProfile = null;
  }
  if (["/api/account/profile", "/api/account/verify-email"].includes(path)) {
    authGeneration += 1;
    cachedAuthProfile = null;
    authProfileRequest = null;
  }
  if (path === "/api/devices/authorize") {
    cachedDevices = null;
    devicesRequest = null;
    devicesGeneration += 1;
  }

  if (typeof payload.data?.csrfToken === "string") {
    csrfToken = payload.data.csrfToken;
  }
  if (path === "/api/auth/logout") {
    csrfToken = null;
  }

  return payload.data;
}

export function apiGet(path, { refresh = false } = {}) {
  if (path === "/api/auth/me") {
    if (cachedAuthProfile && !refresh) return Promise.resolve(cachedAuthProfile);
    if (!authProfileRequest) {
      const request = send(path).finally(() => {
        if (authProfileRequest === request) authProfileRequest = null;
      });
      authProfileRequest = request;
    }
    return authProfileRequest;
  }
  if (path === "/api/account/devices") {
    if (cachedDevices && !refresh) return Promise.resolve(cachedDevices);
    if (!devicesRequest) {
      const requestGeneration = authGeneration;
      const requestDevicesGeneration = devicesGeneration;
      const request = send(path).then((data) => {
        if (requestGeneration !== authGeneration || requestDevicesGeneration !== devicesGeneration) {
          throw new ApiError("Your account session changed. Please try again.", 409);
        }
        cachedDevices = data;
        return data;
      }).finally(() => {
        if (devicesRequest === request) devicesRequest = null;
      });
      devicesRequest = request;
    }
    return devicesRequest;
  }
  return send(path);
}

export function apiRequest(path, options = {}) {
  return send(path, { ...options, csrf: true });
}

export async function apiGetBlob(path) {
  const headers = { Accept: "image/*" };
  if (path.startsWith("/api/questions/assets/")) {
    headers["X-Device-Token"] = deviceToken();
  }
  let response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      method: "GET",
      headers,
      credentials: "include",
      cache: "no-store"
    });
  } catch (error) {
    if (!(error instanceof TypeError) && error?.name !== "AbortError" && error?.name !== "TimeoutError") throw error;
    console.error("Question image request failed.", error);
    throw new ApiError("Question image could not be downloaded.", 0);
  }
  if (!response.ok) {
    let message = "Question image could not be downloaded.";
    if ((response.headers.get("content-type") || "").includes("application/json")) {
      const payload = await response.json();
      if (typeof payload.message === "string") message = payload.message;
    }
    throw new ApiError(message, response.status);
  }
  const blob = await response.blob();
  if (!blob.type.startsWith("image/") || blob.size > 5 * 1024 * 1024) {
    throw new ApiError("The question image response was invalid.", response.status);
  }
  return blob;
}

export async function apiGetAudioBlob(path) {
  let response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      method: "GET",
      headers: { Accept: "audio/*" },
      credentials: "include",
      cache: "no-store"
    });
  } catch (error) {
    if (!(error instanceof TypeError) && error?.name !== "AbortError" && error?.name !== "TimeoutError") throw error;
    console.error("Voiceover download failed.", error);
    throw new ApiError("Voiceover could not be downloaded.", 0);
  }
  if (!response.ok) {
    let message = "Voiceover could not be downloaded.";
    if ((response.headers.get("content-type") || "").includes("application/json")) {
      const payload = await response.json();
      if (typeof payload.message === "string") message = payload.message;
    }
    throw new ApiError(message, response.status);
  }
  const blob = await response.blob();
  if (!blob.type.startsWith("audio/") || blob.size === 0 || blob.size > 30 * 1024 * 1024) {
    throw new ApiError("The voiceover response was invalid.", response.status);
  }
  return blob;
}

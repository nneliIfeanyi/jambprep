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
    throw new Error("The PHP API URL has not been configured.");
  }

  return baseUrl.replace(/\/+$/, "");
}

async function send(path, { method = "GET", body, csrf = false } = {}) {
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
  if (["/api/devices/authorize", "/api/account/devices", "/api/questions/years", "/api/questions/fetch"].includes(path)) {
    headers["X-Device-Token"] = deviceToken();
  }

  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "include",
    cache: "no-store"
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError("The API returned an invalid response.", response.status);
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ApiError("The API returned an invalid response.", response.status);
  }

  if (!response.ok) {
    if (response.status === 401 && requestGeneration === authGeneration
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
    throw new ApiError(payload.message || `The API request failed (${response.status}).`, response.status, payload.code);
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

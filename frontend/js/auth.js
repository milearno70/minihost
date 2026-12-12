"use strict";

const apiMeta = document.querySelector('meta[name="api-base-url"]');
const configuredApiBaseUrl = apiMeta?.getAttribute("content")?.trim() ?? "";
const isLocalHost = ["localhost", "127.0.0.1"].includes(window.location.hostname);
const apiBaseUrl = configuredApiBaseUrl.replace(/\/+$/, "")
  || (isLocalHost
    ? `${window.location.protocol}//${window.location.hostname}:5000`
    : "");

let accessToken = null;
let authenticatedUser = null;
let refreshInFlight = null;
let sessionGeneration = 0;
let loginRedirectStarted = false;

export class ApiError extends Error {
  constructor(message, status, fieldErrors = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

function apiUrl(path) {
  return `${apiBaseUrl}${path}`;
}

async function readJson(response) {
  if (response.status === 204) {
    return null;
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("json")) {
    return null;
  }

  try {
    return await response.json();
  } catch {
    return null;
  }
}

function createApiError(response, payload) {
  const message = typeof payload?.title === "string"
    ? payload.title
    : response.status === 403
      ? "You do not have permission to perform this action."
      : `The request failed with status ${response.status}.`;

  return new ApiError(
    message,
    response.status,
    payload?.errors && typeof payload.errors === "object" ? payload.errors : {}
  );
}

function setSession(payload) {
  if (!payload || typeof payload.accessToken !== "string" || !payload.accessToken) {
    throw new Error("The authentication response did not contain an access token.");
  }

  accessToken = payload.accessToken;
  authenticatedUser = {
    id: payload.userId ?? payload.id ?? null,
    email: payload.email ?? "",
    displayName: payload.displayName ?? ""
  };
  sessionGeneration += 1;
}

function clearSession() {
  accessToken = null;
  authenticatedUser = null;
  sessionGeneration += 1;
}

export function getAuthenticatedUser() {
  return authenticatedUser;
}

function requestCredentials(path) {
  return path.startsWith("/api/auth/") ? "include" : "omit";
}

async function sendRequest(path, options = {}) {
  const {
    authenticated = true,
    retryOnUnauthorized: _retryOnUnauthorized,
    headers: suppliedHeaders,
    ...fetchOptions
  } = options;
  const headers = new Headers(suppliedHeaders ?? {});

  if (authenticated && accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  return fetch(apiUrl(path), {
    ...fetchOptions,
    headers,
    credentials: requestCredentials(path)
  });
}

async function refreshAccessToken() {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  const startedAtGeneration = sessionGeneration;
  refreshInFlight = (async () => {
    try {
      const response = await sendRequest("/api/auth/refresh", {
        method: "POST",
        headers: { Accept: "application/json" },
        authenticated: false
      });
      const payload = await readJson(response);
      if (!response.ok) {
        clearSession();
        return false;
      }

      if (sessionGeneration !== startedAtGeneration) {
        return false;
      }

      setSession(payload);
      return true;
    } catch {
      if (sessionGeneration === startedAtGeneration) {
        clearSession();
      }
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function restoreSession() {
  return refreshAccessToken();
}

export async function apiRequest(path, options = {}) {
  const authenticated = options.authenticated !== false;
  const retryOnUnauthorized = options.retryOnUnauthorized !== false;
  let response = await sendRequest(path, options);

  if (response.status === 403) {
    throw createApiError(response, await readJson(response));
  }

  if (response.status !== 401 || !authenticated || !retryOnUnauthorized) {
    return response;
  }

  if (!await refreshAccessToken()) {
    clearSession();
    redirectToLogin("session");
    throw createApiError(response, await readJson(response));
  }

  response = await sendRequest(path, options);
  if (response.status === 403) {
    throw createApiError(response, await readJson(response));
  }

  if (response.status === 401) {
    clearSession();
    redirectToLogin("session");
    throw createApiError(response, await readJson(response));
  }

  return response;
}

async function authenticate(path, credentials) {
  const response = await sendRequest(path, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(credentials),
    authenticated: false
  });
  const payload = await readJson(response);
  if (!response.ok) {
    throw createApiError(response, payload);
  }

  setSession(payload);
  return payload;
}

export function login(credentials) {
  return authenticate("/api/auth/login", credentials);
}

export function register(details) {
  return authenticate("/api/auth/register", details);
}

export async function logout() {
  try {
    const response = await sendRequest("/api/auth/logout", {
      method: "POST",
      headers: { Accept: "application/json" },
      authenticated: false
    });
    if (!response.ok) {
      throw createApiError(response, await readJson(response));
    }
  } finally {
    clearSession();
  }
}

export function redirectToLogin(notice) {
  if (loginRedirectStarted) {
    return;
  }
  loginRedirectStarted = true;

  const loginUrl = new URL("../pages/login.html", import.meta.url);
  if (notice) {
    loginUrl.searchParams.set("notice", notice);
  }
  window.location.replace(loginUrl.href);
}

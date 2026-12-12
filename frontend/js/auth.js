"use strict";

import { auth, logOut, signInWithGoogle } from "./firebase.js";

const apiMeta = document.querySelector('meta[name="api-base-url"]');
const configuredApiBaseUrl = apiMeta?.getAttribute("content")?.trim() ?? "";
const apiBaseUrl = configuredApiBaseUrl.replace(/\/+$/, "");

let authenticatedUser = null;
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
    : typeof payload?.error === "string"
      ? payload.error
      : response.status === 403
        ? "You do not have permission to perform this action."
        : `The request failed with status ${response.status}.`;

  return new ApiError(
    message,
    response.status,
    payload?.errors && typeof payload.errors === "object" ? payload.errors : {}
  );
}

export function getAuthenticatedUser() {
  return authenticatedUser;
}

async function sendRequest(path, options = {}, forceRefreshToken = false) {
  const {
    authenticated = true,
    retryOnUnauthorized: _retryOnUnauthorized,
    headers: suppliedHeaders,
    ...fetchOptions
  } = options;

  const headers = new Headers(suppliedHeaders ?? {});

  if (authenticated) {
    await auth.authStateReady();
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new ApiError("Your session has expired. Sign in to continue.", 401);
    }

    const token = await currentUser.getIdToken(forceRefreshToken);
    headers.set("Authorization", `Bearer ${token}`);
  }

  return fetch(apiUrl(path), {
    ...fetchOptions,
    headers
  });
}

export async function restoreSession() {
  try {
    await auth.authStateReady();
    const currentUser = auth.currentUser;
    if (!currentUser) {
      authenticatedUser = null;
      return false;
    }

    const response = await sendRequest("/api/auth/me", {
      method: "GET",
      headers: { Accept: "application/json" }
    });
    if (!response.ok) {
      authenticatedUser = null;
      return false;
    }

    const payload = await readJson(response);
    authenticatedUser = {
      id: payload?.id ?? null,
      uid: payload?.uid ?? currentUser.uid,
      email: payload?.email ?? currentUser.email ?? "",
      displayName: payload?.displayName ?? currentUser.displayName ?? ""
    };
    return true;
  } catch {
    authenticatedUser = null;
    return false;
  }
}

export async function apiRequest(path, options = {}) {
  const authenticated = options.authenticated !== false;
  const retryOnUnauthorized = options.retryOnUnauthorized !== false;
  let response = await sendRequest(path, options, false);

  if (response.status === 403) {
    throw createApiError(response, await readJson(response));
  }

  if (response.status !== 401 || !authenticated || !retryOnUnauthorized) {
    return response;
  }

  try {
    response = await sendRequest(path, options, true);
  } catch (error) {
    authenticatedUser = null;
    redirectToLogin("session");
    throw error;
  }

  if (response.status === 403) {
    throw createApiError(response, await readJson(response));
  }

  if (response.status === 401) {
    authenticatedUser = null;
    redirectToLogin("session");
    throw createApiError(response, await readJson(response));
  }

  return response;
}

export async function loginWithGoogle() {
  const credential = await signInWithGoogle();
  const response = await sendRequest("/api/auth/me", {
    method: "GET",
    headers: { Accept: "application/json" }
  });
  const payload = await readJson(response);
  if (!response.ok) {
    throw createApiError(response, payload);
  }

  authenticatedUser = {
    id: payload?.id ?? null,
    uid: payload?.uid ?? credential.user.uid,
    email: payload?.email ?? credential.user.email ?? "",
    displayName: payload?.displayName ?? credential.user.displayName ?? ""
  };
  return authenticatedUser;
}

export async function logout() {
  try {
    await logOut();
  } finally {
    authenticatedUser = null;
  }
}

export function redirectToLogin(notice) {
  if (loginRedirectStarted) {
    return;
  }
  loginRedirectStarted = true;

  const loginUrl = new URL("/pages/login.html", window.location.origin);
  if (notice) {
    loginUrl.searchParams.set("notice", notice);
  }
  window.location.replace(loginUrl.href);
}

"use strict";

import {
  ApiError,
  loginWithGoogle,
  loginWithPassword,
  registerWithPassword,
  restoreSession
} from "./auth.js";

const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");
const passwordSubmitButton = document.getElementById("password-submit-button");
const googleButton = document.getElementById("google-auth-button");
const generalError = document.getElementById("form-error");

let isSubmitting = false;

function getSafeNextUrl() {
  const rawNext = new URLSearchParams(window.location.search).get("next") || "";
  if (rawNext.startsWith("/") && !rawNext.startsWith("//")) {
    return new URL(rawNext, window.location.origin).href;
  }
  return new URL("/pages/index.html", window.location.origin).href;
}

function showGeneralError(message) {
  if (!generalError) {
    return;
  }
  generalError.textContent = message;
  generalError.hidden = false;
  generalError.focus();
}

function clearErrors() {
  if (generalError) {
    generalError.textContent = "";
    generalError.hidden = true;
  }
  document.querySelectorAll("[data-field-error]").forEach((el) => {
    el.textContent = "";
    el.hidden = true;
  });
  document.querySelectorAll(".auth-field input").forEach((input) => {
    input.removeAttribute("aria-invalid");
  });
}

function applyFieldErrors(fieldErrors) {
  if (!fieldErrors || typeof fieldErrors !== "object") {
    return;
  }
  for (const [field, message] of Object.entries(fieldErrors)) {
    if (typeof message !== "string" || !message) {
      continue;
    }
    const errEl = document.querySelector(`[data-field-error="${field}"]`);
    const input = document.querySelector(`[name="${field}"]`);
    if (errEl) {
      errEl.textContent = message;
      errEl.hidden = false;
    }
    if (input) {
      input.setAttribute("aria-invalid", "true");
    }
  }
}

function setButtonBusy(button, busy, busyLabel) {
  if (!button) {
    return;
  }
  const label = button.querySelector("[data-button-label]");
  const spinner = button.querySelector("[data-button-spinner]");
  const defaultLabel = button.dataset.defaultLabel || "";
  button.disabled = busy;
  button.setAttribute("aria-busy", String(busy));
  if (label) {
    label.textContent = busy ? busyLabel : defaultLabel;
  }
  if (spinner) {
    spinner.hidden = !busy;
  }
}

function setFormControlsDisabled(disabled) {
  if (passwordSubmitButton) {
    passwordSubmitButton.disabled = disabled;
  }
  if (googleButton) {
    googleButton.disabled = disabled;
  }
}

const notice = new URLSearchParams(window.location.search).get("notice");
if (notice === "session") {
  showGeneralError("Your session has expired. Sign in to continue.");
} else if (notice === "logout-failed") {
  showGeneralError("You were signed out on this device.");
} else if (notice === "signed-out") {
  showGeneralError("You have been signed out.");
}

// Preserve ?next= when toggling between login.html and register.html
const nextParam = new URLSearchParams(window.location.search).get("next");
if (nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")) {
  document.querySelectorAll(".auth-switch a").forEach((link) => {
    const href = link.getAttribute("href");
    if (href) {
      const target = new URL(href, window.location.href);
      target.searchParams.set("next", nextParam);
      link.setAttribute("href", target.pathname + target.search);
    }
  });
}

async function checkExistingSession() {
  if (await restoreSession()) {
    window.location.replace(getSafeNextUrl());
  }
}

void checkExistingSession();

if (loginForm) {
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }
    clearErrors();

    const email = loginForm.elements.email.value.trim();
    const password = loginForm.elements.password.value;

    const clientErrors = {};
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      clientErrors.email = "Enter a valid email address.";
    }
    if (!password) {
      clientErrors.password = "Password is required.";
    }
    if (Object.keys(clientErrors).length > 0) {
      applyFieldErrors(clientErrors);
      showGeneralError(Object.values(clientErrors)[0]);
      return;
    }

    isSubmitting = true;
    setFormControlsDisabled(true);
    setButtonBusy(passwordSubmitButton, true, "Signing in...");
    try {
      await loginWithPassword(email, password);
      window.location.replace(getSafeNextUrl());
    } catch (error) {
      if (error instanceof ApiError) {
        applyFieldErrors(error.fieldErrors);
        showGeneralError(error.message);
      } else {
        showGeneralError("Unable to sign in right now. Please try again.");
      }
    } finally {
      isSubmitting = false;
      setFormControlsDisabled(false);
      setButtonBusy(passwordSubmitButton, false, "");
    }
  });
}

if (registerForm) {
  registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }
    clearErrors();

    const displayName = registerForm.elements.displayName.value.trim();
    const email = registerForm.elements.email.value.trim();
    const password = registerForm.elements.password.value;
    const confirmPassword = registerForm.elements.confirmPassword.value;

    const clientErrors = {};
    if (displayName.length < 2 || displayName.length > 80) {
      clientErrors.displayName = "Full name must be between 2 and 80 characters.";
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      clientErrors.email = "Enter a valid email address.";
    }
    if (password.length < 8) {
      clientErrors.password = "Password must be at least 8 characters.";
    }
    if (confirmPassword !== password) {
      clientErrors.confirmPassword = "Passwords do not match.";
    }
    if (Object.keys(clientErrors).length > 0) {
      applyFieldErrors(clientErrors);
      showGeneralError(Object.values(clientErrors)[0]);
      return;
    }

    isSubmitting = true;
    setFormControlsDisabled(true);
    setButtonBusy(passwordSubmitButton, true, "Creating account...");
    try {
      await registerWithPassword({ displayName, email, password });
      window.location.replace(getSafeNextUrl());
    } catch (error) {
      if (error instanceof ApiError) {
        applyFieldErrors(error.fieldErrors);
        showGeneralError(error.message);
      } else {
        showGeneralError("Unable to create your account right now. Please try again.");
      }
    } finally {
      isSubmitting = false;
      setFormControlsDisabled(false);
      setButtonBusy(passwordSubmitButton, false, "");
    }
  });
}

if (googleButton) {
  googleButton.addEventListener("click", async () => {
    if (isSubmitting) {
      return;
    }
    clearErrors();

    isSubmitting = true;
    setFormControlsDisabled(true);
    setButtonBusy(googleButton, true, "Connecting to Google...");
    try {
      await loginWithGoogle();
      window.location.replace(getSafeNextUrl());
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : "";
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        showGeneralError("Google sign-in was cancelled. Click the button to try again.");
      } else if (code === "auth/popup-blocked") {
        showGeneralError("Pop-up was blocked by your browser. Allow pop-ups for this site and try again.");
      } else if (error instanceof ApiError) {
        showGeneralError(error.message);
      } else {
        showGeneralError("Unable to sign in with Google right now. Please try again.");
      }
    } finally {
      isSubmitting = false;
      setFormControlsDisabled(false);
      setButtonBusy(googleButton, false, "");
    }
  });
}

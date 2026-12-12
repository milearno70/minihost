"use strict";

import { ApiError, loginWithGoogle, restoreSession } from "./auth.js";

const googleButton = document.getElementById("google-auth-button");
const buttonLabel = googleButton?.querySelector("[data-button-label]");
const spinner = googleButton?.querySelector("[data-button-spinner]");
const generalError = document.getElementById("form-error");

let isSubmitting = false;

function showGeneralError(message) {
  if (!generalError) {
    return;
  }
  generalError.textContent = message;
  generalError.hidden = false;
  generalError.focus();
}

function setSubmitting(submitting) {
  if (!googleButton || !buttonLabel || !spinner) {
    return;
  }
  isSubmitting = submitting;
  googleButton.disabled = submitting;
  googleButton.setAttribute("aria-busy", String(submitting));
  const defaultLabel = googleButton.dataset.defaultLabel || "Continue with Google";
  buttonLabel.textContent = submitting ? "Connecting to Google..." : defaultLabel;
  spinner.hidden = !submitting;
}

const notice = new URLSearchParams(window.location.search).get("notice");
if (notice === "session") {
  showGeneralError("Your session has expired. Sign in with Google to continue.");
} else if (notice === "logout-failed") {
  showGeneralError("You were signed out on this device.");
} else if (notice === "signed-out") {
  showGeneralError("You have been signed out.");
}

async function checkExistingSession() {
  if (await restoreSession()) {
    window.location.replace(new URL("/pages/index.html", window.location.origin).href);
  }
}

void checkExistingSession();

if (googleButton) {
  googleButton.addEventListener("click", async () => {
    if (isSubmitting) {
      return;
    }

    if (generalError) {
      generalError.textContent = "";
      generalError.hidden = true;
    }

    setSubmitting(true);
    try {
      await loginWithGoogle();
      window.location.replace(new URL("/pages/index.html", window.location.origin).href);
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
      setSubmitting(false);
    }
  });
}

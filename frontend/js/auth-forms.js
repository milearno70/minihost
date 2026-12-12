"use strict";

import { ApiError, login, register } from "./auth.js";

const form = document.querySelector("[data-auth-form]");

if (form) {
  const formType = form.dataset.authForm;
  const submitButton = form.querySelector('button[type="submit"]');
  const buttonLabel = submitButton.querySelector("[data-button-label]");
  const spinner = submitButton.querySelector("[data-button-spinner]");
  const generalError = document.getElementById("form-error");
  const fieldNames = {
    Email: "email",
    Password: "password",
    DisplayName: "displayName"
  };
  let isSubmitting = false;

  function clearFieldError(fieldName) {
    const field = form.elements.namedItem(fieldName);
    const error = form.querySelector(`[data-field-error="${fieldName}"]`);
    if (field instanceof HTMLElement) {
      field.removeAttribute("aria-invalid");
      if (field instanceof HTMLInputElement) {
        field.setCustomValidity("");
      }
    }
    if (error) {
      error.textContent = "";
      error.hidden = true;
    }
  }

  function showFieldError(fieldName, message) {
    const field = form.elements.namedItem(fieldName);
    const error = form.querySelector(`[data-field-error="${fieldName}"]`);
    if (field instanceof HTMLElement) {
      field.setAttribute("aria-invalid", "true");
    }
    if (error) {
      error.textContent = message;
      error.hidden = false;
    }
  }

  function clearErrors() {
    generalError.textContent = "";
    generalError.hidden = true;
    Object.values(fieldNames).forEach(clearFieldError);
    clearFieldError("confirmPassword");
  }

  function showGeneralError(message) {
    generalError.textContent = message;
    generalError.hidden = false;
    generalError.focus();
  }

  function showBackendErrors(error) {
    for (const [serverField, messages] of Object.entries(error.fieldErrors)) {
      const fieldName = fieldNames[serverField];
      if (!fieldName || !Array.isArray(messages)) {
        continue;
      }
      const message = messages.filter((value) => typeof value === "string").join(" ");
      if (message) {
        showFieldError(fieldName, message);
      }
    }

    if (error.status === 409) {
      showFieldError("email", error.message);
    }
  }

  function setSubmitting(submitting) {
    isSubmitting = submitting;
    submitButton.disabled = submitting;
    submitButton.setAttribute("aria-busy", String(submitting));
    buttonLabel.textContent = submitting
      ? formType === "register" ? "Creating account..." : "Signing in..."
      : formType === "register" ? "Create account" : "Sign in";
    spinner.hidden = !submitting;
  }

  form.querySelectorAll("input").forEach((input) => {
    input.addEventListener("input", () => {
      clearFieldError(input.name);
      generalError.hidden = true;
      if (input.name === "password" || input.name === "confirmPassword") {
        clearFieldError("confirmPassword");
      }
    });
  });

  const notice = new URLSearchParams(window.location.search).get("notice");
  if (notice === "session") {
    showGeneralError("Your session has expired. Sign in to continue.");
  } else if (notice === "logout-failed") {
    showGeneralError(
      "You were signed out on this device, but the server could not confirm revocation. Check your connection and sign out again."
    );
  } else if (notice === "signed-out") {
    generalError.textContent = "You have been signed out.";
    generalError.hidden = false;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    clearErrors();
    if (formType === "register") {
      const password = form.elements.namedItem("password");
      const confirmPassword = form.elements.namedItem("confirmPassword");
      if (password.value !== confirmPassword.value) {
        confirmPassword.setCustomValidity("Passwords do not match.");
        showFieldError("confirmPassword", "Passwords do not match.");
      } else {
        confirmPassword.setCustomValidity("");
      }
    }

    if (!form.reportValidity()) {
      return;
    }

    setSubmitting(true);
    const formData = new FormData(form);

    try {
      const response = formType === "register"
        ? await register({
          displayName: formData.get("displayName").trim(),
          email: formData.get("email").trim(),
          password: formData.get("password")
        })
        : await login({
          email: formData.get("email").trim(),
          password: formData.get("password")
        });

      window.location.replace(new URL("index.html", window.location.href).href);
    } catch (error) {
      if (error instanceof ApiError) {
        showBackendErrors(error);
        showGeneralError(error.message);
      } else {
        showGeneralError("Unable to reach MiniHost. Check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  });
}

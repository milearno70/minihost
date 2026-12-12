"use strict";

import { ApiError, apiRequest } from "./auth.js";

const pageSize = 100;
const elements = {
  createButtons: [
    document.getElementById("website-create-button"),
    document.getElementById("website-empty-create-button")
  ],
  error: document.getElementById("websites-error"),
  errorMessage: document.getElementById("websites-error-message"),
  retryButton: document.getElementById("websites-retry-button"),
  loading: document.getElementById("websites-loading"),
  empty: document.getElementById("websites-empty"),
  list: document.getElementById("websites-list"),
  loadMore: document.getElementById("websites-load-more"),
  formDialog: document.getElementById("website-form-dialog"),
  form: document.getElementById("website-form"),
  formTitle: document.getElementById("website-form-title"),
  formError: document.getElementById("website-form-error"),
  name: document.getElementById("website-name"),
  subdomain: document.getElementById("website-subdomain"),
  description: document.getElementById("website-description"),
  saveButton: document.getElementById("website-save-button"),
  detailsDialog: document.getElementById("website-details-dialog"),
  detailsTitle: document.getElementById("website-details-title"),
  detailsLoading: document.getElementById("website-details-loading"),
  detailsError: document.getElementById("website-details-error"),
  detailsContent: document.getElementById("website-details-content"),
  detailsName: document.getElementById("website-details-name"),
  detailsSubdomain: document.getElementById("website-details-subdomain"),
  detailsStatus: document.getElementById("website-details-status"),
  detailsDescription: document.getElementById("website-details-description"),
  detailsCreated: document.getElementById("website-details-created"),
  detailsEditButton: document.getElementById("website-details-edit-button")
};

let websites = [];
let currentPage = 1;
let hasMore = false;
let isLoading = false;
let isSaving = false;
let listError = "";
let editingWebsite = null;
let detailsWebsite = null;

function formatError(error, fallback) {
  return error instanceof ApiError ? error.message : fallback;
}

async function requestJson(path, options = {}) {
  const response = await apiRequest(path, options);
  if (response.status === 204) {
    return null;
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      typeof payload?.title === "string"
        ? payload.title
        : `The request failed with status ${response.status}.`,
      response.status,
      payload?.errors && typeof payload.errors === "object" ? payload.errors : {}
    );
  }

  return payload;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleDateString();
}

function createActionButton(label, action, className = "website-action-button") {
  const button = document.createElement("button");
  button.className = className;
  button.type = "button";
  button.dataset.websiteAction = action;
  button.textContent = label;
  return button;
}

function renderWebsites() {
  const fragment = document.createDocumentFragment();
  for (const website of websites) {
    const card = document.createElement("article");
    card.className = "website-card";
    card.dataset.websiteId = website.id;

    const heading = document.createElement("div");
    heading.className = "website-card-heading";
    const title = document.createElement("h2");
    title.textContent = website.name;
    const status = document.createElement("span");
    status.className = "website-status";
    status.textContent = website.status;
    heading.append(title, status);

    const subdomain = document.createElement("p");
    subdomain.className = "website-card-subdomain";
    subdomain.textContent = website.subdomain;

    const description = document.createElement("p");
    description.className = "website-card-description";
    description.textContent = website.description || "No description provided.";

    const created = document.createElement("p");
    created.className = "website-card-created";
    created.textContent = `Created ${formatDate(website.createdAt)}`;

    const actions = document.createElement("div");
    actions.className = "website-card-actions";
    actions.append(
      createActionButton("Details", "details"),
      createActionButton("Edit", "edit"),
      createActionButton("Delete", "delete", "website-action-button is-danger")
    );

    card.append(heading, subdomain, description, created, actions);
    fragment.append(card);
  }

  elements.list.replaceChildren(fragment);
  elements.error.hidden = !listError;
  elements.errorMessage.textContent = listError;
  elements.empty.hidden = websites.length !== 0 || isLoading || Boolean(listError);
  elements.loadMore.hidden = !hasMore || Boolean(listError);
  elements.loadMore.disabled = isLoading;
  for (const button of elements.createButtons) {
    button.disabled = isLoading;
  }
}

async function loadWebsites(reset = true) {
  if (isLoading) {
    return;
  }

  listError = "";
  if (reset) {
    websites = [];
    currentPage = 1;
    hasMore = false;
  }

  const requestedPage = currentPage;
  isLoading = true;
  elements.loading.hidden = false;
  renderWebsites();

  try {
    const result = await requestJson(
      `/api/websites?page=${requestedPage}&pageSize=${pageSize}`,
      { method: "GET", headers: { Accept: "application/json" } }
    );
    if (!Array.isArray(result)) {
      throw new Error("The websites response was invalid.");
    }

    websites = reset ? result : [...websites, ...result];
    currentPage = requestedPage + 1;
    hasMore = result.length === pageSize;
  } catch (error) {
    listError = formatError(error, "Unable to load websites. Check your connection and try again.");
  } finally {
    isLoading = false;
    elements.loading.hidden = true;
    renderWebsites();
  }
}

function clearFormErrors() {
  elements.formError.textContent = "";
  elements.formError.hidden = true;
  for (const field of elements.form.querySelectorAll("input, textarea")) {
    field.removeAttribute("aria-invalid");
  }
  for (const error of elements.form.querySelectorAll("[data-website-field-error]")) {
    error.textContent = "";
    error.hidden = true;
  }
}

function showFormError(error) {
  if (error instanceof ApiError) {
    const fieldNames = {
      Name: "name",
      Subdomain: "subdomain",
      Description: "description"
    };
    for (const [serverField, messages] of Object.entries(error.fieldErrors)) {
      const fieldName = fieldNames[serverField];
      if (!fieldName || !Array.isArray(messages)) {
        continue;
      }

      const message = messages.filter((item) => typeof item === "string").join(" ");
      const field = elements.form.elements.namedItem(fieldName);
      const errorElement = elements.form.querySelector(
        `[data-website-field-error="${fieldName}"]`
      );
      if (message && field instanceof HTMLElement && errorElement) {
        field.setAttribute("aria-invalid", "true");
        errorElement.textContent = message;
        errorElement.hidden = false;
      }
    }
  }

  elements.formError.textContent = formatError(
    error,
    "Unable to save this website. Check your connection and try again."
  );
  elements.formError.hidden = false;
}

function openCreateDialog() {
  editingWebsite = null;
  elements.form.reset();
  elements.formTitle.textContent = "Create website";
  elements.saveButton.textContent = "Create website";
  elements.subdomain.disabled = false;
  clearFormErrors();
  elements.formDialog.showModal();
  elements.name.focus();
}

function openEditDialog(website) {
  editingWebsite = website;
  elements.form.reset();
  elements.name.value = website.name;
  elements.subdomain.value = website.subdomain;
  elements.subdomain.disabled = true;
  elements.description.value = website.description || "";
  elements.formTitle.textContent = "Edit website";
  elements.saveButton.textContent = "Save changes";
  clearFormErrors();
  elements.formDialog.showModal();
  elements.name.focus();
}

function setFormSaving(saving) {
  isSaving = saving;
  elements.saveButton.disabled = saving;
  elements.saveButton.textContent = saving
    ? "Saving..."
    : editingWebsite ? "Save changes" : "Create website";
}

async function saveWebsite(event) {
  event.preventDefault();
  if (isSaving || !elements.form.reportValidity()) {
    return;
  }

  clearFormErrors();
  const name = elements.name.value.trim();
  const description = elements.description.value.trim() || null;
  const isEditing = editingWebsite !== null;
  const body = isEditing
    ? { name, description }
    : {
      name,
      description,
      subdomain: elements.subdomain.value.trim() || null
    };

  setFormSaving(true);
  try {
    await requestJson(
      isEditing ? `/api/websites/${editingWebsite.id}` : "/api/websites",
      {
        method: isEditing ? "PUT" : "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
      }
    );
    elements.formDialog.close();
    await loadWebsites(true);
  } catch (error) {
    showFormError(error);
  } finally {
    setFormSaving(false);
  }
}

async function showWebsiteDetails(websiteId) {
  detailsWebsite = null;
  elements.detailsTitle.textContent = "Website details";
  elements.detailsLoading.hidden = false;
  elements.detailsError.hidden = true;
  elements.detailsContent.hidden = true;
  elements.detailsEditButton.hidden = true;
  elements.detailsDialog.showModal();

  try {
    const website = await requestJson(
      `/api/websites/${websiteId}`,
      { method: "GET", headers: { Accept: "application/json" } }
    );
    detailsWebsite = website;
    elements.detailsTitle.textContent = website.name;
    elements.detailsName.textContent = website.name;
    elements.detailsSubdomain.textContent = website.subdomain;
    elements.detailsStatus.textContent = website.status;
    elements.detailsDescription.textContent = website.description || "No description provided.";
    elements.detailsCreated.textContent = formatDate(website.createdAt);
    elements.detailsContent.hidden = false;
    elements.detailsEditButton.hidden = false;
  } catch (error) {
    elements.detailsError.textContent = formatError(
      error,
      "Unable to load website details. Check your connection and try again."
    );
    elements.detailsError.hidden = false;
  } finally {
    elements.detailsLoading.hidden = true;
  }
}

async function deleteWebsite(website) {
  const confirmed = window.confirm(
    `Delete "${website.name}" and its deployment records? This cannot be undone.`
  );
  if (!confirmed) {
    return;
  }

  listError = "";
  renderWebsites();
  try {
    await requestJson(`/api/websites/${website.id}`, { method: "DELETE" });
    await loadWebsites(true);
  } catch (error) {
    listError = formatError(error, "Unable to delete this website. Check your connection and try again.");
    renderWebsites();
  }
}

elements.createButtons.forEach((button) => button.addEventListener("click", openCreateDialog));
elements.retryButton.addEventListener("click", () => void loadWebsites(websites.length === 0));
elements.loadMore.addEventListener("click", () => void loadWebsites(false));
elements.form.addEventListener("submit", saveWebsite);
elements.form.querySelectorAll("[data-close-website-form]").forEach((button) => {
  button.addEventListener("click", () => elements.formDialog.close());
});
elements.form.addEventListener("input", (event) => {
  const field = event.target;
  if (!(field instanceof HTMLElement) || !field.matches("input, textarea")) {
    return;
  }
  field.removeAttribute("aria-invalid");
  const error = elements.form.querySelector(
    `[data-website-field-error="${field.getAttribute("name")}"]`
  );
  if (error) {
    error.textContent = "";
    error.hidden = true;
  }
});

elements.list.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  const button = target.closest("[data-website-action]");
  const card = button?.closest("[data-website-id]");
  if (!button || !card) {
    return;
  }

  const website = websites.find((item) => item.id === card.dataset.websiteId);
  if (!website) {
    return;
  }

  if (button.dataset.websiteAction === "details") {
    void showWebsiteDetails(website.id);
  } else if (button.dataset.websiteAction === "edit") {
    openEditDialog(website);
  } else if (button.dataset.websiteAction === "delete") {
    void deleteWebsite(website);
  }
});

elements.detailsEditButton.addEventListener("click", () => {
  if (!detailsWebsite) {
    return;
  }
  elements.detailsDialog.close();
  openEditDialog(detailsWebsite);
});
elements.detailsDialog.querySelectorAll("[data-close-website-details]").forEach((button) => {
  button.addEventListener("click", () => elements.detailsDialog.close());
});

export function showWebsites() {
  return loadWebsites(true);
}

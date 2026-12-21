"use strict";

import { ApiError, apiRequest } from "./auth.js";

const pageSize = 100;
const elements = {
  indexView: document.getElementById("websites-index-view"),
  workspaceView: document.getElementById("website-workspace-view"),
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
  detailsEditButton: document.getElementById("website-details-edit-button"),
  // Workspace elements
  wsBackButton: document.getElementById("workspace-back-button"),
  wsSiteName: document.getElementById("workspace-site-name"),
  wsSiteStatus: document.getElementById("workspace-site-status"),
  wsSiteRuntime: document.getElementById("workspace-site-runtime"),
  wsSiteExpiry: document.getElementById("workspace-site-expiry"),
  wsSiteSubdomain: document.getElementById("workspace-site-subdomain"),
  wsDurationSelect: document.getElementById("workspace-duration-select"),
  wsCopyLink: document.getElementById("workspace-copy-link"),
  wsOpenLive: document.getElementById("workspace-open-live"),
  wsStopButton: document.getElementById("workspace-stop-button"),
  wsDeployButton: document.getElementById("workspace-deploy-button"),
  wsBanner: document.getElementById("workspace-banner"),
  wsLoading: document.getElementById("workspace-loading"),
  wsGrid: document.getElementById("workspace-grid"),
  wsFilesPanel: document.getElementById("workspace-files-panel"),
  wsUploadTrigger: document.getElementById("workspace-upload-trigger"),
  wsUploadFolderTrigger: document.getElementById("workspace-upload-folder-trigger"),
  wsFileUpload: document.getElementById("workspace-file-upload"),
  wsFolderUpload: document.getElementById("workspace-folder-upload"),
  wsNewFileForm: document.getElementById("workspace-new-file-form"),
  wsNewFilePath: document.getElementById("workspace-new-file-path"),
  wsStarterBox: document.getElementById("workspace-starter-box"),
  wsStarterButton: document.getElementById("workspace-starter-button"),
  wsStarterCSharpButton: document.getElementById("workspace-starter-csharp-button"),
  wsFileList: document.getElementById("workspace-file-list"),
  wsEditorFilename: document.getElementById("workspace-editor-filename"),
  wsEditorActions: document.getElementById("workspace-editor-actions"),
  wsUnsavedBadge: document.getElementById("workspace-unsaved-badge"),
  wsDeleteFileButton: document.getElementById("workspace-delete-file-button"),
  wsSaveFileButton: document.getElementById("workspace-save-file-button"),
  wsEditorEmpty: document.getElementById("workspace-editor-empty"),
  wsEditorTextarea: document.getElementById("workspace-editor-textarea"),
  wsDeploymentsCard: document.getElementById("workspace-deployments-card"),
  wsDeploymentsEmpty: document.getElementById("workspace-deployments-empty"),
  wsDeploymentsList: document.getElementById("workspace-deployments-list")
};

let websites = [];
let currentPage = 1;
let hasMore = false;
let isLoading = false;
let isSaving = false;
let listError = "";
let editingWebsite = null;
let detailsWebsite = null;

// Workspace state
let activeWebsite = null;
let workspaceFiles = [];
let workspaceDeployments = [];
let selectedFileId = null;
let isEditorDirty = false;
let isWorkspaceBusy = false;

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

function formatDateTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleString();
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 1024) {
    return `${bytes || 0} B`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function createActionButton(label, action, className = "website-action-button") {
  const button = document.createElement("button");
  button.className = className;
  button.type = "button";
  button.dataset.websiteAction = action;
  button.textContent = label;
  return button;
}

function isWebsiteExpired(website) {
  return Boolean(
    website?.status === "Live"
    && website.expiresAt
    && new Date(website.expiresAt).getTime() <= Date.now()
  );
}

function formatTimeRemaining(expiresAt) {
  if (!expiresAt) {
    return "No limit";
  }
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return "Expired";
  }
  const totalMinutes = Math.max(1, Math.floor(diffMs / 60000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) {
    return `${days}d ${hours}h left`;
  }
  if (hours > 0) {
    return `${hours}h ${mins}m left`;
  }
  return `${mins}m left`;
}

function buildPublicSiteUrl(subdomain) {
  return `${window.location.origin}/sites/${encodeURIComponent(subdomain)}/`;
}

async function copySiteUrl(subdomain, buttonElement = null) {
  const url = buildPublicSiteUrl(subdomain);
  let copied = false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
    } catch {
      copied = false;
    }
  }
  if (!copied) {
    const temp = document.createElement("textarea");
    temp.value = url;
    temp.setAttribute("readonly", "");
    temp.style.position = "fixed";
    temp.style.opacity = "0";
    document.body.append(temp);
    temp.select();
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    temp.remove();
  }

  if (buttonElement && copied) {
    const original = buttonElement.textContent;
    buttonElement.textContent = "Copied!";
    window.setTimeout(() => {
      buttonElement.textContent = original;
    }, 1800);
  }
  return { copied, url };
}

function renderWebsites() {
  const fragment = document.createDocumentFragment();
  for (const website of websites) {
    const card = document.createElement("article");
    card.className = "website-card";
    card.dataset.websiteId = website.id;

    const expired = isWebsiteExpired(website);
    const isLive = website.status === "Live" && !expired;

    const heading = document.createElement("div");
    heading.className = "website-card-heading";
    const title = document.createElement("h2");
    title.textContent = website.name;
    const status = document.createElement("span");
    status.className = `website-status${expired ? " is-expired" : isLive ? " is-live" : ""}`;
    status.textContent = expired ? "Expired" : website.status;
    heading.append(title, status);

    const subdomain = document.createElement("p");
    subdomain.className = "website-card-subdomain";
    subdomain.textContent = website.status === "Live" ? `/sites/${website.subdomain}/` : website.subdomain;

    const description = document.createElement("p");
    description.className = "website-card-description";
    description.textContent = website.description || "No description provided.";

    const created = document.createElement("p");
    created.className = "website-card-created";
    const metaParts = [];
    if (website.detectedRuntime) {
      metaParts.push(website.detectedRuntime);
    }
    if (website.status === "Live") {
      metaParts.push(formatTimeRemaining(website.expiresAt));
    }
    metaParts.push(`Created ${formatDate(website.createdAt)}`);
    created.textContent = metaParts.join(" • ");

    const actions = document.createElement("div");
    actions.className = "website-card-actions";
    actions.append(
      createActionButton("Files & Deploy", "workspace", "website-action-button is-primary"),
      createActionButton("Details", "details"),
      createActionButton("Edit", "edit")
    );

    if (isLive) {
      const copyBtn = createActionButton("Copy link", "copy");
      const liveLink = document.createElement("a");
      liveLink.className = "website-action-button website-live-link";
      liveLink.href = `/sites/${encodeURIComponent(website.subdomain)}/`;
      liveLink.target = "_blank";
      liveLink.rel = "noopener noreferrer";
      liveLink.textContent = "Open";
      actions.append(copyBtn, liveLink);
    }

    actions.append(createActionButton("Delete", "delete", "website-action-button is-danger"));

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
    `Delete "${website.name}" and its files and deployments? This cannot be undone.`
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

// --- Workspace (File Manager & Deployment) ---

function showWorkspaceBanner(message, type = "info") {
  elements.wsBanner.textContent = message;
  elements.wsBanner.className = `workspace-banner is-${type}`;
  elements.wsBanner.hidden = false;
}

function hideWorkspaceBanner() {
  elements.wsBanner.hidden = true;
  elements.wsBanner.textContent = "";
}

function updateWorkspaceHeader() {
  if (!activeWebsite) {
    return;
  }
  const expired = isWebsiteExpired(activeWebsite);
  const isLive = activeWebsite.status === "Live" && !expired;

  elements.wsSiteName.textContent = activeWebsite.name;
  elements.wsSiteStatus.textContent = expired ? "Expired" : activeWebsite.status;
  elements.wsSiteStatus.className = `website-status${expired ? " is-expired" : isLive ? " is-live" : ""}`;

  if (activeWebsite.detectedRuntime) {
    elements.wsSiteRuntime.textContent = activeWebsite.detectedRuntime;
    elements.wsSiteRuntime.hidden = false;
  } else {
    elements.wsSiteRuntime.hidden = true;
  }

  if (activeWebsite.status === "Live") {
    const remainingText = formatTimeRemaining(activeWebsite.expiresAt);
    elements.wsSiteExpiry.textContent = remainingText === "No limit"
      ? "Active: No limit"
      : remainingText === "Expired"
        ? "Hosting period ended"
        : `Active: ${remainingText}`;
    elements.wsSiteExpiry.className = `workspace-expiry-badge${expired ? " is-expired" : ""}`;
    elements.wsSiteExpiry.hidden = false;
  } else {
    elements.wsSiteExpiry.hidden = true;
  }

  elements.wsSiteSubdomain.textContent = isLive
    ? `Live link for teachers: /sites/${activeWebsite.subdomain}/`
    : expired
      ? `Expired at /sites/${activeWebsite.subdomain}/ — choose a new duration or click Deploy website`
      : `Subdomain: ${activeWebsite.subdomain} (not deployed yet)`;

  if (activeWebsite.status === "Live") {
    elements.wsOpenLive.textContent = "Open Preview";
    elements.wsOpenLive.href = `/sites/${encodeURIComponent(activeWebsite.subdomain)}/`;
    elements.wsOpenLive.hidden = false;
    elements.wsCopyLink.hidden = false;
    elements.wsStopButton.hidden = false;
    elements.wsDeployButton.textContent = "Update deploy";
  } else {
    elements.wsOpenLive.hidden = true;
    elements.wsCopyLink.hidden = true;
    elements.wsStopButton.hidden = true;
    elements.wsDeployButton.textContent = "Deploy website";
  }
}

function renderFileList() {
  elements.wsStarterBox.hidden = workspaceFiles.length > 0;
  const fragment = document.createDocumentFragment();

  for (const file of workspaceFiles) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = `workspace-file-item${file.id === selectedFileId ? " is-active" : ""}`;
    button.dataset.fileId = file.id;

    const nameSpan = document.createElement("span");
    nameSpan.className = "workspace-file-path";
    nameSpan.textContent = file.path;

    const sizeSpan = document.createElement("span");
    sizeSpan.className = "workspace-file-size";
    sizeSpan.textContent = formatBytes(file.sizeBytes);

    button.append(nameSpan, sizeSpan);
    item.append(button);
    fragment.append(item);
  }

  elements.wsFileList.replaceChildren(fragment);
}

function renderEditor() {
  const file = workspaceFiles.find((f) => f.id === selectedFileId) ?? null;
  if (!file) {
    elements.wsEditorFilename.textContent = "Select a file";
    elements.wsEditorActions.hidden = true;
    elements.wsEditorTextarea.hidden = true;
    elements.wsEditorEmpty.hidden = false;
    elements.wsEditorTextarea.value = "";
    isEditorDirty = false;
    elements.wsUnsavedBadge.hidden = true;
    return;
  }

  elements.wsEditorFilename.textContent = file.path;
  elements.wsEditorActions.hidden = false;
  elements.wsEditorEmpty.hidden = true;
  elements.wsEditorTextarea.hidden = false;
  elements.wsEditorTextarea.value = file.content;
  isEditorDirty = false;
  elements.wsUnsavedBadge.hidden = true;
}

function renderDeployments() {
  if (workspaceDeployments.length === 0) {
    elements.wsDeploymentsEmpty.hidden = false;
    elements.wsDeploymentsList.hidden = true;
    elements.wsDeploymentsList.replaceChildren();
    return;
  }

  elements.wsDeploymentsEmpty.hidden = true;
  elements.wsDeploymentsList.hidden = false;
  const fragment = document.createDocumentFragment();

  for (const dep of workspaceDeployments) {
    const li = document.createElement("li");
    li.className = "workspace-deployment-item";

    const left = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = `v${dep.version} — ${dep.status}`;
    const meta = document.createElement("p");
    meta.textContent = `${dep.fileCount} file(s) • ${formatBytes(dep.totalBytes)} • ${formatDateTime(dep.createdAt)}`;
    left.append(title, meta);

    li.append(left);

    if (typeof dep.url === "string" && dep.url.startsWith("/sites/")) {
      const link = document.createElement("a");
      link.className = "secondary-button workspace-small-btn";
      link.href = dep.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Visit";
      li.append(link);
    }

    fragment.append(li);
  }

  elements.wsDeploymentsList.replaceChildren(fragment);
}

function selectFile(fileId) {
  if (isEditorDirty) {
    const proceed = window.confirm("You have unsaved changes in the current file. Discard them?");
    if (!proceed) {
      return;
    }
  }
  selectedFileId = fileId;
  renderFileList();
  renderEditor();
}

async function openWorkspace(website) {
  activeWebsite = website;
  selectedFileId = null;
  isEditorDirty = false;
  workspaceFiles = [];
  workspaceDeployments = [];

  elements.indexView.hidden = true;
  elements.workspaceView.hidden = false;
  hideWorkspaceBanner();
  updateWorkspaceHeader();
  elements.wsLoading.hidden = false;
  elements.wsGrid.hidden = true;
  elements.wsDeploymentsCard.hidden = true;

  try {
    const data = await requestJson(`/api/websites/${website.id}/files`, {
      method: "GET",
      headers: { Accept: "application/json" }
    });
    activeWebsite = data.website;
    workspaceFiles = Array.isArray(data.files) ? data.files : [];
    workspaceDeployments = Array.isArray(data.deployments) ? data.deployments : [];

    const indexFile =
      workspaceFiles.find((f) => f.path === "index.html")
      ?? workspaceFiles.find((f) => /form1\.cs$/i.test(f.path))
      ?? workspaceFiles.find((f) => /program\.cs$/i.test(f.path))
      ?? workspaceFiles.find((f) => f.path.toLowerCase().endsWith(".sql"))
      ?? workspaceFiles[0];
    selectedFileId = indexFile ? indexFile.id : null;

    updateWorkspaceHeader();
    renderFileList();
    renderEditor();
    renderDeployments();

    elements.wsGrid.hidden = false;
    elements.wsDeploymentsCard.hidden = false;
  } catch (error) {
    showWorkspaceBanner(formatError(error, "Unable to load website files."), "error");
  } finally {
    elements.wsLoading.hidden = true;
  }
}

function closeWorkspace() {
  if (isEditorDirty) {
    const proceed = window.confirm("You have unsaved changes in the editor. Leave anyway?");
    if (!proceed) {
      return;
    }
  }
  activeWebsite = null;
  selectedFileId = null;
  isEditorDirty = false;
  elements.workspaceView.hidden = true;
  elements.indexView.hidden = false;
  void loadWebsites(true);
}

async function saveCurrentFile() {
  if (!activeWebsite || !selectedFileId || isWorkspaceBusy) {
    return;
  }
  const file = workspaceFiles.find((f) => f.id === selectedFileId);
  if (!file) {
    return;
  }

  isWorkspaceBusy = true;
  elements.wsSaveFileButton.disabled = true;
  elements.wsSaveFileButton.textContent = "Saving...";
  hideWorkspaceBanner();

  try {
    const saved = await requestJson(`/api/websites/${activeWebsite.id}/files`, {
      method: "PUT",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        path: file.path,
        content: elements.wsEditorTextarea.value
      })
    });

    workspaceFiles = workspaceFiles.map((item) => (item.id === saved.id ? saved : item));
    isEditorDirty = false;
    elements.wsUnsavedBadge.hidden = true;
    renderFileList();
    showWorkspaceBanner(`Saved "${saved.path}". Click "Deploy website" to publish changes live.`, "success");
  } catch (error) {
    showWorkspaceBanner(formatError(error, "Unable to save file."), "error");
  } finally {
    isWorkspaceBusy = false;
    elements.wsSaveFileButton.disabled = false;
    elements.wsSaveFileButton.textContent = "Save file";
  }
}

async function createNewFile(event) {
  event.preventDefault();
  if (!activeWebsite || isWorkspaceBusy) {
    return;
  }
  const newPath = elements.wsNewFilePath.value.trim();
  if (!newPath) {
    return;
  }

  isWorkspaceBusy = true;
  hideWorkspaceBanner();

  try {
    const defaultContent = newPath.endsWith(".html")
      ? `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8">\n    <title>${activeWebsite.name}</title>\n  </head>\n  <body>\n    <h1>Hello from MiniHost!</h1>\n  </body>\n</html>\n`
      : newPath.endsWith(".cs")
        ? `var builder = WebApplication.CreateBuilder(args);\nvar app = builder.Build();\n\nConsole.WriteLine("Running ${activeWebsite.name}...");\n\napp.MapGet("/", () => "Hello from C# on MiniHost!");\n\napp.Run();\n`
        : "";

    const created = await requestJson(`/api/websites/${activeWebsite.id}/files`, {
      method: "PUT",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ path: newPath, content: defaultContent })
    });

    const exists = workspaceFiles.some((f) => f.id === created.id);
    workspaceFiles = exists
      ? workspaceFiles.map((f) => (f.id === created.id ? created : f))
      : [...workspaceFiles, created].sort((a, b) => a.path.localeCompare(b.path));

    elements.wsNewFilePath.value = "";
    selectedFileId = created.id;
    renderFileList();
    renderEditor();
    showWorkspaceBanner(`Created "${created.path}".`, "success");
  } catch (error) {
    showWorkspaceBanner(formatError(error, "Unable to create file."), "error");
  } finally {
    isWorkspaceBusy = false;
  }
}

const ALLOWED_UPLOAD_EXTS = new Set([
  ".html", ".htm", ".css", ".js", ".mjs", ".ts", ".tsx", ".jsx",
  ".json", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico",
  ".woff", ".woff2", ".ttf", ".otf", ".eot", ".mp4", ".webm",
  ".txt", ".xml", ".md", ".sql",
  ".cs", ".csproj", ".cshtml", ".razor", ".sln", ".config", ".resx", ".xaml", ".settings",
  ".py", ".java", ".c", ".cpp", ".h", ".hpp", ".php", ".yaml", ".yml"
]);

const IGNORED_PATH_SEGMENTS = new Set([".git", ".vs", "packages", "node_modules", "bin", "obj", ".idea", "__pycache__"]);

const BINARY_UPLOAD_EXTS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico",
  ".woff", ".woff2", ".ttf", ".otf", ".eot", ".mp4", ".webm"
]);

async function readUploadContent(file, filePath) {
  const extension = filePath.slice(filePath.lastIndexOf(".")).toLowerCase();
  if (!BINARY_UPLOAD_EXTS.has(extension)) {
    return file.text();
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return "__MINIHOST_BASE64_V1__:" + btoa(binary);
}

function isSupportedUploadPath(relPath) {
  const segments = relPath.split("/").filter(Boolean);
  if (segments.length === 0 || segments.some((seg) => IGNORED_PATH_SEGMENTS.has(seg))) {
    return false;
  }
  const last = segments[segments.length - 1];
  const dotIdx = last.lastIndexOf(".");
  if (dotIdx <= 0) {
    return false;
  }
  return ALLOWED_UPLOAD_EXTS.has(last.slice(dotIdx).toLowerCase());
}

async function uploadFileEntries(entries) {
  if (!activeWebsite || isWorkspaceBusy || entries.length === 0) {
    return;
  }

  // Strip shared single root folder when uploading a folder
  let cleaned = entries.map((entry) => ({
    path: entry.path.replace(/^\/+/, "").replace(/\\/g, "/"),
    file: entry.file
  }));
  const firstSegments = new Set(cleaned.map((e) => e.path.split("/")[0]));
  if (cleaned.every((e) => e.path.includes("/")) && firstSegments.size === 1) {
    cleaned = cleaned.map((e) => ({
      path: e.path.slice(e.path.indexOf("/") + 1),
      file: e.file
    }));
  }

  const supported = cleaned.filter((e) => isSupportedUploadPath(e.path));
  const skippedCount = cleaned.length - supported.length;
  if (supported.length === 0) {
    showWorkspaceBanner(
      "No supported code files found (.html, .css, .js, .json, .cs, .csproj, .cshtml, .razor, etc.).",
      "error"
    );
    return;
  }

  isWorkspaceBusy = true;
  hideWorkspaceBanner();

  try {
    let uploadedCount = 0;
    for (const item of supported) {
      const content = await readUploadContent(item.file, item.path);
      const saved = await requestJson(`/api/websites/${activeWebsite.id}/files`, {
        method: "PUT",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ path: item.path, content })
      });
      const exists = workspaceFiles.some((f) => f.id === saved.id);
      workspaceFiles = exists
        ? workspaceFiles.map((f) => (f.id === saved.id ? saved : f))
        : [...workspaceFiles, saved];
      selectedFileId = saved.id;
      uploadedCount += 1;
    }

    workspaceFiles.sort((a, b) => a.path.localeCompare(b.path));
    const entryFile =
      workspaceFiles.find((f) => f.path === "index.html")
      ?? workspaceFiles.find((f) => /form1\.cs$/i.test(f.path))
      ?? workspaceFiles.find((f) => /program\.cs$/i.test(f.path))
      ?? workspaceFiles.find((f) => f.path.toLowerCase().endsWith(".sql"));
    if (entryFile) {
      selectedFileId = entryFile.id;
    }

    renderFileList();
    renderEditor();
    const skippedNote = skippedCount > 0 ? ` (${skippedCount} unsupported/build file(s) skipped)` : "";
    showWorkspaceBanner(`Uploaded ${uploadedCount} file(s)${skippedNote}. Click Deploy website to publish!`, "success");
  } catch (error) {
    showWorkspaceBanner(formatError(error, "Unable to upload file(s)."), "error");
  } finally {
    isWorkspaceBusy = false;
  }
}

async function handleFileUpload(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.files) {
    return;
  }
  const filesToUpload = Array.from(input.files);
  input.value = "";
  const entries = filesToUpload.map((file) => ({
    path: file.webkitRelativePath || file.name,
    file
  }));
  await uploadFileEntries(entries);
}

async function collectDroppedEntry(entry, prefix = "") {
  if (entry.isFile) {
    return new Promise((resolve) => {
      entry.file(
        (file) => resolve([{ path: prefix ? `${prefix}/${file.name}` : file.name, file }]),
        () => resolve([])
      );
    });
  }
  if (entry.isDirectory) {
    if (IGNORED_PATH_SEGMENTS.has(entry.name)) {
      return [];
    }
    const reader = entry.createReader();
    const allChildren = [];
    const readBatch = () =>
      new Promise((resolve) => {
        reader.readEntries(
          (batch) => resolve(batch),
          () => resolve([])
        );
      });
    let batch = await readBatch();
    while (batch.length > 0) {
      allChildren.push(...batch);
      batch = await readBatch();
    }
    const nestedPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    const results = [];
    for (const child of allChildren) {
      results.push(...(await collectDroppedEntry(child, nestedPrefix)));
    }
    return results;
  }
  return [];
}

async function handleDropUpload(event) {
  event.preventDefault();
  elements.wsFilesPanel.classList.remove("is-drag-over");
  if (!activeWebsite || isWorkspaceBusy || !event.dataTransfer) {
    return;
  }

  const items = Array.from(event.dataTransfer.items || []);
  const entries = [];
  if (items.length > 0 && typeof items[0].webkitGetAsEntry === "function") {
    for (const item of items) {
      const fsEntry = item.webkitGetAsEntry();
      if (fsEntry) {
        entries.push(...(await collectDroppedEntry(fsEntry)));
      }
    }
  } else {
    for (const file of Array.from(event.dataTransfer.files || [])) {
      entries.push({ path: file.name, file });
    }
  }

  await uploadFileEntries(entries);
}

async function createStarterTemplate(template = "static") {
  if (!activeWebsite || isWorkspaceBusy) {
    return;
  }
  isWorkspaceBusy = true;
  elements.wsStarterButton.disabled = true;
  elements.wsStarterCSharpButton.disabled = true;
  hideWorkspaceBanner();

  try {
    const data = await requestJson(`/api/websites/${activeWebsite.id}/files/starter`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ template })
    });
    workspaceFiles = Array.isArray(data.files) ? data.files : [];
    const indexFile =
      workspaceFiles.find((f) => f.path === "index.html")
      ?? workspaceFiles.find((f) => f.path === "Program.cs")
      ?? workspaceFiles[0];
    selectedFileId = indexFile ? indexFile.id : null;
    renderFileList();
    renderEditor();
    showWorkspaceBanner(
      template === "csharp"
        ? "C# (ASP.NET Core) starter files created. Click Deploy website to publish!"
        : "Starter HTML + CSS template created. Click Deploy website to publish!",
      "success"
    );
  } catch (error) {
    showWorkspaceBanner(formatError(error, "Unable to create starter template."), "error");
  } finally {
    isWorkspaceBusy = false;
    elements.wsStarterButton.disabled = false;
    elements.wsStarterCSharpButton.disabled = false;
  }
}

async function deleteSelectedFile() {
  if (!activeWebsite || !selectedFileId || isWorkspaceBusy) {
    return;
  }
  const file = workspaceFiles.find((f) => f.id === selectedFileId);
  if (!file) {
    return;
  }
  if (!window.confirm(`Delete "${file.path}"?`)) {
    return;
  }

  isWorkspaceBusy = true;
  hideWorkspaceBanner();

  try {
    await requestJson(`/api/websites/${activeWebsite.id}/files/${file.id}`, {
      method: "DELETE"
    });
    workspaceFiles = workspaceFiles.filter((f) => f.id !== file.id);
    selectedFileId = workspaceFiles[0]?.id ?? null;
    isEditorDirty = false;
    renderFileList();
    renderEditor();
    showWorkspaceBanner(`Deleted "${file.path}".`, "info");
  } catch (error) {
    showWorkspaceBanner(formatError(error, "Unable to delete file."), "error");
  } finally {
    isWorkspaceBusy = false;
  }
}

async function deployActiveWebsite() {
  if (!activeWebsite || isWorkspaceBusy) {
    return;
  }
  if (isEditorDirty) {
    await saveCurrentFile();
    if (isEditorDirty) {
      return;
    }
  }

  const duration = elements.wsDurationSelect?.value || "7d";
  isWorkspaceBusy = true;
  elements.wsDeployButton.disabled = true;
  elements.wsDeployButton.textContent = "Deploying...";
  hideWorkspaceBanner();

  try {
    const data = await requestJson(`/api/websites/${activeWebsite.id}/deploy`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ duration })
    });
    activeWebsite = data.website;
    if (data.deployment) {
      workspaceDeployments = [data.deployment, ...workspaceDeployments];
    }
    updateWorkspaceHeader();
    renderDeployments();
    const liveUrl = buildPublicSiteUrl(activeWebsite.subdomain);
    showWorkspaceBanner(
      `Deployed v${data.deployment.version}! Share with teachers: ${liveUrl} (${formatTimeRemaining(activeWebsite.expiresAt)})`,
      "success"
    );
  } catch (error) {
    showWorkspaceBanner(formatError(error, "Deployment failed."), "error");
  } finally {
    isWorkspaceBusy = false;
    elements.wsDeployButton.disabled = false;
    updateWorkspaceHeader();
  }
}

async function updateLiveDuration() {
  if (!activeWebsite || activeWebsite.status !== "Live" || isWorkspaceBusy) {
    return;
  }
  const duration = elements.wsDurationSelect.value;
  isWorkspaceBusy = true;
  hideWorkspaceBanner();

  try {
    const data = await requestJson(`/api/websites/${activeWebsite.id}/duration`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ duration })
    });
    activeWebsite = data.website;
    updateWorkspaceHeader();
    showWorkspaceBanner(
      `Updated hosting duration (${formatTimeRemaining(activeWebsite.expiresAt)}).`,
      "success"
    );
  } catch (error) {
    showWorkspaceBanner(formatError(error, "Unable to update duration."), "error");
  } finally {
    isWorkspaceBusy = false;
  }
}

async function stopActiveWebsite() {
  if (!activeWebsite || activeWebsite.status !== "Live" || isWorkspaceBusy) {
    return;
  }
  isWorkspaceBusy = true;
  elements.wsStopButton.disabled = true;
  hideWorkspaceBanner();

  try {
    const data = await requestJson(`/api/websites/${activeWebsite.id}/unpublish`, {
      method: "POST",
      headers: { Accept: "application/json" }
    });
    activeWebsite = data.website;
    updateWorkspaceHeader();
    showWorkspaceBanner("Website stopped. You can deploy it again anytime.", "info");
  } catch (error) {
    showWorkspaceBanner(formatError(error, "Unable to stop website."), "error");
  } finally {
    isWorkspaceBusy = false;
    elements.wsStopButton.disabled = false;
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

  const action = button.dataset.websiteAction;
  if (action === "workspace") {
    void openWorkspace(website);
  } else if (action === "copy") {
    void copySiteUrl(website.subdomain, button);
  } else if (action === "details") {
    void showWebsiteDetails(website.id);
  } else if (action === "edit") {
    openEditDialog(website);
  } else if (action === "delete") {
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

// Workspace event bindings
elements.wsBackButton.addEventListener("click", closeWorkspace);
elements.wsDeployButton.addEventListener("click", () => void deployActiveWebsite());
elements.wsStopButton.addEventListener("click", () => void stopActiveWebsite());
elements.wsDurationSelect.addEventListener("change", () => void updateLiveDuration());
elements.wsCopyLink.addEventListener("click", async () => {
  if (!activeWebsite) {
    return;
  }
  const { copied, url } = await copySiteUrl(activeWebsite.subdomain, elements.wsCopyLink);
  if (copied) {
    showWorkspaceBanner(`Copied teacher link: ${url}`, "success");
  }
});
elements.wsUploadTrigger.addEventListener("click", () => elements.wsFileUpload.click());
elements.wsUploadFolderTrigger.addEventListener("click", () => elements.wsFolderUpload.click());
elements.wsFileUpload.addEventListener("change", (event) => void handleFileUpload(event));
elements.wsFolderUpload.addEventListener("change", (event) => void handleFileUpload(event));
elements.wsFilesPanel.addEventListener("dragover", (event) => {
  event.preventDefault();
  elements.wsFilesPanel.classList.add("is-drag-over");
});
elements.wsFilesPanel.addEventListener("dragleave", (event) => {
  if (!elements.wsFilesPanel.contains(event.relatedTarget)) {
    elements.wsFilesPanel.classList.remove("is-drag-over");
  }
});
elements.wsFilesPanel.addEventListener("drop", (event) => void handleDropUpload(event));
elements.wsNewFileForm.addEventListener("submit", (event) => void createNewFile(event));
elements.wsStarterButton.addEventListener("click", () => void createStarterTemplate("static"));
elements.wsStarterCSharpButton.addEventListener("click", () => void createStarterTemplate("csharp"));
elements.wsSaveFileButton.addEventListener("click", () => void saveCurrentFile());
elements.wsDeleteFileButton.addEventListener("click", () => void deleteSelectedFile());
elements.wsEditorTextarea.addEventListener("input", () => {
  isEditorDirty = true;
  elements.wsUnsavedBadge.hidden = false;
});
elements.wsFileList.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  const button = target.closest("[data-file-id]");
  if (!button || !(button instanceof HTMLElement)) {
    return;
  }
  selectFile(button.dataset.fileId);
});

export function showWebsites() {
  activeWebsite = null;
  elements.workspaceView.hidden = true;
  elements.indexView.hidden = false;
  return loadWebsites(true);
}

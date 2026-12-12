"use strict";

import {
  ApiError,
  apiRequest,
  getAuthenticatedUser,
  logout,
  redirectToLogin,
  restoreSession
} from "./auth.js";
import { showWebsites } from "./websites.js";

const placeholderContent = {
  "hosting-services": {
    title: "Hosting Services",
    description: "Hosting service management is not implemented yet.",
    message: "Server and hosting service controls require additional backend endpoints."
  },
  domains: {
    title: "Domains",
    description: "Domain management is not implemented yet.",
    message: "Domain registration and DNS controls require additional backend functionality."
  },
  databases: {
    title: "Databases",
    description: "Database management is not implemented yet.",
    message: "Database provisioning and monitoring require additional backend functionality."
  },
  "ssl-certificates": {
    title: "SSL Certificates",
    description: "SSL certificate management is not implemented yet.",
    message: "Certificate issuance and renewal controls require additional backend functionality."
  },
  settings: {
    title: "Settings",
    description: "Workspace settings are not implemented yet.",
    message: "Account and workspace settings require authenticated backend functionality."
  }
};

const elements = {
  sidebar: document.getElementById("sidebar"),
  sidebarOverlay: document.getElementById("sidebar-overlay"),
  authLoading: document.getElementById("auth-loading"),
  menuToggle: document.getElementById("menu-toggle"),
  sidebarClose: document.getElementById("sidebar-close"),
  logoutButton: document.getElementById("logout-button"),
  accountAvatar: document.getElementById("account-avatar"),
  accountName: document.getElementById("account-name"),
  accountEmail: document.getElementById("account-email"),
  dashboardSection: document.getElementById("dashboard-section"),
  websitesSection: document.getElementById("websites-section"),
  placeholderSection: document.getElementById("placeholder-section"),
  breadcrumbCurrent: document.getElementById("breadcrumb-current"),
  placeholderTitle: document.getElementById("placeholder-title"),
  placeholderDescription: document.getElementById("placeholder-description"),
  placeholderMessage: document.getElementById("placeholder-message"),
  refreshStatus: document.getElementById("refresh-status"),
  serverStatusPill: document.getElementById("server-status-pill"),
  serverStatusIcon: document.getElementById("server-status-icon"),
  serverStatusTitle: document.getElementById("server-status-title"),
  serverStatusDetail: document.getElementById("server-status-detail"),
  apiStatusPill: document.getElementById("api-status-pill"),
  apiStatusIcon: document.getElementById("api-status-icon"),
  apiStatusTitle: document.getElementById("api-status-title"),
  apiStatusDetail: document.getElementById("api-status-detail")
};

let healthCheckInProgress = false;

function setStatusState(type, state, title, detail) {
  const prefix = type === "server" ? "server" : "api";
  const pill = elements[`${prefix}StatusPill`];
  const icon = elements[`${prefix}StatusIcon`];
  const statusTitle = elements[`${prefix}StatusTitle`];
  const statusDetail = elements[`${prefix}StatusDetail`];

  pill.className = `status-pill ${state === "online" ? "is-online" : state === "error" ? "is-error" : "is-loading"}`;
  icon.className = `status-icon ${state === "online" ? "status-icon-online" : state === "error" ? "status-icon-error" : "status-icon-loading"}`;

  pill.querySelector("span:last-child").textContent =
    state === "online" ? "Operational" : state === "error" ? "Unavailable" : "Checking";
  statusTitle.textContent = title;
  statusDetail.textContent = detail;
}

async function checkApiHealth() {
  if (healthCheckInProgress) {
    return;
  }

  healthCheckInProgress = true;
  elements.refreshStatus.disabled = true;

  setStatusState("server", "loading", "Checking server", "Waiting for the API health response...");
  setStatusState("api", "loading", "Connecting", "Checking GET /api/health");

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 5000);

  try {
    const response = await apiRequest("/api/health", {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
      authenticated: false
    });

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      throw new Error(`Health check returned HTTP ${response.status}`);
    }

    if (!payload || typeof payload.status !== "string") {
      throw new Error("Health check returned an invalid response");
    }

    const status = payload.status.toLowerCase();
    if (status !== "healthy") {
      setStatusState("server", "error", "Server degraded", `API reported status "${payload.status}".`);
      setStatusState("api", "error", "API responding", `Unexpected health status: ${payload.status}`);
      return;
    }

    setStatusState("server", "online", "Server operational", "API health endpoint is responding normally.");
    setStatusState("api", "online", "API connected", "GET /api/health returned healthy.");
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "AbortError";
    const detail = error instanceof ApiError && error.status === 403
      ? "The configured frontend origin is not allowed to access the API."
      : timedOut
        ? "The health check timed out after 5 seconds."
        : "The API could not be reached. Check that the backend is running.";

    setStatusState("server", "error", "Server unavailable", detail);
    setStatusState("api", "error", "Connection failed", detail);
  } finally {
    window.clearTimeout(timeoutId);
    healthCheckInProgress = false;
    elements.refreshStatus.disabled = false;
  }
}

function closeSidebar() {
  elements.sidebar.classList.remove("is-open");
  elements.sidebarOverlay.hidden = true;
  elements.menuToggle.setAttribute("aria-expanded", "false");
  document.body.style.overflow = "";
}

function openSidebar() {
  elements.sidebar.classList.add("is-open");
  elements.sidebarOverlay.hidden = false;
  elements.menuToggle.setAttribute("aria-expanded", "true");
  document.body.style.overflow = "hidden";
}

function activateSection(sectionName) {
  const navItems = document.querySelectorAll(".nav-item[data-section]");
  navItems.forEach((item) => {
    const isActive = item.dataset.section === sectionName;
    item.classList.toggle("is-active", isActive);
    if (isActive) {
      item.setAttribute("aria-current", "page");
    } else {
      item.removeAttribute("aria-current");
    }
  });

  if (sectionName === "dashboard") {
    elements.dashboardSection.hidden = false;
    elements.dashboardSection.classList.add("is-active");
    elements.websitesSection.hidden = true;
    elements.placeholderSection.hidden = true;
    elements.breadcrumbCurrent.textContent = "Dashboard";
  } else if (sectionName === "websites") {
    elements.dashboardSection.hidden = true;
    elements.dashboardSection.classList.remove("is-active");
    elements.websitesSection.hidden = false;
    elements.placeholderSection.hidden = true;
    elements.breadcrumbCurrent.textContent = "Websites";
    closeSidebar();
    window.scrollTo({ top: 0, behavior: "smooth" });
    void showWebsites();
    return;
  } else {
    const content = placeholderContent[sectionName];
    if (!content) {
      return;
    }

    elements.dashboardSection.hidden = true;
    elements.dashboardSection.classList.remove("is-active");
    elements.websitesSection.hidden = true;
    elements.placeholderSection.hidden = false;
    elements.placeholderTitle.textContent = content.title;
    elements.placeholderDescription.textContent = content.description;
    elements.placeholderMessage.textContent = content.message;
    elements.breadcrumbCurrent.textContent = content.title;
  }

  closeSidebar();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("[data-section]").forEach((control) => {
  control.addEventListener("click", (event) => {
    event.preventDefault();
    activateSection(control.dataset.section);
  });
});

elements.menuToggle.addEventListener("click", openSidebar);
elements.sidebarClose.addEventListener("click", closeSidebar);
elements.sidebarOverlay.addEventListener("click", closeSidebar);
elements.refreshStatus.addEventListener("click", checkApiHealth);
elements.logoutButton.addEventListener("click", async () => {
  elements.logoutButton.disabled = true;
  try {
    await logout();
    redirectToLogin("signed-out");
  } catch {
    redirectToLogin("logout-failed");
  }
});

window.addEventListener("resize", () => {
  if (window.innerWidth > 760) {
    closeSidebar();
  }
});

function updateAccountDetails() {
  const user = getAuthenticatedUser();
  if (!user) {
    return;
  }

  const displayName = user.displayName || user.email || "MiniHost user";
  elements.accountName.textContent = displayName;
  elements.accountEmail.textContent = user.email;
  elements.accountAvatar.textContent = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0].toUpperCase())
    .join("");
}

async function initializeDashboard() {
  if (!await restoreSession()) {
    redirectToLogin("session");
    return;
  }

  updateAccountDetails();
  elements.authLoading.hidden = true;
  document.body.classList.remove("auth-pending");
  await checkApiHealth();
}

initializeDashboard();

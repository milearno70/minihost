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

const elements = {
  sidebar: document.getElementById("sidebar"),
  sidebarOverlay: document.getElementById("sidebar-overlay"),
  authLoading: document.getElementById("auth-loading"),
  menuToggle: document.getElementById("menu-toggle"),
  sidebarClose: document.getElementById("sidebar-close"),
  logoutButton: document.getElementById("logout-button"),
  adminNavLabel: document.getElementById("admin-nav-label"),
  adminNavLink: document.getElementById("admin-nav-link"),
  accountAvatar: document.getElementById("account-avatar"),
  accountName: document.getElementById("account-name"),
  accountEmail: document.getElementById("account-email"),
  dashboardSection: document.getElementById("dashboard-section"),
  websitesSection: document.getElementById("websites-section"),
  profileSection: document.getElementById("profile-section"),
  profileForm: document.getElementById("profile-form"),
  profileNameInput: document.getElementById("profile-display-name"),
  profileEmailInput: document.getElementById("profile-email"),
  profileSaveButton: document.getElementById("profile-save-button"),
  profileMessage: document.getElementById("profile-message"),
  breadcrumbCurrent: document.getElementById("breadcrumb-current"),
  refreshStatus: document.getElementById("refresh-status"),
  serverStatusPill: document.getElementById("server-status-pill"),
  serverStatusIcon: document.getElementById("server-status-icon"),
  serverStatusTitle: document.getElementById("server-status-title"),
  serverStatusDetail: document.getElementById("server-status-detail"),
  apiStatusPill: document.getElementById("api-status-pill"),
  apiStatusIcon: document.getElementById("api-status-icon"),
  apiStatusTitle: document.getElementById("api-status-title"),
  apiStatusDetail: document.getElementById("api-status-detail"),
  dashboardLiveEmpty: document.getElementById("dashboard-live-empty"),
  dashboardLiveList: document.getElementById("dashboard-live-list"),
  usageWebsitesLabel: document.getElementById("usage-websites-label"),
  usageWebsitesBar: document.getElementById("usage-websites-bar"),
  usageLiveLabel: document.getElementById("usage-live-label"),
  usageLiveBar: document.getElementById("usage-live-bar"),
  dashboardActivityEmpty: document.getElementById("dashboard-activity-empty"),
  dashboardActivityList: document.getElementById("dashboard-activity-list")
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

async function loadDashboardSummary() {
  try {
    const [websitesRes, activityRes] = await Promise.all([
      apiRequest("/api/websites?page=1&pageSize=100", {
        method: "GET",
        headers: { Accept: "application/json" }
      }),
      apiRequest("/api/websites/activity/recent", {
        method: "GET",
        headers: { Accept: "application/json" }
      })
    ]);

    const websites = websitesRes.ok ? await websitesRes.json().catch(() => []) : [];
    const activity = activityRes.ok ? await activityRes.json().catch(() => []) : [];

    if (Array.isArray(websites)) {
      const nowMs = Date.now();
      const liveSites = websites.filter(
        (w) => w.status === "Live" && (!w.expiresAt || new Date(w.expiresAt).getTime() > nowMs)
      );
      const totalCount = websites.length;
      const liveCount = liveSites.length;

      elements.usageWebsitesLabel.textContent = `${totalCount} created`;
      elements.usageWebsitesBar.style.width = `${Math.min(100, totalCount * 20)}%`;
      elements.usageLiveLabel.textContent = `${liveCount} live`;
      elements.usageLiveBar.style.width = totalCount > 0
        ? `${Math.round((liveCount / totalCount) * 100)}%`
        : "0%";

      if (liveSites.length === 0) {
        elements.dashboardLiveEmpty.hidden = false;
        elements.dashboardLiveList.hidden = true;
        elements.dashboardLiveList.replaceChildren();
      } else {
        const frag = document.createDocumentFragment();
        for (const site of liveSites.slice(0, 4)) {
          const row = document.createElement("div");
          row.className = "dashboard-live-row";

          const info = document.createElement("div");
          const title = document.createElement("strong");
          title.textContent = site.name;
          const sub = document.createElement("span");
          sub.textContent = `/sites/${site.subdomain}/`;
          info.append(title, sub);

          const link = document.createElement("a");
          link.className = "secondary-button workspace-small-btn";
          link.href = `/sites/${encodeURIComponent(site.subdomain)}/`;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "Open";

          row.append(info, link);
          frag.append(row);
        }
        elements.dashboardLiveList.replaceChildren(frag);
        elements.dashboardLiveEmpty.hidden = true;
        elements.dashboardLiveList.hidden = false;
      }
    }

    if (Array.isArray(activity) && activity.length > 0) {
      const frag = document.createDocumentFragment();
      for (const item of activity.slice(0, 5)) {
        const row = document.createElement("div");
        row.className = "dashboard-activity-row";

        const info = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = `Deployed ${item.projectName} (v${item.version})`;
        const meta = document.createElement("span");
        const date = new Date(item.createdAt);
        meta.textContent = `${item.fileCount} file(s) • ${Number.isNaN(date.getTime()) ? "" : date.toLocaleString()}`;
        info.append(title, meta);

        row.append(info);
        if (typeof item.url === "string" && item.url.startsWith("/sites/")) {
          const link = document.createElement("a");
          link.className = "text-button";
          link.href = item.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "Visit";
          row.append(link);
        }
        frag.append(row);
      }
      elements.dashboardActivityList.replaceChildren(frag);
      elements.dashboardActivityEmpty.hidden = true;
      elements.dashboardActivityList.hidden = false;
    } else {
      elements.dashboardActivityEmpty.hidden = false;
      elements.dashboardActivityList.hidden = true;
      elements.dashboardActivityList.replaceChildren();
    }
  } catch {
    // Non-critical summary refresh failure; keep existing state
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

  elements.dashboardSection.hidden = sectionName !== "dashboard";
  elements.dashboardSection.classList.toggle("is-active", sectionName === "dashboard");
  elements.websitesSection.hidden = sectionName !== "websites";
  elements.profileSection.hidden = sectionName !== "profile";

  if (sectionName === "dashboard") {
    elements.breadcrumbCurrent.textContent = "Dashboard";
    void loadDashboardSummary();
  } else if (sectionName === "websites") {
    elements.breadcrumbCurrent.textContent = "Websites";
    void showWebsites();
  } else if (sectionName === "profile") {
    elements.breadcrumbCurrent.textContent = "Profile settings";
    const user = getAuthenticatedUser();
    elements.profileNameInput.value = user?.displayName ?? "";
    elements.profileEmailInput.value = user?.email ?? "";
    elements.profileMessage.hidden = true;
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
elements.refreshStatus.addEventListener("click", () => {
  void checkApiHealth();
  void loadDashboardSummary();
});
elements.profileForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const displayName = elements.profileNameInput.value.trim();
  if (displayName.length < 2 || displayName.length > 80) {
    elements.profileMessage.textContent = "Display name must be between 2 and 80 characters.";
    elements.profileMessage.hidden = false;
    return;
  }

  elements.profileSaveButton.disabled = true;
  elements.profileMessage.hidden = true;
  try {
    const response = await apiRequest("/api/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ displayName })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(payload.title || "Unable to save profile.", response.status);
    const user = getAuthenticatedUser();
    if (user) user.displayName = payload.displayName;
    updateAccountDetails();
    elements.profileNameInput.value = payload.displayName;
    elements.profileMessage.textContent = "Profile updated.";
    elements.profileMessage.hidden = false;
  } catch (error) {
    elements.profileMessage.textContent = error instanceof ApiError ? error.message : "Unable to save profile.";
    elements.profileMessage.hidden = false;
  } finally {
    elements.profileSaveButton.disabled = false;
  }
});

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

  const isAdmin = user.role === "admin";
  if (elements.adminNavLabel) {
    elements.adminNavLabel.hidden = !isAdmin;
  }
  if (elements.adminNavLink) {
    elements.adminNavLink.hidden = !isAdmin;
  }
}

async function initializeDashboard() {
  if (!await restoreSession()) {
    redirectToLogin("session");
    return;
  }

  updateAccountDetails();
  elements.authLoading.hidden = true;
  document.body.classList.remove("auth-pending");
  await Promise.all([checkApiHealth(), loadDashboardSummary()]);
}

initializeDashboard();

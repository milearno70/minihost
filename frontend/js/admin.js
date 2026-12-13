"use strict";

import {
  ApiError,
  apiRequest,
  getAuthenticatedUser,
  loginWithGoogle,
  loginWithPassword,
  logout,
  restoreSession
} from "./auth.js";

const VIEW_TITLES = {
  overview: "Overview",
  users: "Users",
  projects: "Projects",
  deployments: "Deployments",
  system: "System Status"
};

const state = {
  activeView: "overview",
  currentUser: null,
  users: { page: 1, pageSize: 10, search: "", role: "", status: "", total: 0 },
  projects: { page: 1, pageSize: 10, search: "", status: "", total: 0 },
  deployments: { page: 1, pageSize: 10, search: "", status: "", total: 0 },
  editingUserId: null,
  editingProjectId: null,
  pendingDelete: null
};

const el = {
  authGate: document.getElementById("admin-auth-gate"),
  signinView: document.getElementById("admin-signin-view"),
  signinError: document.getElementById("admin-signin-error"),
  loginForm: document.getElementById("admin-login-form"),
  loginEmail: document.getElementById("admin-login-email"),
  loginPassword: document.getElementById("admin-login-password"),
  passwordSigninBtn: document.getElementById("admin-password-signin-btn"),
  googleSigninBtn: document.getElementById("admin-google-signin-btn"),
  accessView: document.getElementById("admin-access-view"),
  accessKicker: document.getElementById("admin-access-kicker"),
  accessTitle: document.getElementById("admin-access-title"),
  accessMessage: document.getElementById("admin-access-message"),
  accessEmail: document.getElementById("admin-access-email"),
  accessError: document.getElementById("admin-access-error"),
  bootstrapBtn: document.getElementById("admin-bootstrap-btn"),
  accessLogoutBtn: document.getElementById("admin-access-logout-btn"),
  shell: document.getElementById("admin-shell"),
  sidebar: document.getElementById("admin-sidebar"),
  sidebarOverlay: document.getElementById("admin-sidebar-overlay"),
  sidebarClose: document.getElementById("admin-sidebar-close"),
  menuBtn: document.getElementById("admin-menu-btn"),
  breadcrumbCurrent: document.getElementById("admin-breadcrumb-current"),
  refreshBtn: document.getElementById("admin-refresh-btn"),
  logoutBtn: document.getElementById("admin-logout-btn"),
  operatorAvatar: document.getElementById("admin-operator-avatar"),
  operatorName: document.getElementById("admin-operator-name"),
  operatorEmail: document.getElementById("admin-operator-email"),
  sidebarDbDot: document.getElementById("sidebar-db-dot"),
  sidebarDbLabel: document.getElementById("sidebar-db-label"),
  toastContainer: document.getElementById("admin-toast-container"),

  // Overview
  overviewError: document.getElementById("overview-error"),
  kpiTotalUsers: document.getElementById("kpi-total-users"),
  kpiUsersMeta: document.getElementById("kpi-users-meta"),
  kpiTotalProjects: document.getElementById("kpi-total-projects"),
  kpiProjectsMeta: document.getElementById("kpi-projects-meta"),
  kpiTotalDeployments: document.getElementById("kpi-total-deployments"),
  kpiDeploymentsMeta: document.getElementById("kpi-deployments-meta"),
  kpiFailedDeployments: document.getElementById("kpi-failed-deployments"),
  kpiFailedMeta: document.getElementById("kpi-failed-meta"),
  overviewApiIndicator: document.getElementById("overview-api-indicator"),
  overviewApiStatus: document.getElementById("overview-api-status"),
  overviewApiDetail: document.getElementById("overview-api-detail"),
  overviewDbIndicator: document.getElementById("overview-db-indicator"),
  overviewDbStatus: document.getElementById("overview-db-status"),
  overviewDbDetail: document.getElementById("overview-db-detail"),
  overviewRecentUsers: document.getElementById("overview-recent-users"),
  overviewRecentProjects: document.getElementById("overview-recent-projects"),
  overviewRecentDeployments: document.getElementById("overview-recent-deployments"),

  // Users
  usersCreateBtn: document.getElementById("users-create-btn"),
  usersSearchInput: document.getElementById("users-search-input"),
  usersRoleFilter: document.getElementById("users-role-filter"),
  usersStatusFilter: document.getElementById("users-status-filter"),
  usersResetBtn: document.getElementById("users-reset-btn"),
  usersError: document.getElementById("users-error"),
  usersTableBody: document.getElementById("users-table-body"),
  usersPaginationSummary: document.getElementById("users-pagination-summary"),
  usersPageLabel: document.getElementById("users-page-label"),
  usersPrevBtn: document.getElementById("users-prev-btn"),
  usersNextBtn: document.getElementById("users-next-btn"),

  // Projects
  projectsCreateBtn: document.getElementById("projects-create-btn"),
  projectsSearchInput: document.getElementById("projects-search-input"),
  projectsStatusFilter: document.getElementById("projects-status-filter"),
  projectsResetBtn: document.getElementById("projects-reset-btn"),
  projectsError: document.getElementById("projects-error"),
  projectsTableBody: document.getElementById("projects-table-body"),
  projectsPaginationSummary: document.getElementById("projects-pagination-summary"),
  projectsPageLabel: document.getElementById("projects-page-label"),
  projectsPrevBtn: document.getElementById("projects-prev-btn"),
  projectsNextBtn: document.getElementById("projects-next-btn"),

  // Deployments
  deploymentsSearchInput: document.getElementById("deployments-search-input"),
  deploymentsStatusFilter: document.getElementById("deployments-status-filter"),
  deploymentsResetBtn: document.getElementById("deployments-reset-btn"),
  deploymentsError: document.getElementById("deployments-error"),
  deploymentsTableBody: document.getElementById("deployments-table-body"),
  deploymentsPaginationSummary: document.getElementById("deployments-pagination-summary"),
  deploymentsPageLabel: document.getElementById("deployments-page-label"),
  deploymentsPrevBtn: document.getElementById("deployments-prev-btn"),
  deploymentsNextBtn: document.getElementById("deployments-next-btn"),

  // System
  systemCheckBtn: document.getElementById("system-check-btn"),
  systemError: document.getElementById("system-error"),
  systemApiValue: document.getElementById("system-api-value"),
  systemApiMeta: document.getElementById("system-api-meta"),
  systemDbValue: document.getElementById("system-db-value"),
  systemDbMeta: document.getElementById("system-db-meta"),
  systemEnvValue: document.getElementById("system-env-value"),
  systemNodeMeta: document.getElementById("system-node-meta"),
  systemUptimeValue: document.getElementById("system-uptime-value"),
  systemCheckedMeta: document.getElementById("system-checked-meta"),
  systemServicesBody: document.getElementById("system-services-body"),

  // Dialogs
  userDetailsDialog: document.getElementById("user-details-dialog"),
  userDetailsTitle: document.getElementById("user-details-title"),
  userDetailsBody: document.getElementById("user-details-body"),
  userDetailsEditBtn: document.getElementById("user-details-edit-btn"),

  userFormDialog: document.getElementById("user-form-dialog"),
  userForm: document.getElementById("user-form"),
  userFormTitle: document.getElementById("user-form-title"),
  userFormError: document.getElementById("user-form-error"),
  userFormEmail: document.getElementById("user-form-email"),
  userFormEmailHint: document.getElementById("user-form-email-hint"),
  userFormName: document.getElementById("user-form-name"),
  userFormRole: document.getElementById("user-form-role"),
  userFormActive: document.getElementById("user-form-active"),
  userFormSubmit: document.getElementById("user-form-submit"),

  projectDetailsDialog: document.getElementById("project-details-dialog"),
  projectDetailsTitle: document.getElementById("project-details-title"),
  projectDetailsBody: document.getElementById("project-details-body"),
  projectDetailsEditBtn: document.getElementById("project-details-edit-btn"),

  projectFormDialog: document.getElementById("project-form-dialog"),
  projectForm: document.getElementById("project-form"),
  projectFormTitle: document.getElementById("project-form-title"),
  projectFormError: document.getElementById("project-form-error"),
  projectFormName: document.getElementById("project-form-name"),
  projectFormSubdomainField: document.getElementById("project-form-subdomain-field"),
  projectFormSubdomain: document.getElementById("project-form-subdomain"),
  projectFormSubdomainHint: document.getElementById("project-form-subdomain-hint"),
  projectFormOwner: document.getElementById("project-form-owner"),
  projectFormStatus: document.getElementById("project-form-status"),
  projectFormDescription: document.getElementById("project-form-description"),
  projectFormSubmit: document.getElementById("project-form-submit"),

  confirmDeleteDialog: document.getElementById("confirm-delete-dialog"),
  confirmDeleteTitle: document.getElementById("confirm-delete-title"),
  confirmDeleteError: document.getElementById("confirm-delete-error"),
  confirmDeleteMessage: document.getElementById("confirm-delete-message"),
  confirmDeleteSubmit: document.getElementById("confirm-delete-submit")
};

// --- Helpers ---

function showAlert(element, message) {
  if (!element) {
    return;
  }
  if (!message) {
    element.textContent = "";
    element.hidden = true;
    return;
  }
  element.textContent = message;
  element.hidden = false;
}

function showToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `toast ${type === "error" ? "is-error" : "is-success"}`;
  toast.textContent = message;
  el.toastContainer.append(toast);
  window.setTimeout(() => {
    toast.remove();
  }, 3800);
}

function formatDate(value) {
  if (!value) {
    return "--";
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    return "--";
  }
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function formatDateTime(value) {
  if (!value) {
    return "--";
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    return "--";
  }
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) {
    return `${num} B`;
  }
  if (num < 1024 * 1024) {
    return `${(num / 1024).toFixed(1)} KB`;
  }
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUptime(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (days > 0) {
    return `${days}d ${hours}h ${mins}m`;
  }
  if (hours > 0) {
    return `${hours}h ${mins}m ${secs}s`;
  }
  return `${mins}m ${secs}s`;
}

function effectiveProjectStatus(project) {
  if (project.status !== "Live") {
    return "Draft";
  }
  if (project.expiresAt && new Date(project.expiresAt).getTime() <= Date.now()) {
    return "Expired";
  }
  return "Live";
}

function safeSiteHref(path) {
  if (typeof path !== "string" || !path.startsWith("/sites/")) {
    return null;
  }
  return path;
}

function createStatusText(label, tone) {
  const span = document.createElement("span");
  span.className = `status-text ${tone}`;
  const dot = document.createElement("span");
  dot.className = "status-dot";
  dot.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.textContent = label;
  span.append(dot, text);
  return span;
}

function createCellStack(primary, secondary) {
  const wrap = document.createElement("div");
  wrap.className = "cell-stack";
  const top = document.createElement("span");
  top.className = "cell-primary";
  top.textContent = primary || "--";
  wrap.append(top);
  if (secondary) {
    const sub = document.createElement("span");
    sub.className = "cell-secondary";
    sub.textContent = secondary;
    wrap.append(sub);
  }
  return wrap;
}

function createEmptyRow(colSpan, message) {
  const tr = document.createElement("tr");
  const td = document.createElement("td");
  td.colSpan = colSpan;
  td.className = "table-empty";
  td.textContent = message;
  tr.append(td);
  return tr;
}

async function adminFetchJson(path, options = {}) {
  const headers = new Headers(options.headers ?? {});
  headers.set("Accept", "application/json");
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response;
  try {
    response = await apiRequest(path, { ...options, headers });
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) {
      renderAccessState(state.currentUser, error.message);
    }
    throw error;
  }

  if (response.status === 204) {
    return null;
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.title || payload?.error || `Request failed (${response.status}).`;
    throw new ApiError(message, response.status);
  }
  return payload;
}

// --- Sidebar & Navigation ---

function openSidebar() {
  el.sidebar.classList.add("is-open");
  el.sidebarOverlay.hidden = false;
  el.menuBtn.setAttribute("aria-expanded", "true");
}

function closeSidebar() {
  el.sidebar.classList.remove("is-open");
  el.sidebarOverlay.hidden = true;
  el.menuBtn.setAttribute("aria-expanded", "false");
}

function switchView(viewName, updateHash = true) {
  const target = VIEW_TITLES[viewName] ? viewName : "overview";
  state.activeView = target;

  document.querySelectorAll(".admin-nav-item[data-admin-nav]").forEach((btn) => {
    const active = btn.dataset.adminNav === target;
    btn.classList.toggle("is-active", active);
    if (active) {
      btn.setAttribute("aria-current", "page");
    } else {
      btn.removeAttribute("aria-current");
    }
  });

  document.querySelectorAll(".admin-view[data-admin-view]").forEach((section) => {
    const active = section.dataset.adminView === target;
    section.hidden = !active;
    section.classList.toggle("is-active", active);
  });

  el.breadcrumbCurrent.textContent = VIEW_TITLES[target];
  if (updateHash && window.location.hash !== `#${target}`) {
    history.replaceState(null, "", `#${target}`);
  }
  closeSidebar();
  void loadViewData(target);
}

async function loadViewData(viewName) {
  if (viewName === "overview") {
    await loadOverview();
  } else if (viewName === "users") {
    await loadUsers();
  } else if (viewName === "projects") {
    await loadProjects();
  } else if (viewName === "deployments") {
    await loadDeployments();
  } else if (viewName === "system") {
    await loadSystemStatus();
  }
}

// --- View: Overview ---

async function loadOverview() {
  showAlert(el.overviewError, "");
  try {
    const data = await adminFetchJson("/api/admin/overview");
    const stats = data.stats ?? {};

    el.kpiTotalUsers.textContent = String(stats.totalUsers ?? 0);
    el.kpiUsersMeta.textContent = `${stats.activeUsers ?? 0} active · ${stats.adminUsers ?? 0} admin`;

    el.kpiTotalProjects.textContent = String(stats.totalProjects ?? 0);
    el.kpiProjectsMeta.textContent = `${stats.liveProjects ?? 0} live · ${stats.draftProjects ?? 0} draft`;

    el.kpiTotalDeployments.textContent = String(stats.totalDeployments ?? 0);
    el.kpiDeploymentsMeta.textContent = `${stats.successfulDeployments ?? 0} successful`;

    el.kpiFailedDeployments.textContent = String(stats.failedDeployments ?? 0);
    const totalDep = Number(stats.totalDeployments ?? 0);
    const failedDep = Number(stats.failedDeployments ?? 0);
    const successRate = totalDep > 0 ? Math.round(((totalDep - failedDep) / totalDep) * 100) : 100;
    el.kpiFailedMeta.textContent = `${successRate}% deployment reliability`;

    const health = data.health ?? {};
    const apiOk = health.apiStatus === "healthy";
    el.overviewApiIndicator.className = `status-indicator ${apiOk ? "is-ok" : "is-bad"}`;
    el.overviewApiStatus.textContent = apiOk ? "Healthy" : "Degraded";
    el.overviewApiDetail.textContent = apiOk
      ? "Express API routes and authentication middleware are operational."
      : "Backend API reported an unhealthy state.";

    const dbOk = health.databaseStatus === "connected";
    el.overviewDbIndicator.className = `status-indicator ${dbOk ? "is-ok" : "is-bad"}`;
    el.overviewDbStatus.textContent = dbOk ? "Connected" : "Disconnected";
    el.overviewDbDetail.textContent = dbOk
      ? `PostgreSQL responded in ${health.dbLatencyMs ?? 0} ms.`
      : "Unable to execute health query against PostgreSQL.";

    updateSidebarDbStatus(dbOk, health.dbLatencyMs);

    // Recent users
    const usersRows = Array.isArray(data.recentUsers) ? data.recentUsers : [];
    if (usersRows.length === 0) {
      el.overviewRecentUsers.replaceChildren(createEmptyRow(4, "No users registered yet."));
    } else {
      const frag = document.createDocumentFragment();
      for (const u of usersRows) {
        const tr = document.createElement("tr");
        const tdUser = document.createElement("td");
        tdUser.append(createCellStack(u.displayName, u.email));

        const tdRole = document.createElement("td");
        const role = document.createElement("span");
        role.className = `role-label ${u.role === "admin" ? "is-admin" : ""}`;
        role.textContent = u.role;
        tdRole.append(role);

        const tdStatus = document.createElement("td");
        tdStatus.append(createStatusText(u.isActive ? "Active" : "Inactive", u.isActive ? "is-ok" : "is-muted"));

        const tdDate = document.createElement("td");
        tdDate.className = "tabular";
        tdDate.textContent = formatDate(u.createdAt);

        tr.append(tdUser, tdRole, tdStatus, tdDate);
        frag.append(tr);
      }
      el.overviewRecentUsers.replaceChildren(frag);
    }

    // Recent projects
    const projectRows = Array.isArray(data.recentProjects) ? data.recentProjects : [];
    if (projectRows.length === 0) {
      el.overviewRecentProjects.replaceChildren(createEmptyRow(4, "No projects created yet."));
    } else {
      const frag = document.createDocumentFragment();
      for (const p of projectRows) {
        const tr = document.createElement("tr");
        const tdProj = document.createElement("td");
        tdProj.append(createCellStack(p.name, `/sites/${p.subdomain}/`));

        const tdOwner = document.createElement("td");
        tdOwner.append(createCellStack(p.ownerName, p.ownerEmail));

        const st = effectiveProjectStatus(p);
        const tdStatus = document.createElement("td");
        tdStatus.append(
          createStatusText(st, st === "Live" ? "is-ok" : st === "Expired" ? "is-warn" : "is-muted")
        );

        const tdDate = document.createElement("td");
        tdDate.className = "tabular";
        tdDate.textContent = formatDate(p.createdAt);

        tr.append(tdProj, tdOwner, tdStatus, tdDate);
        frag.append(tr);
      }
      el.overviewRecentProjects.replaceChildren(frag);
    }

    // Recent deployments
    const depRows = Array.isArray(data.recentDeployments) ? data.recentDeployments : [];
    if (depRows.length === 0) {
      el.overviewRecentDeployments.replaceChildren(createEmptyRow(6, "No deployments recorded yet."));
    } else {
      const frag = document.createDocumentFragment();
      for (const d of depRows) {
        const tr = document.createElement("tr");
        const tdProj = document.createElement("td");
        tdProj.append(createCellStack(d.projectName, `/sites/${d.subdomain}/`));

        const tdOwner = document.createElement("td");
        tdOwner.append(createCellStack(d.ownerName, d.ownerEmail));

        const tdVer = document.createElement("td");
        tdVer.className = "mono tabular";
        tdVer.textContent = `v${d.version}`;

        const tdStatus = document.createElement("td");
        const tone = d.status === "Live" ? "is-ok" : d.status === "Failed" ? "is-bad" : "is-warn";
        tdStatus.append(createStatusText(d.status, tone));

        const tdFiles = document.createElement("td");
        tdFiles.className = "tabular";
        tdFiles.textContent = `${d.fileCount} file(s)`;

        const tdDate = document.createElement("td");
        tdDate.className = "tabular";
        tdDate.textContent = formatDateTime(d.createdAt);

        tr.append(tdProj, tdOwner, tdVer, tdStatus, tdFiles, tdDate);
        frag.append(tr);
      }
      el.overviewRecentDeployments.replaceChildren(frag);
    }
  } catch (error) {
    showAlert(el.overviewError, error.message || "Unable to load overview data.");
  }
}

function updateSidebarDbStatus(connected, latencyMs) {
  el.sidebarDbDot.className = `status-dot ${connected ? "is-ok" : "is-bad"}`;
  el.sidebarDbLabel.textContent = connected
    ? `Connected${latencyMs !== null && latencyMs !== undefined ? ` (${latencyMs}ms)` : ""}`
    : "Disconnected";
}

// --- View: Users ---

async function loadUsers() {
  showAlert(el.usersError, "");
  const params = new URLSearchParams({
    page: String(state.users.page),
    pageSize: String(state.users.pageSize)
  });
  if (state.users.search) {
    params.set("search", state.users.search);
  }
  if (state.users.role) {
    params.set("role", state.users.role);
  }
  if (state.users.status) {
    params.set("status", state.users.status);
  }

  try {
    const data = await adminFetchJson(`/api/admin/users?${params.toString()}`);
    const items = Array.isArray(data.items) ? data.items : [];
    state.users.total = Number(data.total ?? 0);

    if (items.length === 0) {
      el.usersTableBody.replaceChildren(createEmptyRow(5, "No users matched your filters."));
    } else {
      const frag = document.createDocumentFragment();
      for (const user of items) {
        const tr = document.createElement("tr");

        const tdUser = document.createElement("td");
        const isSelf = state.currentUser && user.id === state.currentUser.id;
        tdUser.append(
          createCellStack(
            isSelf ? `${user.displayName} (You)` : user.displayName,
            user.email
          )
        );

        const tdRole = document.createElement("td");
        const roleSpan = document.createElement("span");
        roleSpan.className = `role-label ${user.role === "admin" ? "is-admin" : ""}`;
        roleSpan.textContent = user.role;
        tdRole.append(roleSpan);

        const tdStatus = document.createElement("td");
        tdStatus.append(
          createStatusText(user.isActive ? "Active" : "Inactive", user.isActive ? "is-ok" : "is-muted")
        );

        const tdDate = document.createElement("td");
        tdDate.className = "tabular";
        tdDate.textContent = formatDate(user.createdAt);

        const tdActions = document.createElement("td");
        tdActions.className = "col-actions";
        const actions = document.createElement("div");
        actions.className = "row-actions";

        const viewBtn = document.createElement("button");
        viewBtn.type = "button";
        viewBtn.className = "action-btn";
        viewBtn.textContent = "View";
        viewBtn.addEventListener("click", () => void openUserDetails(user.id));

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "action-btn";
        editBtn.textContent = "Edit";
        editBtn.addEventListener("click", () => openUserForm(user));

        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.className = "action-btn is-danger";
        deleteBtn.textContent = "Delete";
        if (isSelf) {
          deleteBtn.disabled = true;
          deleteBtn.title = "You cannot delete your own account.";
        } else {
          deleteBtn.addEventListener("click", () => openDeleteUserConfirm(user));
        }

        actions.append(viewBtn, editBtn, deleteBtn);
        tdActions.append(actions);

        tr.append(tdUser, tdRole, tdStatus, tdDate, tdActions);
        frag.append(tr);
      }
      el.usersTableBody.replaceChildren(frag);
    }

    updatePaginationUI("users", state.users);
  } catch (error) {
    el.usersTableBody.replaceChildren(createEmptyRow(5, "Unable to load users."));
    showAlert(el.usersError, error.message || "Failed to load users.");
  }
}

async function openUserDetails(userId) {
  el.userDetailsTitle.textContent = "User Details";
  el.userDetailsEditBtn.hidden = true;
  el.userDetailsBody.replaceChildren(createParagraph("Loading user record..."));
  el.userDetailsDialog.showModal();

  try {
    const user = await adminFetchJson(`/api/admin/users/${userId}`);
    el.userDetailsTitle.textContent = user.displayName || user.email;

    const dl = document.createElement("dl");
    dl.className = "details-grid";
    dl.append(
      createDetailItem("User ID", `#${user.id}`, true),
      createDetailItem("Email", user.email),
      createDetailItem("Role", user.role),
      createDetailItem("Account Status", user.isActive ? "Active" : "Inactive"),
      createDetailItem("Projects Owned", String(user.projectCount ?? 0), true),
      createDetailItem("Deployments", String(user.deploymentCount ?? 0), true),
      createDetailItem("Joined", formatDateTime(user.createdAt), true, true)
    );

    const nodes = [dl];
    const projects = Array.isArray(user.projects) ? user.projects : [];
    const heading = document.createElement("h3");
    heading.className = "details-subhead";
    heading.textContent = "Owned Projects";
    nodes.push(heading);

    if (projects.length === 0) {
      nodes.push(createParagraph("This user has not created any projects yet."));
    } else {
      const tableWrap = document.createElement("div");
      tableWrap.className = "panel";
      const table = document.createElement("table");
      table.className = "data-table";
      const tbody = document.createElement("tbody");
      for (const proj of projects) {
        const tr = document.createElement("tr");
        const tdName = document.createElement("td");
        tdName.append(createCellStack(proj.name, `/sites/${proj.subdomain}/`));
        const tdStatus = document.createElement("td");
        tdStatus.textContent = proj.status;
        const tdDate = document.createElement("td");
        tdDate.className = "tabular";
        tdDate.textContent = formatDate(proj.createdAt);
        tr.append(tdName, tdStatus, tdDate);
        tbody.append(tr);
      }
      table.append(tbody);
      tableWrap.append(table);
      nodes.push(tableWrap);
    }

    el.userDetailsBody.replaceChildren(...nodes);
    el.userDetailsEditBtn.hidden = false;
    el.userDetailsEditBtn.onclick = () => {
      el.userDetailsDialog.close();
      openUserForm(user);
    };
  } catch (error) {
    el.userDetailsBody.replaceChildren(createParagraph(error.message || "Unable to load user details."));
  }
}

function openUserForm(user = null) {
  showAlert(el.userFormError, "");
  state.editingUserId = user ? user.id : null;

  if (user) {
    el.userFormTitle.textContent = "Edit User";
    el.userFormSubmit.textContent = "Save Changes";
    el.userFormEmail.value = user.email || "";
    el.userFormEmail.disabled = true;
    el.userFormEmailHint.textContent = "Email addresses cannot be changed from the admin panel.";
    el.userFormName.value = user.displayName || "";
    el.userFormRole.value = user.role === "admin" ? "admin" : "user";
    el.userFormActive.value = user.isActive ? "true" : "false";
  } else {
    el.userFormTitle.textContent = "Create User";
    el.userFormSubmit.textContent = "Create User";
    el.userFormEmail.value = "";
    el.userFormEmail.disabled = false;
    el.userFormEmailHint.textContent = "Account links automatically when this user signs in with Google.";
    el.userFormName.value = "";
    el.userFormRole.value = "user";
    el.userFormActive.value = "true";
  }

  el.userFormDialog.showModal();
  (user ? el.userFormName : el.userFormEmail).focus();
}

function openDeleteUserConfirm(user) {
  showAlert(el.confirmDeleteError, "");
  el.confirmDeleteTitle.textContent = "Delete User";
  el.confirmDeleteMessage.textContent =
    `Delete "${user.displayName}" (${user.email})? This permanently removes their account along with all projects, files, and deployment records they own.`;
  el.confirmDeleteSubmit.textContent = "Delete User";
  state.pendingDelete = async () => {
    await adminFetchJson(`/api/admin/users/${user.id}`, { method: "DELETE" });
    showToast(`Deleted user ${user.email}.`);
    if (state.users.page > 1 && state.users.total - 1 <= (state.users.page - 1) * state.users.pageSize) {
      state.users.page -= 1;
    }
    await loadUsers();
  };
  el.confirmDeleteDialog.showModal();
}

// --- View: Projects ---

async function loadProjects() {
  showAlert(el.projectsError, "");
  const params = new URLSearchParams({
    page: String(state.projects.page),
    pageSize: String(state.projects.pageSize)
  });
  if (state.projects.search) {
    params.set("search", state.projects.search);
  }
  if (state.projects.status) {
    params.set("status", state.projects.status);
  }

  try {
    const data = await adminFetchJson(`/api/admin/projects?${params.toString()}`);
    const items = Array.isArray(data.items) ? data.items : [];
    state.projects.total = Number(data.total ?? 0);

    if (items.length === 0) {
      el.projectsTableBody.replaceChildren(createEmptyRow(6, "No projects matched your filters."));
    } else {
      const frag = document.createDocumentFragment();
      for (const project of items) {
        const tr = document.createElement("tr");
        const st = effectiveProjectStatus(project);

        const tdProj = document.createElement("td");
        tdProj.append(createCellStack(project.name, `/sites/${project.subdomain}/`));

        const tdOwner = document.createElement("td");
        tdOwner.append(createCellStack(project.ownerName, project.ownerEmail));

        const tdRuntime = document.createElement("td");
        tdRuntime.textContent = project.detectedRuntime || "Static";

        const tdStatus = document.createElement("td");
        tdStatus.append(
          createStatusText(st, st === "Live" ? "is-ok" : st === "Expired" ? "is-warn" : "is-muted")
        );

        const tdDate = document.createElement("td");
        tdDate.className = "tabular";
        tdDate.textContent = formatDate(project.createdAt);

        const tdActions = document.createElement("td");
        tdActions.className = "col-actions";
        const actions = document.createElement("div");
        actions.className = "row-actions";

        if (st === "Live") {
          const openLink = document.createElement("a");
          openLink.className = "action-btn";
          openLink.href = `/sites/${encodeURIComponent(project.subdomain)}/`;
          openLink.target = "_blank";
          openLink.rel = "noopener noreferrer";
          openLink.textContent = "Open";
          actions.append(openLink);
        }

        const viewBtn = document.createElement("button");
        viewBtn.type = "button";
        viewBtn.className = "action-btn";
        viewBtn.textContent = "View";
        viewBtn.addEventListener("click", () => void openProjectDetails(project.id));

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "action-btn";
        editBtn.textContent = "Edit";
        editBtn.addEventListener("click", () => void openProjectForm(project));

        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.className = "action-btn is-danger";
        deleteBtn.textContent = "Delete";
        deleteBtn.addEventListener("click", () => openDeleteProjectConfirm(project));

        actions.append(viewBtn, editBtn, deleteBtn);
        tdActions.append(actions);

        tr.append(tdProj, tdOwner, tdRuntime, tdStatus, tdDate, tdActions);
        frag.append(tr);
      }
      el.projectsTableBody.replaceChildren(frag);
    }

    updatePaginationUI("projects", state.projects);
  } catch (error) {
    el.projectsTableBody.replaceChildren(createEmptyRow(6, "Unable to load projects."));
    showAlert(el.projectsError, error.message || "Failed to load projects.");
  }
}

async function openProjectDetails(projectId) {
  el.projectDetailsTitle.textContent = "Project Details";
  el.projectDetailsEditBtn.hidden = true;
  el.projectDetailsBody.replaceChildren(createParagraph("Loading project details..."));
  el.projectDetailsDialog.showModal();

  try {
    const project = await adminFetchJson(`/api/admin/projects/${encodeURIComponent(projectId)}`);
    el.projectDetailsTitle.textContent = project.name;

    const dl = document.createElement("dl");
    dl.className = "details-grid";
    dl.append(
      createDetailItem("Subdomain", `/sites/${project.subdomain}/`),
      createDetailItem("Status", effectiveProjectStatus(project)),
      createDetailItem("Owner", `${project.ownerName} (${project.ownerEmail})`),
      createDetailItem("Runtime", project.detectedRuntime || "Static"),
      createDetailItem("Files Stored", String(project.fileCount ?? 0), true),
      createDetailItem("Deployments", String(project.deploymentCount ?? 0), true),
      createDetailItem("Created", formatDateTime(project.createdAt), true),
      createDetailItem("Updated", formatDateTime(project.updatedAt), true)
    );
    if (project.description) {
      dl.append(createDetailItem("Description", project.description, false, true));
    }

    const nodes = [dl];
    const deps = Array.isArray(project.deployments) ? project.deployments : [];
    const heading = document.createElement("h3");
    heading.className = "details-subhead";
    heading.textContent = "Recent Deployments";
    nodes.push(heading);

    if (deps.length === 0) {
      nodes.push(createParagraph("No deployments have been recorded for this project."));
    } else {
      const tableWrap = document.createElement("div");
      tableWrap.className = "panel";
      const table = document.createElement("table");
      table.className = "data-table";
      const tbody = document.createElement("tbody");
      for (const dep of deps) {
        const tr = document.createElement("tr");
        const tdVer = document.createElement("td");
        tdVer.className = "mono tabular";
        tdVer.textContent = `v${dep.version}`;
        const tdStatus = document.createElement("td");
        tdStatus.textContent = dep.status;
        const tdSize = document.createElement("td");
        tdSize.className = "tabular";
        tdSize.textContent = `${dep.fileCount} files (${formatBytes(dep.totalBytes)})`;
        const tdDate = document.createElement("td");
        tdDate.className = "tabular";
        tdDate.textContent = formatDateTime(dep.createdAt);
        tr.append(tdVer, tdStatus, tdSize, tdDate);
        tbody.append(tr);
      }
      table.append(tbody);
      tableWrap.append(table);
      nodes.push(tableWrap);
    }

    el.projectDetailsBody.replaceChildren(...nodes);
    el.projectDetailsEditBtn.hidden = false;
    el.projectDetailsEditBtn.onclick = () => {
      el.projectDetailsDialog.close();
      void openProjectForm(project);
    };
  } catch (error) {
    el.projectDetailsBody.replaceChildren(createParagraph(error.message || "Unable to load project details."));
  }
}

async function populateOwnerOptions(selectedOwnerId) {
  const data = await adminFetchJson("/api/admin/users?page=1&pageSize=100");
  const usersList = Array.isArray(data.items) ? data.items : [];
  const frag = document.createDocumentFragment();
  for (const user of usersList) {
    const opt = document.createElement("option");
    opt.value = String(user.id);
    opt.textContent = `${user.displayName} (${user.email})`;
    if (selectedOwnerId && user.id === selectedOwnerId) {
      opt.selected = true;
    }
    frag.append(opt);
  }
  el.projectFormOwner.replaceChildren(frag);
}

async function openProjectForm(project = null) {
  showAlert(el.projectFormError, "");
  state.editingProjectId = project ? project.id : null;

  el.projectFormTitle.textContent = project ? "Edit Project" : "Create Project";
  el.projectFormSubmit.textContent = project ? "Save Changes" : "Create Project";
  el.projectFormName.value = project ? project.name : "";
  el.projectFormDescription.value = project?.description ?? "";
  el.projectFormStatus.value = project?.status === "Live" ? "Live" : "Draft";

  if (project) {
    el.projectFormSubdomain.value = project.subdomain || "";
    el.projectFormSubdomain.disabled = true;
    el.projectFormSubdomainHint.textContent = "Subdomain cannot be changed after project creation.";
  } else {
    el.projectFormSubdomain.value = "";
    el.projectFormSubdomain.disabled = false;
    el.projectFormSubdomainHint.textContent = "Lowercase letters, numbers, and hyphens only. Leave blank to auto-generate.";
  }

  el.projectFormOwner.replaceChildren();
  el.projectFormDialog.showModal();

  try {
    await populateOwnerOptions(project ? project.ownerId : state.currentUser?.id);
  } catch (error) {
    showAlert(el.projectFormError, error.message || "Unable to load users list for owner selection.");
  }

  el.projectFormName.focus();
}

function openDeleteProjectConfirm(project) {
  showAlert(el.confirmDeleteError, "");
  el.confirmDeleteTitle.textContent = "Delete Project";
  el.confirmDeleteMessage.textContent =
    `Delete project "${project.name}" (/sites/${project.subdomain}/)? This removes all stored files and deployment history permanently.`;
  el.confirmDeleteSubmit.textContent = "Delete Project";
  state.pendingDelete = async () => {
    await adminFetchJson(`/api/admin/projects/${encodeURIComponent(project.id)}`, { method: "DELETE" });
    showToast(`Deleted project "${project.name}".`);
    if (
      state.projects.page > 1
      && state.projects.total - 1 <= (state.projects.page - 1) * state.projects.pageSize
    ) {
      state.projects.page -= 1;
    }
    await loadProjects();
  };
  el.confirmDeleteDialog.showModal();
}

// --- View: Deployments ---

async function loadDeployments() {
  showAlert(el.deploymentsError, "");
  const params = new URLSearchParams({
    page: String(state.deployments.page),
    pageSize: String(state.deployments.pageSize)
  });
  if (state.deployments.search) {
    params.set("search", state.deployments.search);
  }
  if (state.deployments.status) {
    params.set("status", state.deployments.status);
  }

  try {
    const data = await adminFetchJson(`/api/admin/deployments?${params.toString()}`);
    const items = Array.isArray(data.items) ? data.items : [];
    state.deployments.total = Number(data.total ?? 0);

    if (items.length === 0) {
      el.deploymentsTableBody.replaceChildren(createEmptyRow(7, "No deployments matched your filters."));
    } else {
      const frag = document.createDocumentFragment();
      for (const dep of items) {
        const tr = document.createElement("tr");

        const tdId = document.createElement("td");
        tdId.append(createCellStack(`v${dep.version}`, String(dep.id).slice(0, 8)));

        const tdProj = document.createElement("td");
        tdProj.append(createCellStack(dep.projectName, `/sites/${dep.subdomain}/`));

        const tdOwner = document.createElement("td");
        tdOwner.append(createCellStack(dep.ownerName, dep.ownerEmail));

        const tdStatus = document.createElement("td");
        const tone = dep.status === "Live" ? "is-ok" : dep.status === "Failed" ? "is-bad" : "is-warn";
        tdStatus.append(createStatusText(dep.status, tone));

        const tdAssets = document.createElement("td");
        tdAssets.className = "tabular";
        tdAssets.textContent = `${dep.fileCount} files · ${formatBytes(dep.totalBytes)}`;

        const tdDate = document.createElement("td");
        tdDate.className = "tabular";
        tdDate.textContent = formatDateTime(dep.createdAt);

        const tdUrl = document.createElement("td");
        tdUrl.className = "col-actions";
        const href = safeSiteHref(dep.url);
        if (href) {
          const link = document.createElement("a");
          link.className = "action-btn";
          link.href = href;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "Open";
          tdUrl.append(link);
        } else {
          const muted = document.createElement("span");
          muted.className = "cell-secondary";
          muted.textContent = "--";
          tdUrl.append(muted);
        }

        tr.append(tdId, tdProj, tdOwner, tdStatus, tdAssets, tdDate, tdUrl);
        frag.append(tr);
      }
      el.deploymentsTableBody.replaceChildren(frag);
    }

    updatePaginationUI("deployments", state.deployments);
  } catch (error) {
    el.deploymentsTableBody.replaceChildren(createEmptyRow(7, "Unable to load deployments."));
    showAlert(el.deploymentsError, error.message || "Failed to load deployments.");
  }
}

// --- View: System Status ---

async function loadSystemStatus() {
  showAlert(el.systemError, "");
  el.systemCheckBtn.disabled = true;
  try {
    const data = await adminFetchJson("/api/admin/system");
    const apiHealthy = data.apiStatus === "healthy";
    const dbConnected = data.databaseStatus === "connected";

    el.systemApiValue.textContent = apiHealthy ? "Healthy" : "Degraded";
    el.systemApiMeta.textContent = apiHealthy ? "Express router responding" : "Check API server logs";

    el.systemDbValue.textContent = dbConnected ? "Connected" : "Disconnected";
    el.systemDbMeta.textContent = dbConnected
      ? `Query latency: ${data.dbLatencyMs ?? 0} ms`
      : "PostgreSQL probe failed";

    el.systemEnvValue.textContent = data.environment || "development";
    el.systemNodeMeta.textContent = `Node ${data.nodeVersion || "--"}`;

    el.systemUptimeValue.textContent = formatUptime(data.uptimeSeconds);
    el.systemCheckedMeta.textContent = `Last check: ${formatDateTime(data.timestamp)}`;

    updateSidebarDbStatus(dbConnected, data.dbLatencyMs);

    const services = Array.isArray(data.services) ? data.services : [];
    if (services.length === 0) {
      el.systemServicesBody.replaceChildren(createEmptyRow(4, "No service checks returned."));
    } else {
      const frag = document.createDocumentFragment();
      for (const svc of services) {
        const tr = document.createElement("tr");
        const tdName = document.createElement("td");
        tdName.className = "cell-primary";
        tdName.textContent = svc.name;

        const tdStatus = document.createElement("td");
        const ok = svc.status === "operational";
        tdStatus.append(createStatusText(ok ? "Operational" : "Degraded", ok ? "is-ok" : "is-bad"));

        const tdDetail = document.createElement("td");
        tdDetail.textContent = svc.detail || "--";

        const tdTime = document.createElement("td");
        tdTime.className = "tabular";
        tdTime.textContent = formatDateTime(data.timestamp);

        tr.append(tdName, tdStatus, tdDetail, tdTime);
        frag.append(tr);
      }
      el.systemServicesBody.replaceChildren(frag);
    }
  } catch (error) {
    showAlert(el.systemError, error.message || "Unable to verify system status.");
  } finally {
    el.systemCheckBtn.disabled = false;
  }
}

// --- Shared DOM & Pagination Helpers ---

function createParagraph(text) {
  const p = document.createElement("p");
  p.className = "confirm-copy";
  p.textContent = text;
  return p;
}

function createDetailItem(label, value, tabular = false, fullWidth = false) {
  const wrap = document.createElement("div");
  wrap.className = `details-item${fullWidth ? " is-full" : ""}`;
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  if (tabular) {
    dd.className = "tabular";
  }
  dd.textContent = value || "--";
  wrap.append(dt, dd);
  return wrap;
}

function updatePaginationUI(prefix, paging) {
  const summaryEl = el[`${prefix}PaginationSummary`];
  const pageLabelEl = el[`${prefix}PageLabel`];
  const prevBtn = el[`${prefix}PrevBtn`];
  const nextBtn = el[`${prefix}NextBtn`];

  const totalPages = Math.max(1, Math.ceil(paging.total / paging.pageSize));
  const start = paging.total === 0 ? 0 : (paging.page - 1) * paging.pageSize + 1;
  const end = Math.min(paging.total, paging.page * paging.pageSize);

  summaryEl.textContent = paging.total === 0
    ? `0 ${prefix}`
    : `Showing ${start}–${end} of ${paging.total} ${prefix}`;
  pageLabelEl.textContent = `Page ${paging.page} of ${totalPages}`;
  prevBtn.disabled = paging.page <= 1;
  nextBtn.disabled = paging.page >= totalPages;
}

function debounce(fn, delayMs = 260) {
  let timer = 0;
  return (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), delayMs);
  };
}

// --- Auth & Gate Rendering ---

function renderSignInState(message = "") {
  el.authGate.hidden = true;
  el.shell.hidden = true;
  el.accessView.hidden = true;
  el.signinView.hidden = false;
  showAlert(el.signinError, message);
  document.body.classList.remove("auth-pending");
}

function renderAccessState(user, customMessage = "") {
  el.authGate.hidden = true;
  el.shell.hidden = true;
  el.signinView.hidden = true;
  el.accessView.hidden = false;
  showAlert(el.accessError, "");

  el.accessEmail.textContent = user?.email || "Unknown account";

  if (user?.canBootstrapAdmin) {
    el.accessKicker.textContent = "INITIAL SETUP";
    el.accessTitle.textContent = "Claim Administrator Access";
    el.accessMessage.textContent =
      "No administrator account has been configured yet. You can promote this signed-in account to become the initial MiniHost administrator.";
    el.bootstrapBtn.hidden = false;
  } else {
    el.accessKicker.textContent = "403 FORBIDDEN";
    el.accessTitle.textContent = "Administrator Access Required";
    el.accessMessage.textContent =
      customMessage
      || "Your account does not have administrator permissions. Contact an existing administrator or sign in with an admin account.";
    el.bootstrapBtn.hidden = true;
  }
  document.body.classList.remove("auth-pending");
}

function renderAdminShell(user) {
  state.currentUser = user;
  const name = user.displayName || user.email || "Admin";
  el.operatorName.textContent = name;
  el.operatorEmail.textContent = user.email;
  el.operatorAvatar.textContent = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");

  el.authGate.hidden = true;
  el.signinView.hidden = true;
  el.accessView.hidden = true;
  el.shell.hidden = false;
  document.body.classList.remove("auth-pending");

  const hashView = window.location.hash.replace(/^#/, "");
  const initialView = VIEW_TITLES[hashView] ? hashView : "overview";
  switchView(initialView, false);
}

async function bootAdminPortal() {
  const restored = await restoreSession();
  if (!restored) {
    renderSignInState();
    return;
  }

  const user = getAuthenticatedUser();
  state.currentUser = user;
  if (!user || user.role !== "admin") {
    renderAccessState(user);
    return;
  }

  renderAdminShell(user);
}

// --- Event Listeners ---

document.querySelectorAll("[data-admin-nav]").forEach((control) => {
  control.addEventListener("click", (event) => {
    event.preventDefault();
    const view = control.dataset.adminNav;
    if (view) {
      switchView(view);
    }
  });
});

document.querySelectorAll("[data-close-dialog]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const dialogId = btn.dataset.closeDialog;
    const dialog = dialogId ? document.getElementById(dialogId) : null;
    dialog?.close();
  });
});

el.menuBtn.addEventListener("click", openSidebar);
el.sidebarClose.addEventListener("click", closeSidebar);
el.sidebarOverlay.addEventListener("click", closeSidebar);

el.refreshBtn.addEventListener("click", () => {
  void loadViewData(state.activeView);
});

el.systemCheckBtn.addEventListener("click", () => {
  void loadSystemStatus();
});

el.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showAlert(el.signinError, "");
  const email = el.loginEmail.value.trim();
  const password = el.loginPassword.value;
  if (!email || !password) {
    showAlert(el.signinError, "Email and password are required.");
    return;
  }

  el.passwordSigninBtn.disabled = true;
  el.googleSigninBtn.disabled = true;
  el.passwordSigninBtn.textContent = "Signing in...";
  try {
    const user = await loginWithPassword(email, password);
    state.currentUser = user;
    if (user.role === "admin") {
      renderAdminShell(user);
    } else {
      renderAccessState(user);
    }
  } catch (error) {
    showAlert(el.signinError, error?.message || "Invalid email or password.");
  } finally {
    el.passwordSigninBtn.disabled = false;
    el.googleSigninBtn.disabled = false;
    el.passwordSigninBtn.textContent = "Sign in with Email";
  }
});

el.googleSigninBtn.addEventListener("click", async () => {
  showAlert(el.signinError, "");
  el.passwordSigninBtn.disabled = true;
  el.googleSigninBtn.disabled = true;
  el.googleSigninBtn.textContent = "Connecting to Google...";
  try {
    const user = await loginWithGoogle();
    state.currentUser = user;
    if (user.role === "admin") {
      renderAdminShell(user);
    } else {
      renderAccessState(user);
    }
  } catch (error) {
    showAlert(el.signinError, error?.message || "Unable to sign in with Google.");
  } finally {
    el.passwordSigninBtn.disabled = false;
    el.googleSigninBtn.disabled = false;
    el.googleSigninBtn.textContent = "Continue with Google";
  }
});

el.bootstrapBtn.addEventListener("click", async () => {
  showAlert(el.accessError, "");
  el.bootstrapBtn.disabled = true;
  el.bootstrapBtn.textContent = "Activating admin role...";
  try {
    await adminFetchJson("/api/admin/bootstrap", { method: "POST" });
    await restoreSession();
    const user = getAuthenticatedUser();
    if (user && user.role === "admin") {
      renderAdminShell(user);
      showToast("Administrator access enabled.");
    } else {
      renderAccessState(user, "Unable to confirm administrator role after setup.");
    }
  } catch (error) {
    showAlert(el.accessError, error.message || "Unable to claim initial admin access.");
  } finally {
    el.bootstrapBtn.disabled = false;
    el.bootstrapBtn.textContent = "Claim Initial Admin Access";
  }
});

async function handleSignOut() {
  try {
    await logout();
  } finally {
    state.currentUser = null;
    renderSignInState();
  }
}

el.logoutBtn.addEventListener("click", () => void handleSignOut());
el.accessLogoutBtn.addEventListener("click", () => void handleSignOut());

// Users filters & actions
el.usersCreateBtn.addEventListener("click", () => openUserForm(null));
el.usersSearchInput.addEventListener("input", debounce(() => {
  state.users.search = el.usersSearchInput.value.trim();
  state.users.page = 1;
  void loadUsers();
}));
el.usersRoleFilter.addEventListener("change", () => {
  state.users.role = el.usersRoleFilter.value;
  state.users.page = 1;
  void loadUsers();
});
el.usersStatusFilter.addEventListener("change", () => {
  state.users.status = el.usersStatusFilter.value;
  state.users.page = 1;
  void loadUsers();
});
el.usersResetBtn.addEventListener("click", () => {
  el.usersSearchInput.value = "";
  el.usersRoleFilter.value = "";
  el.usersStatusFilter.value = "";
  state.users.search = "";
  state.users.role = "";
  state.users.status = "";
  state.users.page = 1;
  void loadUsers();
});
el.usersPrevBtn.addEventListener("click", () => {
  if (state.users.page > 1) {
    state.users.page -= 1;
    void loadUsers();
  }
});
el.usersNextBtn.addEventListener("click", () => {
  state.users.page += 1;
  void loadUsers();
});

// Projects filters & actions
el.projectsCreateBtn.addEventListener("click", () => void openProjectForm(null));
el.projectsSearchInput.addEventListener("input", debounce(() => {
  state.projects.search = el.projectsSearchInput.value.trim();
  state.projects.page = 1;
  void loadProjects();
}));
el.projectsStatusFilter.addEventListener("change", () => {
  state.projects.status = el.projectsStatusFilter.value;
  state.projects.page = 1;
  void loadProjects();
});
el.projectsResetBtn.addEventListener("click", () => {
  el.projectsSearchInput.value = "";
  el.projectsStatusFilter.value = "";
  state.projects.search = "";
  state.projects.status = "";
  state.projects.page = 1;
  void loadProjects();
});
el.projectsPrevBtn.addEventListener("click", () => {
  if (state.projects.page > 1) {
    state.projects.page -= 1;
    void loadProjects();
  }
});
el.projectsNextBtn.addEventListener("click", () => {
  state.projects.page += 1;
  void loadProjects();
});

// Deployments filters & pagination
el.deploymentsSearchInput.addEventListener("input", debounce(() => {
  state.deployments.search = el.deploymentsSearchInput.value.trim();
  state.deployments.page = 1;
  void loadDeployments();
}));
el.deploymentsStatusFilter.addEventListener("change", () => {
  state.deployments.status = el.deploymentsStatusFilter.value;
  state.deployments.page = 1;
  void loadDeployments();
});
el.deploymentsResetBtn.addEventListener("click", () => {
  el.deploymentsSearchInput.value = "";
  el.deploymentsStatusFilter.value = "";
  state.deployments.search = "";
  state.deployments.status = "";
  state.deployments.page = 1;
  void loadDeployments();
});
el.deploymentsPrevBtn.addEventListener("click", () => {
  if (state.deployments.page > 1) {
    state.deployments.page -= 1;
    void loadDeployments();
  }
});
el.deploymentsNextBtn.addEventListener("click", () => {
  state.deployments.page += 1;
  void loadDeployments();
});

// Forms & Confirm Delete
el.userForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showAlert(el.userFormError, "");

  const displayName = el.userFormName.value.trim();
  const role = el.userFormRole.value;
  const isActive = el.userFormActive.value === "true";

  if (!displayName) {
    showAlert(el.userFormError, "Display name is required.");
    return;
  }

  el.userFormSubmit.disabled = true;
  try {
    if (state.editingUserId) {
      await adminFetchJson(`/api/admin/users/${state.editingUserId}`, {
        method: "PUT",
        body: JSON.stringify({ displayName, role, isActive })
      });
      showToast("User updated.");
    } else {
      const email = el.userFormEmail.value.trim();
      if (!email) {
        showAlert(el.userFormError, "Email address is required.");
        return;
      }
      await adminFetchJson("/api/admin/users", {
        method: "POST",
        body: JSON.stringify({ email, displayName, role, isActive })
      });
      showToast("User created.");
    }
    el.userFormDialog.close();
    await loadUsers();
  } catch (error) {
    showAlert(el.userFormError, error.message || "Unable to save user.");
  } finally {
    el.userFormSubmit.disabled = false;
  }
});

el.projectForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showAlert(el.projectFormError, "");

  const name = el.projectFormName.value.trim();
  const description = el.projectFormDescription.value.trim();
  const ownerId = Number(el.projectFormOwner.value);
  const status = el.projectFormStatus.value;

  if (name.length < 3) {
    showAlert(el.projectFormError, "Project name must be at least 3 characters.");
    return;
  }
  if (!Number.isInteger(ownerId) || ownerId < 1) {
    showAlert(el.projectFormError, "Please select a valid project owner.");
    return;
  }

  el.projectFormSubmit.disabled = true;
  try {
    if (state.editingProjectId) {
      await adminFetchJson(`/api/admin/projects/${encodeURIComponent(state.editingProjectId)}`, {
        method: "PUT",
        body: JSON.stringify({
          name,
          description: description || null,
          ownerId,
          status
        })
      });
      showToast("Project updated.");
    } else {
      const subdomain = el.projectFormSubdomain.value.trim();
      await adminFetchJson("/api/admin/projects", {
        method: "POST",
        body: JSON.stringify({
          name,
          subdomain: subdomain || undefined,
          description: description || null,
          ownerId,
          status
        })
      });
      showToast("Project created.");
    }
    el.projectFormDialog.close();
    await loadProjects();
  } catch (error) {
    showAlert(el.projectFormError, error.message || "Unable to save project.");
  } finally {
    el.projectFormSubmit.disabled = false;
  }
});

el.confirmDeleteSubmit.addEventListener("click", async () => {
  if (!state.pendingDelete) {
    return;
  }
  showAlert(el.confirmDeleteError, "");
  el.confirmDeleteSubmit.disabled = true;
  try {
    await state.pendingDelete();
    state.pendingDelete = null;
    el.confirmDeleteDialog.close();
  } catch (error) {
    showAlert(el.confirmDeleteError, error.message || "Delete operation failed.");
  } finally {
    el.confirmDeleteSubmit.disabled = false;
  }
});

window.addEventListener("resize", () => {
  if (window.innerWidth > 900) {
    closeSidebar();
  }
});

void bootAdminPortal();

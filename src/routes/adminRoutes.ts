import { Router, type Response } from "express";
import {
  checkDatabaseHealth,
  createAdminProject,
  createAdminUser,
  deleteAdminProject,
  deleteAdminUser,
  getAdminOverview,
  getAdminProjectDetails,
  getAdminUserDetails,
  listAdminDeployments,
  listAdminProjects,
  listAdminUsers,
  updateAdminProject,
  updateAdminUser,
  userExistsById
} from "../db/admin.ts";
import { isSubdomainTaken } from "../db/projects.ts";
import { claimInitialAdmin } from "../db/users.ts";
import { requireAdmin, requireAuth, type AuthRequest } from "../middleware/auth.ts";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUBDOMAIN_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESERVED_SUBDOMAINS = new Set([
  "www",
  "app",
  "api",
  "admin",
  "mail",
  "ftp",
  "root",
  "dashboard",
  "static",
  "cdn"
]);

function parsePagination(query: Record<string, unknown>) {
  const pageRaw = query.page !== undefined ? Number(query.page) : 1;
  const pageSizeRaw = query.pageSize !== undefined ? Number(query.pageSize) : 10;
  if (
    !Number.isInteger(pageRaw)
    || !Number.isInteger(pageSizeRaw)
    || pageRaw < 1
    || pageSizeRaw < 1
    || pageSizeRaw > 100
  ) {
    return null;
  }
  return { page: pageRaw, pageSize: pageSizeRaw };
}

function createSubdomainSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  let result = slug.slice(0, 30).replace(/-+$/g, "");
  if (result.length < 3) {
    result = "project";
  }
  return result;
}

export const adminRouter = Router();

// One-time initial administrator claim when no admin exists and ADMIN_EMAIL is not set
adminRouter.post("/bootstrap", requireAuth, async (req: AuthRequest, res: Response) => {
  // Only a verified Firebase identity may claim the first administrator slot.
  // Local password sessions cannot self-promote through this endpoint.
  if (!req.user || req.user.email_verified !== true) {
    res.status(403).json({ status: 403, title: "Verified Firebase email is required for initial administrator setup." });
    return;
  }
  try {
    const result = await claimInitialAdmin(req.dbUser!.id);
    if (!result.claimed) {
      res.status(403).json({
        status: 403,
        title: result.reason || "Initial admin setup is locked."
      });
      return;
    }

    res.json({
      id: result.user!.id,
      email: result.user!.email,
      displayName: result.user!.displayName,
      role: result.user!.role,
      isActive: result.user!.isActive
    });
  } catch (error) {
    console.error("Admin bootstrap failed:", error);
    res.status(500).json({ status: 500, title: "Unable to initialize administrator account." });
  }
});

// Protect all remaining admin endpoints with Firebase Auth + Admin RBAC
adminRouter.use(requireAuth, requireAdmin);

adminRouter.get("/overview", async (_req: AuthRequest, res: Response) => {
  try {
    const overview = await getAdminOverview();
    res.json(overview);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load overview.";
    res.status(500).json({ status: 500, title: message });
  }
});

adminRouter.get("/system", async (_req: AuthRequest, res: Response) => {
  try {
    const dbHealth = await checkDatabaseHealth();
    res.json({
      apiStatus: "healthy",
      databaseStatus: dbHealth.connected ? "connected" : "disconnected",
      dbLatencyMs: dbHealth.latencyMs,
      environment: process.env["NODE_ENV"] || "development",
      nodeVersion: process.version,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      services: [
        {
          name: "Express API Server",
          status: "operational",
          detail: `Running on Node ${process.version}`
        },
        {
          name: "PostgreSQL Database",
          status: dbHealth.connected ? "operational" : "degraded",
          detail: dbHealth.connected
            ? `Connected (${dbHealth.latencyMs ?? 0} ms roundtrip)`
            : "Database connection failed"
        },
        {
          name: "Hosted Sites Runtime",
          status: "operational",
          detail: "Serving static & C#/.NET/SQL project previews at /sites/:subdomain/"
        }
      ]
    });
  } catch (error) {
    console.error("Failed to fetch admin system status:", error);
    res.status(500).json({ status: 500, title: "Unable to inspect system status." });
  }
});

// --- Users Management ---

adminRouter.get("/users", async (req: AuthRequest, res: Response) => {
  const paging = parsePagination(req.query as Record<string, unknown>);
  if (!paging) {
    res.status(400).json({ status: 400, title: "Invalid pagination parameters." });
    return;
  }

  const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;
  const role = typeof req.query.role === "string" ? req.query.role.trim() : undefined;
  const status = typeof req.query.status === "string" ? req.query.status.trim() : undefined;

  try {
    const data = await listAdminUsers({
      ...paging,
      search: search || undefined,
      role,
      status
    });
    res.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load users.";
    res.status(500).json({ status: 500, title: message });
  }
});

adminRouter.get("/users/:id", async (req: AuthRequest, res: Response) => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const userId = Number(rawId);
  if (!Number.isInteger(userId) || userId < 1) {
    res.status(404).json({ status: 404, title: "User not found." });
    return;
  }

  try {
    const details = await getAdminUserDetails(userId);
    if (!details) {
      res.status(404).json({ status: 404, title: "User not found." });
      return;
    }
    res.json(details);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load user details.";
    res.status(500).json({ status: 500, title: message });
  }
});

adminRouter.post("/users", async (req: AuthRequest, res: Response) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
  const role = body.role === "admin" ? "admin" : "user";
  const isActive = typeof body.isActive === "boolean" ? body.isActive : true;

  if (!email || email.length > 160 || !EMAIL_REGEX.test(email)) {
    res.status(400).json({ status: 400, title: "A valid email address is required." });
    return;
  }
  if (!displayName || displayName.length > 80) {
    res.status(400).json({ status: 400, title: "Display name must be 1 to 80 characters." });
    return;
  }

  try {
    const created = await createAdminUser({ email, displayName, role, isActive });
    if (created.conflict) {
      res.status(409).json({ status: 409, title: "A user with this email already exists." });
      return;
    }
    res.status(201).json(created.user);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create user.";
    res.status(500).json({ status: 500, title: message });
  }
});

async function handleUpdateUser(req: AuthRequest, res: Response) {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const userId = Number(rawId);
  if (!Number.isInteger(userId) || userId < 1) {
    res.status(404).json({ status: 404, title: "User not found." });
    return;
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const displayName =
    typeof body.displayName === "string" ? body.displayName.trim() : undefined;
  const role = body.role === "admin" || body.role === "user" ? body.role : undefined;
  const isActive = typeof body.isActive === "boolean" ? body.isActive : undefined;

  if (body.role !== undefined && role === undefined) {
    res.status(400).json({ status: 400, title: "Role must be 'user' or 'admin'." });
    return;
  }
  if (displayName !== undefined && (displayName.length < 1 || displayName.length > 80)) {
    res.status(400).json({ status: 400, title: "Display name must be 1 to 80 characters." });
    return;
  }

  if (userId === req.dbUser!.id) {
    if (role === "user") {
      res.status(400).json({ status: 400, title: "You cannot remove your own admin role." });
      return;
    }
    if (isActive === false) {
      res.status(400).json({ status: 400, title: "You cannot deactivate your own account." });
      return;
    }
  }

  try {
    const updated = await updateAdminUser(userId, { displayName, role, isActive });
    if (!updated) {
      res.status(404).json({ status: 404, title: "User not found." });
      return;
    }
    res.json(updated);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update user.";
    res.status(500).json({ status: 500, title: message });
  }
}

adminRouter.put("/users/:id", handleUpdateUser);
adminRouter.patch("/users/:id", handleUpdateUser);

adminRouter.delete("/users/:id", async (req: AuthRequest, res: Response) => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const userId = Number(rawId);
  if (!Number.isInteger(userId) || userId < 1) {
    res.status(404).json({ status: 404, title: "User not found." });
    return;
  }

  if (userId === req.dbUser!.id) {
    res.status(400).json({ status: 400, title: "You cannot delete your own account." });
    return;
  }

  try {
    const deleted = await deleteAdminUser(userId);
    if (!deleted) {
      res.status(404).json({ status: 404, title: "User not found." });
      return;
    }
    res.status(204).send();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to delete user.";
    res.status(500).json({ status: 500, title: message });
  }
});

// --- Projects Management ---

adminRouter.get("/projects", async (req: AuthRequest, res: Response) => {
  const paging = parsePagination(req.query as Record<string, unknown>);
  if (!paging) {
    res.status(400).json({ status: 400, title: "Invalid pagination parameters." });
    return;
  }

  const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;
  const status = typeof req.query.status === "string" ? req.query.status.trim() : undefined;

  try {
    const data = await listAdminProjects({
      ...paging,
      search: search || undefined,
      status
    });
    res.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load projects.";
    res.status(500).json({ status: 500, title: message });
  }
});

adminRouter.get("/projects/:id", async (req: AuthRequest, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!id || !UUID_REGEX.test(id)) {
    res.status(404).json({ status: 404, title: "Project not found." });
    return;
  }

  try {
    const details = await getAdminProjectDetails(id);
    if (!details) {
      res.status(404).json({ status: 404, title: "Project not found." });
      return;
    }
    res.json(details);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load project details.";
    res.status(500).json({ status: 500, title: message });
  }
});

adminRouter.post("/projects", async (req: AuthRequest, res: Response) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() || null : null;
  const rawSubdomain = typeof body.subdomain === "string" ? body.subdomain.trim() : "";
  const ownerId = body.ownerId !== undefined ? Number(body.ownerId) : req.dbUser!.id;
  const status = body.status === "Live" ? "Live" : "Draft";

  if (name.length < 3 || name.length > 60) {
    res.status(400).json({ status: 400, title: "Name must be between 3 and 60 characters." });
    return;
  }
  if (description && description.length > 500) {
    res.status(400).json({ status: 400, title: "Description must be 500 characters or fewer." });
    return;
  }
  if (!Number.isInteger(ownerId) || ownerId < 1) {
    res.status(400).json({ status: 400, title: "Valid owner user ID is required." });
    return;
  }

  let subdomain = rawSubdomain || createSubdomainSlug(name);
  if (rawSubdomain) {
    if (
      rawSubdomain.length < 3
      || rawSubdomain.length > 30
      || !SUBDOMAIN_REGEX.test(rawSubdomain)
    ) {
      res.status(400).json({
        status: 400,
        title: "Subdomain must be 3-30 lowercase letters, numbers, and hyphens."
      });
      return;
    }
    if (RESERVED_SUBDOMAINS.has(rawSubdomain)) {
      res.status(400).json({ status: 400, title: "That subdomain is reserved." });
      return;
    }
  } else {
    if (RESERVED_SUBDOMAINS.has(subdomain)) {
      subdomain = `${subdomain}-site`;
    }
    let attempt = 1;
    while (await isSubdomainTaken(subdomain)) {
      const suffix = String(++attempt);
      subdomain = `${subdomain.slice(0, 30 - suffix.length).replace(/-+$/g, "")}${suffix}`;
    }
  }

  try {
    if (!(await userExistsById(ownerId))) {
      res.status(400).json({ status: 400, title: "Selected project owner does not exist." });
      return;
    }

    const result = await createAdminProject({
      ownerId,
      name,
      description,
      subdomain,
      status
    });
    if (result.conflict) {
      res.status(409).json({ status: 409, title: "The requested subdomain is already taken." });
      return;
    }

    const details = await getAdminProjectDetails(result.project!.id);
    res.status(201).json(details ?? result.project);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create project.";
    res.status(500).json({ status: 500, title: message });
  }
});

async function handleUpdateProject(req: AuthRequest, res: Response) {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!id || !UUID_REGEX.test(id)) {
    res.status(404).json({ status: 404, title: "Project not found." });
    return;
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const name = typeof body.name === "string" ? body.name.trim() : undefined;
  const description =
    body.description === null
      ? null
      : typeof body.description === "string"
        ? body.description.trim() || null
        : undefined;
  const status = body.status === "Live" || body.status === "Draft" ? body.status : undefined;
  const ownerId = body.ownerId !== undefined ? Number(body.ownerId) : undefined;

  if (name !== undefined && (name.length < 3 || name.length > 60)) {
    res.status(400).json({ status: 400, title: "Name must be between 3 and 60 characters." });
    return;
  }
  if (description && description.length > 500) {
    res.status(400).json({ status: 400, title: "Description must be 500 characters or fewer." });
    return;
  }
  if (body.status !== undefined && status === undefined) {
    res.status(400).json({ status: 400, title: "Status must be 'Draft' or 'Live'." });
    return;
  }
  if (ownerId !== undefined && (!Number.isInteger(ownerId) || ownerId < 1)) {
    res.status(400).json({ status: 400, title: "Invalid owner ID." });
    return;
  }

  try {
    if (ownerId !== undefined && !(await userExistsById(ownerId))) {
      res.status(400).json({ status: 400, title: "Selected project owner does not exist." });
      return;
    }

    const updated = await updateAdminProject(id, { name, description, status, ownerId });
    if (!updated) {
      res.status(404).json({ status: 404, title: "Project not found." });
      return;
    }

    const details = await getAdminProjectDetails(id);
    res.json(details ?? updated);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update project.";
    res.status(500).json({ status: 500, title: message });
  }
}

adminRouter.put("/projects/:id", handleUpdateProject);
adminRouter.patch("/projects/:id", handleUpdateProject);

adminRouter.delete("/projects/:id", async (req: AuthRequest, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!id || !UUID_REGEX.test(id)) {
    res.status(404).json({ status: 404, title: "Project not found." });
    return;
  }

  try {
    const deleted = await deleteAdminProject(id);
    if (!deleted) {
      res.status(404).json({ status: 404, title: "Project not found." });
      return;
    }
    res.status(204).send();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to delete project.";
    res.status(500).json({ status: 500, title: message });
  }
});

// --- Deployments Management ---

adminRouter.get("/deployments", async (req: AuthRequest, res: Response) => {
  const paging = parsePagination(req.query as Record<string, unknown>);
  if (!paging) {
    res.status(400).json({ status: 400, title: "Invalid pagination parameters." });
    return;
  }

  const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;
  const status = typeof req.query.status === "string" ? req.query.status.trim() : undefined;

  try {
    const data = await listAdminDeployments({
      ...paging,
      search: search || undefined,
      status
    });
    res.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load deployments.";
    res.status(500).json({ status: 500, title: message });
  }
});

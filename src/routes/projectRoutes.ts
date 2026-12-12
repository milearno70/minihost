import crypto from "node:crypto";
import { Router, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../auth.js";
import { store, type ProjectRecord } from "../store.js";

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

const SUBDOMAIN_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createSubdomain(name: string): string {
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

function addSuffix(subdomain: string, attempt: number): string {
  if (attempt === 0) {
    return subdomain;
  }

  const suffix = String(attempt + 1);
  const prefixLength = Math.min(subdomain.length, 30 - suffix.length);
  return `${subdomain.slice(0, prefixLength).replace(/-+$/g, "")}${suffix}`;
}

function isSubdomainTaken(subdomain: string): boolean {
  for (const project of store.projectsById.values()) {
    if (project.subdomain === subdomain) {
      return true;
    }
  }
  return false;
}

export function createProjectRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get("/", (req: AuthenticatedRequest, res: Response) => {
    const pageRaw = req.query.page !== undefined ? Number(req.query.page) : 1;
    const pageSizeRaw = req.query.pageSize !== undefined ? Number(req.query.pageSize) : 20;
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";

    if (
      !Number.isInteger(pageRaw)
      || !Number.isInteger(pageSizeRaw)
      || pageRaw < 1
      || pageSizeRaw < 1
      || pageSizeRaw > 100
    ) {
      res.status(400).json({ status: 400, title: "Invalid pagination parameters." });
      return;
    }

    const ownerId = req.user!.id;
    let projects = Array.from(store.projectsById.values()).filter(
      (project) => project.ownerId === ownerId
    );

    if (search) {
      projects = projects.filter((project) => project.name.toLowerCase().includes(search));
    }

    projects.sort((a, b) => {
      const dateDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (dateDiff !== 0) {
        return dateDiff;
      }
      return a.id.localeCompare(b.id);
    });

    const start = (pageRaw - 1) * pageSizeRaw;
    res.json(projects.slice(start, start + pageSizeRaw));
  });

  router.get("/:id", (req: AuthenticatedRequest, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !UUID_REGEX.test(id)) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    const project = store.projectsById.get(id);
    if (!project || project.ownerId !== req.user!.id) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    res.json(project);
  });

  router.post("/", (req: AuthenticatedRequest, res: Response) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const rawName = typeof body.name === "string" ? body.name : "";
    const rawDescription = typeof body.description === "string" ? body.description : null;
    const rawSubdomain = typeof body.subdomain === "string" ? body.subdomain : null;

    const name = rawName.trim();
    const errors: Record<string, string[]> = {};

    if (name.length < 3 || name.length > 60) {
      errors.Name = ["Name must be between 3 and 60 characters."];
    }

    if (rawDescription !== null && rawDescription.length > 500) {
      errors.Description = ["Description must be 500 characters or fewer."];
    }

    const requestedSubdomain = rawSubdomain && rawSubdomain.trim() ? rawSubdomain.trim() : null;
    if (requestedSubdomain !== null) {
      if (requestedSubdomain.length < 3 || requestedSubdomain.length > 30 || !SUBDOMAIN_REGEX.test(requestedSubdomain)) {
        errors.Subdomain = [
          "Subdomain must be 3-30 characters of lowercase letters, numbers, and hyphens."
        ];
      }
    }

    if (Object.keys(errors).length > 0) {
      res.status(400).json({
        status: 400,
        title: "One or more validation errors occurred.",
        errors
      });
      return;
    }

    if (requestedSubdomain !== null && RESERVED_SUBDOMAINS.has(requestedSubdomain)) {
      res.status(400).json({ status: 400, title: "The requested subdomain is reserved." });
      return;
    }

    let baseSubdomain = requestedSubdomain ?? createSubdomain(name);
    if (requestedSubdomain === null && RESERVED_SUBDOMAINS.has(baseSubdomain)) {
      baseSubdomain = `${baseSubdomain}-site`;
    }

    let chosenSubdomain: string | null = null;
    const maxAttempts = requestedSubdomain === null ? 1000 : 1;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const candidate = requestedSubdomain ?? addSuffix(baseSubdomain, attempt);
      if (!isSubdomainTaken(candidate)) {
        chosenSubdomain = candidate;
        break;
      }
      if (requestedSubdomain !== null) {
        res.status(409).json({ status: 409, title: "The requested subdomain is unavailable." });
        return;
      }
    }

    if (!chosenSubdomain) {
      res.status(409).json({ status: 409, title: "The requested subdomain is unavailable." });
      return;
    }

    const now = new Date().toISOString();
    const project: ProjectRecord = {
      id: crypto.randomUUID(),
      ownerId: req.user!.id,
      name,
      description: rawDescription ? rawDescription.trim() || null : null,
      sourceType: "Zip",
      repositoryUrl: null,
      detectedRuntime: null,
      subdomain: chosenSubdomain,
      status: "Draft",
      createdAt: now,
      updatedAt: now
    };

    store.projectsById.set(project.id, project);

    const resource = req.baseUrl.startsWith("/api/websites") ? "websites" : "projects";
    res.location(`/api/${resource}/${project.id}`).status(201).json(project);
  });

  router.put("/:id", (req: AuthenticatedRequest, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !UUID_REGEX.test(id)) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    const project = store.projectsById.get(id);
    if (!project || project.ownerId !== req.user!.id) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const rawName = typeof body.name === "string" ? body.name : "";
    const rawDescription = typeof body.description === "string" ? body.description : null;
    const name = rawName.trim();

    const errors: Record<string, string[]> = {};
    if (name.length < 3 || name.length > 60) {
      errors.Name = ["Name must be between 3 and 60 characters."];
    }
    if (rawDescription !== null && rawDescription.length > 500) {
      errors.Description = ["Description must be 500 characters or fewer."];
    }

    if (Object.keys(errors).length > 0) {
      res.status(400).json({
        status: 400,
        title: "One or more validation errors occurred.",
        errors
      });
      return;
    }

    project.name = name;
    project.description = rawDescription ? rawDescription.trim() || null : null;
    project.updatedAt = new Date().toISOString();

    res.json(project);
  });

  router.delete("/:id", (req: AuthenticatedRequest, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !UUID_REGEX.test(id)) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    const project = store.projectsById.get(id);
    if (!project || project.ownerId !== req.user!.id) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    store.projectsById.delete(id);
    res.status(204).send();
  });

  return router;
}

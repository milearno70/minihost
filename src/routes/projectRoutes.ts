import { Router, type Response } from "express";
import {
  deleteSiteFile,
  deployProjectSite,
  isValidHostingDuration,
  listDeployments,
  listRecentDeploymentsForOwner,
  listSiteFiles,
  seedStarterSiteFiles,
  unpublishProjectSite,
  updateProjectHostingDuration,
  upsertSiteFile
} from "../db/files.ts";
import {
  createProject,
  deleteProject,
  getProjectById,
  isSubdomainTaken,
  listProjects,
  updateProject,
  type DbProject
} from "../db/projects.ts";
import { requireAuth, type AuthRequest } from "../middleware/auth.ts";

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

function toProjectResponse(project: DbProject) {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    sourceType: project.sourceType,
    repositoryUrl: project.repositoryUrl,
    detectedRuntime: project.detectedRuntime,
    subdomain: project.subdomain,
    status: project.status,
    expiresAt: project.expiresAt,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt
  };
}

export function createProjectRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get("/", async (req: AuthRequest, res: Response) => {
    const pageRaw = req.query.page !== undefined ? Number(req.query.page) : 1;
    const pageSizeRaw = req.query.pageSize !== undefined ? Number(req.query.pageSize) : 20;
    const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;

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

    try {
      const rows = await listProjects(req.dbUser!.id, pageRaw, pageSizeRaw, search || undefined);
      res.json(rows.map(toProjectResponse));
    } catch (error) {
      console.error("Failed to list websites:", error);
      const message = error instanceof Error ? error.message : "Unable to load websites.";
      res.status(500).json({ status: 500, title: message });
    }
  });

  router.get("/activity/recent", async (req: AuthRequest, res: Response) => {
    try {
      const recent = await listRecentDeploymentsForOwner(req.dbUser!.id);
      res.json(recent);
    } catch (error) {
      console.error("Failed to load recent deployment activity:", error);
      const message = error instanceof Error ? error.message : "Unable to load activity.";
      res.status(500).json({ status: 500, title: message });
    }
  });

  router.get("/:id", async (req: AuthRequest, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !UUID_REGEX.test(id)) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    try {
      const project = await getProjectById(req.dbUser!.id, id);
      if (!project) {
        res.status(404).json({ status: 404, title: "Website not found." });
        return;
      }

      res.json(toProjectResponse(project));
    } catch (error) {
      console.error("Failed to load website details:", error);
      const message = error instanceof Error ? error.message : "Unable to load website details.";
      res.status(500).json({ status: 500, title: message });
    }
  });

  router.post("/", async (req: AuthRequest, res: Response) => {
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
      if (
        requestedSubdomain.length < 3
        || requestedSubdomain.length > 30
        || !SUBDOMAIN_REGEX.test(requestedSubdomain)
      ) {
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

    try {
      const description = rawDescription ? rawDescription.trim() || null : null;
      const maxAttempts = requestedSubdomain === null ? 1000 : 1;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const candidate = requestedSubdomain ?? addSuffix(baseSubdomain, attempt);
        if (await isSubdomainTaken(candidate)) {
          if (requestedSubdomain !== null) {
            res.status(409).json({ status: 409, title: "The requested subdomain is unavailable." });
            return;
          }
          continue;
        }

        const result = await createProject(req.dbUser!.id, {
          name,
          description,
          subdomain: candidate
        });

        if (result.conflict) {
          if (requestedSubdomain !== null) {
            res.status(409).json({ status: 409, title: "The requested subdomain is unavailable." });
            return;
          }
          continue;
        }

        const project = result.project!;
        const resource = req.baseUrl.startsWith("/api/websites") ? "websites" : "projects";
        res.location(`/api/${resource}/${project.id}`).status(201).json(toProjectResponse(project));
        return;
      }

      res.status(409).json({ status: 409, title: "The requested subdomain is unavailable." });
    } catch (error) {
      console.error("Failed to create website:", error);
      const message = error instanceof Error ? error.message : "Unable to create website.";
      res.status(500).json({ status: 500, title: message });
    }
  });

  router.put("/:id", async (req: AuthRequest, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !UUID_REGEX.test(id)) {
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

    try {
      const updated = await updateProject(req.dbUser!.id, id, {
        name,
        description: rawDescription ? rawDescription.trim() || null : null
      });

      if (!updated) {
        res.status(404).json({ status: 404, title: "Website not found." });
        return;
      }

      res.json(toProjectResponse(updated));
    } catch (error) {
      console.error("Failed to update website:", error);
      const message = error instanceof Error ? error.message : "Unable to update website.";
      res.status(500).json({ status: 500, title: message });
    }
  });

  router.delete("/:id", async (req: AuthRequest, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !UUID_REGEX.test(id)) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    try {
      const deleted = await deleteProject(req.dbUser!.id, id);
      if (!deleted) {
        res.status(404).json({ status: 404, title: "Website not found." });
        return;
      }

      res.status(204).send();
    } catch (error) {
      console.error("Failed to delete website:", error);
      const message = error instanceof Error ? error.message : "Unable to delete website.";
      res.status(500).json({ status: 500, title: message });
    }
  });

  // --- File Manager & Deployment Routes ---

  router.get("/:id/files", async (req: AuthRequest, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !UUID_REGEX.test(id)) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    try {
      const project = await getProjectById(req.dbUser!.id, id);
      if (!project) {
        res.status(404).json({ status: 404, title: "Website not found." });
        return;
      }

      const [files, deploymentsList] = await Promise.all([
        listSiteFiles(project.id),
        listDeployments(project.id)
      ]);

      res.json({
        website: toProjectResponse(project),
        files,
        deployments: deploymentsList.map((d) => ({
          id: d.id,
          version: d.version,
          status: d.status,
          url: d.url,
          fileCount: d.fileCount,
          totalBytes: d.totalBytes,
          createdAt: d.createdAt
        }))
      });
    } catch (error) {
      console.error("Failed to list website files:", error);
      const message = error instanceof Error ? error.message : "Unable to load website files.";
      res.status(500).json({ status: 500, title: message });
    }
  });

  router.put("/:id/files", async (req: AuthRequest, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !UUID_REGEX.test(id)) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const filePath = typeof body.path === "string" ? body.path : "";
    const content = typeof body.content === "string" ? body.content : "";

    try {
      const project = await getProjectById(req.dbUser!.id, id);
      if (!project) {
        res.status(404).json({ status: 404, title: "Website not found." });
        return;
      }

      const result = await upsertSiteFile(project.id, filePath, content);
      if (result.error) {
        res.status(result.status ?? 400).json({ status: result.status ?? 400, title: result.error });
        return;
      }

      res.json(result.file);
    } catch (error) {
      console.error("Failed to save website file:", error);
      const message = error instanceof Error ? error.message : "Unable to save file.";
      res.status(500).json({ status: 500, title: message });
    }
  });

  router.post("/:id/files/starter", async (req: AuthRequest, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !UUID_REGEX.test(id)) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    const template =
      req.body && typeof req.body === "object" && req.body.template === "csharp"
        ? "csharp"
        : "static";

    try {
      const project = await getProjectById(req.dbUser!.id, id);
      if (!project) {
        res.status(404).json({ status: 404, title: "Website not found." });
        return;
      }

      const files = await seedStarterSiteFiles(
        project.id,
        project.name,
        project.description,
        template
      );
      res.json({ files });
    } catch (error) {
      console.error("Failed to create starter files:", error);
      const message = error instanceof Error ? error.message : "Unable to create starter files.";
      res.status(500).json({ status: 500, title: message });
    }
  });

  router.delete("/:id/files/:fileId", async (req: AuthRequest, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const fileId = Array.isArray(req.params.fileId) ? req.params.fileId[0] : req.params.fileId;
    if (!id || !UUID_REGEX.test(id) || !fileId || !UUID_REGEX.test(fileId)) {
      res.status(404).json({ status: 404, title: "File not found." });
      return;
    }

    try {
      const project = await getProjectById(req.dbUser!.id, id);
      if (!project) {
        res.status(404).json({ status: 404, title: "Website not found." });
        return;
      }

      const deleted = await deleteSiteFile(project.id, fileId);
      if (!deleted) {
        res.status(404).json({ status: 404, title: "File not found." });
        return;
      }

      res.status(204).send();
    } catch (error) {
      console.error("Failed to delete website file:", error);
      const message = error instanceof Error ? error.message : "Unable to delete file.";
      res.status(500).json({ status: 500, title: message });
    }
  });

  router.post("/:id/deploy", async (req: AuthRequest, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !UUID_REGEX.test(id)) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    const rawDuration =
      req.body && typeof req.body === "object" ? req.body.duration : undefined;
    const duration = isValidHostingDuration(rawDuration) ? rawDuration : "7d";

    try {
      const project = await getProjectById(req.dbUser!.id, id);
      if (!project) {
        res.status(404).json({ status: 404, title: "Website not found." });
        return;
      }

      const result = await deployProjectSite(project.id, project.subdomain, duration);
      if (result.error) {
        res.status(result.status ?? 400).json({ status: result.status ?? 400, title: result.error });
        return;
      }

      const updatedProject = await getProjectById(req.dbUser!.id, id);
      const d = result.deployment!;
      res.status(201).json({
        website: updatedProject ? toProjectResponse(updatedProject) : toProjectResponse(project),
        deployment: {
          id: d.id,
          version: d.version,
          status: d.status,
          url: d.url,
          fileCount: d.fileCount,
          totalBytes: d.totalBytes,
          createdAt: d.createdAt
        }
      });
    } catch (error) {
      console.error("Failed to deploy website:", error);
      const message = error instanceof Error ? error.message : "Unable to deploy website.";
      res.status(500).json({ status: 500, title: message });
    }
  });

  router.post("/:id/duration", async (req: AuthRequest, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !UUID_REGEX.test(id)) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    const rawDuration =
      req.body && typeof req.body === "object" ? req.body.duration : undefined;
    if (!isValidHostingDuration(rawDuration)) {
      res.status(400).json({ status: 400, title: "Invalid hosting duration." });
      return;
    }

    try {
      const project = await getProjectById(req.dbUser!.id, id);
      if (!project) {
        res.status(404).json({ status: 404, title: "Website not found." });
        return;
      }

      await updateProjectHostingDuration(project.id, rawDuration);
      const updatedProject = await getProjectById(req.dbUser!.id, id);
      res.json({ website: toProjectResponse(updatedProject ?? project) });
    } catch (error) {
      console.error("Failed to update hosting duration:", error);
      const message = error instanceof Error ? error.message : "Unable to update hosting duration.";
      res.status(500).json({ status: 500, title: message });
    }
  });

  router.post("/:id/unpublish", async (req: AuthRequest, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id || !UUID_REGEX.test(id)) {
      res.status(404).json({ status: 404, title: "Website not found." });
      return;
    }

    try {
      const project = await getProjectById(req.dbUser!.id, id);
      if (!project) {
        res.status(404).json({ status: 404, title: "Website not found." });
        return;
      }

      await unpublishProjectSite(project.id);
      const updatedProject = await getProjectById(req.dbUser!.id, id);
      res.json({ website: toProjectResponse(updatedProject ?? project) });
    } catch (error) {
      console.error("Failed to stop website:", error);
      const message = error instanceof Error ? error.message : "Unable to stop website.";
      res.status(500).json({ status: 500, title: message });
    }
  });

  return router;
}

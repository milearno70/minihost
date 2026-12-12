import { Router, type Request, type Response } from "express";
import { getLiveSnapshotBySubdomain } from "../db/files.ts";
import { parseCSharpProject, renderCSharpPreviewHtml } from "../lib/csharpRunner.ts";

const SUBDOMAIN_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const sitesRouter = Router();

sitesRouter.get("/:subdomain", (req: Request, res: Response) => {
  const subdomain = Array.isArray(req.params.subdomain)
    ? req.params.subdomain[0]
    : req.params.subdomain;

  if (!subdomain || !SUBDOMAIN_REGEX.test(subdomain)) {
    res.status(404).send("Site not found");
    return;
  }

  if (!req.originalUrl.endsWith("/")) {
    res.redirect(302, `/sites/${subdomain}/`);
    return;
  }

  void serveSiteRequest(subdomain, "", res);
});

sitesRouter.get("/:subdomain/{*filepath}", (req: Request, res: Response) => {
  const subdomain = Array.isArray(req.params.subdomain)
    ? req.params.subdomain[0]
    : req.params.subdomain;

  if (!subdomain || !SUBDOMAIN_REGEX.test(subdomain)) {
    res.status(404).send("Site not found");
    return;
  }

  const rawPathParam = req.params.filepath;
  const joinedPath = Array.isArray(rawPathParam) ? rawPathParam.join("/") : rawPathParam || "";
  const requestedPath = joinedPath.replace(/^\/+/, "");

  void serveSiteRequest(subdomain, requestedPath, res);
});

function setSandboxHeaders(res: Response) {
  // Isolate hosted user content in a sandboxed opaque origin so uploaded scripts cannot access the MiniHost control panel
  res.setHeader("Content-Security-Policy", "sandbox allow-scripts allow-forms allow-popups");
  res.setHeader("X-Content-Type-Options", "nosniff");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderExpiredSiteHtml(projectName: string, expiresAt: Date): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(projectName)} — Hosting Expired</title>
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; font-family: Inter, system-ui, sans-serif; background: #0f172a; color: #f8fafc; }
      .card { max-width: 520px; padding: 32px; border-radius: 16px; background: #1e293b; border: 1px solid rgba(255,255,255,0.12); text-align: center; }
      .badge { display: inline-block; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; color: #fca5a5; background: rgba(239,68,68,0.18); }
      h1 { margin: 14px 0 8px; font-size: 24px; }
      p { margin: 0; color: #cbd5e1; line-height: 1.6; font-size: 15px; }
    </style>
  </head>
  <body>
    <main class="card">
      <span class="badge">Hosting period ended</span>
      <h1>${escapeHtml(projectName)}</h1>
      <p>This temporary MiniHost preview expired on ${escapeHtml(expiresAt.toUTCString())}. The owner can extend its duration anytime from the MiniHost dashboard.</p>
    </main>
  </body>
</html>`;
}

async function serveSiteRequest(subdomain: string, requestedPath: string, res: Response) {
  try {
    const snapshot = await getLiveSnapshotBySubdomain(subdomain);
    if (!snapshot) {
      res.status(404).type("text/plain").send("Website is not deployed or does not exist.");
      return;
    }

    if (snapshot.status === "expired") {
      setSandboxHeaders(res);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.status(410).send(renderExpiredSiteHtml(snapshot.projectName, snapshot.expiresAt));
      return;
    }

    const normalizedRel = requestedPath || "index.html";

    // Check C# Minimal API routes and static files when applicable
    const isCSharpRuntime = Boolean(snapshot.detectedRuntime?.startsWith("C#"));
    if (isCSharpRuntime) {
      const parsed = parseCSharpProject(snapshot.files);
      const routeTarget = `/${requestedPath}`;
      const matchedRoute = parsed.routes.find(
        (r) => r.method === "GET" && r.path.toLowerCase() === routeTarget.toLowerCase()
      );

      if (matchedRoute) {
        setSandboxHeaders(res);
        res.setHeader("Content-Type", matchedRoute.contentType);
        res.status(matchedRoute.statusCode).send(matchedRoute.body);
        return;
      }

      const staticMatch = snapshot.files.find(
        (item) => item.path === normalizedRel || item.path === `wwwroot/${normalizedRel}`
      );
      if (staticMatch) {
        setSandboxHeaders(res);
        res.setHeader("Content-Type", staticMatch.mimeType);
        res.status(200).send(staticMatch.content);
        return;
      }

      if (!requestedPath) {
        setSandboxHeaders(res);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.status(200).send(
          renderCSharpPreviewHtml(
            subdomain,
            parsed,
            snapshot.files,
            snapshot.detectedRuntime || "C# / .NET"
          )
        );
        return;
      }

      res.status(404).type("text/plain").send("Endpoint or file not found.");
      return;
    }

    const file = snapshot.files.find((item) => item.path === normalizedRel);
    if (!file) {
      if (!requestedPath) {
        const parsed = parseCSharpProject(snapshot.files);
        setSandboxHeaders(res);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.status(200).send(
          renderCSharpPreviewHtml(
            subdomain,
            parsed,
            snapshot.files,
            snapshot.detectedRuntime || "Code Project"
          )
        );
        return;
      }
      res.status(404).type("text/plain").send("File not found.");
      return;
    }

    setSandboxHeaders(res);
    res.setHeader("Content-Type", file.mimeType);
    res.status(200).send(file.content);
  } catch (error) {
    console.error("Error serving live website:", error);
    res.status(500).type("text/plain").send("Unable to serve hosted website.");
  }
}

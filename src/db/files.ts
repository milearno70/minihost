import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "./index.ts";
import { deployments, projects, siteFiles } from "./schema.ts";

export type DbSiteFile = typeof siteFiles.$inferSelect;
export type DbDeployment = typeof deployments.$inferSelect;

export interface SnapshotFile {
  path: string;
  content: string;
  mimeType: string;
}

const MAX_FILE_BYTES = 512 * 1024;
const MAX_FILES_PER_SITE = 100;
const MAX_SITE_BYTES = 5 * 1024 * 1024;
export const BINARY_CONTENT_PREFIX = "__MINIHOST_BASE64_V1__:";

export const HOSTING_DURATIONS = ["1h", "24h", "3d", "7d", "30d", "never"] as const;
export type HostingDuration = (typeof HOSTING_DURATIONS)[number];

export function isValidHostingDuration(value: unknown): value is HostingDuration {
  return typeof value === "string" && (HOSTING_DURATIONS as readonly string[]).includes(value);
}

export function computeExpiresAt(duration: HostingDuration = "7d"): Date | null {
  const now = Date.now();
  switch (duration) {
    case "1h":
      return new Date(now + 60 * 60 * 1000);
    case "24h":
      return new Date(now + 24 * 60 * 60 * 1000);
    case "3d":
      return new Date(now + 3 * 24 * 60 * 60 * 1000);
    case "7d":
      return new Date(now + 7 * 24 * 60 * 60 * 1000);
    case "30d":
      return new Date(now + 30 * 24 * 60 * 60 * 1000);
    case "never":
      return null;
  }
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".eot": "application/vnd.ms-fontobject",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".sql": "text/plain; charset=utf-8",
  ".ts": "text/plain; charset=utf-8",
  ".tsx": "text/plain; charset=utf-8",
  ".jsx": "text/plain; charset=utf-8",
  ".cs": "text/plain; charset=utf-8",
  ".csproj": "application/xml; charset=utf-8",
  ".cshtml": "text/html; charset=utf-8",
  ".razor": "text/html; charset=utf-8",
  ".sln": "text/plain; charset=utf-8",
  ".config": "application/xml; charset=utf-8",
  ".resx": "application/xml; charset=utf-8",
  ".xaml": "application/xml; charset=utf-8",
  ".settings": "application/xml; charset=utf-8",
  ".py": "text/plain; charset=utf-8",
  ".java": "text/plain; charset=utf-8",
  ".c": "text/plain; charset=utf-8",
  ".cpp": "text/plain; charset=utf-8",
  ".h": "text/plain; charset=utf-8",
  ".hpp": "text/plain; charset=utf-8",
  ".php": "text/plain; charset=utf-8",
  ".yaml": "text/plain; charset=utf-8",
  ".yml": "text/plain; charset=utf-8"
};

export function normalizeSiteFilePath(rawPath: string): { path: string; mimeType: string } | null {
  if (typeof rawPath !== "string" || rawPath.includes("\0") || rawPath.includes("\\")) {
    return null;
  }

  const trimmed = rawPath.trim().replace(/^\/+/, "");
  if (!trimmed || trimmed.length > 200 || trimmed.endsWith("/")) {
    return null;
  }

  const segments = trimmed.split("/");
  for (const segment of segments) {
    if (!segment || segment === "." || segment === ".." || segment.trim() !== segment) {
      return null;
    }
    if (!/^[a-zA-Z0-9._ -]+$/.test(segment)) {
      return null;
    }
  }

  const normalized = segments.join("/");
  const fileName = segments[segments.length - 1]!;
  const dotIndex = fileName.lastIndexOf(".");
  if (dotIndex <= 0) {
    return null;
  }

  const ext = fileName.slice(dotIndex).toLowerCase();
  const mimeType = MIME_TYPES[ext];
  if (!mimeType) {
    return null;
  }

  return { path: normalized, mimeType };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function detectRuntimeFromFiles(files: Array<{ path: string; content?: string }>): string {
  const lowerPaths = files.map((f) => f.path.toLowerCase());
  const hasCSharp = lowerPaths.some(
    (p) =>
      p.endsWith(".cs")
      || p.endsWith(".csproj")
      || p.endsWith(".sln")
      || p.endsWith(".cshtml")
      || p.endsWith(".razor")
      || p.endsWith(".resx")
      || p.endsWith(".xaml")
  );

  if (hasCSharp) {
    const combinedContent = files.map((f) => f.content || "").join("\n");
    const isWinForms =
      lowerPaths.some((p) => p.endsWith(".resx") || p.endsWith(".designer.cs"))
      || /System\.Windows\.Forms|Application\.Run\(|InitializeComponent\(/i.test(combinedContent);
    if (isWinForms) {
      return "C# / Windows Forms (.NET)";
    }
    const isWpf =
      lowerPaths.some((p) => p.endsWith(".xaml"))
      || /System\.Windows\.Window|InitializeComponent\(\)/.test(combinedContent);
    if (isWpf) {
      return "C# / WPF (.NET)";
    }
    const isAspNet =
      lowerPaths.some((p) => p.endsWith(".cshtml") || p.endsWith(".razor"))
      || /WebApplication\.CreateBuilder|app\.MapGet\(/i.test(combinedContent);
    if (isAspNet) {
      return "C# / ASP.NET Core";
    }
    return "C# / .NET";
  }

  if (lowerPaths.some((p) => p.endsWith(".html") || p.endsWith(".htm"))) {
    return "Static HTML/CSS/JS";
  }
  if (lowerPaths.some((p) => p.endsWith(".sql"))) {
    return "SQL Script";
  }
  if (lowerPaths.some((p) => p.endsWith(".py"))) {
    return "Python";
  }
  if (lowerPaths.some((p) => p.endsWith(".java"))) {
    return "Java";
  }
  return "Code Project";
}

export async function listSiteFiles(projectId: string): Promise<DbSiteFile[]> {
  try {
    return await db
      .select()
      .from(siteFiles)
      .where(eq(siteFiles.projectId, projectId))
      .orderBy(asc(siteFiles.path));
  } catch (error) {
    console.error("Database listSiteFiles query failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function upsertSiteFile(
  projectId: string,
  rawPath: string,
  content: string
): Promise<{ file?: DbSiteFile; error?: string; status?: number }> {
  const normalized = normalizeSiteFilePath(rawPath);
  if (!normalized) {
    return {
      status: 400,
      error:
        "Invalid file path or extension. Supported: .html, .css, .js, .ts, .json, .cs, .csproj, .sln, .resx, .xaml, .config, .sql, .py, .java, .md, .txt."
    };
  }

  const isBinary = content.startsWith(BINARY_CONTENT_PREFIX);
  const encodedPayload = isBinary ? content.slice(BINARY_CONTENT_PREFIX.length) : "";
  const binaryBuffer = isBinary ? Buffer.from(encodedPayload, "base64") : null;
  if (isBinary && (
    !encodedPayload
    || binaryBuffer!.toString("base64").replace(/=+$/g, "") !== encodedPayload.replace(/=+$/g, "")
  )) {
    return { status: 400, error: "Invalid base64 asset content." };
  }
  const sizeBytes = isBinary ? binaryBuffer!.byteLength : Buffer.byteLength(content, "utf8");
  if (sizeBytes > MAX_FILE_BYTES) {
    return { status: 400, error: "File size cannot exceed 512 KB." };
  }

  try {
    // Serialize quota checks per project so parallel uploads cannot exceed
    // the file-count or total-storage limits.
    return await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext('minihost-site-files'), hashtext(${projectId}))`
      );

      const existing = await tx
        .select({ id: siteFiles.id, path: siteFiles.path, sizeBytes: siteFiles.sizeBytes })
        .from(siteFiles)
        .where(eq(siteFiles.projectId, projectId));

      const previousFile = existing.find((file) => file.path === normalized.path);
      if (!previousFile && existing.length >= MAX_FILES_PER_SITE) {
        return {
          status: 400,
          error: `A website can contain at most ${MAX_FILES_PER_SITE} files.`
        };
      }

      const currentBytes = existing.reduce((total, file) => total + file.sizeBytes, 0);
      const nextTotalBytes = currentBytes - (previousFile?.sizeBytes ?? 0) + sizeBytes;
      if (nextTotalBytes > MAX_SITE_BYTES) {
        return {
          status: 400,
          error: "A website can contain at most 5 MB of uploaded source files."
        };
      }

      const rows = await tx
        .insert(siteFiles)
        .values({
          projectId,
          path: normalized.path,
          content,
          mimeType: normalized.mimeType,
          sizeBytes
        })
        .onConflictDoUpdate({
          target: [siteFiles.projectId, siteFiles.path],
          set: {
            content,
            mimeType: normalized.mimeType,
            sizeBytes,
            updatedAt: new Date()
          }
        })
        .returning();

      return { file: rows[0] };
    });
  } catch (error) {
    console.error("Database upsertSiteFile failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function deleteSiteFile(projectId: string, fileId: string): Promise<boolean> {
  try {
    const rows = await db
      .delete(siteFiles)
      .where(and(eq(siteFiles.id, fileId), eq(siteFiles.projectId, projectId)))
      .returning({ id: siteFiles.id });
    return rows.length > 0;
  } catch (error) {
    console.error("Database deleteSiteFile failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function seedStarterSiteFiles(
  projectId: string,
  siteName: string,
  description: string | null,
  template: "static" | "csharp" = "static"
): Promise<DbSiteFile[]> {
  if (template === "csharp") {
    const safeName = siteName.replace(/["\\]/g, "");
    const safeDesc = (description || "ASP.NET Core Minimal API hosted on MiniHost").replace(
      /["\\]/g,
      ""
    );
    const safeTitleHtml = escapeHtml(siteName);
    const safeDescHtml = escapeHtml(
      description || "ASP.NET Core Minimal API hosted on MiniHost."
    );

    const programCs = `var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

Console.WriteLine("Starting ${safeName} on MiniHost...");

app.MapGet("/", () => Results.Content("""
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${safeTitleHtml}</title>
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; font-family: Inter, system-ui, sans-serif; color: #f8fafc; background: #0f172a; }
      .card { max-width: 620px; padding: 36px; border-radius: 16px; background: #1e293b; border: 1px solid rgba(255,255,255,0.12); }
      .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; color: #c7d2fe; background: rgba(99,102,241,0.2); }
      h1 { margin: 14px 0 10px; }
      p { color: #cbd5e1; line-height: 1.6; }
      a { color: #93c5fd; font-weight: 600; }
    </style>
  </head>
  <body>
    <main class="card">
      <span class="badge">C# / ASP.NET Core</span>
      <h1>${safeTitleHtml}</h1>
      <p>${safeDescHtml}</p>
      <p>Try the JSON API endpoint: <a href="api/health">api/health</a></p>
    </main>
  </body>
</html>
""", "text/html"));

app.MapGet("/api/health", () => Results.Ok(new {
    status = "healthy",
    service = "${safeName}",
    description = "${safeDesc}",
    runtime = "ASP.NET Core (.NET 10)"
}));

app.Run();
`;

    const csproj = `<Project Sdk="Microsoft.NET.Sdk.Web">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
  </PropertyGroup>
</Project>
`;

    const appSettings = `{
  "Logging": {
    "LogLevel": {
      "Default": "Information"
    }
  }
}
`;

    await upsertSiteFile(projectId, "Program.cs", programCs);
    await upsertSiteFile(projectId, "App.csproj", csproj);
    await upsertSiteFile(projectId, "appsettings.json", appSettings);
    return listSiteFiles(projectId);
  }

  const safeTitle = escapeHtml(siteName);
  const safeDescription = escapeHtml(
    description || "Hosted on MiniHost Cloud. Edit index.html and style.css to customize your website."
  );

  const starterHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${safeTitle}</title>
    <link rel="stylesheet" href="style.css">
  </head>
  <body>
    <main class="hero">
      <span class="badge">Live on MiniHost</span>
      <h1>${safeTitle}</h1>
      <p>${safeDescription}</p>
    </main>
  </body>
</html>
`;

  const starterCss = `* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
  font-family: Inter, system-ui, -apple-system, sans-serif;
  color: #f8fafc;
  background: radial-gradient(circle at top left, #1e293b, #0f172a);
}

.hero {
  max-width: 640px;
  padding: 40px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 16px;
  background: rgba(15, 23, 42, 0.78);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
}

.badge {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  color: #a5b4fc;
  background: rgba(99, 102, 241, 0.18);
}

h1 {
  margin: 16px 0 12px;
  font-size: 36px;
  letter-spacing: -0.03em;
}

p {
  margin: 0;
  color: #cbd5e1;
  line-height: 1.6;
}
`;

  await upsertSiteFile(projectId, "index.html", starterHtml);
  await upsertSiteFile(projectId, "style.css", starterCss);
  return listSiteFiles(projectId);
}

export async function listDeployments(projectId: string): Promise<DbDeployment[]> {
  try {
    return await db
      .select()
      .from(deployments)
      .where(eq(deployments.projectId, projectId))
      .orderBy(desc(deployments.version), desc(deployments.createdAt))
      .limit(20);
  } catch (error) {
    console.error("Database listDeployments failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function listRecentDeploymentsForOwner(ownerId: number) {
  try {
    return await db
      .select({
        id: deployments.id,
        projectId: deployments.projectId,
        projectName: projects.name,
        subdomain: projects.subdomain,
        version: deployments.version,
        status: deployments.status,
        url: deployments.url,
        fileCount: deployments.fileCount,
        totalBytes: deployments.totalBytes,
        createdAt: deployments.createdAt
      })
      .from(deployments)
      .innerJoin(projects, eq(deployments.projectId, projects.id))
      .where(eq(projects.ownerId, ownerId))
      .orderBy(desc(deployments.createdAt))
      .limit(10);
  } catch (error) {
    console.error("Database listRecentDeploymentsForOwner failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function deployProjectSite(
  projectId: string,
  subdomain: string,
  duration: HostingDuration = "7d"
): Promise<{ deployment?: DbDeployment; error?: string; status?: number }> {
  try {
    const files = await db
      .select()
      .from(siteFiles)
      .where(eq(siteFiles.projectId, projectId))
      .orderBy(asc(siteFiles.path));

    if (files.length === 0) {
      return {
        status: 400,
        error: "Add at least one file (e.g. index.html, Program.cs, Form1.cs, or script.sql) before deploying."
      };
    }

    const detectedRuntime = detectRuntimeFromFiles(files);

    const prevDeployments = await db
      .select({ version: deployments.version })
      .from(deployments)
      .where(eq(deployments.projectId, projectId))
      .orderBy(desc(deployments.version))
      .limit(1);

    const nextVersion = (prevDeployments[0]?.version ?? 0) + 1;
    const totalBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);
    const snapshot: SnapshotFile[] = files.map((f) => ({
      path: f.path,
      content: f.content,
      mimeType: f.mimeType
    }));
    const liveUrl = `/sites/${subdomain}/`;
    const expiresAt = computeExpiresAt(duration);

    const deployed = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(deployments)
        .values({
          projectId,
          version: nextVersion,
          status: "Live",
          url: liveUrl,
          fileCount: files.length,
          totalBytes,
          snapshotJson: JSON.stringify(snapshot)
        })
        .returning();

      await tx
        .update(projects)
        .set({
          status: "Live",
          detectedRuntime,
          expiresAt,
          updatedAt: new Date()
        })
        .where(eq(projects.id, projectId));

      return inserted[0];
    });

    return { deployment: deployed };
  } catch (error) {
    console.error("Database deployProjectSite failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function updateProjectHostingDuration(
  projectId: string,
  duration: HostingDuration
): Promise<void> {
  try {
    const expiresAt = computeExpiresAt(duration);
    await db
      .update(projects)
      .set({
        expiresAt,
        updatedAt: new Date()
      })
      .where(eq(projects.id, projectId));
  } catch (error) {
    console.error("Database updateProjectHostingDuration failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function unpublishProjectSite(projectId: string): Promise<void> {
  try {
    await db
      .update(projects)
      .set({
        status: "Draft",
        expiresAt: null,
        updatedAt: new Date()
      })
      .where(eq(projects.id, projectId));
  } catch (error) {
    console.error("Database unpublishProjectSite failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export type LiveSnapshotResult =
  | {
      status: "live";
      detectedRuntime: string | null;
      expiresAt: Date | null;
      files: SnapshotFile[];
    }
  | {
      status: "expired";
      projectName: string;
      expiresAt: Date;
    };

export async function getLiveSnapshotBySubdomain(
  subdomain: string
): Promise<LiveSnapshotResult | null> {
  try {
    const projectRows = await db
      .select({
        id: projects.id,
        name: projects.name,
        status: projects.status,
        detectedRuntime: projects.detectedRuntime,
        expiresAt: projects.expiresAt
      })
      .from(projects)
      .where(eq(projects.subdomain, subdomain))
      .limit(1);

    const project = projectRows[0];
    if (!project || project.status !== "Live") {
      return null;
    }

    if (project.expiresAt && project.expiresAt.getTime() <= Date.now()) {
      return {
        status: "expired",
        projectName: project.name,
        expiresAt: project.expiresAt
      };
    }

    const deploymentRows = await db
      .select({ snapshotJson: deployments.snapshotJson })
      .from(deployments)
      .where(and(eq(deployments.projectId, project.id), eq(deployments.status, "Live")))
      .orderBy(desc(deployments.version), desc(deployments.createdAt))
      .limit(1);

    const snapshotJson = deploymentRows[0]?.snapshotJson;
    if (!snapshotJson) {
      return null;
    }

    const parsed = JSON.parse(snapshotJson) as SnapshotFile[];
    return {
      status: "live",
      detectedRuntime: project.detectedRuntime,
      expiresAt: project.expiresAt,
      files: Array.isArray(parsed) ? parsed : []
    };
  } catch (error) {
    console.error("Database getLiveSnapshotBySubdomain failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

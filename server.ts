import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";
import cookieParser from "cookie-parser";
import express, { type ErrorRequestHandler } from "express";
import { adminRouter } from "./src/routes/adminRoutes.ts";
import { authRouter } from "./src/routes/authRoutes.ts";
import { healthRouter } from "./src/routes/healthRoutes.ts";
import { createProjectRouter } from "./src/routes/projectRoutes.ts";
import { sitesRouter } from "./src/routes/sitesRoutes.ts";
import { createRateLimiter } from "./src/middleware/rateLimit.ts";
import { pool } from "./src/db/index.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === "production";

async function startServer() {
  if (isProduction) {
    const required = ["SQL_HOST", "SQL_USER", "SQL_PASSWORD", "SQL_DB_NAME", "JWT_SECRET"];
    const missing = required.filter((name) => !process.env[name]?.trim());
    if (missing.length) {
      throw new Error(`Missing required production environment variables: ${missing.join(", ")}`);
    }
    if (process.env.SQL_HOST === "localhost" || process.env.SQL_HOST === "127.0.0.1") {
      throw new Error("Production SQL_HOST must be the private address of VM2, not localhost.");
    }
  }

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use((req, res, next) => {
    const requestId = crypto.randomUUID();
    res.setHeader("X-Request-Id", requestId);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    const startedAt = Date.now();
    res.on("finish", () => {
      process.stdout.write(JSON.stringify({
        level: "info",
        message: "http_request",
        requestId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs: Date.now() - startedAt
      }) + "\n");
    });
    next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: "2mb", strict: true }));

  app.use("/api", createRateLimiter({
    windowMs: 60_000,
    limit: 300,
    keyPrefix: "api"
  }));
  app.use("/api/auth/login", createRateLimiter({
    windowMs: 15 * 60_000,
    limit: 10,
    keyPrefix: "auth-login"
  }));
  app.use("/api/auth/register", createRateLimiter({
    windowMs: 60 * 60_000,
    limit: 5,
    keyPrefix: "auth-register"
  }));
  app.use("/api/admin/bootstrap", createRateLimiter({
    windowMs: 60 * 60_000,
    limit: 3,
    keyPrefix: "admin-bootstrap"
  }));
  app.use("/api/admin", createRateLimiter({
    windowMs: 60_000,
    limit: 30,
    keyPrefix: "admin"
  }));

  app.use("/api/health", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/projects", createProjectRouter());
  app.use("/api/websites", createProjectRouter());
  app.use("/sites", sitesRouter);

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "mpa"
    });

    app.get("/", async (_req, res, next) => {
      try {
        const indexPath = path.join(__dirname, "frontend", "pages", "index.html");
        const rawHtml = await fs.readFile(indexPath, "utf-8");
        const transformed = await vite.transformIndexHtml("/pages/index.html", rawHtml);
        res.status(200).set({ "Content-Type": "text/html" }).end(transformed);
      } catch (err) {
        next(err);
      }
    });

    app.get(["/admin", "/admin/"], async (_req, res, next) => {
      try {
        const adminPath = path.join(__dirname, "frontend", "pages", "admin.html");
        const rawHtml = await fs.readFile(adminPath, "utf-8");
        const transformed = await vite.transformIndexHtml("/pages/admin.html", rawHtml);
        res.status(200).set({ "Content-Type": "text/html" }).end(transformed);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distClientDir = path.join(__dirname, "dist-client");
    app.use(express.static(distClientDir, {
      etag: true,
      maxAge: "7d",
      immutable: true,
      index: false
    }));
    app.get("/", (_req, res) => {
      res.sendFile(path.join(distClientDir, "pages", "index.html"));
    });
    app.get(["/admin", "/admin/"], (_req, res) => {
      res.sendFile(path.join(distClientDir, "pages", "admin.html"));
    });
  }

  app.use("/api", (_req, res) => {
    res.status(404).json({ status: 404, title: "API endpoint not found." });
  });

  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    const status = Number(error?.status ?? error?.statusCode);
    const safeStatus = status >= 400 && status < 500 ? status : 500;
    if (safeStatus === 500) {
      process.stderr.write(JSON.stringify({
        level: "error",
        message: "unhandled_request_error",
        error: error instanceof Error ? error.message : "Unknown error"
      }) + "\n");
    }
    res.status(safeStatus).json({
      status: safeStatus,
      title: safeStatus === 500 ? "An unexpected server error occurred." : "Invalid request."
    });
  };
  app.use(errorHandler);

  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port, "0.0.0.0", () => {
    process.stdout.write(JSON.stringify({
      level: "info",
      message: "server_started",
      port,
      environment: process.env.NODE_ENV || "development"
    }) + "\n");
  });

  const shutdown = (signal: string) => {
    process.stdout.write(JSON.stringify({ level: "info", message: "shutdown_started", signal }) + "\n");
    server.close(() => {
      void pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

void startServer().catch((error) => {
  process.stderr.write(JSON.stringify({
    level: "fatal",
    message: "server_start_failed",
    error: error instanceof Error ? error.message : "Unknown error"
  }) + "\n");
  process.exit(1);
});

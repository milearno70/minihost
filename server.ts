import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";
import express from "express";
import { authRouter } from "./src/routes/authRoutes.ts";
import { healthRouter } from "./src/routes/healthRoutes.ts";
import { createProjectRouter } from "./src/routes/projectRoutes.ts";
import { sitesRouter } from "./src/routes/sitesRoutes.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === "production";

async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "2mb" }));

  app.use("/api/health", healthRouter);
  app.use("/api/auth", authRouter);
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

    app.use(vite.middlewares);
  } else {
    const distClientDir = path.join(__dirname, "dist-client");
    app.use(express.static(distClientDir));
    app.get("/", (_req, res) => {
      res.sendFile(path.join(distClientDir, "pages", "index.html"));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`MiniHost listening on http://0.0.0.0:${port}`);
  });
}

void startServer();

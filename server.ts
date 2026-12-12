import path from "node:path";
import { fileURLToPath } from "node:url";
import cookieParser from "cookie-parser";
import express from "express";
import { createAuthRouter, isOriginAllowed } from "./src/routes/authRoutes.js";
import { healthRouter } from "./src/routes/healthRoutes.js";
import { createProjectRouter } from "./src/routes/projectRoutes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.join(__dirname, "frontend");

const configuredOrigins = (process.env.CORS_ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, "").toLowerCase())
  .filter(Boolean);
const allowedOrigins = new Set(configuredOrigins);

const app = express();
app.set("trust proxy", 1);
app.use(express.json());
app.use(cookieParser());

app.use((req, res, next) => {
  const origin = req.get("origin");
  if (origin && isOriginAllowed(req, allowedOrigins)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
    if (req.path.startsWith("/api/auth/")) {
      res.setHeader("Access-Control-Allow-Credentials", "true");
    }
  }
  if (req.method === "OPTIONS") {
    res.status(204).send();
    return;
  }
  next();
});

app.use("/api/health", healthRouter);
app.use("/api/auth", createAuthRouter(allowedOrigins));
app.use("/api/projects", createProjectRouter());
app.use("/api/websites", createProjectRouter());

app.use(express.static(frontendDir));

app.get("/", (_req, res) => {
  res.sendFile(path.join(frontendDir, "pages", "index.html"));
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, "0.0.0.0", () => {
  console.log(`MiniHost listening on http://0.0.0.0:${port}`);
});

import { sql } from "drizzle-orm";
import { Router } from "express";
import { db } from "../db/index.ts";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.json({ status: "healthy" });
});

healthRouter.get("/db", async (_req, res) => {
  const started = Date.now();
  try {
    await db.execute(sql`SELECT 1`);
    res.json({
      status: "healthy",
      database: "connected",
      latencyMs: Date.now() - started
    });
  } catch (error) {
    console.error("Database health check failed:", error);
    res.status(503).json({
      status: "unhealthy",
      database: "disconnected"
    });
  }
});

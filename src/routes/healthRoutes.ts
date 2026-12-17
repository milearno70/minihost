import { sql } from "drizzle-orm";
import { Router } from "express";
import { db } from "../db/index.ts";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.status(200).json({ status: "healthy", service: "minihost-api" });
});

healthRouter.get("/live", (_req, res) => {
  res.status(200).json({ status: "alive" });
});

healthRouter.get("/ready", async (_req, res) => {
  const started = Date.now();
  try {
    await db.execute(sql`SELECT 1`);
    res.status(200).json({
      status: "ready",
      database: "connected",
      latencyMs: Date.now() - started
    });
  } catch {
    res.status(503).json({ status: "not_ready", database: "disconnected" });
  }
});

healthRouter.get("/db", async (_req, res) => {
  const started = Date.now();
  try {
    await db.execute(sql`SELECT 1`);
    res.status(200).json({
      status: "healthy",
      database: "connected",
      latencyMs: Date.now() - started
    });
  } catch {
    res.status(503).json({ status: "unhealthy", database: "disconnected" });
  }
});

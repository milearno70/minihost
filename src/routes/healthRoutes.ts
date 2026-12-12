import { Router } from "express";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.json({ status: "healthy" });
});

healthRouter.get("/database", (_req, res) => {
  res.json({ status: "healthy" });
});

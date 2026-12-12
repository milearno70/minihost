import { Router, type Response } from "express";
import { requireAuth, type AuthRequest } from "../middleware/auth.ts";

export const authRouter = Router();

authRouter.get("/me", requireAuth, (req: AuthRequest, res: Response) => {
  const dbUser = req.dbUser!;
  res.json({
    id: dbUser.id,
    uid: dbUser.uid,
    email: dbUser.email,
    displayName: dbUser.displayName,
    createdAt: dbUser.createdAt
  });
});

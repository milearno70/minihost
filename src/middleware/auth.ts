import type { NextFunction, Request, Response } from "express";
import type { DecodedIdToken } from "firebase-admin/auth";
import { getOrCreateUser, type DbUser } from "../db/users.ts";
import { adminAuth } from "../lib/firebase-admin.ts";

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: DbUser;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ status: 401, title: "Unauthorized: Missing token" });
    return;
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ status: 401, title: "Unauthorized: Empty token" });
    return;
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (error) {
    console.error("Error verifying Firebase ID token:", error);
    res.status(401).json({ status: 401, title: "Unauthorized: Invalid token" });
    return;
  }

  try {
    const email = decoded.email ?? "";
    const displayName =
      typeof decoded.name === "string" && decoded.name.trim()
        ? decoded.name.trim()
        : email.split("@")[0] || "MiniHost User";

    const dbUser = await getOrCreateUser(decoded.uid, email, displayName);
    if (!dbUser.isActive) {
      res.status(401).json({ status: 401, title: "Account is inactive." });
      return;
    }

    req.user = decoded;
    req.dbUser = dbUser;
    next();
  } catch (error) {
    console.error("Error syncing authenticated user:", error);
    const message =
      error instanceof Error ? error.message : "Unable to verify account. Please try again.";
    res.status(500).json({ status: 500, title: message });
  }
};

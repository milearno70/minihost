import type { NextFunction, Request, Response } from "express";
import type { DecodedIdToken } from "firebase-admin/auth";
import { getOrCreateUser, getUserById, type DbUser } from "../db/users.ts";
import { adminAuth } from "../lib/firebase-admin.ts";
import {
  isCsrfSafeCookieRequest,
  SESSION_COOKIE_NAME,
  verifySessionToken
} from "../lib/session.ts";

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
  if (authHeader && authHeader.startsWith("Bearer ")) {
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

      const dbUser = await getOrCreateUser(
        decoded.uid,
        email,
        displayName,
        Boolean(decoded.email_verified)
      );
      if (!dbUser.isActive) {
        res.status(401).json({ status: 401, title: "Account is inactive." });
        return;
      }

      req.user = decoded;
      req.dbUser = dbUser;
      next();
      return;
    } catch (error) {
      console.error("Error syncing authenticated user:", error);
      const message =
        error instanceof Error ? error.message : "Unable to verify account. Please try again.";
      res.status(500).json({ status: 500, title: message });
      return;
    }
  }

  const cookieToken =
    req.cookies && typeof req.cookies[SESSION_COOKIE_NAME] === "string"
      ? req.cookies[SESSION_COOKIE_NAME]
      : "";

  if (cookieToken) {
    if (!isCsrfSafeCookieRequest(req)) {
      res.status(403).json({ status: 403, title: "Cross-site state-changing request rejected." });
      return;
    }

    const claims = verifySessionToken(cookieToken);
    if (!claims) {
      res.status(401).json({ status: 401, title: "Unauthorized: Invalid or expired session" });
      return;
    }

    try {
      const dbUser = await getUserById(claims.userId);
      if (!dbUser || dbUser.uid !== claims.uid) {
        res.status(401).json({ status: 401, title: "Unauthorized: Session is no longer valid" });
        return;
      }
      if (!dbUser.isActive) {
        res.status(401).json({ status: 401, title: "Account is inactive." });
        return;
      }

      req.dbUser = dbUser;
      next();
      return;
    } catch (error) {
      console.error("Error verifying session cookie user:", error);
      res.status(500).json({ status: 500, title: "Unable to verify session. Please try again." });
      return;
    }
  }

  res.status(401).json({ status: 401, title: "Unauthorized: Missing credentials" });
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void => {
  if (!req.dbUser) {
    res.status(401).json({ status: 401, title: "Unauthorized: Sign in required." });
    return;
  }

  if (req.dbUser.role !== "admin") {
    res.status(403).json({
      status: 403,
      title: "Forbidden: Administrator privileges are required for this action."
    });
    return;
  }

  next();
};

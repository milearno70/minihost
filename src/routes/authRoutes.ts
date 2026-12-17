import bcrypt from "bcryptjs";
import { Router, type Response } from "express";
import {
  findUserForPasswordLogin,
  getConfiguredAdminEmail,
  hasAnyAdmin,
  registerLocalUser,
  updateUserDisplayName,
  type DbUser
} from "../db/users.ts";
import { clearSessionCookie, setSessionCookie } from "../lib/session.ts";
import { requireAuth, type AuthRequest } from "../middleware/auth.ts";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BCRYPT_ROUNDS = 12;

export const authRouter = Router();

async function buildSafeAuthUserPayload(dbUser: DbUser, verifiedFirebaseIdentity = false) {
  let canBootstrapAdmin = false;
  if (verifiedFirebaseIdentity && dbUser.role !== "admin" && !getConfiguredAdminEmail()) {
    try {
      canBootstrapAdmin = !(await hasAnyAdmin());
    } catch {
      canBootstrapAdmin = false;
    }
  }

  return {
    id: dbUser.id,
    uid: dbUser.uid,
    email: dbUser.email,
    displayName: dbUser.displayName,
    role: dbUser.role,
    isActive: dbUser.isActive,
    canBootstrapAdmin,
    createdAt: dbUser.createdAt
  };
}

authRouter.get("/me", requireAuth, async (req: AuthRequest, res: Response) => {
  res.json(await buildSafeAuthUserPayload(req.dbUser!, req.user?.email_verified === true));
});

authRouter.patch("/me", requireAuth, async (req: AuthRequest, res: Response) => {
  const displayName = typeof req.body?.displayName === "string" ? req.body.displayName.trim() : "";
  if (displayName.length < 2 || displayName.length > 80) {
    res.status(400).json({ status: 400, title: "Display name must be between 2 and 80 characters." });
    return;
  }

  try {
    const updated = await updateUserDisplayName(req.dbUser!.id, displayName);
    if (!updated) {
      res.status(404).json({ status: 404, title: "Account not found." });
      return;
    }
    res.json(await buildSafeAuthUserPayload(updated, req.user?.email_verified === true));
  } catch {
    res.status(500).json({ status: 500, title: "Unable to update profile right now." });
  }
});

authRouter.post("/register", async (req, res: Response) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  const fieldErrors: Record<string, string> = {};
  if (displayName.length < 2 || displayName.length > 80) {
    fieldErrors.displayName = "Full name must be between 2 and 80 characters.";
  }
  if (!email || email.length > 160 || !EMAIL_REGEX.test(email)) {
    fieldErrors.email = "Enter a valid email address.";
  }
  if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    fieldErrors.password = "Password must be at least 8 characters and no more than 72 UTF-8 bytes.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    res.status(400).json({
      status: 400,
      title: Object.values(fieldErrors)[0],
      errors: fieldErrors
    });
    return;
  }

  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const created = await registerLocalUser({ email, displayName, passwordHash });
    if (created.conflict) {
      res.status(409).json({
        status: 409,
        title: "An account with this email already exists. Please sign in.",
        errors: { email: "An account with this email already exists." }
      });
      return;
    }

    setSessionCookie(res, created.user);
    res.status(201).json(await buildSafeAuthUserPayload(created.user));
  } catch (error) {
    console.error("Registration failed:", error);
    res.status(500).json({
      status: 500,
      title: "Unable to create your account right now. Please try again."
    });
  }
});

authRouter.post("/login", async (req, res: Response) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  const fieldErrors: Record<string, string> = {};
  if (!email || !EMAIL_REGEX.test(email)) {
    fieldErrors.email = "Enter a valid email address.";
  }
  if (!password) {
    fieldErrors.password = "Password is required.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    res.status(400).json({
      status: 400,
      title: Object.values(fieldErrors)[0],
      errors: fieldErrors
    });
    return;
  }

  try {
    const user = await findUserForPasswordLogin(email);
    if (!user) {
      res.status(401).json({ status: 401, title: "Invalid email or password." });
      return;
    }

    if (!user.passwordHash) {
      res.status(401).json({
        status: 401,
        title: "This account uses Google sign-in. Click Continue with Google."
      });
      return;
    }

    const matches = await bcrypt.compare(password, user.passwordHash);
    if (!matches) {
      res.status(401).json({ status: 401, title: "Invalid email or password." });
      return;
    }

    if (!user.isActive) {
      res.status(401).json({ status: 401, title: "Your account is inactive." });
      return;
    }

    setSessionCookie(res, user);
    res.json(await buildSafeAuthUserPayload(user));
  } catch (error) {
    console.error("Login failed:", error);
    res.status(500).json({
      status: 500,
      title: "Unable to sign in right now. Please try again."
    });
  }
});

authRouter.post("/logout", (_req, res: Response) => {
  clearSessionCookie(res);
  res.status(204).send();
});

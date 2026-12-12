import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { Router, type CookieOptions, type Request, type Response } from "express";
import {
  createAuthPayload,
  createRefreshTokenRecord,
  hashRefreshToken,
  normalizeEmail,
  requireAuth,
  revokeTokenFamily,
  type AuthenticatedRequest
} from "../auth.js";
import { store, type UserRecord } from "../store.js";

const REFRESH_COOKIE_NAME = "minihost.refresh";
const REFRESH_COOKIE_PATH = "/api/auth";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REFRESH_TOKEN_REGEX = /^[A-Za-z0-9_-]+$/;

export function isOriginAllowed(req: Request, allowedOrigins: Set<string>): boolean {
  const origin = req.get("origin");
  if (!origin) {
    return true;
  }

  if (allowedOrigins.size > 0) {
    return allowedOrigins.has(origin.toLowerCase());
  }

  try {
    const parsed = new URL(origin);
    const reqHost = req.get("host");
    if (reqHost && parsed.host.toLowerCase() === reqHost.toLowerCase()) {
      return true;
    }
    return parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

function createRefreshCookieOptions(req: Request, expiresAtMs?: number): CookieOptions {
  const isHttps = req.secure || req.get("x-forwarded-proto") === "https";
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? "none" : "lax",
    path: REFRESH_COOKIE_PATH,
    ...(expiresAtMs !== undefined ? { expires: new Date(expiresAtMs) } : {})
  };
}

function isBrowserContext(req: Request): boolean {
  return Boolean(
    req.get("origin")
    || req.get("sec-fetch-site")
    || req.get("referer")
    || req.cookies?.[REFRESH_COOKIE_NAME]
  );
}

export function createAuthRouter(allowedOrigins: Set<string>): Router {
  const router = Router();

  router.post("/register", async (req: Request, res: Response) => {
    if (req.get("origin") && !isOriginAllowed(req, allowedOrigins)) {
      res.status(403).json({ status: 403, title: "Request origin is not allowed." });
      return;
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const rawEmail = typeof body.email === "string" ? body.email : "";
    const password = typeof body.password === "string" ? body.password : "";
    const rawDisplayName = typeof body.displayName === "string" ? body.displayName : "";

    const errors: Record<string, string[]> = {};
    const emailTrimmed = rawEmail.trim();
    if (!emailTrimmed || !EMAIL_REGEX.test(emailTrimmed) || emailTrimmed.length > 320) {
      errors.Email = ["Enter a valid email address."];
    }
    if (!password || password.length < 8) {
      errors.Password = ["Password must be at least 8 characters."];
    }
    const displayNameTrimmed = rawDisplayName.trim();
    if (!displayNameTrimmed || displayNameTrimmed.length > 200) {
      errors.DisplayName = ["Full name is required and must be at most 200 characters."];
    }

    if (Object.keys(errors).length > 0) {
      res.status(400).json({
        status: 400,
        title: "Registration data is invalid.",
        errors
      });
      return;
    }

    const normalized = normalizeEmail(emailTrimmed);
    if (store.usersByEmail.has(normalized)) {
      res.status(409).json({ status: 409, title: "Email already registered." });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user: UserRecord = {
      id: crypto.randomUUID(),
      email: normalized,
      normalizedEmail: normalized,
      displayName: displayNameTrimmed,
      passwordHash,
      createdAtUtc: new Date().toISOString(),
      isActive: true
    };

    store.usersById.set(user.id, user);
    store.usersByEmail.set(user.normalizedEmail, user);

    const nowMs = Date.now();
    const refresh = createRefreshTokenRecord(user.id, crypto.randomUUID(), nowMs);
    store.refreshTokensByHash.set(refresh.entity.tokenHash, refresh.entity);

    const browser = isBrowserContext(req);
    if (browser) {
      res.cookie(
        REFRESH_COOKIE_NAME,
        refresh.rawToken,
        createRefreshCookieOptions(req, refresh.entity.expiresAtUtc)
      );
    }

    res
      .status(201)
      .json(createAuthPayload(user, refresh.rawToken, refresh.entity.expiresAtUtc, !browser));
  });

  router.post("/login", async (req: Request, res: Response) => {
    if (req.get("origin") && !isOriginAllowed(req, allowedOrigins)) {
      res.status(403).json({ status: 403, title: "Request origin is not allowed." });
      return;
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const rawEmail = typeof body.email === "string" ? body.email : "";
    const password = typeof body.password === "string" ? body.password : "";

    const emailTrimmed = rawEmail.trim();
    if (!emailTrimmed || !EMAIL_REGEX.test(emailTrimmed) || emailTrimmed.length > 320 || !password) {
      res.status(400).json({
        status: 400,
        title: "Login data is invalid.",
        errors: {
          ...(!emailTrimmed || !EMAIL_REGEX.test(emailTrimmed)
            ? { Email: ["Enter a valid email address."] }
            : {}),
          ...(!password ? { Password: ["Password is required."] } : {})
        }
      });
      return;
    }

    const user = store.usersByEmail.get(normalizeEmail(emailTrimmed));
    if (!user || !user.isActive || !(await bcrypt.compare(password, user.passwordHash))) {
      res.status(401).json({ status: 401, title: "Invalid email or password." });
      return;
    }

    const nowMs = Date.now();
    const refresh = createRefreshTokenRecord(user.id, crypto.randomUUID(), nowMs);
    store.refreshTokensByHash.set(refresh.entity.tokenHash, refresh.entity);

    const browser = isBrowserContext(req);
    if (browser) {
      res.cookie(
        REFRESH_COOKIE_NAME,
        refresh.rawToken,
        createRefreshCookieOptions(req, refresh.entity.expiresAtUtc)
      );
    }

    res.json(createAuthPayload(user, refresh.rawToken, refresh.entity.expiresAtUtc, !browser));
  });

  router.post("/refresh", (req: Request, res: Response) => {
    const cookieToken = typeof req.cookies?.[REFRESH_COOKIE_NAME] === "string"
      ? req.cookies[REFRESH_COOKIE_NAME]
      : undefined;
    const hasCookie = Boolean(cookieToken);

    if ((req.get("origin") && !isOriginAllowed(req, allowedOrigins))
      || (hasCookie && req.get("origin") && !isOriginAllowed(req, allowedOrigins))) {
      res.status(403).json({ status: 403, title: "Request origin is not allowed." });
      return;
    }

    const bodyToken = req.body && typeof req.body === "object" && typeof req.body.refreshToken === "string"
      ? req.body.refreshToken
      : undefined;

    const rawRefreshToken = hasCookie ? cookieToken : bodyToken;
    if (!rawRefreshToken || !rawRefreshToken.trim()) {
      res.status(400).json({ status: 400, title: "A refresh token is required." });
      return;
    }

    if (!hasCookie && (rawRefreshToken.length < 43 || rawRefreshToken.length > 128 || !REFRESH_TOKEN_REGEX.test(rawRefreshToken))) {
      res.status(400).json({
        status: 400,
        title: "Invalid refresh token format.",
        errors: { RefreshToken: ["Refresh token format is invalid."] }
      });
      return;
    }

    const tokenHash = hashRefreshToken(rawRefreshToken);
    const storedToken = store.refreshTokensByHash.get(tokenHash);
    if (!storedToken) {
      res.status(401).json({ status: 401, title: "Invalid or expired refresh token." });
      return;
    }

    const nowMs = Date.now();
    if (storedToken.revokedAtUtc !== null) {
      revokeTokenFamily(storedToken.familyId, nowMs);
      res.status(401).json({ status: 401, title: "Invalid or expired refresh token." });
      return;
    }

    if (storedToken.expiresAtUtc <= nowMs) {
      storedToken.revokedAtUtc = nowMs;
      res.status(401).json({ status: 401, title: "Invalid or expired refresh token." });
      return;
    }

    const user = store.usersById.get(storedToken.userId);
    if (!user || !user.isActive) {
      revokeTokenFamily(storedToken.familyId, nowMs);
      res.status(401).json({ status: 401, title: "Invalid or expired refresh token." });
      return;
    }

    const replacement = createRefreshTokenRecord(user.id, storedToken.familyId, nowMs);
    storedToken.revokedAtUtc = nowMs;
    storedToken.replacedByTokenHash = replacement.entity.tokenHash;
    store.refreshTokensByHash.set(replacement.entity.tokenHash, replacement.entity);

    const browser = isBrowserContext(req);
    if (browser) {
      res.cookie(
        REFRESH_COOKIE_NAME,
        replacement.rawToken,
        createRefreshCookieOptions(req, replacement.entity.expiresAtUtc)
      );
    }

    res.json(
      createAuthPayload(user, replacement.rawToken, replacement.entity.expiresAtUtc, !browser)
    );
  });

  router.post("/logout", (req: Request, res: Response) => {
    if (req.get("origin") && !isOriginAllowed(req, allowedOrigins)) {
      res.status(403).json({ status: 403, title: "Request origin is not allowed." });
      return;
    }

    const cookieToken = typeof req.cookies?.[REFRESH_COOKIE_NAME] === "string"
      ? req.cookies[REFRESH_COOKIE_NAME]
      : undefined;
    const bodyToken = req.body && typeof req.body === "object" && typeof req.body.refreshToken === "string"
      ? req.body.refreshToken
      : undefined;

    const rawRefreshToken = cookieToken || bodyToken;
    if (rawRefreshToken && rawRefreshToken.trim()) {
      const storedToken = store.refreshTokensByHash.get(hashRefreshToken(rawRefreshToken));
      if (storedToken && storedToken.revokedAtUtc === null) {
        storedToken.revokedAtUtc = Date.now();
      }
    }

    if (isBrowserContext(req)) {
      res.clearCookie(REFRESH_COOKIE_NAME, createRefreshCookieOptions(req));
    }

    res.status(204).send();
  });

  router.get("/me", requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    res.json({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      createdAt: user.createdAtUtc
    });
  });

  return router;
}

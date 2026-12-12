import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { store, type RefreshTokenRecord, type UserRecord } from "./store.js";

const DEFAULT_DEV_KEY = "minihost-ai-studio-dev-signing-key-change-in-prod-2026";

export const jwtConfig = {
  key: process.env.JWT_KEY && process.env.JWT_KEY.length >= 32
    ? process.env.JWT_KEY
    : DEFAULT_DEV_KEY,
  issuer: process.env.JWT_ISSUER?.trim() || "MiniHost",
  audience: process.env.JWT_AUDIENCE?.trim() || "MiniHost.Client",
  expiresMinutes: Math.max(1, Number.parseInt(process.env.JWT_EXPIRES_MINUTES || "15", 10) || 15)
};

export const REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthenticatedRequest extends Request {
  user?: UserRecord;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex").toUpperCase();
}

export function createRefreshTokenRecord(
  userId: string,
  familyId: string,
  nowMs: number
): { entity: RefreshTokenRecord; rawToken: string } {
  const rawToken = crypto.randomBytes(64).toString("base64url");
  const expiresAtUtc = nowMs + REFRESH_TOKEN_LIFETIME_MS;
  return {
    rawToken,
    entity: {
      id: crypto.randomUUID(),
      userId,
      familyId,
      tokenHash: hashRefreshToken(rawToken),
      createdAtUtc: nowMs,
      expiresAtUtc,
      revokedAtUtc: null,
      replacedByTokenHash: null
    }
  };
}

export function revokeTokenFamily(familyId: string, revokedAtUtc: number): void {
  for (const record of store.refreshTokensByHash.values()) {
    if (record.familyId === familyId && record.revokedAtUtc === null) {
      record.revokedAtUtc = revokedAtUtc;
    }
  }
}

export function createAuthPayload(
  user: UserRecord,
  refreshToken: string,
  refreshTokenExpiresAtMs: number,
  includeRefreshToken: boolean
) {
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAtMs = (nowSec + jwtConfig.expiresMinutes * 60) * 1000;

  const accessToken = jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.displayName,
      jti: crypto.randomUUID().replace(/-/g, "")
    },
    jwtConfig.key,
    {
      algorithm: "HS256",
      issuer: jwtConfig.issuer,
      audience: jwtConfig.audience,
      expiresIn: jwtConfig.expiresMinutes * 60
    }
  );

  const payload: Record<string, unknown> = {
    accessToken,
    tokenType: "Bearer",
    expiresAt: new Date(expiresAtMs).toISOString(),
    userId: user.id,
    email: user.email,
    displayName: user.displayName,
    refreshTokenExpiresAt: new Date(refreshTokenExpiresAtMs).toISOString()
  };

  if (includeRefreshToken) {
    payload.refreshToken = refreshToken;
  }

  return payload;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ status: 401, title: "Unauthorized." });
    return;
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ status: 401, title: "Unauthorized." });
    return;
  }

  try {
    const decoded = jwt.verify(token, jwtConfig.key, {
      algorithms: ["HS256"],
      issuer: jwtConfig.issuer,
      audience: jwtConfig.audience,
      clockTolerance: 30
    }) as jwt.JwtPayload;

    const userId = typeof decoded.sub === "string" ? decoded.sub : "";
    const user = store.usersById.get(userId);
    if (!user || !user.isActive) {
      res.status(401).json({ status: 401, title: "Unauthorized." });
      return;
    }

    req.user = user;
    next();
  } catch {
    res.status(401).json({ status: 401, title: "Unauthorized." });
  }
}

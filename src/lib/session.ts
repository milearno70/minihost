import crypto from "node:crypto";
import type { Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { DbUser } from "../db/users.ts";

export const SESSION_COOKIE_NAME = "minihost_session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

let runtimeJwtSecret: string | null = null;

function getJwtSecret(): string {
  const configured = process.env["JWT_SECRET"]?.trim();
  if (configured) {
    if (configured.length < 32) {
      throw new Error("JWT_SECRET must contain at least 32 characters.");
    }
    return configured;
  }

  if (process.env["NODE_ENV"] === "production") {
    throw new Error("JWT_SECRET must be configured in production.");
  }

  if (!runtimeJwtSecret) {
    runtimeJwtSecret = crypto.randomBytes(32).toString("hex");
  }
  return runtimeJwtSecret;
}

export interface SessionClaims {
  userId: number;
  uid: string;
}

export function signSessionToken(user: Pick<DbUser, "id" | "uid">): string {
  return jwt.sign(
    { uid: user.uid },
    getJwtSecret(),
    {
      algorithm: "HS256",
      subject: String(user.id),
      expiresIn: SESSION_TTL_SECONDS
    }
  );
}

export function verifySessionToken(token: string): SessionClaims | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret(), {
      algorithms: ["HS256"]
    });
    if (!decoded || typeof decoded !== "object") {
      return null;
    }
    const userId = Number(decoded.sub);
    const uid = typeof decoded.uid === "string" ? decoded.uid : "";
    if (!Number.isInteger(userId) || userId < 1 || !uid) {
      return null;
    }
    return { userId, uid };
  } catch {
    return null;
  }
}

function appendCookieHeader(res: Response, cookieValue: string): void {
  const existing = res.getHeader("Set-Cookie");
  if (!existing) {
    res.setHeader("Set-Cookie", cookieValue);
  } else if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing, cookieValue]);
  } else {
    res.setHeader("Set-Cookie", [String(existing), cookieValue]);
  }
}

function sessionCookieAttributes(maxAge: number): string {
  const secure = process.env["NODE_ENV"] === "production" ? "; Secure" : "";
  return `; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=${maxAge}`;
}

export function setSessionCookie(res: Response, user: Pick<DbUser, "id" | "uid">): void {
  const token = signSessionToken(user);
  appendCookieHeader(
    res,
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}${sessionCookieAttributes(SESSION_TTL_SECONDS)}`
  );
}

export function clearSessionCookie(res: Response): void {
  appendCookieHeader(
    res,
    `${SESSION_COOKIE_NAME}=${sessionCookieAttributes(0)}`
  );
}

export function isCsrfSafeCookieRequest(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }

  const requestedWith = req.headers["x-requested-with"];
  if (typeof requestedWith === "string" && requestedWith.trim().length > 0) {
    return true;
  }

  const origin = req.headers.origin;
  const forwardedHost = req.headers["x-forwarded-host"];
  const hostHeader = Array.isArray(forwardedHost)
    ? forwardedHost[0]
    : forwardedHost || req.headers.host;

  if (typeof origin === "string" && typeof hostHeader === "string" && hostHeader.trim()) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const targetHost = hostHeader.split(",")[0].trim().toLowerCase();
      return originHost === targetHost;
    } catch {
      return false;
    }
  }

  return false;
}

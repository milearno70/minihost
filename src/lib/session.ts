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
    return configured;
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

export function setSessionCookie(res: Response, user: Pick<DbUser, "id" | "uid">): void {
  const token = signSessionToken(user);
  const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${SESSION_TTL_SECONDS}`;
  appendCookieHeader(res, cookie);
}

export function clearSessionCookie(res: Response): void {
  const cookie = `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`;
  appendCookieHeader(res, cookie);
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

import test, { after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import cookieParser from "cookie-parser";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/index.ts";
import { users } from "../src/db/schema.ts";
import { authRouter } from "../src/routes/authRoutes.ts";
import { adminRouter } from "../src/routes/adminRoutes.ts";

after(async () => {
  await pool.end();
});

test("local authentication, profile updates and admin escalation protection", async () => {
  process.env.JWT_SECRET = "integration-test-secret-that-is-at-least-32-characters";
  process.env.NODE_ENV = "test";

  const email = `integration-${crypto.randomUUID()}@example.test`;
  const password = "integration-password-123";
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser());
  app.use("/api/auth", authRouter);
  app.use("/api/admin", adminRouter);

  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  let cookie = "";
  try {
    const registration = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        displayName: "Integration User",
        password,
        role: "admin"
      })
    });
    assert.equal(registration.status, 201);
    const created = await registration.json();
    assert.equal(created.role, "user");
    assert.equal(created.canBootstrapAdmin, false);
    const setCookie = registration.headers.get("set-cookie");
    assert.ok(setCookie);
    cookie = setCookie.split(";")[0];

    const duplicate = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, displayName: "Another User", password })
    });
    assert.equal(duplicate.status, 409);

    const me = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie }
    });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).email, email);

    const profile = await fetch(`${baseUrl}/api/auth/me`, {
      method: "PATCH",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
        "X-Requested-With": "MiniHost"
      },
      body: JSON.stringify({ displayName: "Updated Integration User" })
    });
    assert.equal(profile.status, 200);
    assert.equal((await profile.json()).displayName, "Updated Integration User");

    const bootstrap = await fetch(`${baseUrl}/api/admin/bootstrap`, {
      method: "POST",
      headers: { Cookie: cookie, "X-Requested-With": "MiniHost" }
    });
    assert.equal(bootstrap.status, 403);

    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "wrong-password" })
    });
    assert.equal(badLogin.status, 401);

    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });
    assert.equal(login.status, 200);
    assert.ok(login.headers.get("set-cookie"));

    const logout = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: cookie }
    });
    assert.equal(logout.status, 204);

    const unauthorized = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(unauthorized.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await db.delete(users).where(eq(users.email, email));
  }
});

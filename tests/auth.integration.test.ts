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
import { createProjectRouter } from "../src/routes/projectRoutes.ts";
import { sitesRouter } from "../src/routes/sitesRoutes.ts";

after(async () => {
  await pool.end();
});

test("local authentication, profile updates and admin escalation protection", async () => {
  process.env.JWT_SECRET = "integration-test-secret-that-is-at-least-32-characters";
  process.env.NODE_ENV = "test";

  const email = `integration-${crypto.randomUUID()}@example.test`;
  const secondEmail = `integration-owner-${crypto.randomUUID()}@example.test`;
  const password = "integration-password-123";
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser());
  app.use("/api/auth", authRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/projects", createProjectRouter());
  app.use("/sites", sitesRouter);

  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  let cookie = "";
  let secondCookie = "";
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

    const secondRegistration = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: secondEmail, displayName: "Second User", password })
    });
    assert.equal(secondRegistration.status, 201);
    const secondSetCookie = secondRegistration.headers.get("set-cookie");
    assert.ok(secondSetCookie);
    secondCookie = secondSetCookie.split(";")[0];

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

    const createdProjectResponse = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
        "X-Requested-With": "MiniHost"
      },
      body: JSON.stringify({ name: "Integration Website", description: "Ownership test" })
    });
    assert.equal(createdProjectResponse.status, 201);
    const createdProject = await createdProjectResponse.json();

    const ownerList = await fetch(`${baseUrl}/api/projects`, { headers: { Cookie: cookie } });
    assert.equal(ownerList.status, 200);
    assert.equal((await ownerList.json()).length, 1);

    const starterFiles = await fetch(`${baseUrl}/api/projects/${createdProject.id}/files/starter`, {
      method: "POST",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
        "X-Requested-With": "MiniHost"
      },
      body: JSON.stringify({ template: "static" })
    });
    assert.equal(starterFiles.status, 200);
    assert.ok((await starterFiles.json()).files.length > 0);

    const deployment = await fetch(`${baseUrl}/api/projects/${createdProject.id}/deploy`, {
      method: "POST",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
        "X-Requested-With": "MiniHost"
      },
      body: JSON.stringify({ duration: "7d" })
    });
    assert.equal(deployment.status, 201);
    const deploymentPayload = await deployment.json();
    assert.equal(deploymentPayload.deployment.status, "Live");
    assert.equal(deploymentPayload.website.status, "Live");

    const hostedPage = await fetch(`${baseUrl}/sites/${createdProject.subdomain}/`);
    assert.equal(hostedPage.status, 200);
    assert.match(await hostedPage.text(), /Integration Website/);

    const otherUserList = await fetch(`${baseUrl}/api/projects`, { headers: { Cookie: secondCookie } });
    assert.equal(otherUserList.status, 200);
    assert.equal((await otherUserList.json()).length, 0);

    const otherUserRead = await fetch(`${baseUrl}/api/projects/${createdProject.id}`, {
      headers: { Cookie: secondCookie }
    });
    assert.equal(otherUserRead.status, 404);

    const otherUserDeploy = await fetch(`${baseUrl}/api/projects/${createdProject.id}/deploy`, {
      method: "POST",
      headers: {
        Cookie: secondCookie,
        "Content-Type": "application/json",
        "X-Requested-With": "MiniHost"
      },
      body: JSON.stringify({ duration: "7d" })
    });
    assert.equal(otherUserDeploy.status, 404);

    const otherUserUpdate = await fetch(`${baseUrl}/api/projects/${createdProject.id}`, {
      method: "PUT",
      headers: {
        Cookie: secondCookie,
        "Content-Type": "application/json",
        "X-Requested-With": "MiniHost"
      },
      body: JSON.stringify({ name: "Unauthorized Rename", description: null })
    });
    assert.equal(otherUserUpdate.status, 404);

    const ownerUpdate = await fetch(`${baseUrl}/api/projects/${createdProject.id}`, {
      method: "PUT",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
        "X-Requested-With": "MiniHost"
      },
      body: JSON.stringify({ name: "Updated Integration Website", description: "Owner update" })
    });
    assert.equal(ownerUpdate.status, 200);

    const otherUserDelete = await fetch(`${baseUrl}/api/projects/${createdProject.id}`, {
      method: "DELETE",
      headers: { Cookie: secondCookie, "X-Requested-With": "MiniHost" }
    });
    assert.equal(otherUserDelete.status, 404);

    const unpublish = await fetch(`${baseUrl}/api/projects/${createdProject.id}/unpublish`, {
      method: "POST",
      headers: { Cookie: cookie, "X-Requested-With": "MiniHost" }
    });
    assert.equal(unpublish.status, 200);
    const unavailablePage = await fetch(`${baseUrl}/sites/${createdProject.subdomain}/`);
    assert.equal(unavailablePage.status, 404);

    const ownerDelete = await fetch(`${baseUrl}/api/projects/${createdProject.id}`, {
      method: "DELETE",
      headers: { Cookie: cookie, "X-Requested-With": "MiniHost" }
    });
    assert.equal(ownerDelete.status, 204);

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
    await db.delete(users).where(eq(users.email, secondEmail));
  }
});

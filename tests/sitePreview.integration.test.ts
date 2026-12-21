import test, { after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import { eq } from "drizzle-orm";
import type { Server } from "node:http";
import { db, pool } from "../src/db/index.ts";
import { deployments, projects, users } from "../src/db/schema.ts";
import { sitesRouter } from "../src/routes/sitesRoutes.ts";
import { BINARY_CONTENT_PREFIX } from "../src/db/files.ts";

let server: Server | undefined;
let ownerId: number | undefined;
let baseUrl = "";

after(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server!.close((error) => error ? reject(error) : resolve());
    });
  }
  if (ownerId !== undefined) {
    await db.delete(projects).where(eq(projects.ownerId, ownerId));
    await db.delete(users).where(eq(users.id, ownerId));
  }
  await pool.end();
});

test("live preview serves rendered HTML, frontend assets, nested indexes and isolated projects", async () => {
  const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  const [user] = await db.insert(users).values({
    uid: `preview-test:${suffix}`,
    email: `preview-${suffix}@example.test`,
    displayName: "Preview integration test"
  }).returning({ id: users.id });
  assert.ok(user);
  ownerId = user.id;

  const firstSubdomain = `preview-${suffix}`;
  const secondSubdomain = `preview-other-${suffix}`;
  const standaloneSubdomain = `preview-single-${suffix}`;
  const [firstProject] = await db.insert(projects).values({
    ownerId: user.id,
    name: "Rendered HTML preview",
    subdomain: firstSubdomain,
    status: "Live",
    detectedRuntime: "Static HTML/CSS/JS",
    expiresAt: new Date(Date.now() + 60 * 60 * 1000)
  }).returning({ id: projects.id });
  const [secondProject] = await db.insert(projects).values({
    ownerId: user.id,
    name: "Isolated project",
    subdomain: secondSubdomain,
    status: "Live",
    detectedRuntime: "Static HTML/CSS/JS",
    expiresAt: new Date(Date.now() + 60 * 60 * 1000)
  }).returning({ id: projects.id });
  const [standaloneProject] = await db.insert(projects).values({
    ownerId: user.id,
    name: "Standalone HTML upload",
    subdomain: standaloneSubdomain,
    status: "Live",
    detectedRuntime: "Static HTML/CSS/JS",
    expiresAt: new Date(Date.now() + 60 * 60 * 1000)
  }).returning({ id: projects.id });
  assert.ok(firstProject);
  assert.ok(secondProject);
  assert.ok(standaloneProject);

  const imageBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const firstFiles = [
    { path: "index.html", content: "<!doctype html><html><head><link rel=\"stylesheet\" href=\"style.css\"></head><body><h1 id=\"title\">Rendered MiniHost</h1><script src=\"app.js\"></script></body></html>", mimeType: "text/plain" },
    { path: "style.css", content: "body { color: rgb(1, 2, 3); }", mimeType: "text/plain" },
    { path: "app.js", content: "document.documentElement.dataset.preview = 'executed';", mimeType: "text/plain" },
    { path: "assets/logo.png", content: BINARY_CONTENT_PREFIX + imageBytes.toString("base64"), mimeType: "text/plain" },
    { path: "assets/fonts/site.woff2", content: BINARY_CONTENT_PREFIX + Buffer.from([0, 1, 2, 3]).toString("base64"), mimeType: "text/plain" },
    { path: "nested/index.html", content: "<h1>Nested index document</h1>", mimeType: "text/plain" }
  ];
  const secondFiles = [
    { path: "index.html", content: "<h1>Second isolated website</h1>", mimeType: "text/plain" }
  ];
  const standaloneFiles = [
    { path: "welcome.html", content: "<h1>Standalone HTML file</h1>", mimeType: "text/plain" }
  ];

  await db.insert(deployments).values([
    {
      projectId: firstProject.id,
      version: 1,
      status: "Live",
      url: `/sites/${firstSubdomain}/`,
      fileCount: firstFiles.length,
      totalBytes: 300,
      snapshotJson: JSON.stringify(firstFiles)
    },
    {
      projectId: secondProject.id,
      version: 1,
      status: "Live",
      url: `/sites/${secondSubdomain}/`,
      fileCount: secondFiles.length,
      totalBytes: 50,
      snapshotJson: JSON.stringify(secondFiles)
    },
    {
      projectId: standaloneProject.id,
      version: 1,
      status: "Live",
      url: `/sites/${standaloneSubdomain}/`,
      fileCount: standaloneFiles.length,
      totalBytes: 50,
      snapshotJson: JSON.stringify(standaloneFiles)
    }
  ]);

  const app = express();
  app.use("/sites", sitesRouter);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server!.once("listening", resolve);
    server!.once("error", reject);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  baseUrl = `http://127.0.0.1:${address.port}`;

  const htmlResponse = await fetch(`${baseUrl}/sites/${firstSubdomain}/`);
  assert.equal(htmlResponse.status, 200);
  assert.match(htmlResponse.headers.get("content-type") ?? "", /^text\/html(?:;|$)/);
  assert.equal(htmlResponse.headers.get("content-disposition"), "inline");
  assert.match(htmlResponse.headers.get("content-security-policy") ?? "", /sandbox allow-scripts/);
  assert.equal(htmlResponse.headers.get("x-content-type-options"), "nosniff");
  assert.match(await htmlResponse.text(), /<h1 id="title">Rendered MiniHost<\/h1>/);

  const cssResponse = await fetch(`${baseUrl}/sites/${firstSubdomain}/style.css`);
  assert.match(cssResponse.headers.get("content-type") ?? "", /^text\/css(?:;|$)/);
  assert.match(await cssResponse.text(), /rgb\(1, 2, 3\)/);

  const jsResponse = await fetch(`${baseUrl}/sites/${firstSubdomain}/app.js`);
  assert.match(jsResponse.headers.get("content-type") ?? "", /^application\/javascript(?:;|$)/);
  assert.match(await jsResponse.text(), /dataset\.preview/);

  const imageResponse = await fetch(`${baseUrl}/sites/${firstSubdomain}/assets/logo.png`);
  assert.equal(imageResponse.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), imageBytes);

  const fontResponse = await fetch(`${baseUrl}/sites/${firstSubdomain}/assets/fonts/site.woff2`);
  assert.equal(fontResponse.headers.get("content-type"), "font/woff2");
  assert.equal(fontResponse.headers.get("access-control-allow-origin"), "*");
  assert.deepEqual(Buffer.from(await fontResponse.arrayBuffer()), Buffer.from([0, 1, 2, 3]));

  const nestedResponse = await fetch(`${baseUrl}/sites/${firstSubdomain}/nested/`);
  assert.match(await nestedResponse.text(), /Nested index document/);
  const nestedWithoutSlash = await fetch(`${baseUrl}/sites/${firstSubdomain}/nested`);
  assert.match(await nestedWithoutSlash.text(), /Nested index document/);

  const refreshedResponse = await fetch(`${baseUrl}/sites/${firstSubdomain}/`);
  assert.equal(refreshedResponse.status, 200);
  const missingResponse = await fetch(`${baseUrl}/sites/${firstSubdomain}/missing.js`);
  assert.equal(missingResponse.status, 404);
  const traversalResponse = await fetch(`${baseUrl}/sites/${firstSubdomain}/%2e%2e%2findex.html`);
  assert.equal(traversalResponse.status, 404);

  const standaloneResponse = await fetch(`${baseUrl}/sites/${standaloneSubdomain}/`);
  assert.match(standaloneResponse.headers.get("content-type") ?? "", /^text\\/html(?:;|$)/);
  assert.match(await standaloneResponse.text(), /Standalone HTML file/);

  const isolatedResponse = await fetch(`${baseUrl}/sites/${secondSubdomain}/`);
  assert.match(await isolatedResponse.text(), /Second isolated website/);
  assert.doesNotMatch(await (await fetch(`${baseUrl}/sites/${firstSubdomain}/`)).text(), /Second isolated website/);
});

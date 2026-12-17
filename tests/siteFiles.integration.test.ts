import test, { after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/index.ts";
import { projects, siteFiles, users } from "../src/db/schema.ts";
import { upsertSiteFile } from "../src/db/files.ts";

after(async () => {
  await pool.end();
});

test("site file path validation and serialized per-site quotas hold under concurrent uploads", async () => {
  const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  const [user] = await db.insert(users).values({
    uid: `quota-test:${suffix}`,
    email: `quota-${suffix}@example.test`,
    displayName: "Quota integration test"
  }).returning({ id: users.id });

  assert.ok(user);
  const [byteProject] = await db.insert(projects).values({
    ownerId: user.id,
    name: "Concurrent byte quota test",
    subdomain: `quota-bytes-${suffix}`
  }).returning({ id: projects.id });
  const [countProject] = await db.insert(projects).values({
    ownerId: user.id,
    name: "Concurrent file count test",
    subdomain: `quota-count-${suffix}`
  }).returning({ id: projects.id });

  assert.ok(byteProject);
  assert.ok(countProject);

  try {
    assert.equal((await upsertSiteFile(byteProject.id, "../outside.txt", "x")).status, 400);
    assert.equal((await upsertSiteFile(byteProject.id, "folder/../../outside.js", "x")).status, 400);
    assert.equal((await upsertSiteFile(byteProject.id, "payload.exe", "x")).status, 400);
    assert.equal(
      (await upsertSiteFile(byteProject.id, "oversized.txt", "x".repeat(512 * 1024 + 1))).status,
      400
    );

    const maxFile = "x".repeat(512 * 1024);
    const byteUploads = await Promise.all(
      Array.from({ length: 11 }, (_, index) =>
        upsertSiteFile(byteProject.id, `asset-${index}.txt`, maxFile)
      )
    );
    assert.equal(byteUploads.filter((result) => result.file).length, 10);
    const byteFailures = byteUploads.filter((result) => result.error);
    assert.equal(byteFailures.length, 1);
    assert.match(byteFailures[0]?.error ?? "", /5 MB/);

    const byteRows = await db.select({
      path: siteFiles.path,
      sizeBytes: siteFiles.sizeBytes
    }).from(siteFiles).where(eq(siteFiles.projectId, byteProject.id));
    assert.equal(byteRows.length, 10);
    assert.equal(byteRows.reduce((sum, row) => sum + row.sizeBytes, 0), 5 * 1024 * 1024);

    const replacement = await upsertSiteFile(byteProject.id, byteRows[0]!.path, "");
    assert.ok(replacement.file, "updating an existing path should release its previous byte usage");
    const refill = await upsertSiteFile(byteProject.id, "after-quota.txt", maxFile);
    assert.ok(refill.file, "a new file should fit after replacing a 512 KB file with an empty file");

    const finalByteRows = await db.select({ sizeBytes: siteFiles.sizeBytes })
      .from(siteFiles).where(eq(siteFiles.projectId, byteProject.id));
    assert.equal(finalByteRows.reduce((sum, row) => sum + row.sizeBytes, 0), 5 * 1024 * 1024);

    const countUploads = await Promise.all(
      Array.from({ length: 101 }, (_, index) =>
        upsertSiteFile(countProject.id, `file-${index}.txt`, "x")
      )
    );
    assert.equal(countUploads.filter((result) => result.file).length, 100);
    const countFailures = countUploads.filter((result) => result.error);
    assert.equal(countFailures.length, 1);
    assert.match(countFailures[0]?.error ?? "", /at most 100 files/);

    const countRows = await db.select({ id: siteFiles.id })
      .from(siteFiles).where(eq(siteFiles.projectId, countProject.id));
    assert.equal(countRows.length, 100);
  } finally {
    await db.delete(projects).where(eq(projects.ownerId, user.id));
    await db.delete(users).where(eq(users.id, user.id));
  }
});

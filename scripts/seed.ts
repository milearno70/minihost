import "dotenv/config";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/index.ts";
import { users } from "../src/db/schema.ts";

async function seed() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_INITIAL_PASSWORD;

  if (!email || !password) {
    throw new Error("ADMIN_EMAIL and ADMIN_INITIAL_PASSWORD are required for admin seeding.");
  }
  if (password.length < 14) {
    throw new Error("ADMIN_INITIAL_PASSWORD must be at least 14 characters.");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await db.transaction(async (tx) => {
    const existing = await tx.select().from(users).where(eq(users.email, email)).limit(1);
    if (existing[0]) {
      if (existing[0].role !== "admin") {
        throw new Error("ADMIN_EMAIL already belongs to a non-admin account; refusing privilege escalation.");
      }
      return;
    }

    await tx.insert(users).values({
      uid: `local:${crypto.randomUUID()}`,
      email,
      displayName: "MiniHost Administrator",
      passwordHash,
      role: "admin",
      isActive: true
    });
  });
  process.stdout.write("Admin seed verified. No password was logged.\n");
}

seed().catch((error) => {
  process.stderr.write((error instanceof Error ? error.message : "Seed failed") + "\n");
  process.exitCode = 1;
}).finally(async () => {
  await pool.end();
});

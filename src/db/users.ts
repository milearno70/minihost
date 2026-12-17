import crypto from "node:crypto";
import { and, eq, ilike, like, sql } from "drizzle-orm";
import { db } from "./index.ts";
import { users } from "./schema.ts";

export type DbUser = typeof users.$inferSelect;

export function getConfiguredAdminEmail(): string {
  return process.env["ADMIN_EMAIL"]?.trim().toLowerCase() ?? "";
}

export async function hasAnyAdmin(): Promise<boolean> {
  try {
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, "admin"))
      .limit(1);
    return rows.length > 0;
  } catch (error) {
    console.error("Database hasAnyAdmin check failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function claimInitialAdmin(
  userId: number
): Promise<{ claimed: boolean; user?: DbUser; reason?: string }> {
  if (getConfiguredAdminEmail()) {
    return {
      claimed: false,
      reason: "Initial administrator is configured via ADMIN_EMAIL."
    };
  }

  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(741852963)`);
      const existingAdmins = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, "admin"))
        .limit(1);

      if (existingAdmins.length > 0) {
        return {
          claimed: false,
          reason: "An administrator account already exists."
        };
      }

      const updated = await tx
        .update(users)
        .set({ role: "admin" })
        .where(eq(users.id, userId))
        .returning();

      return updated[0]
        ? { claimed: true, user: updated[0] }
        : { claimed: false, reason: "User account not found." };
    });
  } catch (error) {
    console.error("Database claimInitialAdmin failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function getUserById(userId: number): Promise<DbUser | null> {
  try {
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error("Database getUserById failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function registerLocalUser(input: {
  email: string;
  displayName: string;
  passwordHash: string;
}): Promise<{ conflict: true } | { conflict: false; user: DbUser }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const configuredAdmin = getConfiguredAdminEmail();
  const isConfiguredAdmin = emailVerified && Boolean(configuredAdmin) && normalizedEmail === configuredAdmin;

  try {
    return await db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(users)
        .where(ilike(users.email, normalizedEmail))
        .limit(1);

      const existing = existingRows[0];
      if (existing) {
        // Claim pre-created pending account from Admin console if it has no password/Google link yet
        if (existing.uid.startsWith("pending:") && !existing.passwordHash) {
          const updated = await tx
            .update(users)
            .set({
              uid: `local:${crypto.randomUUID()}`,
              email: normalizedEmail,
              displayName: input.displayName.trim(),
              passwordHash: input.passwordHash,
              role: isConfiguredAdmin ? "admin" : existing.role
            })
            .where(eq(users.id, existing.id))
            .returning();
          return { conflict: false as const, user: updated[0] };
        }
        return { conflict: true as const };
      }

      const inserted = await tx
        .insert(users)
        .values({
          uid: `local:${crypto.randomUUID()}`,
          email: normalizedEmail,
          displayName: input.displayName.trim(),
          passwordHash: input.passwordHash,
          role: isConfiguredAdmin ? "admin" : "user",
          isActive: true
        })
        .returning();

      return { conflict: false as const, user: inserted[0] };
    });
  } catch (error) {
    console.error("Database registerLocalUser failed:", error);
    throw new Error("Unable to register account right now.", { cause: error });
  }
}

export async function findUserForPasswordLogin(email: string): Promise<DbUser | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const configuredAdmin = getConfiguredAdminEmail();
  const isConfiguredAdmin = Boolean(configuredAdmin) && normalizedEmail === configuredAdmin;

  try {
    const rows = await db
      .select()
      .from(users)
      .where(ilike(users.email, normalizedEmail))
      .limit(1);

    const user = rows[0];
    if (!user) {
      return null;
    }

    if (isConfiguredAdmin && user.role !== "admin") {
      const updated = await db
        .update(users)
        .set({ role: "admin" })
        .where(eq(users.id, user.id))
        .returning();
      return updated[0] ?? user;
    }

    return user;
  } catch (error) {
    console.error("Database findUserForPasswordLogin failed:", error);
    throw new Error("Unable to sign in right now.", { cause: error });
  }
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName: string,
  emailVerified = false
): Promise<DbUser> {
  const configuredAdmin = getConfiguredAdminEmail();
  const normalizedEmail = email.trim().toLowerCase();
  const isConfiguredAdmin = Boolean(configuredAdmin) && normalizedEmail === configuredAdmin;

  try {
    const existingByUid = await db
      .select()
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);

    if (existingByUid[0]) {
      const current = existingByUid[0];
      const nextRole = isConfiguredAdmin ? "admin" : current.role;
      if (
        current.email !== email
        || current.displayName !== displayName
        || current.role !== nextRole
      ) {
        const updated = await db
          .update(users)
          .set({ email, displayName, role: nextRole })
          .where(eq(users.id, current.id))
          .returning();
        return updated[0];
      }
      return current;
    }

    // Link pre-created pending user or verified local password user with the same email
    if (normalizedEmail && emailVerified) {
      const pendingMatch = await db
        .select()
        .from(users)
        .where(and(ilike(users.email, normalizedEmail), like(users.uid, "pending:%")))
        .limit(1);

      if (pendingMatch[0]) {
        const linked = await db
          .update(users)
          .set({
            uid,
            email,
            displayName: pendingMatch[0].displayName || displayName,
            role: isConfiguredAdmin ? "admin" : pendingMatch[0].role
          })
          .where(eq(users.id, pendingMatch[0].id))
          .returning();
        return linked[0];
      }

      if (emailVerified) {
        const localMatch = await db
          .select()
          .from(users)
          .where(and(ilike(users.email, normalizedEmail), like(users.uid, "local:%")))
          .limit(1);

        if (localMatch[0]) {
          const linked = await db
            .update(users)
            .set({
              uid,
              displayName: localMatch[0].displayName || displayName,
              role: isConfiguredAdmin ? "admin" : localMatch[0].role
            })
            .where(eq(users.id, localMatch[0].id))
            .returning();
          return linked[0];
        }
      }
    }

    const inserted = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName,
        role: isConfiguredAdmin ? "admin" : "user"
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName
        }
      })
      .returning();

    return inserted[0];
  } catch (error) {
    console.error("Database user upsert failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

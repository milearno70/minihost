import { db } from "./index.ts";
import { users } from "./schema.ts";

export type DbUser = typeof users.$inferSelect;

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName: string
): Promise<DbUser> {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName
        }
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error("Database user upsert failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

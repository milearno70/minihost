import { and, asc, desc, eq, ilike } from "drizzle-orm";
import { db } from "./index.ts";
import { projects } from "./schema.ts";

export type DbProject = typeof projects.$inferSelect;

function escapeLikePattern(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as { code?: string; cause?: { code?: string } };
  return err.code === "23505" || err.cause?.code === "23505";
}

export async function listProjects(
  ownerId: number,
  page: number,
  pageSize: number,
  search?: string
): Promise<DbProject[]> {
  try {
    const condition = search
      ? and(
          eq(projects.ownerId, ownerId),
          ilike(projects.name, `%${escapeLikePattern(search)}%`)
        )
      : eq(projects.ownerId, ownerId);

    return await db
      .select()
      .from(projects)
      .where(condition)
      .orderBy(desc(projects.createdAt), asc(projects.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
  } catch (error) {
    console.error("Database listProjects query failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function getProjectById(
  ownerId: number,
  projectId: string
): Promise<DbProject | null> {
  try {
    const rows = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.ownerId, ownerId)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error("Database getProjectById query failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function isSubdomainTaken(subdomain: string): Promise<boolean> {
  try {
    const rows = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.subdomain, subdomain))
      .limit(1);
    return rows.length > 0;
  } catch (error) {
    console.error("Database isSubdomainTaken query failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function createProject(
  ownerId: number,
  input: { name: string; description: string | null; subdomain: string }
): Promise<{ project: DbProject | null; conflict: boolean }> {
  try {
    const rows = await db
      .insert(projects)
      .values({
        ownerId,
        name: input.name,
        description: input.description,
        subdomain: input.subdomain,
        sourceType: "Zip",
        status: "Draft"
      })
      .returning();

    return { project: rows[0], conflict: false };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { project: null, conflict: true };
    }
    console.error("Database createProject query failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function updateProject(
  ownerId: number,
  projectId: string,
  input: { name: string; description: string | null }
): Promise<DbProject | null> {
  try {
    const rows = await db
      .update(projects)
      .set({
        name: input.name,
        description: input.description,
        updatedAt: new Date()
      })
      .where(and(eq(projects.id, projectId), eq(projects.ownerId, ownerId)))
      .returning();

    return rows[0] ?? null;
  } catch (error) {
    console.error("Database updateProject query failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function deleteProject(
  ownerId: number,
  projectId: string
): Promise<boolean> {
  try {
    const rows = await db
      .delete(projects)
      .where(and(eq(projects.id, projectId), eq(projects.ownerId, ownerId)))
      .returning({ id: projects.id });

    return rows.length > 0;
  } catch (error) {
    console.error("Database deleteProject query failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

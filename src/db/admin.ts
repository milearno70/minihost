import crypto from "node:crypto";
import { and, count, desc, eq, gt, ilike, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { db } from "./index.ts";
import { deployments, projects, siteFiles, users } from "./schema.ts";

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

export async function checkDatabaseHealth(): Promise<{
  connected: boolean;
  latencyMs: number | null;
}> {
  const started = Date.now();
  try {
    await db.execute(sql`SELECT 1`);
    return {
      connected: true,
      latencyMs: Date.now() - started
    };
  } catch (error) {
    console.error("Admin database health check failed:", error);
    return {
      connected: false,
      latencyMs: null
    };
  }
}

export async function getAdminOverview() {
  try {
    const now = new Date();

    const [
      userTotals,
      activeUserTotals,
      adminUserTotals,
      projectTotals,
      liveProjectTotals,
      deploymentTotals,
      successDeployTotals,
      failedDeployTotals,
      recentUsers,
      recentProjectsRows,
      recentDeploymentsRows,
      dbHealth
    ] = await Promise.all([
      db.select({ value: count() }).from(users),
      db.select({ value: count() }).from(users).where(eq(users.isActive, true)),
      db.select({ value: count() }).from(users).where(eq(users.role, "admin")),
      db.select({ value: count() }).from(projects),
      db
        .select({ value: count() })
        .from(projects)
        .where(
          and(
            eq(projects.status, "Live"),
            or(isNull(projects.expiresAt), gt(projects.expiresAt, now))
          )
        ),
      db.select({ value: count() }).from(deployments),
      db.select({ value: count() }).from(deployments).where(eq(deployments.status, "Live")),
      db.select({ value: count() }).from(deployments).where(eq(deployments.status, "Failed")),
      db
        .select({
          id: users.id,
          email: users.email,
          displayName: users.displayName,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt
        })
        .from(users)
        .orderBy(desc(users.createdAt))
        .limit(5),
      db
        .select({
          id: projects.id,
          name: projects.name,
          subdomain: projects.subdomain,
          status: projects.status,
          expiresAt: projects.expiresAt,
          detectedRuntime: projects.detectedRuntime,
          createdAt: projects.createdAt,
          ownerEmail: users.email,
          ownerName: users.displayName
        })
        .from(projects)
        .innerJoin(users, eq(projects.ownerId, users.id))
        .orderBy(desc(projects.createdAt))
        .limit(5),
      db
        .select({
          id: deployments.id,
          projectId: deployments.projectId,
          projectName: projects.name,
          subdomain: projects.subdomain,
          ownerEmail: users.email,
          ownerName: users.displayName,
          version: deployments.version,
          status: deployments.status,
          url: deployments.url,
          fileCount: deployments.fileCount,
          createdAt: deployments.createdAt
        })
        .from(deployments)
        .innerJoin(projects, eq(deployments.projectId, projects.id))
        .innerJoin(users, eq(projects.ownerId, users.id))
        .orderBy(desc(deployments.createdAt))
        .limit(5),
      checkDatabaseHealth()
    ]);

    const totalProjects = Number(projectTotals[0]?.value ?? 0);
    const liveProjects = Number(liveProjectTotals[0]?.value ?? 0);

    return {
      stats: {
        totalUsers: Number(userTotals[0]?.value ?? 0),
        activeUsers: Number(activeUserTotals[0]?.value ?? 0),
        adminUsers: Number(adminUserTotals[0]?.value ?? 0),
        totalProjects,
        liveProjects,
        draftProjects: Math.max(0, totalProjects - liveProjects),
        totalDeployments: Number(deploymentTotals[0]?.value ?? 0),
        successfulDeployments: Number(successDeployTotals[0]?.value ?? 0),
        failedDeployments: Number(failedDeployTotals[0]?.value ?? 0)
      },
      recentUsers,
      recentProjects: recentProjectsRows,
      recentDeployments: recentDeploymentsRows,
      health: {
        apiStatus: "healthy",
        databaseStatus: dbHealth.connected ? "connected" : "disconnected",
        dbLatencyMs: dbHealth.latencyMs
      }
    };
  } catch (error) {
    console.error("Database getAdminOverview failed:", error);
    throw new Error("Unable to load overview statistics.", { cause: error });
  }
}

export async function listAdminUsers(params: {
  page: number;
  pageSize: number;
  search?: string;
  role?: string;
  status?: string;
}) {
  try {
    const conditions: SQL[] = [];
    if (params.search) {
      const pattern = `%${escapeLikePattern(params.search)}%`;
      const searchCond = or(ilike(users.email, pattern), ilike(users.displayName, pattern));
      if (searchCond) {
        conditions.push(searchCond);
      }
    }
    if (params.role === "admin" || params.role === "user") {
      conditions.push(eq(users.role, params.role));
    }
    if (params.status === "active") {
      conditions.push(eq(users.isActive, true));
    } else if (params.status === "inactive") {
      conditions.push(eq(users.isActive, false));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(users).where(whereClause),
      db
        .select({
          id: users.id,
          uid: users.uid,
          email: users.email,
          displayName: users.displayName,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt
        })
        .from(users)
        .where(whereClause)
        .orderBy(desc(users.createdAt), desc(users.id))
        .limit(params.pageSize)
        .offset((params.page - 1) * params.pageSize)
    ]);

    return {
      items: rows,
      total: Number(totalRows[0]?.value ?? 0),
      page: params.page,
      pageSize: params.pageSize
    };
  } catch (error) {
    console.error("Database listAdminUsers failed:", error);
    throw new Error("Unable to load users.", { cause: error });
  }
}

export async function getAdminUserDetails(userId: number) {
  try {
    const userRows = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const user = userRows[0];
    if (!user) {
      return null;
    }

    const [projCountRows, depCountRows, userProjects] = await Promise.all([
      db.select({ value: count() }).from(projects).where(eq(projects.ownerId, userId)),
      db
        .select({ value: count() })
        .from(deployments)
        .innerJoin(projects, eq(deployments.projectId, projects.id))
        .where(eq(projects.ownerId, userId)),
      db
        .select({
          id: projects.id,
          name: projects.name,
          subdomain: projects.subdomain,
          status: projects.status,
          createdAt: projects.createdAt
        })
        .from(projects)
        .where(eq(projects.ownerId, userId))
        .orderBy(desc(projects.createdAt))
        .limit(10)
    ]);

    return {
      ...user,
      projectCount: Number(projCountRows[0]?.value ?? 0),
      deploymentCount: Number(depCountRows[0]?.value ?? 0),
      projects: userProjects
    };
  } catch (error) {
    console.error("Database getAdminUserDetails failed:", error);
    throw new Error("Unable to load user details.", { cause: error });
  }
}

export async function createAdminUser(input: {
  email: string;
  displayName: string;
  role: "user" | "admin";
  isActive: boolean;
}) {
  try {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(ilike(users.email, input.email))
      .limit(1);

    if (existing.length > 0) {
      return { conflict: true as const };
    }

    const rows = await db
      .insert(users)
      .values({
        uid: `pending:${crypto.randomUUID()}`,
        email: input.email,
        displayName: input.displayName,
        role: input.role,
        isActive: input.isActive
      })
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt
      });

    return { conflict: false as const, user: rows[0] };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { conflict: true as const };
    }
    console.error("Database createAdminUser failed:", error);
    throw new Error("Unable to create user.", { cause: error });
  }
}

export async function updateAdminUser(
  userId: number,
  input: {
    displayName?: string;
    role?: "user" | "admin";
    isActive?: boolean;
  }
) {
  try {
    const updates: Partial<typeof users.$inferInsert> = {};
    if (input.displayName !== undefined) {
      updates.displayName = input.displayName;
    }
    if (input.role !== undefined) {
      updates.role = input.role;
    }
    if (input.isActive !== undefined) {
      updates.isActive = input.isActive;
    }

    if (Object.keys(updates).length === 0) {
      const current = await db
        .select({
          id: users.id,
          uid: users.uid,
          email: users.email,
          displayName: users.displayName,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      return current[0] ?? null;
    }

    const rows = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, userId))
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt
      });

    return rows[0] ?? null;
  } catch (error) {
    console.error("Database updateAdminUser failed:", error);
    throw new Error("Unable to update user.", { cause: error });
  }
}

export async function deleteAdminUser(userId: number): Promise<boolean> {
  try {
    const rows = await db
      .delete(users)
      .where(eq(users.id, userId))
      .returning({ id: users.id });
    return rows.length > 0;
  } catch (error) {
    console.error("Database deleteAdminUser failed:", error);
    throw new Error("Unable to delete user.", { cause: error });
  }
}

export async function listAdminProjects(params: {
  page: number;
  pageSize: number;
  search?: string;
  status?: string;
}) {
  try {
    const now = new Date();
    const conditions: SQL[] = [];

    if (params.search) {
      const pattern = `%${escapeLikePattern(params.search)}%`;
      const searchCond = or(
        ilike(projects.name, pattern),
        ilike(projects.subdomain, pattern),
        ilike(users.email, pattern),
        ilike(users.displayName, pattern)
      );
      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    if (params.status === "Draft") {
      conditions.push(eq(projects.status, "Draft"));
    } else if (params.status === "Live") {
      const liveCond = and(
        eq(projects.status, "Live"),
        or(isNull(projects.expiresAt), gt(projects.expiresAt, now))
      );
      if (liveCond) {
        conditions.push(liveCond);
      }
    } else if (params.status === "Expired") {
      const expCond = and(eq(projects.status, "Live"), lte(projects.expiresAt, now));
      if (expCond) {
        conditions.push(expCond);
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(projects)
        .innerJoin(users, eq(projects.ownerId, users.id))
        .where(whereClause),
      db
        .select({
          id: projects.id,
          ownerId: projects.ownerId,
          ownerEmail: users.email,
          ownerName: users.displayName,
          name: projects.name,
          description: projects.description,
          sourceType: projects.sourceType,
          detectedRuntime: projects.detectedRuntime,
          subdomain: projects.subdomain,
          status: projects.status,
          expiresAt: projects.expiresAt,
          createdAt: projects.createdAt,
          updatedAt: projects.updatedAt
        })
        .from(projects)
        .innerJoin(users, eq(projects.ownerId, users.id))
        .where(whereClause)
        .orderBy(desc(projects.createdAt))
        .limit(params.pageSize)
        .offset((params.page - 1) * params.pageSize)
    ]);

    return {
      items: rows,
      total: Number(totalRows[0]?.value ?? 0),
      page: params.page,
      pageSize: params.pageSize
    };
  } catch (error) {
    console.error("Database listAdminProjects failed:", error);
    throw new Error("Unable to load projects.", { cause: error });
  }
}

export async function getAdminProjectDetails(projectId: string) {
  try {
    const rows = await db
      .select({
        id: projects.id,
        ownerId: projects.ownerId,
        ownerEmail: users.email,
        ownerName: users.displayName,
        name: projects.name,
        description: projects.description,
        sourceType: projects.sourceType,
        detectedRuntime: projects.detectedRuntime,
        subdomain: projects.subdomain,
        status: projects.status,
        expiresAt: projects.expiresAt,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt
      })
      .from(projects)
      .innerJoin(users, eq(projects.ownerId, users.id))
      .where(eq(projects.id, projectId))
      .limit(1);

    const project = rows[0];
    if (!project) {
      return null;
    }

    const [fileCountRows, deploymentCountRows, recentDeployments] = await Promise.all([
      db.select({ value: count() }).from(siteFiles).where(eq(siteFiles.projectId, projectId)),
      db.select({ value: count() }).from(deployments).where(eq(deployments.projectId, projectId)),
      db
        .select({
          id: deployments.id,
          version: deployments.version,
          status: deployments.status,
          url: deployments.url,
          fileCount: deployments.fileCount,
          totalBytes: deployments.totalBytes,
          createdAt: deployments.createdAt
        })
        .from(deployments)
        .where(eq(deployments.projectId, projectId))
        .orderBy(desc(deployments.version), desc(deployments.createdAt))
        .limit(10)
    ]);

    return {
      ...project,
      fileCount: Number(fileCountRows[0]?.value ?? 0),
      deploymentCount: Number(deploymentCountRows[0]?.value ?? 0),
      deployments: recentDeployments
    };
  } catch (error) {
    console.error("Database getAdminProjectDetails failed:", error);
    throw new Error("Unable to load project details.", { cause: error });
  }
}

export async function createAdminProject(input: {
  ownerId: number;
  name: string;
  description: string | null;
  subdomain: string;
  status: "Draft" | "Live";
}) {
  try {
    const rows = await db
      .insert(projects)
      .values({
        ownerId: input.ownerId,
        name: input.name,
        description: input.description,
        subdomain: input.subdomain,
        sourceType: "Zip",
        status: input.status
      })
      .returning();

    return { conflict: false as const, project: rows[0] };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { conflict: true as const };
    }
    console.error("Database createAdminProject failed:", error);
    throw new Error("Unable to create project.", { cause: error });
  }
}

export async function updateAdminProject(
  projectId: string,
  input: {
    name?: string;
    description?: string | null;
    status?: "Draft" | "Live";
    ownerId?: number;
  }
) {
  try {
    const updates: Partial<typeof projects.$inferInsert> = {
      updatedAt: new Date()
    };
    if (input.name !== undefined) {
      updates.name = input.name;
    }
    if (input.description !== undefined) {
      updates.description = input.description;
    }
    if (input.status !== undefined) {
      updates.status = input.status;
    }
    if (input.ownerId !== undefined) {
      updates.ownerId = input.ownerId;
    }

    const rows = await db
      .update(projects)
      .set(updates)
      .where(eq(projects.id, projectId))
      .returning();

    return rows[0] ?? null;
  } catch (error) {
    console.error("Database updateAdminProject failed:", error);
    throw new Error("Unable to update project.", { cause: error });
  }
}

export async function deleteAdminProject(projectId: string): Promise<boolean> {
  try {
    const rows = await db
      .delete(projects)
      .where(eq(projects.id, projectId))
      .returning({ id: projects.id });
    return rows.length > 0;
  } catch (error) {
    console.error("Database deleteAdminProject failed:", error);
    throw new Error("Unable to delete project.", { cause: error });
  }
}

export async function listAdminDeployments(params: {
  page: number;
  pageSize: number;
  search?: string;
  status?: string;
}) {
  try {
    const conditions: SQL[] = [];
    if (params.search) {
      const pattern = `%${escapeLikePattern(params.search)}%`;
      const searchCond = or(
        ilike(projects.name, pattern),
        ilike(projects.subdomain, pattern),
        ilike(users.email, pattern),
        ilike(users.displayName, pattern)
      );
      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    if (params.status && params.status !== "all") {
      conditions.push(eq(deployments.status, params.status));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(deployments)
        .innerJoin(projects, eq(deployments.projectId, projects.id))
        .innerJoin(users, eq(projects.ownerId, users.id))
        .where(whereClause),
      db
        .select({
          id: deployments.id,
          projectId: deployments.projectId,
          projectName: projects.name,
          subdomain: projects.subdomain,
          ownerId: projects.ownerId,
          ownerEmail: users.email,
          ownerName: users.displayName,
          version: deployments.version,
          status: deployments.status,
          url: deployments.url,
          fileCount: deployments.fileCount,
          totalBytes: deployments.totalBytes,
          createdAt: deployments.createdAt
        })
        .from(deployments)
        .innerJoin(projects, eq(deployments.projectId, projects.id))
        .innerJoin(users, eq(projects.ownerId, users.id))
        .where(whereClause)
        .orderBy(desc(deployments.createdAt))
        .limit(params.pageSize)
        .offset((params.page - 1) * params.pageSize)
    ]);

    return {
      items: rows,
      total: Number(totalRows[0]?.value ?? 0),
      page: params.page,
      pageSize: params.pageSize
    };
  } catch (error) {
    console.error("Database listAdminDeployments failed:", error);
    throw new Error("Unable to load deployments.", { cause: error });
  }
}

export async function userExistsById(userId: number): Promise<boolean> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows.length > 0;
}

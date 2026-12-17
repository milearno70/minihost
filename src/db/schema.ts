import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  uid: text("uid").notNull().unique(),
  email: text("email").notNull(),
  displayName: text("display_name").notNull().default(""),
  passwordHash: text("password_hash"),
  role: text("role").notNull().default("user"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  uniqueIndex("users_email_lower_unique").on(sql`lower(${table.email})`),
  check("users_role_check", sql`${table.role} IN ('user', 'admin')`)
]);

export const projects = pgTable("projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: integer("owner_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  name: text("name").notNull(),
  description: text("description"),
  sourceType: text("source_type").notNull().default("Zip"),
  repositoryUrl: text("repository_url"),
  detectedRuntime: text("detected_runtime"),
  subdomain: text("subdomain").notNull().unique(),
  status: text("status").notNull().default("Draft"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("projects_owner_created_idx").on(table.ownerId, table.createdAt),
  index("projects_status_idx").on(table.status),
  check("projects_status_check", sql`${table.status} IN ('Draft', 'Live', 'Expired')`)
]);

export const siteFiles = pgTable("site_files", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }).notNull(),
  path: text("path").notNull(),
  content: text("content").notNull().default(""),
  mimeType: text("mime_type").notNull().default("text/plain"),
  sizeBytes: integer("size_bytes").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  uniqueIndex("site_files_project_path_idx").on(table.projectId, table.path),
  index("site_files_project_idx").on(table.projectId),
  check("site_files_size_check", sql`${table.sizeBytes} >= 0`)
]);

export const deployments = pgTable("deployments", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }).notNull(),
  version: integer("version").notNull().default(1),
  status: text("status").notNull().default("Pending"),
  url: text("url"),
  fileCount: integer("file_count").notNull().default(0),
  totalBytes: integer("total_bytes").notNull().default(0),
  snapshotJson: text("snapshot_json"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("deployments_project_created_idx").on(table.projectId, table.createdAt),
  check("deployments_version_check", sql`${table.version} > 0`),
  check("deployments_status_check", sql`${table.status} IN ('Pending', 'Live', 'Failed', 'Archived')`),
  check("deployments_counts_check", sql`${table.fileCount} >= 0 AND ${table.totalBytes} >= 0`)
]);

export const usersRelations = relations(users, ({ many }) => ({ projects: many(projects) }));
export const projectsRelations = relations(projects, ({ one, many }) => ({
  owner: one(users, { fields: [projects.ownerId], references: [users.id] }),
  files: many(siteFiles),
  deployments: many(deployments)
}));
export const siteFilesRelations = relations(siteFiles, ({ one }) => ({
  project: one(projects, { fields: [siteFiles.projectId], references: [projects.id] })
}));
export const deploymentsRelations = relations(deployments, ({ one }) => ({
  project: one(projects, { fields: [deployments.projectId], references: [projects.id] })
}));

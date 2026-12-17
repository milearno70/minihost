CREATE TABLE IF NOT EXISTS "users" (
  "id" serial PRIMARY KEY,
  "uid" text NOT NULL UNIQUE,
  "email" text NOT NULL,
  "display_name" text NOT NULL DEFAULT '',
  "password_hash" text,
  "role" text NOT NULL DEFAULT 'user' CHECK ("role" IN ('user','admin')),
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_lower_unique" ON "users" (lower("email"));

CREATE TABLE IF NOT EXISTS "projects" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text,
  "source_type" text NOT NULL DEFAULT 'Zip',
  "repository_url" text,
  "detected_runtime" text,
  "subdomain" text NOT NULL UNIQUE,
  "status" text NOT NULL DEFAULT 'Draft' CHECK ("status" IN ('Draft','Live','Expired')),
  "expires_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "projects_owner_created_idx" ON "projects" ("owner_id","created_at");
CREATE INDEX IF NOT EXISTS "projects_status_idx" ON "projects" ("status");

CREATE TABLE IF NOT EXISTS "site_files" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "path" text NOT NULL,
  "content" text NOT NULL DEFAULT '',
  "mime_type" text NOT NULL DEFAULT 'text/plain',
  "size_bytes" integer NOT NULL DEFAULT 0 CHECK ("size_bytes" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "site_files_project_path_idx" ON "site_files" ("project_id","path");
CREATE INDEX IF NOT EXISTS "site_files_project_idx" ON "site_files" ("project_id");

CREATE TABLE IF NOT EXISTS "deployments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "version" integer NOT NULL DEFAULT 1 CHECK ("version" > 0),
  "status" text NOT NULL DEFAULT 'Pending' CHECK ("status" IN ('Pending','Live','Failed','Archived')),
  "url" text,
  "file_count" integer NOT NULL DEFAULT 0 CHECK ("file_count" >= 0),
  "total_bytes" integer NOT NULL DEFAULT 0 CHECK ("total_bytes" >= 0),
  "snapshot_json" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "deployments_project_created_idx" ON "deployments" ("project_id","created_at");

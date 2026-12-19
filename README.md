# MiniHost

MiniHost is a full-stack mini hosting platform where users can create website projects, upload/edit HTML/CSS/JS and SQL files, publish live previews under `/sites/:subdomain/`, and manage platform operations from an integrated Admin Dashboard at `/admin`. C# files are accepted for a limited syntax-based preview; MiniHost does not compile or execute arbitrary .NET programs.

## Architecture & Stack

- **Backend**: Node.js 22, Express 5 (`server.ts`, `src/routes/*`), Drizzle ORM (`src/db/*`), PostgreSQL
- **Authentication**: Firebase Authentication (Google Sign-In) verified server-side via `firebase-admin`
- **Frontend**: Multi-page Vite application (`frontend/pages/index.html`, `frontend/pages/admin.html`, `frontend/pages/login.html`, `frontend/pages/register.html`)
- **Production Routing**: Nginx (`infra/nginx/default.conf`) serving built frontend assets and proxying `/api/*` and `/sites/*` to the Node.js backend container (`docker-compose.yml`)

## Requirements

- Node.js 22+
- PostgreSQL 15+ (configured via `SQL_HOST`, `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`)
- Firebase project credentials (`firebase-applet-config.json`)

## Local Setup

1. Copy `.env.example` to `.env` and fill in your PostgreSQL connection settings (and optional `ADMIN_EMAIL`):
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Push the Drizzle schema to PostgreSQL (creates `users`, `projects`, `site_files`, `deployments`, including `users.role`):
   ```bash
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   ```
4. Start the development server on port `3000`:
   ```bash
   npm run dev
   ```

## Build & Production

```bash
npm run lint
npm run build
NODE_ENV=production npm start
```

Or run with Docker Compose (Nginx frontend on port `80` + Express backend on port `3000`):

```bash
docker compose up -d --build
```

## Admin Dashboard (`/admin`)

MiniHost includes an integrated SaaS administration console at `/admin`, protected by Firebase authentication and server-side role checks (`requireAdmin`).

### Initial Admin Setup

There are two ways to grant the first administrator account:

1. **Environment variable (`ADMIN_EMAIL`)**: Set `ADMIN_EMAIL=you@example.com` in `.env`. When that user signs in with Google, their `users.role` is promoted to `admin`.
2. **One-time self-bootstrap (when `ADMIN_EMAIL` is unset and zero admins exist)**: Sign in at `/admin` and click **Claim Initial Admin Access** (`POST /api/admin/bootstrap`). This endpoint automatically locks itself once an administrator exists.

### Admin Capabilities & API Endpoints

All `/api/admin/*` endpoints (except `POST /api/admin/bootstrap`) require a valid Firebase Bearer token belonging to an active user with `role === "admin"`.

| Endpoint | Purpose |
|---|---|
| `GET /api/admin/overview` | Real PostgreSQL counts (users, projects, deployments, live/failed) + recent activity + DB status |
| `GET /api/admin/users` | Paginated user listing with `search`, `role`, and `status` filters (never returns passwords/hashes) |
| `GET /api/admin/users/:id` | User details with project/deployment counts and owned projects |
| `POST /api/admin/users` | Pre-register a user account (`pending:<uuid>` linked automatically on first Google sign-in) |
| `PUT /api/admin/users/:id` | Update `displayName`, `role`, or `isActive` (prevents self-demotion and self-deactivation) |
| `DELETE /api/admin/users/:id` | Delete user and cascade-owned records (prevents self-deletion) |
| `GET /api/admin/projects` | Paginated project listing across all owners with `search` and `status` (`Live`, `Draft`, `Expired`) |
| `GET /api/admin/projects/:id` | Project details, file/deployment counts, and recent deployment history |
| `POST /api/admin/projects` | Create a project and assign it to any registered owner |
| `PUT /api/admin/projects/:id` | Edit project name, description, status (`Draft` / `Live`), or owner |
| `DELETE /api/admin/projects/:id` | Delete project and its files/deployments |
| `GET /api/admin/deployments` | Paginated deployment ledger across all projects with `search` and `status` filters |
| `GET /api/admin/system` | Real backend health, `SELECT 1` PostgreSQL connectivity & latency, Node version, and uptime |
| `GET /api/health` / `GET /api/health/db` | Public API health and PostgreSQL connectivity endpoints |

## Repository Layout

- `server.ts` — Express server entry point, API mounting, `/admin` & `/` HTML serving
- `src/db/` — PostgreSQL Drizzle schema (`schema.ts`), connection pool, and data repositories (`admin.ts`, `projects.ts`, `users.ts`)
- `src/middleware/auth.ts` — Firebase token verification (`requireAuth`) and admin RBAC (`requireAdmin`)
- `src/routes/` — Express routers (`adminRoutes.ts`, `authRoutes.ts`, `healthRoutes.ts`, `projectRoutes.ts`, `sitesRoutes.ts`)
- `frontend/` — Multi-page frontend (`pages/index.html`, `pages/admin.html`, `pages/login.html`, `pages/register.html`, `css/`, `js/`)
- `infra/nginx/default.conf` — Production Nginx reverse proxy configuration (`/`, `/admin`, `/api/`, `/sites/`)
- `docker-compose.yml`, `Dockerfile.backend`, `Dockerfile.frontend` — Container definitions
- `docs/DEVOPS_GUIDE.md` — Deployment & architecture guide

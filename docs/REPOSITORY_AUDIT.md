# MiniHost Repository Audit

Audit date: 2026-12-17
Repository: https://github.com/milearno70/minihost
Audited ref: main
Implementation branch: feature/minihost-completion (created from main)
Latest main commit observed: 91f19bdf62bb1cf7a0e90c7290bc69fe0992aa6a

## Scope and verification boundary

This is a repository-source audit based on GitHub's connected repository access. The GitHub integration exposes file and branch operations, but not a local checkout, shell, container runtime, PostgreSQL instance, Ubuntu VM, Cloudflare zone, or deployment credentials. Therefore no local build, test, container startup, network connectivity, public HTTPS check, or remote push from a VM has been claimed.

The GitHub API showed only the `main` branch before this work. The working tree of any developer workstation cannot be inspected through the repository API. No existing local changes were modified.

## Actual architecture

The repository is not currently Bun-based. Its checked-in implementation is:
- Node.js 22 + TypeScript + Express 5 (entry point: `server.ts`)
- PostgreSQL + Drizzle ORM (`src/db/schema.ts`, `src/db/index.ts`, repositories in `src/db/`)
- Firebase Authentication, with Firebase Admin token verification (`src/lib/firebase-admin.ts`, `src/middleware/auth.ts`)
- Vanilla HTML/CSS/JavaScript + Vite
- Dockerfiles for frontend and backend
- Nginx in the frontend container, proxying `/api/` and `/sites/` to backend
- GitHub Actions CI workflow

Recent commit history shows an earlier ASP.NET Core stage followed by a Node.js/Express and in-memory-store refactor, then PostgreSQL/Drizzle and Firebase work. Retaining the current Node.js/Express architecture is the least disruptive choice; switching to Bun is not justified by evidence of a compatibility or operational blocker.

## Existing functionality found in source

- Registration and password login with bcrypt hashes and a signed session cookie.
- Firebase ID-token authentication for Google sign-in.
- Server-side authentication middleware and admin role checks.
- User/project/file/deployment Drizzle schema and repositories.
- User-owned project CRUD routes.
- Admin routes for overview, users, projects, deployments, system status, and initial admin bootstrap.
- Website publishing records and a `/sites/:subdomain/` serving route.
- Static project file serving and a C# source inspection/preview parser.
- Multi-page frontend for dashboard, admin, login, and registration.
- Health routes for API and PostgreSQL checks.

These are source-level observations, not end-to-end runtime verification.

## Confirmed gaps and risks

### Critical: public content execution boundary
`src/lib/csharpRunner.ts` is a parser/preview renderer, not a strongly isolated C# execution service. `src/routes/sitesRoutes.ts` serves user-supplied HTML/static content and returns generated C# preview responses. It applies a CSP sandbox header with scripts/forms/popups permitted, but this is not equivalent to a container sandbox and does not provide CPU, memory, process, filesystem, or network isolation. Do not represent this as secure arbitrary-code execution. Public compilation/execution must remain disabled unless a separate hardened runner service is provisioned. The hosted-content origin and CSP also need a deliberate threat model and restrictive network policy.

### High: backend network exposure
`docker-compose.yml` publishes backend port 3000 on the VM host (`3000:3000`). The intended topology has Nginx as the only public application entry point; backend should be reachable only on the Compose network.

### High: production TLS is incomplete
`infra/nginx/default.conf` listens only on port 80. It has no origin certificate listener, HTTP-to-HTTPS redirect, or production TLS policy. The existing DevOps guide recommends Cloudflare Flexible mode; that is not Full (strict) and should be replaced when an origin certificate is installed.

### High: secrets/configuration hygiene
`src/lib/firebase-admin.ts` imports the public web config JSON to obtain the Firebase project ID. The web Firebase API key/app ID/auth domain are client configuration, not Firebase service-account private keys; they must still be treated as public values and restricted with Firebase/Google API settings. No service-account private key was observed in the inspected Admin SDK module. A private credential must never be added to frontend assets or Git.

### High: deployment config incomplete
README instructs copying `.env.example`, but fetching `.env.example` from the audited main branch returned 404. The backend expects SQL connection variables. The Drizzle config separately requires `SQL_ADMIN_USER` and `SQL_ADMIN_PASSWORD`. The production Compose file has no PostgreSQL service, which is correct for the required two-VM topology, but a complete sample environment and operator runbook are missing/incomplete.

### Medium: CI and quality gates
`package.json` defines `dev`, `build`, `start`, and `lint`; it does not define the required Drizzle generate/migrate/push/seed scripts or a test script. The current GitHub Actions workflow installs with `npm install`, type-checks, builds the Vite bundle, and builds both Docker images. It does not run tests, perform dependency auditing, or deploy.

### Medium: runtime hardening and observability
`server.ts` configures JSON body parsing with a 2 MB limit and mounts the routes, but the inspected entry point does not install rate limiting, a centralized error handler, explicit CORS policy, or structured request logging. It starts the listener without retaining the server handle for graceful shutdown. Error handling is inconsistent across routes and some handlers include raw Error.message in responses.

### Medium: database lifecycle
Drizzle schema defines users, projects, site_files, and deployments with foreign keys and a unique project/path index. The repository documents `drizzle-kit push`, but a committed, tested migration-and-seed lifecycle and backup/restore automation were not verified. Database connection uses a pg Pool with max 10 and a 15-second connection timeout; explicit pool shutdown is not visible in the entry point.

### Medium: frontend/backend production packaging
The backend Dockerfile installs all dependencies with `npm install` and runs TypeScript through `tsx` in production. It copies the Firebase client config JSON into the backend image. The frontend Dockerfile builds a static Nginx image. The backend container is currently published directly and is not configured as a non-root runtime.

### Low/Medium: validation
Several routes perform hand-written validation. A shared Zod schema layer is not present in the inspected route modules. This is a maintainability and consistency gap, not proof that all existing validation is ineffective.

## Prioritized implementation plan

1. Establish an auditable feature branch and preserve main.
2. Add environment template, scripts, migration/seed lifecycle, and database health/readiness semantics.
3. Harden server middleware: rate limiting, strict CORS/origin policy, security headers, request IDs/logging, centralized errors, graceful shutdown, and bounded request parsing.
4. Remove direct backend host publishing; make backend internal-only in Compose. Harden Docker build/runtime and health checks.
5. Prepare Nginx TLS/origin-certificate configuration and Cloudflare Full (strict) instructions without inventing domain/IP/certificates.
6. Add VM2 PostgreSQL configuration, private-only firewall/pg_hba rules, backup/restore scripts, and restore-test procedure.
7. Keep arbitrary code execution disabled; add a separate sandbox service only after infrastructure isolation and abuse controls can be verified.
8. Expand CI to tests and deploy workflow with protected secrets, health checks, and rollback.
9. Run actual tests/builds against a working checkout and verify both VMs, database, and public HTTPS before marking requirements complete.

## External information required for deployment

- VM1 public IPv4 and private IPv4.
- VM2 private IPv4 and confirmation that VM1/VM2 share a routed private network.
- Domain/subdomain and Cloudflare zone access.
- VM1/VM2 Ubuntu versions and SSH access method.
- GitHub Actions deployment user/key and VM1 deployment path.
- Firebase project owner confirmation and authorized production hostname.
- A dedicated PostgreSQL application role and secret provisioned out of band.

No IP address, domain, SSH key, database password, certificate, or deployment result is fabricated in this report.

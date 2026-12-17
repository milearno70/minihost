# MiniHost repository audit and implementation record

## Verified repository facts

- Repository: milearno70/minihost.
- Implementation branch: feature/minihost-completion.
- Actual backend runtime: Node.js 24 + TypeScript + Express 5. The repository has a Bun lockfile, but the actual server entry point, package scripts and deployment images use Node.js. No runtime migration to Bun was made.
- Database: PostgreSQL accessed through Drizzle ORM.
- Authentication: Firebase Admin identity verification plus local password accounts and signed HTTP-only session cookies.
- Frontend: Vanilla HTML/CSS/JavaScript built with Vite.
- Container/proxy stack: Docker Compose and Nginx.
- CI/CD: GitHub Actions.

## Existing application capabilities retained

The repository already contained authentication, user/admin routing, project and website CRUD, site-file management, website deployment records, project ownership checks, dashboard pages, C# source parsing and browser preview. These were retained and hardened rather than replaced.

## Implemented changes

### Authentication and authorization
- Production startup requires an RFC1918 IPv4 SQL_HOST, a sufficiently long JWT_SECRET and a valid ADMIN_EMAIL; this prevents a public/loopback DB target and disables the first-verified-user admin bootstrap path in production.
- JWT signing now requires a sufficiently long JWT_SECRET in production.
- Session cookies are HttpOnly, SameSite=Lax and Secure in production.
- Cookie-authenticated state-changing requests require a same-origin Origin or X-Requested-With header.
- Local registration cannot self-assign the admin role.
- Firebase-based initial administrator promotion requires a verified identity; an environment-seeded administrator is also supported.
- Initial admin claim uses a PostgreSQL advisory lock.
- Profile display-name update is persisted in PostgreSQL.
- Admin and authentication endpoints receive stricter rate limits.
- Password registration enforces bcrypt's 72-byte input limit.

### Database
- Drizzle schema and initial migration cover users, projects, site files and deployments.
- Foreign keys, cascade behavior, uniqueness, checks and query indexes are defined.
- Runtime and migration roles are separated. The API receives only DML privileges; schema changes use the database-owner migration role.
- Fresh PostgreSQL migrations and idempotent admin seeding run in CI.
- CI creates a verified compressed backup, restores it into a separate database, then verifies reads using the application role.
- PostgreSQL connection readiness is exposed separately from process liveness.

### Infrastructure and security
- Backend and frontend use separate images. The backend is non-root, read-only where practical, resource-limited and has no Docker socket.
- VM1 Compose has no PostgreSQL service; VM2 hosts PostgreSQL natively.
- VM2 configuration binds PostgreSQL to its private interface, narrows pg_hba.conf to VM1 and configures UFW for VM1-only TCP 5432.
- Nginx supports HTTP and an optional TLS profile, Cloudflare client-IP forwarding, rate limiting, security headers, caching, gzip, custom 404/500 and maintenance pages.
- Optional Firebase Admin credential mount is read-only; key files and certificates are excluded from Git and Docker build contexts.
- Cloudflare firewall helper downloads and validates the current official IPv4/IPv6 ranges and restricts origin web ports to Cloudflare.
- C# processing remains static source analysis and browser preview. Server-side arbitrary code execution is not implemented or enabled. The preview is explicitly labelled as local-only and no longer invents fallback SQL seed rows.

### Operations
- VM1 Docker installation and firewall scripts are provided.
- VM2 PostgreSQL provisioning uses separate runtime and migration roles.
- Migration and seed helper scripts keep migration/admin passwords out of the long-running backend environment.
- Timestamped compressed backups are integrity-checked before publication and retention.
- A systemd backup service/timer and restore script are provided.
- VM1 deployment script refuses a dirty checkout, verifies the requested commit is on the approved remote branch, builds images, migrates before switching services and checks readiness.
- CD waits for successful CI on main and deploys the exact tested commit SHA.

### Frontend
- Added profile settings backed by the authenticated API.
- Added custom 404, 500 and maintenance pages.
- Existing dashboard/project/site management design was retained.

## Verification scope

The CI workflow runs Node.js 24 and PostgreSQL 17. It validates TypeScript, JavaScript ESLint, npm high-severity dependency audit, unit/integration tests including concurrent file-count and byte-quota enforcement, production environment validation, RFC1918 IPv4 input, rate limits, authentication/session/CSRF/profile flows, project ownership, XSS-safe C# preview rendering, real static-site deploy/unpublish, database migrations, least-privilege runtime access, repeatable seed, backup/restore, shell syntax, Vite build, backend/frontend Docker builds, Compose profiles, backend readiness and Nginx configuration/runtime smoke tests.

Always match a successful CI run to its exact head commit SHA. A run does not verify later commits.

## Not verified from repository access alone

The following require the actual machines/accounts and are not claimed as completed:
- VM1/VM2 installation and private NIC connectivity.
- VM2 PostgreSQL listening on the actual private IP and UFW enforcement on the real host.
- Running Docker Compose containers and live backend-to-VM2 connection on the user's VMs.
- Cloudflare DNS changes, origin certificate installation and public HTTPS.
- GitHub Actions SSH secrets and actual CD deployment.
- External website access and live rollback.
- Production backup timer execution and restore on the real VM2.

## Security boundary: user-submitted code

No server-side C# or arbitrary user-code execution worker is present. Do not add compilation, shell execution or subprocess execution to the public backend. If server-side execution is later required, deploy a separate hardened worker/VM with per-job isolation, non-root execution, no network by default, resource limits, read-only filesystem and no access to application secrets or the Docker socket. Until then, the C# feature is a static parser/preview only.

## Completion classification

- Source-level implementation: substantial core, security, database, container, proxy, CI and operations changes are committed.
- CI: verify the latest successful run against the current branch head SHA.
- Two-VM deployment, Cloudflare, DNS and public HTTPS: blocked on actual infrastructure and credentials.
- Overall platform: not fully deployed until the external requirements above are completed.

# MiniHost Project Progress

## Audit date

2026-12-22

## Current implementation

MiniHost is a full-stack mini hosting platform implemented with Node.js 24, TypeScript, Express 5, PostgreSQL, Drizzle ORM, a Vite-built HTML/CSS/JavaScript frontend, Docker Compose, and Nginx.

The current repository implementation is not the earlier .NET 10 / EF Core design. This document supersedes the outdated progress notes that described that previous architecture.

## Implemented in the repository

- User authentication using Firebase Admin identity verification and local password accounts with signed HTTP-only session cookies.
- User profile handling and role-based administrator authorization.
- Project CRUD with ownership checks.
- Website file management and static-site deployment records.
- Published site routing under the configured site URL pattern.
- Admin dashboard and admin APIs for users, projects, deployments, and system status.
- PostgreSQL schema, Drizzle migration, indexes, constraints, and separated runtime/migration database roles.
- Backend liveness and database-readiness endpoints.
- Upload and path validation protections, quotas, and safe handling of user-provided content.
- C# source parsing and browser preview only. The platform does not compile or execute arbitrary user-submitted programs.
- Separate backend and frontend Docker images, Docker Compose profiles, and Nginx reverse-proxy configuration.
- VM1 and VM2 provisioning, firewall, migration, seed, backup, restore, deployment, and rollback scripts.
- GitHub Actions CI and CD workflows.

## Automated verification

The latest recorded successful MiniHost CI run on 2026-12-21 verified commit:

`62cc84ee263fe54983266fd7b9f050e8ac08cb6c`

The CI workflow covers dependency checks, PostgreSQL migrations and seed behavior, tests, TypeScript/JavaScript checks, backup/restore verification, shell validation, frontend build, Docker builds, Compose validation, and backend/frontend/Nginx smoke checks.

Always confirm that a successful CI run refers to the exact commit currently being presented or deployed. A successful run does not validate later commits automatically.

## Current deployment blocker

The recorded MiniHost CD run for the same commit failed before attempting SSH deployment. Its log reports these required GitHub Actions secrets as empty:

- `DEPLOY_HOST`
- `DEPLOY_USER`
- `DEPLOY_SSH_KEY`
- `DEPLOY_KNOWN_HOSTS`

The optional `DEPLOY_PORT` defaults to 22. Configure the four required values under GitHub repository Settings → Secrets and variables → Actions. Use the real reachable SSH address of VM1, the deployment account, its matching private key, and a host-key line verified through a trusted channel. Never commit these values or publish them in this document.

This is a deployment-configuration blocker, not a failed application CI test.

## Two-VM deployment status

The repository contains scripts and instructions for the intended split deployment:

- VM1: Docker Compose, Nginx, frontend, and Express backend.
- VM2: native PostgreSQL, restricted to VM1's private/Tailscale address.
- The backend connects to VM2 over private networking on PostgreSQL TCP 5432.
- Cloudflare Tunnel can expose the website through a public HTTPS hostname without requiring inbound public ports on a NAT-based VM1.

The presence of these scripts and configuration files does not prove that the actual virtual machines are configured or running correctly.

The following still require verification on the real machines and accounts:

- VM1 and VM2 private/Tailscale IP addresses and connectivity.
- PostgreSQL service, database roles, firewall rules, and VM1-to-VM2 access.
- VM1 environment files, Docker Compose containers, and application readiness.
- GitHub Actions deployment secrets and a successful SSH deployment.
- Cloudflare Tunnel, DNS hostname, and public HTTPS access.
- Backup timer execution and a tested restore on VM2.

## Before presentation

1. Configure the GitHub Actions deployment secrets using the real VM1 SSH details.
2. Verify VM2 PostgreSQL and private network access from VM1.
3. Deploy the CI-verified commit to VM1 and confirm the readiness endpoints.
4. Configure and verify the Cloudflare Tunnel hostname.
5. Open the public HTTPS address from a separate computer/network and test registration/login, project CRUD, file management, and published-site preview.
6. Keep this document aligned with the actual machine status; do not mark infrastructure as complete until it has been tested.

## Security and operational notes

- Keep production secrets, database passwords, SSH private keys, Firebase Admin credentials, and Cloudflare Tunnel tokens out of Git.
- The long-running backend should receive only the runtime database credentials; migrations use the separate migration role.
- Do not expose PostgreSQL directly to the public Internet.
- Do not add server-side compilation or execution of user-submitted code to the public backend.
- Do not use `docker compose down -v` on production data.
- Application-code rollback does not automatically reverse database migrations; confirm schema compatibility before rollback.

## Completion classification

- Repository implementation: substantial application, database, security, container, CI, and operations functionality is present.
- Automated CI: latest recorded run succeeded for the commit listed above.
- Automated CD: currently blocked by missing GitHub Actions deployment secrets.
- Real VM1/VM2 deployment and public HTTPS: not verified from repository access alone.
- Overall project: not ready to claim as fully deployed until the external deployment and public-access checks pass.

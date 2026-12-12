# MiniHost Architecture

## Document status

This document describes the implementation observed during the repository audit
on 2026-12-12. It distinguishes implemented behavior from planned functionality.
It is not a statement that planned hosting, deployment, or infrastructure features
exist unless specifically identified below.

## Executive overview

MiniHost is a .NET and vanilla web monorepository intended to become a static-site
hosting platform. The implemented portion currently provides user registration and
login, JWT bearer authentication, and owner-scoped project CRUD operations backed
by PostgreSQL through EF Core.

The core deployment pipeline, ZIP extraction, public subdomain routing, Docker
deployment, and public hosting workflows are not implemented. The static
frontend now includes account authentication and a protected dashboard.

## Technology stack

### Verified backend

- C#
- ASP.NET Core Web API targeting .NET 10 (`net10.0`)
- EF Core 10.0.15
- Npgsql EF Core provider 10.0.4
- JWT bearer authentication through `Microsoft.AspNetCore.Authentication.JwtBearer`
  10.0.15
- Password hashing through BCrypt.Net-Next 4.0.3
- Swagger via Swashbuckle.AspNetCore 10.3.1
- Controller-based ASP.NET Core APIs
- PostgreSQL as the intended and configured relational database

An automated backend test project is present. The frontend does not yet have a
dedicated automated test runner.

### Verified frontend

- HTML5
- CSS3
- Vanilla JavaScript
- ES modules for authentication and dashboard behavior
- No frontend framework or library
- API communication for login, registration, session restoration, logout, and
  health status

### Verified infrastructure

- Nginx configuration for reverse proxying `/api/` requests
- Environment-variable examples
- PostgreSQL is referenced by EF Core configuration but no database container,
  Compose file, or deployment manifest is present
- No Dockerfile, Docker Compose file, or Cloudflare Tunnel configuration is present

## Solution structure

The solution contains one project:

- `MiniHost.sln`
- `backend/MiniHost.Api/MiniHost.Api.csproj`

The repository also contains static frontend, infrastructure, documentation,
GitHub instructions, and environment-example areas.

## Backend architecture

### Application entry point

`Program.cs` registers application services through
`AddMiniHostApi(builder.Configuration)`, builds the application, enables Swagger
only in the Development environment, adds HTTPS redirection, authentication,
authorization, controller mapping, and runs the host.

There is no custom middleware pipeline beyond the framework-provided
authentication and authorization middleware.

### Service registration

`ServiceCollectionExtensions.cs` owns:

- Database context registration
- Required database connection string validation
- JWT options validation
- Auth and project service registration
- JWT bearer authentication
- Authorization
- MVC controllers
- Swagger/OpenAPI configuration

The registered service interfaces are:

- `IAuthService` with `AuthService`
- `IProjectService` with `ProjectService`

Both services use `AppDbContext` directly.

### Controllers

The API uses thin controllers that map HTTP requests to services:

- `AuthController`
  - `POST /api/auth/register`
  - `POST /api/auth/login`
  - `POST /api/auth/refresh`
  - `POST /api/auth/logout`
  - `GET /api/auth/me`
- `ProjectsController`
  - `GET /api/projects`
  - `GET /api/projects/{id}`
  - `POST /api/projects`
  - `PUT /api/projects/{id}`
  - `DELETE /api/projects/{id}`
- `HealthController`
  - `GET /api/health`

Controllers use DTOs and generally return `ActionResult<T>`, `ProblemDetails`,
HTTP status codes, and `CreatedAtAction` where applicable.

### DTO and validation conventions

Data contracts use C# records and data annotations. Validation includes:

- Required names and fields
- Email address and maximum email length
- Password minimum length
- Project name and description limits
- Subdomain length and lowercase alphanumeric/hyphen regular expression
- A custom trimmed string length validator

ASP.NET Core automatic model validation is active through `[ApiController]`.
The application has no custom validation error response format or global
validation error handler.

### Service behavior

`AuthService`:

- Normalizes email addresses by trimming and lowercasing
- Hashes passwords with BCrypt
- Creates signed JWT access tokens
- Loads the current user from the name identifier claim
- Handles email unique-constraint violations

`ProjectService`:

- Filters project queries by `OwnerId`
- Supports pagination and escaped ILike search
- Generates subdomains from project names
- Checks reserved subdomains
- Rejects requested reserved subdomains
- Checks uniqueness and handles PostgreSQL unique-constraint violations
- Returns null or `404` for non-owned project lookups and mutations
- Keeps subdomains immutable through the update service

### Response conventions

Successful responses use standard HTTP status codes and DTO response records.
Not-found project operations use `404`, conflicts use `409`, bad requests use
`400`, unauthorized operations use `401`, and deletion uses `204`.

No global exception-handling middleware or centralized error-response policy is
configured.

### Logging

No explicit application logging configuration or custom logger usage is present.
The application relies on ASP.NET Core and framework defaults.

## Database architecture

### EF Core model

`AppDbContext` exposes:

- `Users`
- `Projects`
- `Deployments`

Unique indexes exist for user email and project subdomain. Projects belong to
users and deployments belong to projects. Cascading delete is configured for
project ownership and project deployment relationships.

The initial migration creates all three tables and the configured indexes.

### Current implementation status

Implemented:

- Database entity classes
- EF Core context
- Initial migration
- PostgreSQL provider configuration
- User and project persistence
- Owner filtering

Not implemented or not verified:

- Automatic migration execution at startup
- Database health checking
- Database integration test
- Deployment persistence use by application services
- Deployment list, ZIP upload, rollback, or deployment state transitions
- Production database provisioning

There is no evidence of a database running or migrations having been applied in
the repository environment. The migration file is present, but runtime database
state cannot be established by source inspection.

## API structure

The API is a controller-based REST-style interface using JWT bearer tokens. DTO
records separate request and response shapes from entities. The Swagger UI is
enabled only in Development.

Documented deployment API paths in `docs/SPEC.md` are not implemented:

- ZIP deployments
- Deployment history
- Deployment detail
- Rollback
- Dashboard statistics

## Frontend architecture

The frontend is a static interface with:

- Dashboard, login, and registration HTML pages
- One CSS file
- ES modules for API requests, authentication forms, and dashboard behavior

The dashboard preserves its responsive sidebar and requires successful refresh
cookie session restoration before it is shown. Access tokens remain in module
memory; the HttpOnly refresh cookie is never read by JavaScript. Login and
registration use the existing backend endpoints and expose backend validation
messages. The frontend does not use a framework or browser storage for tokens.

## Security architecture

### Implemented controls

- JWT validation for issuer, audience, lifetime, and signing key
- Refresh-token hashes stored server-side with rotation and token-family reuse
  revocation
- Browser refresh tokens delivered only in HttpOnly cookies; production cookies
  are Secure and scoped to `/api/auth`
- Exact configured frontend-origin allowlist for CORS and Origin checks on
  authentication endpoints
- `[Authorize]` protection for project endpoints
- Owner ID checks in project service methods
- BCrypt password hashing
- EF Core parameterized query generation
- Subdomain format validation
- Reserved subdomain checks
- Unique database indexes

### Missing or incomplete controls

- No custom security headers
- No rate limiting
- No global exception/abnormal-request policy
- No explicit authentication audit logging
- No TLS configuration in the repository

The current local frontend origin (`http://localhost:5500`) and API origin
(`http://localhost:5000`) are different origins but same-site. Nginx proxies
`/api/` on the frontend host, making the production route same-origin when both
are served from that host. Refresh cookies therefore use `SameSite=Lax`.
`Cors__AllowedOrigins__0` and subsequent indexed settings must list the exact
browser origins; production must configure its real HTTPS origin explicitly.
Browser fetch clients must send credentials for authentication requests. The
browser implementation uses the existing registration, login, refresh, and
logout endpoints; it does not persist access or refresh tokens in web storage.

Access tokens remain bearer credentials returned in the response body. The
frontend must keep them out of persistent browser storage; refresh credentials
are kept in the HttpOnly cookie and are not readable by JavaScript.

## Infrastructure and deployment

`infra/nginx/default.conf` defines an HTTP-only Nginx server that proxies
`/api/` requests to `http://minihost-api:8080`. It preserves the original request
URI and forwards Host, remote IP, forwarded-for, and forwarded-protocol headers.

No TLS listener or certificate configuration is included. No upstream health check,
static-site routing, subdomain routing, security-header policy, or Cloudflare
Tunnel configuration is included.

No Dockerfile or Compose file is present, so the `minihost-api` upstream and
separate PostgreSQL VM are architectural dependencies only, not an implemented
local runtime.

## Deployment architecture

The intended architecture is not fully implemented. Source documentation describes
the ZIP-to-static-site hosting flow, but no service or endpoint extracts, validates,
stores, or serves uploaded static files.

ZIP extraction, symlink rejection, Zip Slip protection, file-count limits,
uncompressed-size limits, server-owned storage paths, deployment records, and
subdomain-to-site routing must still be implemented.

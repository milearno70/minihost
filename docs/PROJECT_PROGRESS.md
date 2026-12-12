# MiniHost Project Progress

## Audit date

2026-12-12

## Current development phase

**Foundation phase: authentication and project CRUD**

The repository has a .NET 10 API with PostgreSQL-backed Identity, JWT
authentication, rotating refresh tokens, and project CRUD. Browser login,
registration, cookie-backed session restoration, and a protected dashboard are
integrated. Static-site deployment and project management UI remain unimplemented.

## Implemented functionality

### Verified

- .NET 10 ASP.NET Core Web API solution
- EF Core and Npgsql PostgreSQL configuration
- Initial EF Core migration for users, projects, and deployments
- User registration
- User login
- Persistent refresh-token rotation and revocation
- Browser refresh/logout using an HttpOnly cookie and configured origin checks
- Current-user endpoint
- BCrypt password hashing
- JWT access token generation and validation
- Project list, get, create, update, and delete operations
- Owner-scoped project queries and mutations
- Pagination and project-name search
- Automatic subdomain generation
- Explicit subdomain support with format and reserved-name validation
- Immutable subdomain behavior
- Subdomain uniqueness checks
- Swagger in Development
- Minimal health endpoint
- Responsive dashboard with login and registration pages
- Memory-only access-token handling and cookie-based session restoration
- Authenticated API request helper with one refresh/retry after 401
- Dashboard account display and logout
- Nginx API reverse-proxy configuration

## Incomplete functionality

- Project management UI
- Dashboard statistics endpoint
- ZIP upload endpoint
- ZIP extraction and validation
- Upload size, file count, and extracted-size limits
- Symlink and Zip Slip protections
- Server-owned deployment storage
- Static-site serving
- Subdomain DNS/routing implementation
- Deployment state transitions
- Deployment history endpoint
- Deployment detail endpoint
- Rollback endpoint
- GitHub source deployment flow
- Runtime detection
- Dockerfile
- Docker Compose
- Cloudflare Tunnel configuration
- Migration execution automation
- Database health checks
- Production environment setup
- CI/CD workflow

## Known bugs and correctness concerns

### MEDIUM — startup configuration is strict and `.env` is not loaded

`AddMiniHostApi` requires `ConnectionStrings__Default` and complete JWT environment
values. The application does not load `.env` files itself, while `.env.example`
documents shell/IDE configuration instead. This is a usability and startup risk,
not evidence of a runtime secret leak.

### MEDIUM — no global exception handler

Unhandled application or infrastructure exceptions are not translated into a
documented or consistent API problem response. Default framework behavior may
expose environment-dependent details, especially if deployed outside a safe
exception-handling policy.

### MEDIUM — health endpoint does not verify dependencies

`/api/health` always reports healthy when the application process is running.
It does not verify PostgreSQL, migrations, storage, or Nginx availability.

### LOW — no explicit password maximum or validation test coverage

Password is only required and at least eight characters. There is no maximum length,
complexity rule, or documented policy. BCrypt can handle normal inputs, but
oversized request bodies may create resource concerns if no infrastructure limits
are configured.

### LOW — deployment entity is currently unused

Deployment status and model types exist, but no endpoint or service uses them.
The deployment design cannot be considered implemented.

## Technical debt

1. The frontend integrates authentication and health checks, but project and
   deployment management views are still placeholders.
2. Project and auth services are the only service implementations.
3. Swagger is enabled only in Development and contains no API versioning.
4. No response pagination metadata is returned; only a project array is returned.
5. No custom API problem/details policy is present.
6. No explicit logging policy or structured logging provider is configured.
7. Automated backend tests exist; browser authentication has been exercised with
   mocked API responses but has no committed frontend test runner.
8. No Docker or Compose runtime is present.
9. No database deployment or migration process is documented as automated.
10. Deployment status models are disconnected from application behavior.
11. The README does not contain full setup or deployment verification procedures.

## Security findings summary

### HIGH — authentication endpoints have no visible rate limiting

Registration and login endpoints have no in-process or reverse-proxy rate limiting.
This increases exposure to credential abuse and account-registration automation.

### INFORMATIONAL — browser authentication requires exact origin configuration

Credentialed browser authentication depends on the configured exact-origin allowlist.
Production frontend origins must be configured explicitly; wildcard origins are not
compatible with credentialed requests.

### MEDIUM — no security headers or TLS in Nginx configuration

The Nginx configuration is HTTP-only and adds no standard security headers. TLS
termination and secure transport must be handled elsewhere or added before production.

### MEDIUM — no global exception handling policy

The API can rely on framework defaults for unexpected failures. A centralized
exception policy is not present.

### MEDIUM — bearer access tokens remain valid until expiration

Refresh tokens rotate and support revocation, but already-issued JWT access tokens
remain usable until expiry unless rejected by the existing active-user validation.

### LOW — password policy is minimal

Passwords require at least eight characters but have no maximum length or
complexity policy.

### INFORMATIONAL — cookie-authenticated refresh and logout validate request origin

Refresh and logout use an HttpOnly cookie and explicit origin validation. Keep this
validation in place; CORS alone is not a CSRF defense.

### INFORMATIONAL — SQL injection risk is low

Queries use EF Core LINQ and parameterized provider behavior. Raw SQL is not used
in the inspected source.

### INFORMATIONAL — frontend uses safe text rendering for account fields

Account values and API error messages are rendered as text rather than HTML. Any new
API-backed views should continue to use safe DOM APIs and avoid injecting untrusted
markup.

## Next recommended tasks

### Immediate

1. Extend browser-level tests to run against configured development and production
   origins.
2. Add startup integration tests for required configuration.
3. Continue project owner-authorization and authentication regression coverage.
4. Define a global exception/ProblemDetails policy.
5. Define password request limits.
6. Add database health/readiness checks.

### Before deployment feature work

1. Implement ZIP upload DTO and service contract.
2. Implement secure extraction according to repository instructions.
3. Add file count, extracted-size, and archive-size limits.
4. Define server-owned storage paths.
5. Implement deployment lifecycle and persistence.
6. Implement rollback and deployment history.

### Infrastructure

1. Add Dockerfile and Docker Compose for local/VM deployment.
2. Add PostgreSQL startup/migration procedure.
3. Configure HTTPS/TLS and security headers.
4. Add subdomain routing and static-site serving.
5. Add Cloudflare Tunnel configuration if it is still the intended ingress.
6. Add rate limiting at API or Nginx level.
7. Add structured logging and request tracing.

### Frontend

1. Implement project CRUD UI using the authenticated API helper.
2. Add project and deployment views as their backend endpoints become available.
3. Verify the configured API base URL and allowed origin in each deployment.
4. Continue responsive and accessibility checks across supported browsers.

## Current Git state

- Branch: `main`
- Remote-tracking branch: `origin/main`
- Working tree contains uncommitted implementation changes
- The solution includes an automated backend test project

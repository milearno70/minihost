# MiniHost Technical Audit Implementation Log

## Audit date

2026-12-12

## Audit scope

Read-only technical audit of the MiniHost repository with documentation-only
updates. Application source, project configuration, database schema, Git history,
and dependencies were not modified.

The following areas were inspected:

- `.github/copilot-instructions.md`
- `backend/MiniHost.Api/`
- `frontend/`
- `infra/nginx/`
- `docs/`
- `MiniHost.sln`
- `README.md`
- `.env.example`
- `.gitignore`

## Files inspected

### Repository and solution

- `MiniHost.sln`
- `README.md`
- `.env.example`
- `.gitignore`
- `.github/copilot-instructions.md`

### Backend application

- `backend/MiniHost.Api/Program.cs`
- `backend/MiniHost.Api/MiniHost.Api.csproj`
- `backend/MiniHost.Api/Controllers/AuthController.cs`
- `backend/MiniHost.Api/Controllers/HealthController.cs`
- `backend/MiniHost.Api/Controllers/ProjectsController.cs`
- `backend/MiniHost.Api/DTOs/*.cs`
- `backend/MiniHost.Api/Data/AppDbContext.cs`
- `backend/MiniHost.Api/Data/Migrations/20261202125425_InitialCreate.cs`
- `backend/MiniHost.Api/Data/Migrations/20261202125425_InitialCreate.Designer.cs`
- `backend/MiniHost.Api/Data/Migrations/AppDbContextModelSnapshot.cs`
- `backend/MiniHost.Api/Entities/*.cs`
- `backend/MiniHost.Api/Extensions/ServiceCollectionExtensions.cs`
- `backend/MiniHost.Api/Interfaces/*.cs`
- `backend/MiniHost.Api/Services/*.cs`
- `backend/MiniHost.Api/Validation/TrimmedStringLengthAttribute.cs`
- `backend/MiniHost.Api/auth.http`
- `backend/MiniHost.Api/projects.http`

### Frontend and infrastructure

- `frontend/pages/index.html`
- `frontend/css/style.css`
- `frontend/js/app.js`
- `infra/nginx/default.conf`

### Existing documentation

- `docs/README.md`
- `docs/SPEC.md`

## Commands executed

### SDK information

Command:

```powershell
dotnet --info
```

Result:

- SDK: 10.0.402
- Host runtime: 10.0.13
- ASP.NET Core runtimes: 10.0.0 and 10.0.13
- No `global.json` was found
- No installed workloads were reported

### Dependency restore

Command:

```powershell
dotnet restore MiniHost.sln
```

Result:

- Exit code: 0
- Output: all projects up-to-date for restore

### Solution build

Command:

```powershell
dotnet build MiniHost.sln --no-restore
```

Result:

- Exit code: 0
- `MiniHost.Api` built successfully
- 0 warnings
- 0 errors

### Test discovery and execution

No test project or test source was found from repository globbing and solution
inspection.

The .NET 10 named test syntax was attempted:

```powershell
dotnet test --solution MiniHost.sln
```

Result:

- Exit code: 1
- Error: `MSB1001: Unknown switch`
- Switch reported as unknown: `--solution`
- This indicates this SDK/MSBuild invocation did not accept the requested named
  solution form.

A fallback solution invocation was attempted:

```powershell
dotnet test MiniHost.sln --no-restore
```

Result:

- Exit code: 0
- No test output was produced
- No test project was discovered

No test framework packages or test projects were found. Tests cannot be
executed or verified from the current repository state.

## Git state

Before documentation updates:

- Branch: `main`
- Tracking branch: `origin/main`
- Working tree: clean

No commit or push was created.

## Verified findings

### Confirmed implementation

- The solution targets net10.0.
- The API has auth and project CRUD controllers.
- EF Core, Npgsql, JWT bearer, BCrypt, and Swagger dependencies are referenced.
- The initial migration exists.
- Project operations enforce the current owner ID in service queries.
- Subdomains are validated and unique.
- The frontend is static and is not integrated with the API.
- The Nginx file proxies `/api/` to `minihost-api:8080`.
- The build succeeds.
- Restore succeeds.
- No tests exist.

### Confirmed omissions

- No deployment or rollback implementation
- No ZIP upload or extraction implementation
- No static-site serving implementation
- No subdomain routing implementation
- No frontend API integration
- No Docker or Compose configuration
- No Cloudflare Tunnel configuration
- No global exception handling
- No explicit CORS configuration
- No rate limiting
- No test project

## Security and architectural findings

Severity-classified findings are recorded in `PROJECT_PROGRESS.md`.

Key verified security observations:

- Passwords use BCrypt.
- JWT key, issuer, audience, and expiration are environment-configured.
- Project reads and mutations filter by `OwnerId`.
- EF Core LINQ is used for database access.
- `.env` is ignored and `.env.example` contains only placeholders.
- No secrets or real credentials were copied into the audit documentation.
- No security headers or TLS configuration are present in Nginx.
- No authentication rate limiting is configured.
- No global exception policy is configured.

## Known limitations

- The audit did not start the API or require a live PostgreSQL database.
- The audit did not execute HTTP requests against a running system.
- The live database migration state could not be verified from repository files.
- No test suite was available.
- No package vulnerability database or external security scan was requested or used.
- The Nginx, Docker, and Cloudflare runtime states could not be verified without
  infrastructure artifacts or a running deployment.

## Documentation created or updated

The audit created:

- `docs/ARCHITECTURE.md`
- `docs/PROJECT_PROGRESS.md`
- `docs/IMPLEMENTATION_LOG.md`

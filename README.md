# MiniHost

MiniHost is a monorepo starter for an ASP.NET Core Web API and its frontend and
infrastructure assets.

## Requirements

- .NET 10 SDK
- PostgreSQL (when database-backed features are added)

## Build the API

```powershell
dotnet build
```

## Run the API

```powershell
dotnet run --project backend/MiniHost.Api
```

The health endpoint is available at `GET /api/health`. Swagger UI is available
at `/swagger` in the Development environment.

Copy `.env.example` to `.env` and adjust local settings as needed. The API does
not currently load `.env` files automatically; configure environment variables
through your shell, IDE, or deployment environment.

## Repository layout

- `backend/MiniHost.Api` — ASP.NET Core Web API
- `frontend` — static frontend pages, styles, and scripts
- `infra/nginx` — Nginx configuration
- `docs` — project documentation

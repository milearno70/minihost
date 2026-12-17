# MiniHost — deployment architecture

All address fields below are deployment inputs. Replace them with values read from the actual VM interfaces and DNS zone; this diagram intentionally invents no IP addresses or domain.

```mermaid
flowchart LR
  Browser[User browser] -->|DNS lookup| CF[Cloudflare DNS and proxy]
  CF -->|HTTPS 443 / HTTP redirect 80| Nginx

  subgraph VM1["VM1 — Application server"]
    subgraph Compose["Docker Compose / minihost-net"]
      Nginx["Nginx frontend container\nHTTP 8080 / TLS 8443"]
      Frontend["Static frontend files\nVanilla HTML/CSS/JS"]
      Backend["Backend container\nNode.js 24 + Express\nInternal TCP 3000"]
      Nginx --> Frontend
      Nginx -->|/api and /sites| Backend
    end
    Logs["Container stdout/stderr logs"]
    Backend --> Logs
  end

  Backend -->|PostgreSQL TCP 5432\nVM2 private address only| DB

  subgraph VM2["VM2 — Database server"]
    DB["PostgreSQL\nPrivate interface only"]
    Timer["systemd backup timer"]
    Dumps["Compressed verified dumps"]
    DB --> Timer --> Dumps
  end

  GitHub["GitHub repository\nfeature / main branches"] --> CI["GitHub Actions CI\nTypecheck, tests, migrations, builds"]
  CI -->|successful CI on main| CD["GitHub Actions CD"]
  CD -->|exact tested commit via restricted SSH| VM1
  Dumps -->|operator-managed offsite copy| Offsite["Independent backup storage"]
```

## Network and port contract

| Endpoint | Address / port | Exposure |
|---|---|---|
| VM1 public | Actual VM1 public IP | Cloudflare origin only after firewall restriction |
| VM1 private | Actual VM1 private IP | Private network |
| VM2 private | Actual VM2 private IP | Private network |
| Nginx HTTP | VM1 host TCP 80 -> container TCP 8080 | Public via Cloudflare; redirects to HTTPS in TLS profile |
| Nginx HTTPS | VM1 host TCP 443 -> container TCP 8443 | Public via Cloudflare |
| Backend | Container TCP 3000 | Docker internal network only |
| PostgreSQL | VM2 TCP 5432 | VM1 private /32 only |
| Docker network | minihost-net | VM1 local bridge; does not extend to VM2 |

## Data flow

1. Browser resolves the application hostname through Cloudflare.
2. Cloudflare proxies requests to VM1. The TLS Nginx profile terminates origin HTTPS and forwards requests to the frontend/backend containers.
3. Nginx serves static frontend assets and proxies /api and /sites requests to Express over the Docker bridge.
4. Express validates the session/identity and ownership, then uses Drizzle ORM and the runtime database role to access PostgreSQL on VM2's private address.
5. Schema migrations use a separate migration role. The long-running API container receives only runtime database credentials.
6. VM2's systemd timer runs pg_dump, verifies the dump, compresses it and applies retention. A separate offsite copy is an operator-controlled disaster-recovery requirement.

## Deployment flow

1. Developer pushes to the existing GitHub feature branch and opens a Pull Request.
2. GitHub Actions runs TypeScript checks, unit/integration tests, real PostgreSQL migration/seed/backup/restore checks, Docker builds, Compose validation, backend health and Nginx configuration/runtime tests.
3. After review and merge to main, the CD workflow waits for the successful MiniHost CI run on main.
4. CD passes that CI run's exact head SHA to VM1. The deployment script verifies that the commit belongs to origin/main, checks out that exact commit in detached mode, builds images, applies migrations and checks readiness.
5. Rollback is performed by deploying a previous approved and CI-verified commit. PostgreSQL data is not removed by deployment.

## Deployment inputs still required

- VM1 public/private addresses and VM2 private address.
- A working private network between the two VMs.
- Application hostname and Cloudflare zone access.
- Cloudflare origin certificate/key or a publicly trusted origin certificate.
- Firebase Admin service identity or a read-only mounted service-account file.
- GitHub Actions deployment secrets and VM SSH access.

# MiniHost production deployment — two Ubuntu VMs

## Architecture and network contract
- Browser -> Cloudflare DNS/Tunnel -> cloudflared on VM1 -> loopback Nginx host TCP 80 -> backend -> VM2 private/Tailscale IP:5432.
- Recommended NAT-friendly mode: Nginx listens on container TCP 8080, published as VM1 loopback TCP 80; cloudflared connects to http://127.0.0.1:80. The backend is published only on loopback TCP 3000 for local health checks; it is not directly exposed to the Internet.
- Optional direct-origin mode: publish Nginx on VM1 TCP 80/443 (set HTTP_BIND_ADDRESS=0.0.0.0), use the TLS Compose override and a valid origin certificate. Do not combine this direct-origin mode with the Tunnel-only loopback assumptions.
- VM2 runs PostgreSQL natively on TCP 5432. No PostgreSQL container exists in the VM1 production Compose file.
- GitHub Actions validates source; CD deploys approved commits from main when secrets are configured.

Record actual values from your VM network configuration. Never guess:
- VM1 public IP: __________________
- VM1 private IP: __________________
- VM2 private IP: __________________
- Application domain: __________________
- Ports: VM1 80/443; backend internal 3000; Nginx 8080/8443; VM2 PostgreSQL 5432.

## VM2 — PostgreSQL
Clone the repository to the path used by the systemd backup service:
```bash
sudo git clone https://github.com/milearno70/minihost.git /opt/minihost
sudo chown -R "$USER":"$USER" /opt/minihost
cd /opt/minihost && git checkout main
export SQL_PASSWORD="$(openssl rand -hex 32)"
export SQL_ADMIN_PASSWORD="$(openssl rand -hex 32)"
sudo --preserve-env=SQL_PASSWORD,SQL_ADMIN_PASSWORD bash infra/postgres/configure-vm2.sh <VM2_PRIVATE_IP> <VM1_PRIVATE_IP>
```
The script accepts distinct RFC1918 IPv4 addresses or Tailscale CGNAT addresses in 100.64.0.0/10, binds PostgreSQL to VM2's supplied interface address, retains local socket rules, removes remote host rules and included pg_hba fragments, and permits the two VM1 roles only. For Tailscale deployments, use VM2's Tailscale IPv4 as the first argument and VM1's Tailscale IPv4 as the second; ensure Tailscale is up on both VMs and restrict TCP 5432 to VM1's Tailscale address. It creates minihost_app for runtime DML and minihost_migrator as database/schema owner for migrations. UFW defaults to deny inbound, allows OpenSSH, and allows TCP 5432 only from VM1. If SSH is not on port 22, edit the script's OpenSSH rule before running.
Store both generated passwords securely and transfer them to VM1 over a secure channel. Never commit them.

## VM1 — install and secure the host
Run on VM1:
```bash
sudo git clone https://github.com/milearno70/minihost.git /opt/minihost
sudo chown -R "$USER":"$USER" /opt/minihost
cd /opt/minihost && git checkout main
sudo bash scripts/install-docker-ubuntu.sh
sudo bash infra/ufw/configure-vm1.sh 22
```
If SSH uses another port, pass that port to configure-vm1.sh. Verify SSH access from a second terminal before closing the current session.

Create /opt/minihost/.env with mode 0600 from .env.example. Set NODE_ENV=production, PORT=3000, SQL_HOST=<VM2_PRIVATE_OR_TAILSCALE_IP> (RFC1918 private IPv4 or Tailscale 100.64.0.0/10 only; never localhost or a public address), SQL_PORT=5432, SQL_USER=minihost_app, SQL_PASSWORD=<runtime password>, SQL_DB_NAME=minihost, JWT_SECRET=$(openssl rand -hex 32), ADMIN_EMAIL=<initial admin email>. Keep HTTP_BIND_ADDRESS=127.0.0.1 for Cloudflare Tunnel. Set it to 0.0.0.0 only for the separately configured direct-origin mode. The runtime .env must not contain SQL_ADMIN_PASSWORD or ADMIN_INITIAL_PASSWORD. The backend refuses to start if SQL_HOST is not RFC1918 or Tailscale IPv4, JWT_SECRET is shorter than 32 UTF-8 bytes, or ADMIN_EMAIL is missing/invalid. Setting ADMIN_EMAIL disables the first-verified-user admin bootstrap path; run the one-off seed to create the administrator before opening the service to users.

Create /opt/minihost/.env.migrations with mode 0600 from .env.migrations.example. Set SQL_ADMIN_USER=minihost_migrator and SQL_ADMIN_PASSWORD=<migration password>. This file is sourced only by the migration script and is not injected into the long-running backend container.

Build and start:
```bash
cd /opt/minihost
docker compose config --quiet
docker compose build --pull backend frontend
scripts/run-db-migrations.sh
scripts/run-db-seed.sh
docker compose up -d --remove-orphans
docker compose ps
curl -fsS http://127.0.0.1/api/health/live
curl -fsS http://127.0.0.1/api/health/ready
docker compose logs --tail=100
scripts/check-db-connectivity.sh
```
run-db-seed.sh prompts for the initial admin password without echoing it; it passes that value only to the one-off seed container. The seed is idempotent and refuses to promote an existing non-admin account. Run db:generate on a development workstation when Drizzle schema changes; review and commit generated SQL before production. Do not use db:push unattended in production.

## Firebase Admin credentials
Firebase client configuration in the frontend is public configuration; Firebase Admin credentials are private. Prefer attaching a VM service identity with the minimum Firebase Authentication permissions so Application Default Credentials work without a key file.
If a service-account JSON file is unavoidable, store it outside the repository (for example /etc/minihost/firebase-admin.json). The backend runs as UID 1000, so make the file readable only by that container identity: sudo chown 1000:1000 /etc/minihost/firebase-admin.json && sudo chmod 0600 /etc/minihost/firebase-admin.json. In .env set COMPOSE_FILE=docker-compose.yml:docker-compose.firebase.yml and FIREBASE_ADMIN_CREDENTIALS_FILE=/etc/minihost/firebase-admin.json. The override mounts the file read-only at /run/secrets/firebase-admin.json and sets GOOGLE_APPLICATION_CREDENTIALS inside the backend. If you also enable TLS, include docker-compose.tls.yml in COMPOSE_FILE as well. Never copy the key into frontend assets, Docker build context, or Git.

## Cloudflare DNS, Tunnel and HTTPS

Recommended for VirtualBox/NAT: use Cloudflare Tunnel. It does not require a public VM1 address, router port forwarding, or inbound public HTTP/HTTPS firewall rules.

1. Add the domain to Cloudflare and make sure its zone is Active. A FreeDNS hostname is not automatically a Cloudflare-managed zone; the hostname must be under a domain whose DNS is managed by this Cloudflare account.
2. In Cloudflare Zero Trust, create a Cloudflare Tunnel named minihost-production and choose the Linux/Ubuntu connector instructions.
3. Install cloudflared on VM1 using the command shown by the Cloudflare dashboard. Install the tunnel service with the token provided by that dashboard; keep the token secret and never commit it.
4. Add a Published application route: hostname <APP_HOSTNAME>, service type HTTP, service URL http://127.0.0.1:80.
5. Keep HTTP_BIND_ADDRESS=127.0.0.1 and use the default docker-compose.yml profile. Cloudflare terminates public HTTPS and sends traffic through the outbound tunnel to local Nginx. Do not enable docker-compose.tls.yml for this Tunnel-only route.
6. Confirm the tunnel is Healthy, then test https://<APP_HOSTNAME>, /api/health/ready and a published preview. Cloudflare creates/updates the required DNS route for the tunnel.

Direct-origin alternative (only if deliberately using a public VM1 IP): set HTTP_BIND_ADDRESS=0.0.0.0, configure a Cloudflare proxied A record to the real VM1 public IP, install a valid Cloudflare Origin CA or publicly trusted certificate under infra/certs/, replace YOUR_DOMAIN in infra/nginx/default-ssl.conf, and activate docker-compose.tls.yml. The TLS override publishes host TCP 443 to Nginx container TCP 8443; the base profile continues to publish host TCP 80 to container TCP 8080 for HTTPS redirection. Use Cloudflare Full (strict) only after origin TLS is verified. After direct-origin proxying is enabled and tested, run sudo bash infra/ufw/restrict-origin-to-cloudflare.sh on VM1. Keep trusted SSH access. VM2 port 5432 remains private and is allowed only from VM1.

The maintenance page is available at /maintenance. If Firebase Admin key and direct-origin TLS are both required, set COMPOSE_FILE=docker-compose.yml:docker-compose.firebase.yml:docker-compose.tls.yml.

## PostgreSQL backups and restoration on VM2
Create /etc/minihost/backup.env with BACKUP_DIR=/var/backups/minihost and RETENTION_DAYS=14. Use peer authentication for the postgres OS user, or configure PGPASSFILE accessible only to postgres. Set owner postgres:postgres and mode 0600.
Install and enable the supplied systemd timer:
```bash
sudo install -d -o root -g postgres -m 0750 /etc/minihost
sudo install -d -o postgres -g postgres -m 0700 /var/backups/minihost
sudo install -m 0644 infra/postgres/minihost-backup.service /etc/systemd/system/
sudo install -m 0644 infra/postgres/minihost-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now minihost-backup.timer
systemctl list-timers minihost-backup.timer
```
Run a manual backup once, verify the archive, and copy it to independent storage. Test restoration into a separate database:
```bash
sudo -u postgres createdb minihost_restore_test
sudo -u postgres /opt/minihost/scripts/restore-postgres.sh /var/backups/minihost/<backup.dump.gz> minihost_restore_test
```

## GitHub CI/CD
CI installs dependencies; provisions PostgreSQL roles; applies migrations; checks repeatable seed; creates, verifies and restores a backup; runs TypeScript and ESLint; exercises authentication, authorization, CSRF, path validation, file count and byte quotas under concurrent uploads; validates RFC1918 and Tailscale infrastructure IPv4 input; builds frontend and Docker images; checks Compose profiles; smoke-tests backend and frontend containers; and validates both Nginx configurations. CD runs after successful CI on main or by manual dispatch. A failed CD run with empty deployment settings means the VM SSH deployment secrets are not configured; it does not mean the CI build failed. Configure GitHub Actions secrets DEPLOY_HOST, DEPLOY_USER, DEPLOY_SSH_KEY and DEPLOY_KNOWN_HOSTS, plus the optional DEPLOY_PORT variable. Add them under Settings → Secrets and variables → Actions. DEPLOY_HOST is the reachable SSH host/IP of VM1; DEPLOY_USER is the SSH account; DEPLOY_SSH_KEY is its private key (matching a public key in that account's authorized_keys); DEPLOY_KNOWN_HOSTS is the verified host-key line for that host and port, obtained and checked out-of-band (do not blindly trust ssh-keyscan output). DEPLOY_PORT defaults to 22. The previous failed deployment was caused by these required values being empty in the Actions environment. Configure them before expecting CD to work. Docker group membership is root-equivalent; protect the branch and deployment key.

## Deployment and rollback
scripts/deploy-vm1.sh refuses a dirty working tree, verifies the CI-provided commit is an ancestor of the approved branch, checks out that exact commit in detached mode, builds images, runs migrations using the separate migration environment, then checks /api/health/ready. After a release is healthy, it records the previously running commit in the ignored VM-local file .previous-good-commit and the local Git ref refs/minihost/previous-good so garbage collection cannot remove the rollback target. To roll back application code, first confirm the current database schema remains backward-compatible with the previous application version. The rollback script now verifies the recorded target is contained in the configured remote branch before switching. For a VM deployed from main, run ALLOW_SCHEMA_COMPATIBLE_ROLLBACK=YES ./scripts/rollback-vm1.sh;  Database migrations are forward-only; do not assume code rollback also reverses a schema migration. Never run docker compose down -v in production.

## Remaining external verification
Repository commits cannot configure VM NICs, run UFW on your machines, create Cloudflare DNS records, install certificates, configure GitHub secrets or prove public HTTPS. Complete those operations on the actual infrastructure and verify from outside the network. No VM IP, domain or successful deployment is assumed.

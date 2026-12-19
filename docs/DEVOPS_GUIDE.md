# MiniHost production deployment — two Ubuntu VMs

## Architecture and network contract
- Browser -> Cloudflare DNS/proxy -> VM1 public IP -> Nginx -> backend -> VM2 private IP:5432.
- VM1 runs Docker Compose: backend TCP 3000 (internal Docker network only), frontend/Nginx TCP 8080 (host TCP 80), optional TLS Nginx TCP 8443 (host TCP 443).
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
The script accepts only distinct RFC1918 private IPv4 addresses, binds PostgreSQL to VM2's private interface, retains local socket rules, removes remote host rules and included pg_hba fragments, and permits the two VM1 roles only. It creates minihost_app for runtime DML and minihost_migrator as database/schema owner for migrations. UFW defaults to deny inbound, allows OpenSSH, and allows TCP 5432 only from VM1. If SSH is not on port 22, edit the script's OpenSSH rule before running.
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

Create /opt/minihost/.env with mode 0600 from .env.example. Set NODE_ENV=production, PORT=3000, SQL_HOST=<VM2_PRIVATE_IP> (RFC1918 private IPv4 only; never localhost or a public address), SQL_PORT=5432, SQL_USER=minihost_app, SQL_PASSWORD=<runtime password>, SQL_DB_NAME=minihost, JWT_SECRET=$(openssl rand -hex 32), ADMIN_EMAIL=<initial admin email>, HTTP_BIND_ADDRESS and Firebase settings if needed. The runtime .env must not contain SQL_ADMIN_PASSWORD or ADMIN_INITIAL_PASSWORD. The backend refuses to start if SQL_HOST is not RFC1918 IPv4, JWT_SECRET is shorter than 32 UTF-8 bytes, or ADMIN_EMAIL is missing/invalid. Setting ADMIN_EMAIL disables the first-verified-user admin bootstrap path; run the one-off seed to create the administrator before opening the service to users.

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

## Cloudflare and HTTPS
Create this Cloudflare DNS record using real values:
- Type: A
- Name: <APP_HOSTNAME> (use @ for the zone apex or the chosen subdomain label)
- IPv4 target: VM1_PUBLIC_IP
- Proxy status: Proxied (orange cloud)
- TTL: Auto

Use Full (strict) only after a valid Cloudflare Origin CA or publicly trusted certificate and private key are installed on VM1 under infra/certs/ with restrictive permissions. Replace YOUR_DOMAIN in infra/nginx/default-ssl.conf, then activate the TLS profile. Set the origin certificate and key owner to Nginx UID 101 with mode 0600 so the non-root frontend container can read them. The maintenance page is available at /maintenance:
```bash
# TLS only:
# COMPOSE_FILE=docker-compose.yml:docker-compose.tls.yml
# TLS plus Firebase Admin key:
# COMPOSE_FILE=docker-compose.yml:docker-compose.tls.yml:docker-compose.firebase.yml
docker compose config --quiet
docker compose up -d --build
curl -I https://<APP_DOMAIN>
```
The TLS profile redirects HTTP to HTTPS and terminates origin TLS in Nginx. Do not enable Cloudflare Full (strict) before the certificate is installed and tested. After Cloudflare proxying is enabled and tested, run sudo bash infra/ufw/restrict-origin-to-cloudflare.sh on VM1. It downloads and validates Cloudflare's current IPv4/IPv6 ranges, removes broad HTTP/HTTPS ingress rules, and permits ports 80/443 only from Cloudflare. Keep trusted SSH access. VM2 port 5432 remains private and is allowed only from VM1.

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
CI installs dependencies; provisions PostgreSQL roles; applies migrations; checks repeatable seed; creates, verifies and restores a backup; runs TypeScript and ESLint; exercises authentication, authorization, CSRF, path validation, file count and byte quotas under concurrent uploads; validates infrastructure IPv4 input; builds frontend and Docker images; checks Compose profiles; smoke-tests backend and frontend containers; and validates both Nginx configurations. CD deploys main pushes or manual dispatch. Configure GitHub Actions secrets DEPLOY_HOST, DEPLOY_USER, DEPLOY_SSH_KEY and DEPLOY_KNOWN_HOSTS, plus the optional DEPLOY_PORT variable. Add them under Settings → Secrets and variables → Actions. DEPLOY_HOST is the reachable SSH host/IP of VM1; DEPLOY_USER is the SSH account; DEPLOY_SSH_KEY is its private key (matching a public key in that account's authorized_keys); DEPLOY_KNOWN_HOSTS is the verified host-key line for that host and port, obtained and checked out-of-band (do not blindly trust ssh-keyscan output). DEPLOY_PORT defaults to 22. The previous failed deployment was caused by these required values being empty in the Actions environment. Configure them before expecting CD to work. Docker group membership is root-equivalent; protect the branch and deployment key.

## Deployment and rollback
scripts/deploy-vm1.sh refuses a dirty working tree, verifies the CI-provided commit is an ancestor of the approved branch, checks out that exact commit in detached mode, builds images, runs migrations using the separate migration environment, then checks /api/health/ready. After a release is healthy, it records the previously running commit in the ignored VM-local file .previous-good-commit and the local Git ref refs/minihost/previous-good so garbage collection cannot remove the rollback target. To roll back application code, first confirm the current database schema remains backward-compatible with the previous application version. The rollback script now verifies the recorded target is contained in the configured remote branch before switching. For a VM deployed from main, run ALLOW_SCHEMA_COMPATIBLE_ROLLBACK=YES ./scripts/rollback-vm1.sh;  Database migrations are forward-only; do not assume code rollback also reverses a schema migration. Never run docker compose down -v in production.

## Remaining external verification
Repository commits cannot configure VM NICs, run UFW on your machines, create Cloudflare DNS records, install certificates, configure GitHub secrets or prove public HTTPS. Complete those operations on the actual infrastructure and verify from outside the network. No VM IP, domain or successful deployment is assumed.

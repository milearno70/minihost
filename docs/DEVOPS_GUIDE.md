# MiniHost production deployment — two Ubuntu VMs

## Architecture and network contract
- Browser -> Cloudflare DNS/proxy -> VM1 public IP -> Nginx -> backend -> VM2 private IP:5432.
- VM1 runs Docker Compose: backend TCP 3000 (internal Docker network only), frontend/Nginx TCP 8080 (host TCP 80), optional TLS Nginx TCP 8443 (host TCP 443).
- VM2 runs PostgreSQL natively on TCP 5432. No PostgreSQL container exists in the VM1 production Compose file.
- GitHub Actions runs CI; the CD workflow deploys approved commits from main when deployment secrets are configured.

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
cd /opt/minihost && git checkout feature/minihost-completion
export SQL_PASSWORD="$(openssl rand -hex 32)"
export SQL_ADMIN_PASSWORD="$(openssl rand -hex 32)"
sudo --preserve-env=SQL_PASSWORD,SQL_ADMIN_PASSWORD bash infra/postgres/configure-vm2.sh <VM2_PRIVATE_IP> <VM1_PRIVATE_IP>
```
The script requires private IPv4 addresses, binds PostgreSQL only to VM2's private IP, keeps local socket rules, removes remote pg_hba host rules, then permits the two VM1 roles only. It creates separate roles: minihost_app for application DML and minihost_migrator for schema ownership. UFW is enabled with default inbound deny, OpenSSH allowed, and TCP 5432 allowed only from VM1. If SSH is not on port 22, edit the script to allow your actual SSH port before running.
Store both generated passwords securely and transfer them to VM1 through a secure channel. Do not paste them into GitHub source files or commit them.

## VM1 — install and secure the host
Run on VM1:
```bash
sudo git clone https://github.com/milearno70/minihost.git /opt/minihost
sudo chown -R "$USER":"$USER" /opt/minihost
cd /opt/minihost
git checkout feature/minihost-completion
sudo bash scripts/install-docker-ubuntu.sh
sudo bash infra/ufw/configure-vm1.sh 22
```
If SSH uses another port, pass that port to configure-vm1.sh. Verify SSH access from a second terminal before closing the current session.

Create /opt/minihost/.env with mode 0600. Required values:
- NODE_ENV=production; PORT=3000
- SQL_HOST=<VM2_PRIVATE_IP> (never localhost); SQL_PORT=5432
- SQL_USER=minihost_app; SQL_PASSWORD=<runtime role password>; SQL_DB_NAME=minihost
- SQL_ADMIN_USER=minihost_migrator; SQL_ADMIN_PASSWORD=<migration role password>
- JWT_SECRET generated with openssl rand -hex 32
- ADMIN_EMAIL and ADMIN_INITIAL_PASSWORD for the initial admin seed
- HTTP_BIND_ADDRESS=0.0.0.0 or the chosen VM1 bind address

Example safe file creation:
```bash
cd /opt/minihost
cp .env.example .env
chmod 600 .env
nano .env
```

Build images and run migrations inside the backend image; Node/npm are not required on the VM host:
```bash
docker compose config --quiet
docker compose build --pull backend frontend
docker compose run --rm backend npm run db:migrate
docker compose run --rm backend npm run db:seed
docker compose up -d --remove-orphans
docker compose ps
curl -fsS http://127.0.0.1/api/health/live
curl -fsS http://127.0.0.1/api/health/ready
docker compose logs --tail=100
scripts/check-db-connectivity.sh
```
db:seed is idempotent. It creates the admin account only when ADMIN_EMAIL and ADMIN_INITIAL_PASSWORD are provided and refuses to promote an existing non-admin account. Run db:generate on a development workstation when the Drizzle schema changes; review and commit the generated migration before production deployment. Use db:migrate on VM1. Do not use db:push unattended in production.

## Cloudflare and HTTPS
Create an A record for the actual application hostname targeting VM1_PUBLIC_IP. Proxy it after the origin is reachable. Use Full (strict) only after a valid Cloudflare Origin CA or publicly trusted certificate and private key are installed on VM1 under infra/certs/ with restrictive file permissions.
Replace YOUR_DOMAIN in infra/nginx/default-ssl.conf. Then activate the TLS profile:
```bash
docker compose -f docker-compose.yml -f docker-compose.tls.yml config --quiet
docker compose -f docker-compose.yml -f docker-compose.tls.yml up -d --build
curl -I https://<APP_DOMAIN>
```
The TLS profile redirects HTTP to HTTPS and terminates origin TLS in Nginx. Do not enable Cloudflare Full (strict) before the certificate is installed and tested. Restrict VM1 inbound traffic to 80/443 and trusted SSH. VM2 port 5432 remains private and is allowed only from VM1.

## PostgreSQL backups and restoration on VM2
Create /etc/minihost/backup.env with BACKUP_DIR=/var/backups/minihost and RETENTION_DAYS=14. If peer auth is used by the postgres OS account, no password is needed. Otherwise configure PGPASSFILE accessible only to postgres. Set file ownership postgres:postgres and mode 0600.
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
Run a manual backup once and verify the resulting archive. Copy backups to independent storage. Test restoration into a separate database before relying on it:
```bash
sudo -u postgres createdb minihost_restore_test
sudo -u postgres scripts/restore-postgres.sh /var/backups/minihost/<backup.dump.gz> minihost_restore_test
```

## GitHub CI/CD
CI checks TypeScript, unit tests, shell syntax, frontend build, Docker builds, Compose configuration and both Nginx configurations. CD deploys on main pushes or manual dispatch. Configure GitHub Actions secrets DEPLOY_HOST, DEPLOY_PORT, DEPLOY_USER, DEPLOY_SSH_KEY and DEPLOY_KNOWN_HOSTS. The VM deployment user needs access to /opt/minihost and Docker; Docker group membership is root-equivalent, so protect the branch and SSH key accordingly.

## Deployment and rollback
scripts/deploy-vm1.sh fetches and fast-forwards the approved branch, refuses a dirty working tree, builds images, runs database migrations before switching containers, then checks /api/health/ready. To roll back, checkout the previous approved commit and rebuild with docker compose up -d --build --remove-orphans. Never use docker compose down -v in production.

## Remaining external verification
Repository commits cannot configure VM NICs, execute UFW on your machines, create Cloudflare DNS records, install your origin certificate, configure GitHub secrets or prove public HTTPS. Those operations must be completed on the actual infrastructure and verified externally. No VM IP, domain or successful deployment is assumed.
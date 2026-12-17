# MiniHost production deployment — two Ubuntu VMs

## Network architecture
- VM1 hosts Docker Compose: backend container (TCP 3000, internal only) and frontend/Nginx container (TCP 8080, host TCP 80).
- VM2 hosts PostgreSQL natively on TCP 5432, reachable only from VM1's private address.
- Browser -> Cloudflare -> VM1 public IP -> Nginx -> backend -> VM2 private IP:5432.
- GitHub Actions validates code; a restricted VM1 deployment account fetches an approved branch.

Record actual values; never guess addresses:
- VM1 public IP: __________________
- VM1 private IP: __________________
- VM2 private IP: __________________
- Application domain: __________________
- VM1 ports: 80/443; backend internal 3000; Nginx container 8080; VM2 PostgreSQL 5432.

## VM2 — PostgreSQL
Copy infra/postgres/configure-vm2.sh onto VM2. Use actual private IPs and export SQL_PASSWORD securely:
```bash
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/milearno70/minihost.git
cd minihost && git checkout feature/minihost-completion
export SQL_PASSWORD="$(openssl rand -base64 36)"
sudo --preserve-env=SQL_PASSWORD bash infra/postgres/configure-vm2.sh <VM2_PRIVATE_IP> <VM1_PRIVATE_IP>
```
Review PostgreSQL listen_addresses and pg_hba.conf. Permit only VM1_PRIVATE_IP/32 for the application role. Set UFW default inbound deny and explicitly allow SSH before enabling UFW. Never expose 5432 publicly.

## VM1 — application
Install Docker Engine, Compose plugin, Git and curl from official Ubuntu repositories. Create a restricted deployment user and clone into /opt/minihost. Create .env with mode 0600:
- NODE_ENV=production; PORT=3000
- SQL_HOST=<VM2_PRIVATE_IP> (not localhost); SQL_PORT=5432
- SQL_USER=minihost_app; SQL_PASSWORD=<generated on VM2>; SQL_DB_NAME=minihost
- SQL_ADMIN_USER and SQL_ADMIN_PASSWORD for schema migration only
- JWT_SECRET=$(openssl rand -hex 32)
- ADMIN_EMAIL=<administrator email>; ADMIN_INITIAL_PASSWORD=<secure initial password for seed>

Run migrations with an appropriately privileged migration role, then seed:
```bash
npm install
npm run db:generate
npm run db:migrate
npm run db:seed
docker compose config --quiet
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1/api/health/live
curl -fsS http://127.0.0.1/api/health/ready
docker compose logs --tail=100
```
Do not use db:push as an unattended production migration.

## Cloudflare and HTTPS
Create an A record for the actual application hostname targeting VM1_PUBLIC_IP. Enable proxy only after origin reachability is verified. Use Full (strict) only after installing a valid Cloudflare Origin CA or publicly trusted origin certificate. Current Nginx config is HTTP-only on container port 8080; TLS termination must be configured before HTTPS is considered complete. Permit VM1 inbound 80/443 and trusted SSH only; VM2 port 5432 remains private.

## Verify VM1-to-VM2 connectivity

After the containers start, run scripts/check-db-connectivity.sh on VM1. It queries PostgreSQL from inside the backend container and prints the actual server address. A successful TCP connection is not a substitute for checking that the returned server address belongs to VM2's private interface.

## Backups and restoration

Install the supplied systemd timer on VM2 after cloning the repository:
```bash
sudo install -m 0644 infra/postgres/minihost-backup.service /etc/systemd/system/
sudo install -m 0644 infra/postgres/minihost-backup.timer /etc/systemd/system/
sudo install -d -o postgres -g postgres -m 0700 /var/backups/minihost
sudo systemctl daemon-reload
sudo systemctl enable --now minihost-backup.timer
systemctl list-timers minihost-backup.timer
```

Create /etc/minihost/backup.env with BACKUP_DIR and RETENTION_DAYS, owner postgres:postgres and mode 0600. Use peer authentication for the postgres OS user or configure a root-owned PGPASSFILE and adapt the service to point to it.
On VM2 run scripts/backup-postgres.sh using a PostgreSQL backup role and peer authentication or a root-owned PGPASSFILE mode 0600. Configure BACKUP_DIR and RETENTION_DAYS. Schedule with systemd timer/cron and copy archives to independent storage. Test restore into a separate test database using scripts/restore-postgres.sh <backup.dump.gz> <test_database>.

## Rollback
Retain the last known-good commit. Checkout that approved revision, rebuild, and run docker compose up -d --remove-orphans. Never run docker compose down -v in production.

## External boundary
Repository commits cannot configure VM NICs, UFW, Cloudflare DNS, certificates, GitHub secrets or prove external HTTPS reachability. Complete these operations on the actual infrastructure and verify from outside the network.
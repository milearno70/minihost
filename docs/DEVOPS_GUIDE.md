# MiniHost — DevOps Təqdimat və Quraşdırma Bələdçisi

Bu bələdçi müəllimin verdiyi 6 əsas DevOps meyarı + bonus tapşırıqları tam yerinə yetirmək və təqdimatda harada nəyi göstərəcəyinizi bilmək üçündür.

---

## Arxitektura Sxemi

```text
[ İstifadəçi Brauzeri ]
          |
          |  HTTPS (443) - domen.com
          v
[ Cloudflare DNS + Proxy (CDN / SSL / DDoS qorunması) ]
   - A record:     @    -> <VM1_PUBLIC_IP> (Proxied / Orange Cloud)
   - CNAME record: www  -> domen.com       (Proxied / Orange Cloud)
          |
          |  HTTP (80)
          v
+-------------------------------------------------------------+
| VM 1: Ubuntu Application Server                             |
|   Kod mənbəyi: GitHub / GitLab (git clone / git pull)       |
|                                                             |
|   docker-compose.yml (bridge network: minihost-net)         |
|   +-------------------------------+                         |
|   | Container 1: minihost-frontend| (Port 80:80)            |
|   | Nginx + Vite dist-client      |                         |
|   |  - /          -> statik UI    |                         |
|   |  - /admin     -> admin UI     |                         |
|   |  - /api/*     -> proxy        |---+                     |
|   |  - /sites/*   -> proxy        |---+                     |
|   +-------------------------------+   |                     |
|                                       v                     |
|   +-------------------------------+                         |
|   | Container 2: minihost-backend | (Port 3000)             |
|   | Node.js 22 + Express + Drizzle|                         |
|   +-------------------------------+                         |
+---------------------------------------|---------------------+
                                        |
                                        | TCP Port 5432
                                        | (UFW yalnız VM1 IP-yə icazə verir)
                                        v
+-------------------------------------------------------------+
| VM 2: Ubuntu Database Server                                |
|   PostgreSQL 16 (minihost bazası)                           |
|   Cədvəllər: users, projects, site_files, deployments       |
|   Avtomatik backup: scripts/backup-postgres.sh (cron)       |
+-------------------------------------------------------------+
```

---

## Addım-addım Quraşdırma (2 Ubuntu VM)

### 1. VM2 (PostgreSQL Server) quraşdırılması
VM2-də PostgreSQL quraşdırın və yalnız VM1-in IP ünvanından 5432 portuna icazə verin:

```bash
sudo apt update && sudo apt install -y postgresql postgresql-contrib
sudo -u postgres psql -c "CREATE USER minihost_user WITH PASSWORD 'GUCLU_PAROL';"
sudo -u postgres psql -c "CREATE DATABASE minihost OWNER minihost_user;"
```

PostgreSQL konfiqurasiyası (`/etc/postgresql/*/main/postgresql.conf`):
```ini
listen_addresses = '*'
```

İcazə qaydası (`/etc/postgresql/*/main/pg_hba.conf` sonuna əlavə edin):
```text
host    minihost    minihost_user    <VM1_IP>/32    scram-sha-256
```

Restart və Firewall (UFW):
```bash
sudo systemctl restart postgresql
sudo ufw allow from <VM1_IP> to any port 5432 proto tcp
sudo ufw enable
```

*(Bonus — Avtomatik backup)* `scripts/backup-postgres.sh` faylını VM2-yə köçürüb `crontab -e` ilə əlavə edin:
```cron
0 2 * * * SQL_DB_NAME=minihost /usr/local/bin/backup-postgres.sh
```

---

### 2. VM1 (Frontend + Backend Docker VM) quraşdırılması
VM1-də Docker və Git quraşdırın, kodu GitHub/GitLab-dan çəkin:

```bash
sudo apt update && sudo apt install -y git docker.io docker-compose-v2
sudo systemctl enable --now docker
git clone <GITHUB_REPO_URL> minihost
cd minihost
```

`.env` faylı yaradın (`.env.example` əsasında):
```env
PORT=3000
SQL_HOST=<VM2_IP>
SQL_PORT=5432
SQL_USER=minihost_user
SQL_PASSWORD=GUCLU_PAROL
SQL_DB_NAME=minihost
SQL_ADMIN_USER=minihost_user
SQL_ADMIN_PASSWORD=GUCLU_PAROL
ADMIN_EMAIL=sizin-admin@gmail.com
```

Verilənlər bazası cədvəllərini VM2-yə tətbiq edin və konteynerləri işə salın:
```bash
npm install
npx drizzle-kit push --config=src/db/drizzle.config.ts
sudo docker compose up -d --build
```

Yoxlama:
```bash
sudo docker compose ps
curl http://localhost/api/health
```

---

### 3. Cloudflare + DNS + Firebase Domain
1. Domeninizin Nameserver-lərini **Cloudflare**-ə yönləndirin.
2. Cloudflare **DNS -> Records** bölməsində:
   - `A` qeydi: Name = `@`, IPv4 = `<VM1_PUBLIC_IP>`, Proxy status = **Proxied**
   - `CNAME` qeydi: Name = `www`, Target = `sizin-domen.com`, Proxy status = **Proxied**
3. Cloudflare **SSL/TLS -> Overview**: rejimini **Flexible** seçin (çünki VM1 Nginx 80 portunda dinləyir, Cloudflare isə istifadəçiyə HTTPS verir).
4. **Firebase Console -> Authentication -> Settings -> Authorized domains** siyahısına öz domeninizi (`sizin-domen.com`) əlavə edin ki, Google Sign-In yeni domendə işləsin.

---

## Müəllim Soruşsa Harada Göstərəcəksiniz?

| Meyar | Müəllimə harada və nə göstərəcəksiniz |
|---|---|
| **İşlək sayt + CRUD** | Brauzerdə domeninizdə sayt yaratma (**Create**), siyahıya baxma (**Read**), fayl/ad redaktəsi (**Update**), silmə (**Delete**) və canlı `/sites/...` açılışı. |
| **1) GitHub / GitLab** | GitHub/GitLab repo səhifəsi + VM1 terminalında `git remote -v` və `git log -n 5`. |
| **2) İki Ubuntu VM** | Bulud/VM panelində 2 ayrı VM (VM1 App, VM2 DB) + hər iki VM-də SSH terminal (`hostnamectl`, `ip a`). |
| **3) Dockerfiles + Compose** | Repoda `Dockerfile.frontend`, `Dockerfile.backend`, `infra/nginx/default.conf`, `docker-compose.yml` + VM1-də `docker compose ps` və `.env` (`SQL_HOST=<VM2_IP>`). |
| **4) Cloudflare & 5) DNS** | Cloudflare **DNS Records** ekranı (`A` və `CNAME` qeydləri + Proxied bulud işarəsi) + SSL/TLS səhifəsi + brauzerdə saytın `https://domen.com` ilə açılması. |
| **6) Arxitektura** | Bu fayldakı arxitektura sxemi (və ya draw.io/Excalidraw diaqramı) üzərindən trafik axını və portların (443 → 80 → 3000 → 5432) izahı. |
| **Bonus (Nginx, CI/CD, Backup)** | `infra/nginx/default.conf`, `.github/workflows/ci.yml` (GitHub Actions yaşıl check) və `scripts/backup-postgres.sh`. |
| **Admin Panel (`/admin`)** | `/admin` ünvanında RBAC (`role = 'admin'`) qorumalı idarəetmə paneli: real PostgreSQL statistikaları, istifadəçi/layihə CRUD, deployment monitorinqi və `GET /api/admin/system` DB sağlamlıq yoxlaması. |

---

## Admin Panel (`/admin`) İstifadəsi və Testi

1. **İlkin Admin təyinatı**:
   - `.env` faylında `ADMIN_EMAIL=sizin-email@gmail.com` yazın (həmin hesabla Google-dan daxil olanda avtomatik `admin` rolunu alır), **və ya**
   - Sistemdə hələ heç bir `admin` yoxdursa, `/admin` səhifəsinə daxil olub **Claim Initial Admin Access** düyməsi ilə birdəfəlik ilkin admin hüququnu aktivləşdirin.
2. **Səhifələr**:
   - **Overview**: İstifadəçi, layihə, deployment sayları, son əməliyyatlar, Backend API və PostgreSQL statusu.
   - **Users**: İstifadəçiləri axtarmaq, rol/status üzrə filtrləmək, yaratmaq, redaktə etmək və silmək (öz hesabını silmə/deaktiv etmə qorunur).
   - **Projects**: Bütün istifadəçilərin layihələrinə baxmaq, sahibini/statusunu dəyişmək, yaratmaq və silmək.
   - **Deployments**: Bütün deployment tarixçəsi, statusu, fayl sayı və ölçüsü.
   - **System Status**: `GET /api/admin/system` üzərindən canlı PostgreSQL bağlantısı və sorğu gecikməsi (`latencyMs`).
3. **Yoxlama**:
   - Token olmadan `/api/admin/*` sorğuları `401`, adi `user` rolu ilə `403`, `admin` rolu ilə `200` qaytarır.
   - Nginx üzərindən `https://domen.com/admin` birbaşa `/pages/admin.html` faylını təqdim edir.


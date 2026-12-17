#!/usr/bin/env bash
set -Eeuo pipefail
if [[ $# -ne 2 ]]; then
  echo "Usage: sudo $0 <VM2_PRIVATE_IP> <VM1_PRIVATE_IP>" >&2
  exit 2
fi
VM2_PRIVATE_IP="$1"
VM1_PRIVATE_IP="$2"
DB_NAME="${SQL_DB_NAME:-minihost}"
DB_USER="${SQL_USER:-minihost_app}"
if [[ ! "$VM2_PRIVATE_IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ || ! "$VM1_PRIVATE_IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
  echo "Both addresses must be IPv4 addresses." >&2
  exit 2
fi
if [[ ! "$DB_NAME" =~ ^[a-zA-Z0-9_]+$ || ! "$DB_USER" =~ ^[a-zA-Z0-9_]+$ ]]; then
  echo "Database and role names may contain only letters, numbers and underscore." >&2
  exit 2
fi
if [[ ! "${SQL_PASSWORD:-}" =~ ^[a-fA-F0-9]{48,}$ ]]; then
  echo "Set SQL_PASSWORD to a 48+ character hex secret (openssl rand -hex 32)." >&2
  exit 2
fi
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y postgresql postgresql-contrib ufw
PG_VERSION="$(pg_lsclusters --no-header | awk 'NR==1 {print $1}')"
if [[ -z "$PG_VERSION" ]]; then echo "Could not identify PostgreSQL cluster." >&2; exit 1; fi
CONF="/etc/postgresql/$PG_VERSION/main/postgresql.conf"
HBA="/etc/postgresql/$PG_VERSION/main/pg_hba.conf"
sed -i "s/^#*listen_addresses.*/listen_addresses = '$VM2_PRIVATE_IP'/" "$CONF"
cat >> "$HBA" <<EOF

# MiniHost application server only
host    $DB_NAME    $DB_USER    $VM1_PRIVATE_IP/32    scram-sha-256
EOF
sudo -u postgres psql --set=ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$DB_USER') THEN
    CREATE ROLE $DB_USER LOGIN PASSWORD '$SQL_PASSWORD';
  ELSE
    ALTER ROLE $DB_USER WITH LOGIN PASSWORD '$SQL_PASSWORD';
  END IF;
END
\$\$;
SELECT 'CREATE DATABASE $DB_NAME OWNER $DB_USER'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '$DB_NAME')\gexec
SQL
ufw allow OpenSSH
ufw default deny incoming
ufw default allow outgoing
ufw allow from "$VM1_PRIVATE_IP" to "$VM2_PRIVATE_IP" port 5432 proto tcp
ufw --force enable
systemctl restart postgresql
systemctl enable postgresql
echo "PostgreSQL configured. Confirm SSH port policy if SSH is not on port 22."

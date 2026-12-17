#!/usr/bin/env bash
set -Eeuo pipefail
if [[ $# -ne 2 ]]; then
  echo "Usage: sudo $0 <VM2_PRIVATE_IP> <VM1_PRIVATE_IP>" >&2
  exit 2
fi
VM2_PRIVATE_IP="$1"
VM1_PRIVATE_IP="$2"
DB_NAME="${SQL_DB_NAME:-minihost}"
APP_USER="${SQL_USER:-minihost_app}"
MIGRATOR_USER="${SQL_ADMIN_USER:-minihost_migrator}"
for name in "$DB_NAME" "$APP_USER" "$MIGRATOR_USER"; do
  [[ "$name" =~ ^[a-zA-Z0-9_]+$ ]] || { echo "Invalid database/role name." >&2; exit 2; }
done
python3 - "$VM2_PRIVATE_IP" "$VM1_PRIVATE_IP" <<'PY'
import ipaddress
import sys
for value in sys.argv[1:]:
    address = ipaddress.ip_address(value)
    if not address.is_private:
        raise SystemExit(f"Address is not a private IP: {value}")
if sys.argv[1] == sys.argv[2]:
    raise SystemExit("VM1 and VM2 private addresses must differ.")
PY
[[ "${SQL_PASSWORD:-}" =~ ^[a-fA-F0-9]{48,}$ && "${SQL_ADMIN_PASSWORD:-}" =~ ^[a-fA-F0-9]{48,}$ ]] || { echo "Set two 48+ character hex passwords (openssl rand -hex 32)." >&2; exit 2; }
[[ "$APP_USER" != "$MIGRATOR_USER" ]] || { echo "Runtime and migration roles must differ." >&2; exit 2; }

apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y postgresql postgresql-contrib ufw
PG_VERSION="$(pg_lsclusters --no-header | awk 'NR==1 {print $1}')"
[[ -n "$PG_VERSION" ]] || { echo "PostgreSQL cluster not found." >&2; exit 1; }
CONF="/etc/postgresql/$PG_VERSION/main/postgresql.conf"
HBA="/etc/postgresql/$PG_VERSION/main/pg_hba.conf"
sed -i "s/^#*listen_addresses.*/listen_addresses = '$VM2_PRIVATE_IP'/" "$CONF"

# Keep Unix-socket and loopback rules only. Remove inherited broad
# remote host rules before installing the VM1-specific allow-list.
HBA_TMP="$(mktemp)"
awk '
  /^[[:space:]]*#/ || NF == 0 { print; next }
  $1 == "host" || $1 == "hostssl" || $1 == "hostnossl" ||
  $1 == "hostgssenc" || $1 == "hostnogssenc" {
    if ($4 == "127.0.0.1/32" || $4 == "::1/128") print
    next
  }
  { print }
' "$HBA" > "$HBA_TMP"
cat >> "$HBA_TMP" <<EOF

# MiniHost VM1 only; all other remote clients have no matching allow rule.
host    $DB_NAME    $APP_USER       $VM1_PRIVATE_IP/32    scram-sha-256
host    $DB_NAME    $MIGRATOR_USER  $VM1_PRIVATE_IP/32    scram-sha-256
EOF
install -o postgres -g postgres -m 640 "$HBA_TMP" "$HBA"
rm -f "$HBA_TMP"

sudo -u postgres psql --set=ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$MIGRATOR_USER') THEN
    CREATE ROLE $MIGRATOR_USER LOGIN PASSWORD '$SQL_ADMIN_PASSWORD';
  ELSE
    ALTER ROLE $MIGRATOR_USER WITH LOGIN PASSWORD '$SQL_ADMIN_PASSWORD';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$APP_USER') THEN
    CREATE ROLE $APP_USER LOGIN PASSWORD '$SQL_PASSWORD';
  ELSE
    ALTER ROLE $APP_USER WITH LOGIN PASSWORD '$SQL_PASSWORD';
  END IF;
END
\$\$;
SELECT 'CREATE DATABASE $DB_NAME OWNER $MIGRATOR_USER'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '$DB_NAME')\gexec
ALTER DATABASE $DB_NAME OWNER TO $MIGRATOR_USER;
SQL
sudo -u postgres psql --set=ON_ERROR_STOP=1 --dbname="$DB_NAME" <<SQL
REVOKE ALL ON DATABASE $DB_NAME FROM PUBLIC;
GRANT CONNECT ON DATABASE $DB_NAME TO $APP_USER, $MIGRATOR_USER;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO $APP_USER;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO $APP_USER;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO $APP_USER;
ALTER DEFAULT PRIVILEGES FOR ROLE $MIGRATOR_USER IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO $APP_USER;
ALTER DEFAULT PRIVILEGES FOR ROLE $MIGRATOR_USER IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO $APP_USER;
SQL
ufw allow OpenSSH
ufw default deny incoming
ufw default allow outgoing
ufw allow from "$VM1_PRIVATE_IP" to "$VM2_PRIVATE_IP" port 5432 proto tcp
ufw --force enable
systemctl restart postgresql
systemctl enable postgresql
echo "PostgreSQL configured with separate runtime and migration roles."
echo "Remote pg_hba.conf access is restricted to VM1; local socket/loopback access remains."
echo "Confirm SSH port policy if SSH is not on port 22."

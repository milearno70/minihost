#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

if [[ $# -ne 2 ]]; then
  echo "Usage: $0 /path/to/backup.dump.gz target_database" >&2
  exit 2
fi

BACKUP_FILE="$1"
TARGET_DB="$2"
APP_USER="${SQL_USER:-minihost_app}"
MIGRATOR_USER="${SQL_ADMIN_USER:-minihost_migrator}"

if [[ ! "$APP_USER" =~ ^[a-zA-Z0-9_]+$ || ! "$MIGRATOR_USER" =~ ^[a-zA-Z0-9_]+$ ]]; then
  echo "Database role names contain invalid characters." >&2
  exit 2
fi
if [[ ! -f "$BACKUP_FILE" || ! -s "$BACKUP_FILE" ]]; then
  echo "Backup file does not exist or is empty." >&2
  exit 1
fi
if [[ ! "$TARGET_DB" =~ ^[a-zA-Z0-9_]+$ ]]; then
  echo "Target database name contains invalid characters." >&2
  exit 2
fi

gzip -t "$BACKUP_FILE"
TEMP_DUMP="$(mktemp)"
trap 'rm -f "$TEMP_DUMP"' EXIT
gzip -dc "$BACKUP_FILE" > "$TEMP_DUMP"
pg_restore --list "$TEMP_DUMP" >/dev/null

echo "Restoring into '$TARGET_DB'. Existing objects in this database will be replaced."
echo "Use a separate test database first. This script never drops a database."
psql --no-password --dbname=postgres --set=ON_ERROR_STOP=1 --command="ALTER DATABASE $TARGET_DB OWNER TO $MIGRATOR_USER;"
pg_restore --no-owner --no-privileges --role="$MIGRATOR_USER" --clean --if-exists --dbname="$TARGET_DB" "$TEMP_DUMP"
psql --no-password --dbname="$TARGET_DB" --set=ON_ERROR_STOP=1 <<SQL
REVOKE ALL ON DATABASE $TARGET_DB FROM PUBLIC;
GRANT CONNECT ON DATABASE $TARGET_DB TO $APP_USER, $MIGRATOR_USER;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO $APP_USER;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO $APP_USER;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO $APP_USER;
ALTER DEFAULT PRIVILEGES FOR ROLE $MIGRATOR_USER IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO $APP_USER;
ALTER DEFAULT PRIVILEGES FOR ROLE $MIGRATOR_USER IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO $APP_USER;
SELECT current_database(), now();
SQL

echo "Restore completed. Run application smoke tests before promoting this database."

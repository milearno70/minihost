#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

if [[ $# -ne 2 ]]; then
  echo "Usage: $0 /path/to/backup.dump.gz target_database" >&2
  exit 2
fi

BACKUP_FILE="$1"
TARGET_DB="$2"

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
pg_restore --no-owner --no-privileges --clean --if-exists --dbname="$TARGET_DB" "$TEMP_DUMP"
psql --no-password --dbname="$TARGET_DB" --set=ON_ERROR_STOP=1 --command="SELECT current_database(), now();"
echo "Restore completed. Run application smoke tests before promoting this database."

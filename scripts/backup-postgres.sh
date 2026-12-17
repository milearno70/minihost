#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

BACKUP_DIR="${BACKUP_DIR:-/var/backups/minihost}"
DB_NAME="${SQL_DB_NAME:-minihost}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FINAL_FILE="${BACKUP_DIR}/${DB_NAME}_${TIMESTAMP}.dump.gz"
TEMP_DUMP="$(mktemp)"
TEMP_GZIP="$(mktemp)"

cleanup() {
  rm -f "$TEMP_DUMP" "$TEMP_GZIP"
}
trap cleanup EXIT

if [[ ! "$DB_NAME" =~ ^[a-zA-Z0-9_]+$ ]]; then
  echo "SQL_DB_NAME must contain only letters, numbers and underscores." >&2
  exit 2
fi
if [[ ! "$RETENTION_DAYS" =~ ^[0-9]+$ ]]; then
  echo "RETENTION_DAYS must be a non-negative integer." >&2
  exit 2
fi

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

# Run as a PostgreSQL role with read access to the target database.
# Prefer peer auth for the postgres OS account, or supply PGPASSFILE
# from a root-owned file with mode 0600. Never put passwords on argv.
pg_dump --no-password --format=custom --dbname="$DB_NAME" --file="$TEMP_DUMP"
pg_restore --list "$TEMP_DUMP" >/dev/null
gzip -c "$TEMP_DUMP" > "$TEMP_GZIP"
gzip -t "$TEMP_GZIP"

# Publish atomically only after dump and integrity checks succeed.
install -m 600 "$TEMP_GZIP" "$FINAL_FILE"
test -s "$FINAL_FILE"
echo "Verified backup created: $FINAL_FILE"

# Retention runs only after a new valid backup has been published.
# Filenames are generated from the validated DB name and UTC timestamp.
mapfile -t backups < <(
  find "$BACKUP_DIR" -maxdepth 1 -type f -name "${DB_NAME}_*.dump.gz" \
    -printf '%T@ %f\n' | sort -nr | cut -d' ' -f2-
)
for ((i=1; i<${#backups[@]}; i++)); do
  file="$BACKUP_DIR/${backups[$i]}"
  if find "$file" -maxdepth 0 -mtime "+$RETENTION_DAYS" -print -quit | grep -q .; then
    rm -f -- "$file"
  fi
done

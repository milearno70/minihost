#!/usr/bin/env bash
set -euo pipefail

# Automated PostgreSQL backup script for VM2 (run via cron, e.g. daily at 02:00)
BACKUP_DIR="${BACKUP_DIR:-/var/backups/minihost}"
DB_NAME="${SQL_DB_NAME:-minihost}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/${DB_NAME}_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
sudo -u postgres pg_dump "${DB_NAME}" | gzip > "${OUT_FILE}"
find "${BACKUP_DIR}" -type f -name "*.sql.gz" -mtime +"${RETENTION_DAYS}" -delete

echo "Backup completed: ${OUT_FILE}"

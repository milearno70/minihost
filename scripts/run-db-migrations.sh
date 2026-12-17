#!/usr/bin/env bash
set -Eeuo pipefail
cd "${APP_DIR:-/opt/minihost}"
MIGRATION_ENV="${MIGRATION_ENV_FILE:-.env.migrations}"
if [[ ! -f "$MIGRATION_ENV" ]]; then
  echo "Missing $MIGRATION_ENV. Copy .env.migrations.example and set migration credentials." >&2
  exit 1
fi
chmod 600 "$MIGRATION_ENV"
set -a
# This file is a trusted shell-style env file owned by the deployment operator.
source "$MIGRATION_ENV"
set +a
: "${SQL_ADMIN_USER:?SQL_ADMIN_USER is required}"
: "${SQL_ADMIN_PASSWORD:?SQL_ADMIN_PASSWORD is required}"
docker compose run --rm -e SQL_ADMIN_USER -e SQL_ADMIN_PASSWORD backend npm run db:migrate
unset SQL_ADMIN_USER SQL_ADMIN_PASSWORD

#!/usr/bin/env bash
set -Eeuo pipefail
cd "${APP_DIR:-/opt/minihost}"
if [[ -z "${ADMIN_INITIAL_PASSWORD:-}" ]]; then
  read -r -s -p "Initial administrator password: " ADMIN_INITIAL_PASSWORD
  printf '\n'
fi
if [[ ${#ADMIN_INITIAL_PASSWORD} -lt 14 ]]; then
  echo "Initial administrator password must be at least 14 characters." >&2
  unset ADMIN_INITIAL_PASSWORD
  exit 2
fi
export ADMIN_INITIAL_PASSWORD
docker compose run --rm -e ADMIN_INITIAL_PASSWORD backend npm run db:seed
unset ADMIN_INITIAL_PASSWORD

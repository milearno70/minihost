#!/usr/bin/env bash
set -Eeuo pipefail
cd "${APP_DIR:-/opt/minihost}"
BRANCH="${DEPLOY_BRANCH:-main}"
STATE_FILE="${DEPLOY_STATE_FILE:-.previous-good-commit}"

if [[ "${ALLOW_SCHEMA_COMPATIBLE_ROLLBACK:-}" != "YES" ]]; then
  echo "Refusing rollback. Confirm the current database schema is backward-compatible by setting ALLOW_SCHEMA_COMPATIBLE_ROLLBACK=YES." >&2
  exit 2
fi
if [[ ! -s "$STATE_FILE" ]]; then
  echo "No previous known-good deployment is recorded in $STATE_FILE." >&2
  exit 1
fi
if [[ -n "$(git status --porcelain)" ]]; then
  echo "Refusing rollback: working tree contains local changes." >&2
  exit 1
fi

TARGET="$(cat "$STATE_FILE")"
CURRENT="$(git rev-parse HEAD)"
git fetch origin "refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"
git cat-file -e "$TARGET^{commit}"
if ! git merge-base --is-ancestor "$TARGET" "origin/$BRANCH"; then
  echo "Recorded rollback target is not contained in origin/$BRANCH." >&2
  exit 1
fi

git switch --detach "$TARGET"
if ! docker compose config --quiet ||
   ! docker compose build --pull backend frontend ||
   ! docker compose up -d --remove-orphans; then
  echo "Rollback activation failed; restoring current checkout." >&2
  git switch --detach "$CURRENT"
  docker compose build backend frontend
  docker compose up -d --remove-orphans
  exit 1
fi

for attempt in $(seq 1 30); do
  if curl --fail --silent http://127.0.0.1/api/health/ready >/dev/null; then
    printf '%s\n' "$CURRENT" > "$STATE_FILE"
    chmod 600 "$STATE_FILE"
    echo "Rollback healthy: $TARGET"
    docker compose ps
    exit 0
  fi
  sleep 5
done

echo "Rolled-back application did not become ready. Inspect logs immediately." >&2
docker compose logs --tail=150 >&2
exit 1

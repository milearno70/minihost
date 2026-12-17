#!/usr/bin/env bash
set -Eeuo pipefail
cd "${APP_DIR:-/opt/minihost}"
BRANCH="${DEPLOY_BRANCH:-feature/minihost-completion}"

git fetch origin "$BRANCH"
if git show-ref --verify --quiet "refs/heads/$BRANCH"; then
  git checkout "$BRANCH"
else
  git checkout -b "$BRANCH" "origin/$BRANCH"
fi
if [[ -n "$(git status --porcelain)" ]]; then
  echo "Refusing deployment: working tree contains local changes." >&2
  exit 1
fi
git merge --ff-only "origin/$BRANCH"
docker compose config --quiet
docker compose build --pull backend frontend
# Run migrations with the dedicated SQL_ADMIN_USER before switching traffic.
docker compose run --rm backend npm run db:migrate
docker compose up -d --remove-orphans

for attempt in $(seq 1 30); do
  if curl --fail --silent http://127.0.0.1/api/health/ready >/dev/null; then
    docker compose ps
    exit 0
  fi
  sleep 5
done

echo "Deployment readiness check failed; recent logs follow." >&2
docker compose logs --tail=150 >&2
exit 1

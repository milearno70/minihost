#!/usr/bin/env bash
set -Eeuo pipefail
cd "${APP_DIR:-/opt/minihost}"
BRANCH="${DEPLOY_BRANCH:-feature/minihost-completion}"
COMMIT="${DEPLOY_COMMIT:-}"
STATE_FILE="${DEPLOY_STATE_FILE:-.previous-good-commit}"

git fetch origin "refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"
if [[ -n "$(git status --porcelain)" ]]; then
  echo "Refusing deployment: working tree contains local changes." >&2
  exit 1
fi

PREVIOUS_COMMIT="$(git rev-parse HEAD)"
if [[ -n "$COMMIT" ]]; then
  git cat-file -e "$COMMIT^{commit}"
  if ! git merge-base --is-ancestor "$COMMIT" "origin/$BRANCH"; then
    echo "Requested deployment commit is not contained in origin/$BRANCH." >&2
    exit 1
  fi
  git switch --detach "$COMMIT"
else
  if git show-ref --verify --quiet "refs/heads/$BRANCH"; then
    git switch "$BRANCH"
  else
    git switch --create "$BRANCH" --track "origin/$BRANCH"
  fi
  git merge --ff-only "origin/$BRANCH"
fi

DEPLOYED_COMMIT="$(git rev-parse HEAD)"
docker compose config --quiet
docker compose build --pull backend frontend
./scripts/run-db-migrations.sh
docker compose up -d --remove-orphans

for attempt in $(seq 1 30); do
  if curl --fail --silent http://127.0.0.1/api/health/ready >/dev/null; then
    # Save the previously running commit only after the new release is healthy.
    printf '%s\n' "$PREVIOUS_COMMIT" > "$STATE_FILE"
    chmod 600 "$STATE_FILE"
    git update-ref refs/minihost/previous-good "$PREVIOUS_COMMIT"
    docker compose ps
    echo "Deployment healthy: $DEPLOYED_COMMIT"
    exit 0
  fi
  sleep 5
done

echo "Deployment readiness check failed; recent logs follow." >&2
docker compose logs --tail=150 >&2
exit 1

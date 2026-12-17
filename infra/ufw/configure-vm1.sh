#!/usr/bin/env bash
set -Eeuo pipefail
if [[ "$(id -u)" -ne 0 ]]; then echo "Run with sudo." >&2; exit 1; fi
SSH_PORT="${1:-22}"
if [[ ! "$SSH_PORT" =~ ^[0-9]{1,5}$ ]] || (( SSH_PORT < 1 || SSH_PORT > 65535 )); then
  echo "SSH port must be between 1 and 65535." >&2
  exit 2
fi
ufw allow "$SSH_PORT/tcp" comment "SSH administration"
ufw allow 80/tcp comment "HTTP ingress"
ufw allow 443/tcp comment "HTTPS ingress"
ufw default deny incoming
ufw default allow outgoing
ufw --force enable
ufw status verbose

#!/usr/bin/env bash
set -Eeuo pipefail
if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run with sudo." >&2
  exit 1
fi
command -v curl >/dev/null
command -v ufw >/dev/null
command -v python3 >/dev/null

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
curl -fsSL https://www.cloudflare.com/ips-v4 -o "$TMP_DIR/ips-v4"
curl -fsSL https://www.cloudflare.com/ips-v6 -o "$TMP_DIR/ips-v6"
test -s "$TMP_DIR/ips-v4"
test -s "$TMP_DIR/ips-v6"

python3 - "$TMP_DIR/ips-v4" "$TMP_DIR/ips-v6" <<'PY'
import ipaddress
import pathlib
import sys
for filename, version in ((sys.argv[1], 4), (sys.argv[2], 6)):
    entries = [line.strip() for line in pathlib.Path(filename).read_text().splitlines() if line.strip()]
    if not entries:
        raise SystemExit(f"No IPv{version} ranges downloaded.")
    for entry in entries:
        network = ipaddress.ip_network(entry, strict=True)
        if network.version != version:
            raise SystemExit(f"Unexpected address family in {entry}")
PY

# Remove the broad initial ingress rules before installing Cloudflare-only rules.
ufw --force delete allow 80/tcp || true
ufw --force delete allow 443/tcp || true

while IFS= read -r cidr; do
  [[ -z "$cidr" ]] && continue
  ufw allow from "$cidr" to any port 80 proto tcp comment "Cloudflare HTTP"
  ufw allow from "$cidr" to any port 443 proto tcp comment "Cloudflare HTTPS"
done < "$TMP_DIR/ips-v4"

while IFS= read -r cidr; do
  [[ -z "$cidr" ]] && continue
  ufw allow from "$cidr" to any port 80 proto tcp comment "Cloudflare HTTP IPv6"
  ufw allow from "$cidr" to any port 443 proto tcp comment "Cloudflare HTTPS IPv6"
done < "$TMP_DIR/ips-v6"

ufw status verbose
echo "Origin HTTP/HTTPS ingress is now restricted to Cloudflare IP ranges."

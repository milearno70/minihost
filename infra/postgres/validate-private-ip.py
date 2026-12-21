#!/usr/bin/env python3
import ipaddress
import sys

if len(sys.argv) != 3:
    raise SystemExit("Usage: validate-private-ip.py <VM2_PRIVATE_IPV4> <VM1_PRIVATE_IPV4>")

private_networks = (
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    # Tailscale CGNAT allocation; do not accept the entire 100.0.0.0/8 range.
    ipaddress.ip_network("100.64.0.0/10"),
)
addresses = []
for value in sys.argv[1:]:
    try:
        address = ipaddress.ip_address(value)
    except ValueError as error:
        raise SystemExit(f"Invalid IP address: {value}") from error
    if address.version != 4 or not any(address in network for network in private_networks):
        raise SystemExit(f"Address must be an RFC1918 or Tailscale CGNAT IPv4 address: {value}")
    addresses.append(address)

if addresses[0] == addresses[1]:
    raise SystemExit("VM1 and VM2 private addresses must differ.")

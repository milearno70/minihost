import { isIP } from "node:net";

export function isPrivateDatabaseIpv4(value: string): boolean {
  if (isIP(value) !== 4) return false;
  const octets = value.split(".").map(Number);
  const [first, second] = octets;
  return first === 10
    || (first === 172 && second !== undefined && second >= 16 && second <= 31)
    || (first === 192 && second === 168)
    // Tailscale uses the shared CGNAT range 100.64.0.0/10.
    || (first === 100 && second !== undefined && second >= 64 && second <= 127);
}

export function validateProductionConfig(env: NodeJS.ProcessEnv = process.env): void {
  const required = ["SQL_HOST", "SQL_USER", "SQL_PASSWORD", "SQL_DB_NAME", "JWT_SECRET", "ADMIN_EMAIL"];
  const missing = required.filter((name) => !env[name]?.trim());
  if (missing.length) {
    throw new Error(`Missing required production environment variables: ${missing.join(", ")}`);
  }

  const sqlHost = env.SQL_HOST!.trim();
  if (!isPrivateDatabaseIpv4(sqlHost)) {
    throw new Error("Production SQL_HOST must be VM2's RFC1918 or Tailscale IPv4 address.");
  }

  if (Buffer.byteLength(env.JWT_SECRET!.trim(), "utf8") < 32) {
    throw new Error("JWT_SECRET must contain at least 32 UTF-8 bytes in production.");
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.ADMIN_EMAIL!.trim())) {
    throw new Error("ADMIN_EMAIL must be a valid email address in production.");
  }
}

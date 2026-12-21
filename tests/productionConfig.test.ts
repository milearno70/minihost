import test from "node:test";
import assert from "node:assert/strict";
import { isPrivateDatabaseIpv4, validateProductionConfig } from "../src/lib/productionConfig.ts";

const validEnvironment: NodeJS.ProcessEnv = {
  SQL_HOST: "10.20.0.2",
  SQL_USER: "minihost_app",
  SQL_PASSWORD: "test-password",
  SQL_DB_NAME: "minihost",
  JWT_SECRET: "a-production-test-secret-with-32-bytes",
  ADMIN_EMAIL: "admin@example.test"
};

test("production SQL host accepts RFC1918 and Tailscale IPv4 addresses only", () => {
  assert.equal(isPrivateDatabaseIpv4("10.0.0.2"), true);
  assert.equal(isPrivateDatabaseIpv4("172.16.4.5"), true);
  assert.equal(isPrivateDatabaseIpv4("172.31.255.254"), true);
  assert.equal(isPrivateDatabaseIpv4("192.168.1.20"), true);
  assert.equal(isPrivateDatabaseIpv4("100.69.63.49"), true);
  assert.equal(isPrivateDatabaseIpv4("100.72.75.80"), true);
  for (const address of ["localhost", "127.0.0.1", "::1", "2001:db8::1", "8.8.8.8", "172.15.0.1", "172.32.0.1", "100.63.255.255", "100.128.0.1"]) {
    assert.equal(isPrivateDatabaseIpv4(address), false, address);
  }
});

test("production configuration requires private DB, strong JWT and a seeded-admin identity", () => {
  assert.doesNotThrow(() => validateProductionConfig(validEnvironment));
  assert.throws(
    () => validateProductionConfig({ ...validEnvironment, SQL_HOST: "8.8.8.8" }),
    /RFC1918 or Tailscale IPv4/
  );
  assert.throws(
    () => validateProductionConfig({ ...validEnvironment, JWT_SECRET: "too-short" }),
    /32 UTF-8 bytes/
  );
  assert.throws(
    () => validateProductionConfig({ ...validEnvironment, SQL_PASSWORD: " " }),
    /Missing required/
  );
  assert.throws(
    () => validateProductionConfig({ ...validEnvironment, ADMIN_EMAIL: "" }),
    /Missing required/
  );
  assert.throws(
    () => validateProductionConfig({ ...validEnvironment, ADMIN_EMAIL: "not-an-email" }),
    /valid email address/
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import type { Request } from "express";
import { isCsrfSafeCookieRequest, signSessionToken, verifySessionToken } from "../src/lib/session.ts";

test("session token verifies the user identity and rejects tampering", () => {
  process.env.JWT_SECRET = "test-secret-with-at-least-32-characters-long";
  const token = signSessionToken({ id: 42, uid: "firebase-user-42" });
  assert.deepEqual(verifySessionToken(token), { userId: 42, uid: "firebase-user-42" });
  assert.equal(verifySessionToken(token + "tampered"), null);
});

test("production session configuration refuses a missing secret", () => {
  const previousEnvironment = process.env.NODE_ENV;
  const previousSecret = process.env.JWT_SECRET;
  process.env.NODE_ENV = "production";
  delete process.env.JWT_SECRET;
  try {
    assert.throws(() => signSessionToken({ id: 1, uid: "user-1" }), /JWT_SECRET/);
  } finally {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("cookie-authenticated writes reject cross-origin and missing-origin requests", () => {
  const request = (method: string, headers: Record<string, string>) =>
    ({ method, headers }) as unknown as Request;

  assert.equal(
    isCsrfSafeCookieRequest(request("POST", { origin: "https://attacker.example", host: "app.example" })),
    false
  );
  assert.equal(
    isCsrfSafeCookieRequest(request("POST", { host: "app.example" })),
    false
  );
  assert.equal(
    isCsrfSafeCookieRequest(request("POST", { origin: "https://app.example", host: "app.example" })),
    true
  );
  assert.equal(
    isCsrfSafeCookieRequest(request("GET", { origin: "https://attacker.example", host: "app.example" })),
    true
  );
});

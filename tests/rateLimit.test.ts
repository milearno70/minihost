import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import { createRateLimiter } from "../src/middleware/rateLimit.ts";

test("rate limiter returns 429 after the configured request budget", async () => {
  const app = express();
  app.use(createRateLimiter({
    windowMs: 60_000,
    limit: 2,
    keyPrefix: `rate-test-${crypto.randomUUID()}`
  }));
  app.get("/", (_req, res) => res.status(200).send("ok"));

  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/`;

  try {
    const first = await fetch(url);
    const second = await fetch(url);
    const third = await fetch(url);

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get("retry-after")) >= 1);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

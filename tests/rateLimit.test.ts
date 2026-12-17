import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createRateLimiter } from "../src/middleware/rateLimit.ts";

test("rate limiter allows requests up to limit and rejects the next request", async () => {
  const app = express();
  app.set("trust proxy", false);
  app.use(createRateLimiter({ windowMs: 60_000, limit: 2, keyPrefix: "test" }));
  app.get("/", (_req, res) => res.status(200).json({ ok: true }));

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
    assert.equal(third.headers.get("retry-after") !== null, true);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

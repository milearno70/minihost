import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSiteFilePath } from "../src/db/files.ts";

test("site file paths reject traversal and unsupported extensions", () => {
  assert.equal(normalizeSiteFilePath("../secret.html"), null);
  assert.equal(normalizeSiteFilePath("assets/../../secret.js"), null);
  assert.equal(normalizeSiteFilePath("folder\\secret.html"), null);
  assert.equal(normalizeSiteFilePath("payload.exe"), null);
  assert.equal(normalizeSiteFilePath(""), null);
});

test("site file paths normalize safe root paths and supported MIME types", () => {
  assert.deepEqual(normalizeSiteFilePath("/index.html"), {
    path: "index.html",
    mimeType: "text/html; charset=utf-8"
  });
  assert.deepEqual(normalizeSiteFilePath("assets/app.js"), {
    path: "assets/app.js",
    mimeType: "application/javascript; charset=utf-8"
  });
});

test("static preview paths resolve browser MIME types for frontend assets", () => {
  assert.equal(normalizeSiteFilePath("index.html")?.mimeType, "text/html; charset=utf-8");
  assert.equal(normalizeSiteFilePath("styles/site.css")?.mimeType, "text/css; charset=utf-8");
  assert.equal(normalizeSiteFilePath("scripts/app.js")?.mimeType, "application/javascript; charset=utf-8");
  assert.equal(normalizeSiteFilePath("assets/logo.png")?.mimeType, "image/png");
  assert.equal(normalizeSiteFilePath("assets/photo.jpeg")?.mimeType, "image/jpeg");
  assert.equal(normalizeSiteFilePath("assets/site.svg")?.mimeType, "image/svg+xml");
  assert.equal(normalizeSiteFilePath("assets/fonts/site.woff2")?.mimeType, "font/woff2");
});

test("file extension is derived from the final path segment", () => {
  assert.equal(normalizeSiteFilePath("release.v2/index.html")?.mimeType, "text/html; charset=utf-8");
  assert.equal(normalizeSiteFilePath("assets.v2/site.css")?.mimeType, "text/css; charset=utf-8");
});

test("preview paths reject encoded traversal after URL decoding", () => {
  assert.equal(normalizeSiteFilePath("assets/../index.html"), null);
  assert.equal(normalizeSiteFilePath("assets/%2e%2e/index.html"), null);
});

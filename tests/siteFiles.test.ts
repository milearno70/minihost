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

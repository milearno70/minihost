import test from "node:test";
import assert from "node:assert/strict";
import { parseCSharpProject, renderCSharpPreviewHtml } from "../src/lib/csharpRunner.ts";

test("C# showcase is a static local preview and never invents SQL seed rows", () => {
  const source = [
    "using System.Windows.Forms;",
    "public class Form1 : Form {",
    "  private Button button1;",
    "  private void InitializeComponent() {",
    "    button1 = new Button();",
    "    button1.Text = \"Add\";",
    "  }",
    "}"
  ].join("\n");

  const files = [{ path: "Form1.cs", content: source }];
  const parsed = parseCSharpProject(files);
  const html = renderCSharpPreviewHtml("integration-preview", parsed, files);

  assert.match(html, /Static source-analysis preview only/);
  assert.match(html, /does not execute C#/);
  assert.match(html, /Added to this local preview only/);
  assert.doesNotMatch(html, /Noutbuk|Klaviatura|Köynək/);
});

test("C# preview escapes uploaded markup and prevents script-element termination", () => {
  const maliciousContent = "</script><script>alert(1)</script>";
  const files = [{ path: "Program.cs", content: maliciousContent }];
  const parsed = parseCSharpProject(files);
  const html = renderCSharpPreviewHtml("safe-preview", parsed, files);

  assert.doesNotMatch(html, /<\/script>\s*<script>alert\(1\)<\/script>/i);
  assert.match(html, /&lt;\/script&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /\\u003c\/script\\u003e\\u003cscript\\u003e/);
});

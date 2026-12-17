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

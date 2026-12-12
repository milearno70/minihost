export interface CSharpRoute {
  method: string;
  path: string;
  statusCode: number;
  contentType: string;
  body: string;
}

export interface CSharpTypeSummary {
  kind: "class" | "interface" | "struct" | "enum";
  name: string;
  filePath: string;
  members: string[];
}

export interface SqlTableSummary {
  name: string;
  columns: string[];
  rows: string[][];
}

export interface WinFormsControlSummary {
  name: string;
  type: string;
  text: string;
}

export interface WinFormsPreviewData {
  formTitle: string;
  controls: WinFormsControlSummary[];
  buttons: string[];
  hasDataGrid: boolean;
  hasComboBox: boolean;
  hasMessageBox: boolean;
  hasTryParse: boolean;
}

export interface CSharpParseResult {
  targetFramework: string | null;
  projects: string[];
  dataAccessPatterns: string[];
  consoleOutputs: string[];
  routes: CSharpRoute[];
  types: CSharpTypeSummary[];
  sqlTables: SqlTableSummary[];
  winForms: WinFormsPreviewData | null;
}

function unescapeCSharpString(raw: string): string {
  return raw
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\"/g, "\"")
    .replace(/\\\\/g, "\\");
}

function extractStringLiteral(expr: string): string | null {
  const trimmed = expr.trim();

  const rawMatch = trimmed.match(/^"""([\s\S]*)"""$/);
  if (rawMatch) {
    return rawMatch[1].replace(/^\r?\n/, "");
  }

  const verbatimMatch = trimmed.match(/^@"([\s\S]*)"$/);
  if (verbatimMatch) {
    return verbatimMatch[1].replace(/""/g, "\"");
  }

  const stdMatch = trimmed.match(/^"((?:[^"\\]|\\.)*)"$/);
  if (stdMatch) {
    return unescapeCSharpString(stdMatch[1]);
  }

  return null;
}

function parseCSharpAnonymousObject(expr: string): Record<string, unknown> | null {
  const match = expr.trim().match(/^new\s*\{([\s\S]*)\}$/);
  if (!match) {
    return null;
  }

  const inner = match[1].trim();
  if (!inner) {
    return {};
  }

  const result: Record<string, unknown> = {};
  const pairs = inner.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  for (const pair of pairs) {
    const eqIndex = pair.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = pair.slice(0, eqIndex).trim();
    const rawVal = pair.slice(eqIndex + 1).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }

    const strVal = extractStringLiteral(rawVal);
    if (strVal !== null) {
      result[key] = strVal;
    } else if (rawVal === "true") {
      result[key] = true;
    } else if (rawVal === "false") {
      result[key] = false;
    } else if (/^-?\d+(?:\.\d+)?$/.test(rawVal)) {
      result[key] = Number(rawVal);
    } else {
      result[key] = rawVal;
    }
  }

  return result;
}

function parseRouteReturnExpression(expr: string): {
  statusCode: number;
  contentType: string;
  body: string;
} {
  const trimmed = expr.trim().replace(/;$/, "").trim();

  const contentMatch = trimmed.match(/^Results\.Content\(([\s\S]+)\)$/);
  if (contentMatch) {
    const args = contentMatch[1].split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    const bodyArg = extractStringLiteral(args[0] ?? "") ?? "";
    const typeArg = args[1] ? extractStringLiteral(args[1]) : null;
    const safeContentType =
      typeArg && /^[a-zA-Z0-9.+/-]+(?:\s*;\s*charset=[a-zA-Z0-9._-]+)?$/.test(typeArg.trim())
        ? typeArg.trim()
        : "text/html; charset=utf-8";
    return {
      statusCode: 200,
      contentType: safeContentType,
      body: bodyArg
    };
  }

  const jsonResultMatch = trimmed.match(/^Results\.(?:Ok|Json)\(([\s\S]+)\)$/);
  if (jsonResultMatch) {
    const inner = jsonResultMatch[1].trim();
    const obj = parseCSharpAnonymousObject(inner);
    if (obj !== null) {
      return {
        statusCode: 200,
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify(obj, null, 2)
      };
    }
    const str = extractStringLiteral(inner);
    return {
      statusCode: 200,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify(str ?? inner)
    };
  }

  const anonObj = parseCSharpAnonymousObject(trimmed);
  if (anonObj !== null) {
    return {
      statusCode: 200,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify(anonObj, null, 2)
    };
  }

  const strLiteral = extractStringLiteral(trimmed);
  if (strLiteral !== null) {
    const looksHtml = /<\/?[a-z][\s\S]*>/i.test(strLiteral);
    return {
      statusCode: 200,
      contentType: looksHtml ? "text/html; charset=utf-8" : "text/plain; charset=utf-8",
      body: strLiteral
    };
  }

  return {
    statusCode: 200,
    contentType: "text/plain; charset=utf-8",
    body: trimmed
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJsonForHtml(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

function splitTopLevelCommas(text: string): string[] {
  const result: string[] = [];
  let current = "";
  let depth = 0;
  let inSingleQuote = false;
  let inDoubleQuote = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const prev = i > 0 ? text[i - 1] : "";

    if (ch === "'" && !inDoubleQuote && prev !== "\\") {
      if (inSingleQuote && text[i + 1] === "'") {
        current += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }
    if (ch === "\"" && !inSingleQuote && prev !== "\\") {
      inDoubleQuote = !inDoubleQuote;
      current += ch;
      continue;
    }

    if (!inSingleQuote && !inDoubleQuote) {
      if (ch === "(") {
        depth++;
      } else if (ch === ")" && depth > 0) {
        depth--;
      } else if (ch === "," && depth === 0) {
        if (current.trim()) {
          result.push(current.trim());
        }
        current = "";
        continue;
      }
    }
    current += ch;
  }

  if (current.trim()) {
    result.push(current.trim());
  }
  return result;
}

function cleanSqlValue(raw: string): string {
  const trimmed = raw.trim().replace(/^N'(.*)'$/s, "'$1'");
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function parseSqlTables(sqlContent: string): SqlTableSummary[] {
  const tables = new Map<string, SqlTableSummary>();

  // Parse CREATE TABLE Name ( ... )
  const createRegex = /CREATE\s+TABLE\s+(?:\[?\w+\]?\.)?\[?(\w+)\]?\s*\(([\s\S]*?)\)\s*;?/gi;
  let match: RegExpExecArray | null;
  while ((match = createRegex.exec(sqlContent)) !== null) {
    const tableName = match[1];
    const body = match[2];
    const parts = splitTopLevelCommas(body);
    const columns: string[] = [];

    for (const part of parts) {
      const cleaned = part.replace(/\s+/g, " ").trim();
      if (!cleaned) {
        continue;
      }
      if (/^(CONSTRAINT|PRIMARY\s+KEY|FOREIGN\s+KEY|CHECK|UNIQUE)\b/i.test(cleaned)) {
        columns.push(cleaned);
        continue;
      }
      columns.push(cleaned);
    }

    tables.set(tableName.toLowerCase(), {
      name: tableName,
      columns,
      rows: []
    });
  }

  // Parse INSERT INTO Name (...) VALUES (...), (...)
  const insertRegex =
    /INSERT\s+(?:INTO\s+)?(?:\[?\w+\]?\.)?\[?(\w+)\]?(?:\s*\(([^)]+)\))?\s+VALUES\s*([\s\S]*?)(?=;|\bINSERT\b|\bCREATE\b|\bGO\b|$)/gi;
  let insMatch: RegExpExecArray | null;
  while ((insMatch = insertRegex.exec(sqlContent)) !== null) {
    const tableName = insMatch[1];
    const valuesBlock = insMatch[3];
    const tupleRegex = /\(([^()]+)\)/g;
    let tupleMatch: RegExpExecArray | null;

    let summary = tables.get(tableName.toLowerCase());
    if (!summary) {
      const colNames = insMatch[2]
        ? insMatch[2].split(",").map((c) => c.trim().replace(/[\[\]]/g, ""))
        : [];
      summary = { name: tableName, columns: colNames, rows: [] };
      tables.set(tableName.toLowerCase(), summary);
    }

    while ((tupleMatch = tupleRegex.exec(valuesBlock)) !== null) {
      const vals = splitTopLevelCommas(tupleMatch[1]).map(cleanSqlValue);
      if (vals.length > 0) {
        summary.rows.push(vals);
      }
    }
  }

  return Array.from(tables.values());
}

function parseCSharpTypes(filePath: string, content: string): CSharpTypeSummary[] {
  if (filePath.toLowerCase().endsWith(".designer.cs")) {
    return [];
  }

  const results: CSharpTypeSummary[] = [];
  const typeRegex =
    /(?:public|internal|private|protected)?\s*(?:static|sealed|abstract|partial)?\s*(class|interface|struct|enum)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*:\s*([^{]+))?\s*\{/g;
  let match: RegExpExecArray | null;

  while ((match = typeRegex.exec(content)) !== null) {
    const kind = match[1] as CSharpTypeSummary["kind"];
    const name = match[2];
    const openBraceIndex = match.index + match[0].length - 1;

    let depth = 0;
    let endIdx = openBraceIndex;
    for (let i = openBraceIndex; i < content.length; i++) {
      if (content[i] === "{") {
        depth++;
      } else if (content[i] === "}") {
        depth--;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }

    const body = content.slice(openBraceIndex + 1, endIdx);
    const members: string[] = [];

    // Properties: public Type Name { get; set; }
    const propRegex = /(?:public|internal)?\s*([A-Za-z0-9_<>\[\]?.,\s]+?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{\s*get;/g;
    let propMatch: RegExpExecArray | null;
    while ((propMatch = propRegex.exec(body)) !== null) {
      const propType = propMatch[1].replace(/\s+/g, " ").trim();
      const propName = propMatch[2];
      if (!/^(return|if|else|using|var|new)$/.test(propType)) {
        members.push(`${propType} ${propName}`);
      }
    }

    // Methods
    const methodRegex =
      /(?:public|private|protected|internal)?\s*(?:async\s+|static\s+|override\s+|virtual\s+)?([A-Za-z0-9_<>\[\]?]+)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*(?:=>|\{|;)/g;
    let mMatch: RegExpExecArray | null;
    while ((mMatch = methodRegex.exec(body)) !== null) {
      const retType = mMatch[1].trim();
      const methodName = mMatch[2].trim();
      const params = mMatch[3].replace(/\s+/g, " ").trim();
      if (
        /^(if|for|foreach|while|switch|catch|using|lock|new|return)$/.test(methodName)
        || /^(if|for|while|using|return)$/.test(retType)
      ) {
        continue;
      }
      members.push(`${retType} ${methodName}(${params})`);
    }

    results.push({
      kind,
      name,
      filePath,
      members: members.slice(0, 14)
    });
  }

  return results;
}

function parseWinForms(files: Array<{ path: string; content: string }>): WinFormsPreviewData | null {
  const csFiles = files.filter((f) => f.path.toLowerCase().endsWith(".cs"));
  const combined = csFiles.map((f) => f.content).join("\n");
  const isWinForms =
    files.some((f) => f.path.toLowerCase().endsWith(".designer.cs") || f.path.toLowerCase().endsWith(".resx"))
    || /System\.Windows\.Forms|InitializeComponent\(/i.test(combined);

  if (!isWinForms) {
    return null;
  }

  const controlsMap = new Map<string, WinFormsControlSummary>();
  const controlDeclRegex =
    /(?:this\.)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*new\s+(?:System\.Windows\.Forms\.)?([A-Za-z_][A-Za-z0-9_]*)\s*\(\)/g;
  let declMatch: RegExpExecArray | null;
  while ((declMatch = controlDeclRegex.exec(combined)) !== null) {
    const name = declMatch[1];
    const type = declMatch[2];
    controlsMap.set(name, { name, type, text: "" });
  }

  const textAssignRegex = /(?:this\.)?([A-Za-z_][A-Za-z0-9_]*)\.Text\s*=\s*"((?:[^"\\]|\\.)*)"/g;
  let textMatch: RegExpExecArray | null;
  while ((textMatch = textAssignRegex.exec(combined)) !== null) {
    const target = textMatch[1];
    const value = unescapeCSharpString(textMatch[2]);
    const existing = controlsMap.get(target);
    if (existing) {
      existing.text = value;
    }
  }

  let formTitle = "Windows Forms Application";
  const formTitleMatch = combined.match(/this\.Text\s*=\s*"((?:[^"\\]|\\.)*)"/);
  if (formTitleMatch) {
    formTitle = unescapeCSharpString(formTitleMatch[1]);
  }

  const controls = Array.from(controlsMap.values());
  const buttons = controls
    .filter((c) => c.type === "Button" && c.text)
    .map((c) => c.text);

  return {
    formTitle,
    controls,
    buttons,
    hasDataGrid:
      controls.some((c) => c.type === "DataGridView") || /\bDataGridView\b/i.test(combined),
    hasComboBox:
      controls.some((c) => c.type === "ComboBox") || /\bComboBox\b/i.test(combined),
    hasMessageBox: /\bMessageBox\.Show\b/i.test(combined),
    hasTryParse: /\b(?:decimal|int|double)\.TryParse\b/i.test(combined)
  };
}

export function parseCSharpProject(
  files: Array<{ path: string; content: string }>
): CSharpParseResult {
  let targetFramework: string | null = null;
  const projects: string[] = [];
  const dataAccessSet = new Set<string>();
  const consoleOutputs: string[] = [];
  const routes: CSharpRoute[] = [];
  const types: CSharpTypeSummary[] = [];
  const sqlTables: SqlTableSummary[] = [];

  for (const file of files) {
    const lower = file.path.toLowerCase();

    if (lower.endsWith(".sln")) {
      const projRegex = /Project\([^)]+\)\s*=\s*"([^"]+)"/g;
      let pMatch: RegExpExecArray | null;
      while ((pMatch = projRegex.exec(file.content)) !== null) {
        if (!projects.includes(pMatch[1])) {
          projects.push(pMatch[1]);
        }
      }
    }

    if (lower.endsWith(".csproj")) {
      const fwMatch = file.content.match(
        /<(?:TargetFramework|TargetFrameworkVersion)>([^<]+)<\/(?:TargetFramework|TargetFrameworkVersion)>/i
      );
      if (fwMatch) {
        targetFramework = fwMatch[1].trim();
      }
      const asmMatch = file.content.match(/<AssemblyName>([^<]+)<\/AssemblyName>/i);
      const projName = asmMatch ? asmMatch[1].trim() : file.path.replace(/\.csproj$/i, "");
      if (!projects.includes(projName)) {
        projects.push(projName);
      }
    }

    if (lower.endsWith(".sql")) {
      sqlTables.push(...parseSqlTables(file.content));
    }

    if (!lower.endsWith(".cs")) {
      continue;
    }

    if (/SqlConnection|SqlCommand|SqlDataReader/i.test(file.content)) {
      dataAccessSet.add("ADO.NET (SqlConnection / SqlCommand / SqlDataReader)");
    }
    if (/DbContext|DbSet</i.test(file.content)) {
      dataAccessSet.add("Entity Framework (DbContext / LINQ)");
    }
    if (/@[a-zA-Z_][a-zA-Z0-9_]*/.test(file.content) && /Parameters\.Add/i.test(file.content)) {
      dataAccessSet.add("Parameterized SQL Queries");
    }

    types.push(...parseCSharpTypes(file.path, file.content));

    const writeLineRegex = /Console\.WriteLine\(\s*(@?"(?:[^"\\]|\\.|"")*"|"""[\s\S]*?""")\s*\)/g;
    let wlMatch: RegExpExecArray | null;
    while ((wlMatch = writeLineRegex.exec(file.content)) !== null) {
      const parsed = extractStringLiteral(wlMatch[1]);
      if (parsed !== null) {
        consoleOutputs.push(parsed);
      }
    }

    const mapGetRegex =
      /app\.MapGet\(\s*"([^"]+)"\s*,\s*(?:async\s*)?\([^)]*\)\s*=>\s*([\s\S]*?)\)\s*;/g;
    let mgMatch: RegExpExecArray | null;
    while ((mgMatch = mapGetRegex.exec(file.content)) !== null) {
      const routePath = mgMatch[1].startsWith("/") ? mgMatch[1] : `/${mgMatch[1]}`;
      let bodyExpr = mgMatch[2].trim();

      if (bodyExpr.startsWith("{") && bodyExpr.endsWith("}")) {
        const retMatch = bodyExpr.match(/return\s+([\s\S]+?);/);
        if (retMatch) {
          bodyExpr = retMatch[1];
        }
      }

      const evaluated = parseRouteReturnExpression(bodyExpr);
      routes.push({
        method: "GET",
        path: routePath,
        ...evaluated
      });
    }
  }

  const winForms = parseWinForms(files);

  return {
    targetFramework,
    projects,
    dataAccessPatterns: Array.from(dataAccessSet),
    consoleOutputs,
    routes,
    types,
    sqlTables,
    winForms
  };
}

function buildInteractiveWinFormsHtml(parsed: CSharpParseResult): string {
  const wf = parsed.winForms;
  if (!wf) {
    return "";
  }

  // Try to derive initial rows & categories from parsed SQL tables
  const catTable = parsed.sqlTables.find((t) => /categor/i.test(t.name));
  const prodTable = parsed.sqlTables.find((t) => /product/i.test(t.name));

  const categories: string[] =
    catTable && catTable.rows.length > 0
      ? catTable.rows.map((r) => (r.length > 1 ? r[1] : r[0])).filter(Boolean)
      : ["Elektronika", "Geyim", "Kitab"];

  const initialRows =
    prodTable && prodTable.rows.length > 0
      ? prodTable.rows.map((row, idx) => {
          // Handle (Name, Price, Stock, CategoryId) or (Id, Name, Price, Stock, CategoryId)
          const hasExplicitId = row.length >= 5 && /^\d+$/.test(row[0]);
          const name = hasExplicitId ? row[1] : row[0] ?? `Məhsul ${idx + 1}`;
          const price = Number(hasExplicitId ? row[2] : row[1]) || 10;
          const stock = Number(hasExplicitId ? row[3] : row[2]) || 0;
          const catRaw = hasExplicitId ? row[4] : row[3];
          const catIdx = Number(catRaw);
          const category =
            Number.isInteger(catIdx) && catIdx >= 1 && catIdx <= categories.length
              ? categories[catIdx - 1]
              : catRaw || categories[0] || "Ümumi";
          return { id: idx + 1, name, price, stock, category };
        })
      : [
          { id: 1, name: "Noutbuk", price: 1450, stock: 8, category: categories[0] || "Elektronika" },
          { id: 2, name: "Klaviatura", price: 85, stock: 15, category: categories[0] || "Elektronika" },
          { id: 3, name: "Köynək", price: 45, stock: 20, category: categories[1] || "Geyim" }
        ];

  const textInputs = wf.controls.filter((c) => c.type === "TextBox");
  const addLabel = wf.buttons.find((b) => /əlavə|add/i.test(b)) || wf.buttons[0] || "Əlavə et";
  const updateLabel = wf.buttons.find((b) => /yenilə|update|edit/i.test(b)) || wf.buttons[1] || "Yenilə";
  const deleteLabel = wf.buttons.find((b) => /sil|delete|remove/i.test(b)) || wf.buttons[2] || "Sil";

  const payloadJson = safeJsonForHtml({ categories, initialRows });

  return `<section class="card">
    <div class="section-head">
      <div>
        <h2>Interactive Windows Forms Preview</h2>
        <p class="muted">Generated from your Form controls${prodTable ? " and SQL seed data" : ""} so teachers can test CRUD &amp; validation directly in the browser.</p>
      </div>
      <span class="badge">${escapeHtml(wf.formTitle)}</span>
    </div>

    <div class="winform-window">
      <div class="winform-titlebar">
        <span>${escapeHtml(wf.formTitle)}</span>
        <span class="winform-dots" aria-hidden="true"><span></span><span></span><span></span></span>
      </div>
      <div class="winform-body">
        <div class="winform-inputs">
          <label>
            <span>${escapeHtml(textInputs[0]?.name || "Ad / Name")}</span>
            <input id="wf-name" type="text" placeholder="Məhsul adı...">
          </label>
          <label>
            <span>${escapeHtml(textInputs[1]?.name || "Qiymət / Price")}</span>
            <input id="wf-price" type="text" placeholder="0.00">
          </label>
          <label>
            <span>${escapeHtml(textInputs[2]?.name || "Stok / Stock")}</span>
            <input id="wf-stock" type="number" min="0" value="10">
          </label>
          <label>
            <span>Kateqoriya</span>
            <select id="wf-category"></select>
          </label>
        </div>

        <div class="winform-actions">
          <button type="button" class="wf-btn is-primary" id="wf-add">${escapeHtml(addLabel)}</button>
          <button type="button" class="wf-btn" id="wf-update">${escapeHtml(updateLabel)}</button>
          <button type="button" class="wf-btn is-danger" id="wf-delete">${escapeHtml(deleteLabel)}</button>
          <span class="wf-msg" id="wf-msg" hidden></span>
        </div>

        <div class="table-scroll">
          <table class="wf-grid" id="wf-grid">
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Price</th>
                <th>Stock</th>
                <th>Category</th>
              </tr>
            </thead>
            <tbody id="wf-tbody"></tbody>
          </table>
        </div>
      </div>
    </div>
    <script type="application/json" id="wf-seed-data">${payloadJson}</script>
  </section>`;
}

export function renderCSharpPreviewHtml(
  subdomain: string,
  parsed: CSharpParseResult,
  files: Array<{ path: string; content?: string }>,
  runtimeLabel = "C# / .NET"
): string {
  const fwBadge = parsed.targetFramework
    ? `<span class="badge">${escapeHtml(parsed.targetFramework)}</span>`
    : `<span class="badge">${escapeHtml(runtimeLabel)}</span>`;

  const hasWinForms = Boolean(parsed.winForms);
  const winFormsHtml = hasWinForms ? buildInteractiveWinFormsHtml(parsed) : "";

  const routeSection = parsed.routes.length > 0
    ? `<section class="card">
        <h2>Detected Endpoints</h2>
        <ul class="clean-list">${parsed.routes
          .map((r) => {
            const href = `/sites/${encodeURIComponent(subdomain)}${r.path}`;
            return `<li><a href="${escapeHtml(href)}">${escapeHtml(r.method)} ${escapeHtml(r.path)}</a></li>`;
          })
          .join("")}</ul>
      </section>`
    : "";

  const consoleSection = parsed.consoleOutputs.length > 0
    ? `<section class="card">
        <h2>Console Output</h2>
        <pre>${escapeHtml(parsed.consoleOutputs.join("\n"))}</pre>
      </section>`
    : "";

  const architectureItems: string[] = [];
  if (parsed.projects.length > 0) {
    architectureItems.push(
      `<div><strong>Projects</strong><p>${parsed.projects.map(escapeHtml).join(", ")}</p></div>`
    );
  }
  if (parsed.dataAccessPatterns.length > 0) {
    architectureItems.push(
      `<div><strong>Data Access</strong><p>${parsed.dataAccessPatterns.map(escapeHtml).join(" • ")}</p></div>`
    );
  }
  if (parsed.winForms) {
    const checks = [
      parsed.winForms.hasDataGrid ? "DataGridView" : null,
      parsed.winForms.hasComboBox ? "ComboBox" : null,
      parsed.winForms.hasTryParse ? "TryParse validation" : null,
      parsed.winForms.hasMessageBox ? "MessageBox alerts" : null
    ].filter(Boolean);
    if (checks.length > 0) {
      architectureItems.push(`<div><strong>Form Features</strong><p>${escapeHtml(checks.join(" • "))}</p></div>`);
    }
  }

  const architectureSection = architectureItems.length > 0
    ? `<section class="card">
        <h2>Project Architecture</h2>
        <div class="arch-grid">${architectureItems.join("")}</div>
      </section>`
    : "";

  const typesSection = parsed.types.length > 0
    ? `<section class="card">
        <h2>Classes &amp; Interfaces (${parsed.types.length})</h2>
        <div class="types-grid">
          ${parsed.types
            .map((t) => {
              const membersHtml = t.members.length > 0
                ? `<ul class="member-list">${t.members.map((m) => `<li><code>${escapeHtml(m)}</code></li>`).join("")}</ul>`
                : `<p class="muted">No public members extracted.</p>`;
              return `<article class="type-card">
                <div class="type-head">
                  <span class="kind-pill">${escapeHtml(t.kind)}</span>
                  <strong>${escapeHtml(t.name)}</strong>
                </div>
                <p class="file-ref">${escapeHtml(t.filePath)}</p>
                ${membersHtml}
              </article>`;
            })
            .join("")}
        </div>
      </section>`
    : "";

  const sqlSection = parsed.sqlTables.length > 0
    ? `<section class="card">
        <h2>SQL Database Schema &amp; Seed Data (${parsed.sqlTables.length} tables)</h2>
        <div class="sql-grid">
          ${parsed.sqlTables
            .map((table) => {
              const colsHtml = table.columns
                .map((c) => `<li><code>${escapeHtml(c)}</code></li>`)
                .join("");
              const rowsHtml = table.rows.length > 0
                ? `<div class="table-scroll"><table class="wf-grid"><tbody>${table.rows
                    .map(
                      (r) =>
                        `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`
                    )
                    .join("")}</tbody></table></div>`
                : `<p class="muted">No INSERT rows found.</p>`;
              return `<article class="sql-card">
                <h3>${escapeHtml(table.name)}</h3>
                <ul class="member-list">${colsHtml}</ul>
                ${rowsHtml}
              </article>`;
            })
            .join("")}
        </div>
      </section>`
    : "";

  const serializedFiles = safeJsonForHtml(
    files.map((f) => ({
      path: f.path,
      content: f.content ?? ""
    }))
  );

  const fileListButtons = files
    .map(
      (f, idx) =>
        `<button type="button" class="code-file-btn${idx === 0 ? " is-active" : ""}" data-file-idx="${idx}">${escapeHtml(f.path)}</button>`
    )
    .join("");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(subdomain)} — ${escapeHtml(runtimeLabel)} Showcase</title>
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; font-family: Inter, system-ui, -apple-system, sans-serif; background: #0b1120; color: #f8fafc; padding: 28px 18px 48px; }
      .wrap { max-width: 1040px; margin: 0 auto; display: grid; gap: 16px; }
      .card { background: #162033; border: 1px solid rgba(255,255,255,0.1); border-radius: 14px; padding: 20px 22px; }
      .hero-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .badge { display: inline-block; padding: 4px 11px; border-radius: 999px; font-size: 12px; font-weight: 700; color: #c7d2fe; background: rgba(99,102,241,0.22); }
      h1 { margin: 10px 0 4px; font-size: 26px; letter-spacing: -0.02em; }
      h2 { margin: 0 0 12px; font-size: 16px; color: #f1f5f9; }
      h3 { margin: 0 0 8px; font-size: 15px; color: #93c5fd; }
      .muted { color: #94a3b8; font-size: 13.5px; margin: 0; }
      .tabs { display: flex; gap: 8px; flex-wrap: wrap; }
      .tab-btn { border: 1px solid rgba(255,255,255,0.15); background: #1e293b; color: #cbd5e1; padding: 8px 14px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; }
      .tab-btn.is-active { background: #4f46e5; border-color: #6366f1; color: #fff; }
      .tab-panel[hidden] { display: none; }
      .stack { display: grid; gap: 16px; }
      .section-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
      .arch-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
      .arch-grid > div { background: #0f172a; border: 1px solid rgba(255,255,255,0.07); border-radius: 10px; padding: 12px 14px; }
      .arch-grid strong { display: block; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: #94a3b8; margin-bottom: 4px; }
      .arch-grid p { margin: 0; font-size: 13.5px; color: #e2e8f0; }
      .types-grid, .sql-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
      .type-card, .sql-card { background: #0f172a; border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 14px; }
      .type-head { display: flex; align-items: center; gap: 8px; }
      .kind-pill { padding: 2px 7px; border-radius: 6px; font-size: 11px; font-weight: 700; background: rgba(56,189,248,0.18); color: #7dd3fc; }
      .file-ref { margin: 4px 0 8px; font-size: 12px; color: #94a3b8; }
      .member-list, .clean-list { margin: 0; padding-left: 18px; display: grid; gap: 5px; font-size: 12.5px; color: #cbd5e1; }
      a { color: #93c5fd; text-decoration: none; font-weight: 600; }
      a:hover { text-decoration: underline; }
      pre { margin: 0; padding: 14px; border-radius: 10px; background: #090e1a; color: #e2e8f0; overflow-x: auto; font-size: 12.5px; line-height: 1.55; border: 1px solid rgba(255,255,255,0.08); }
      code { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12.5px; }
      /* WinForms Mockup */
      .winform-window { border: 1px solid rgba(148,163,184,0.3); border-radius: 10px; overflow: hidden; background: #f8fafc; color: #0f172a; }
      .winform-titlebar { display: flex; justify-content: space-between; align-items: center; padding: 9px 14px; background: #1e293b; color: #f8fafc; font-size: 13px; font-weight: 600; }
      .winform-dots { display: flex; gap: 6px; }
      .winform-dots span { width: 10px; height: 10px; border-radius: 50%; background: rgba(255,255,255,0.28); }
      .winform-body { padding: 16px; display: grid; gap: 14px; }
      .winform-inputs { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
      .winform-inputs label { display: grid; gap: 4px; font-size: 12px; font-weight: 600; color: #334155; }
      .winform-inputs input, .winform-inputs select { padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 13px; background: #fff; color: #0f172a; }
      .winform-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .wf-btn { padding: 7px 14px; border: 1px solid #cbd5e1; border-radius: 6px; background: #fff; color: #0f172a; font-size: 13px; font-weight: 600; cursor: pointer; }
      .wf-btn.is-primary { background: #2563eb; border-color: #2563eb; color: #fff; }
      .wf-btn.is-danger { color: #b91c1c; border-color: #fecaca; background: #fef2f2; }
      .wf-msg { font-size: 12.5px; font-weight: 600; padding: 5px 10px; border-radius: 6px; }
      .wf-msg.is-warn { background: #fef3c7; color: #92400e; }
      .wf-msg.is-ok { background: #dcfce7; color: #166534; }
      .table-scroll { overflow-x: auto; }
      .wf-grid { width: 100%; border-collapse: collapse; font-size: 13px; background: #fff; color: #0f172a; border: 1px solid #cbd5e1; }
      .wf-grid th, .wf-grid td { padding: 8px 10px; border: 1px solid #e2e8f0; text-align: left; }
      .wf-grid th { background: #f1f5f9; font-weight: 700; }
      .wf-grid tbody tr { cursor: pointer; }
      .wf-grid tbody tr.is-selected { background: #dbeafe; }
      /* Code Explorer */
      .code-layout { display: grid; grid-template-columns: minmax(200px, 260px) minmax(0, 1fr); gap: 14px; }
      @media (max-width: 760px) { .code-layout { grid-template-columns: 1fr; } }
      .code-sidebar { display: grid; gap: 4px; align-content: start; }
      .code-file-btn { text-align: left; padding: 8px 10px; border-radius: 8px; border: 0; background: transparent; color: #cbd5e1; font-size: 12.5px; font-family: ui-monospace, monospace; cursor: pointer; word-break: break-all; }
      .code-file-btn:hover { background: rgba(255,255,255,0.06); }
      .code-file-btn.is-active { background: rgba(99,102,241,0.24); color: #c7d2fe; font-weight: 700; }
      .code-viewer-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px; }
    </style>
  </head>
  <body>
    <main class="wrap">
      <section class="card">
        <div class="hero-top">
          <div>
            ${fwBadge}
            <h1>${escapeHtml(subdomain)}</h1>
            <p class="muted">${escapeHtml(runtimeLabel)} project hosted on MiniHost (${files.length} files)</p>
          </div>
          <div class="tabs" role="tablist">
            <button type="button" class="tab-btn is-active" data-tab="overview">Overview &amp; Preview</button>
            <button type="button" class="tab-btn" data-tab="code">Source Code (${files.length})</button>
          </div>
        </div>
      </section>

      <div id="tab-overview" class="tab-panel stack">
        ${winFormsHtml}
        ${routeSection}
        ${consoleSection}
        ${architectureSection}
        ${sqlSection}
        ${typesSection}
      </div>

      <div id="tab-code" class="tab-panel" hidden>
        <section class="card">
          <div class="code-layout">
            <aside class="code-sidebar" id="code-sidebar">${fileListButtons}</aside>
            <div>
              <div class="code-viewer-head">
                <strong id="code-filename">${escapeHtml(files[0]?.path || "")}</strong>
                <button type="button" class="tab-btn" id="code-copy-btn">Copy file</button>
              </div>
              <pre><code id="code-content">${escapeHtml(files[0]?.content ?? "")}</code></pre>
            </div>
          </div>
        </section>
      </div>
    </main>

    <script type="application/json" id="project-files-data">${serializedFiles}</script>
    <script>
      (function () {
        var tabBtns = document.querySelectorAll(".tab-btn[data-tab]");
        var overviewPanel = document.getElementById("tab-overview");
        var codePanel = document.getElementById("tab-code");
        tabBtns.forEach(function (btn) {
          btn.addEventListener("click", function () {
            var target = btn.getAttribute("data-tab");
            tabBtns.forEach(function (b) { b.classList.toggle("is-active", b === btn); });
            overviewPanel.hidden = target !== "overview";
            codePanel.hidden = target !== "code";
          });
        });

        var filesDataEl = document.getElementById("project-files-data");
        var filesData = filesDataEl ? JSON.parse(filesDataEl.textContent || "[]") : [];
        var fileBtns = document.querySelectorAll(".code-file-btn");
        var nameEl = document.getElementById("code-filename");
        var contentEl = document.getElementById("code-content");
        var copyBtn = document.getElementById("code-copy-btn");

        fileBtns.forEach(function (btn) {
          btn.addEventListener("click", function () {
            var idx = Number(btn.getAttribute("data-file-idx"));
            var item = filesData[idx];
            if (!item) return;
            fileBtns.forEach(function (b) { b.classList.toggle("is-active", b === btn); });
            nameEl.textContent = item.path;
            contentEl.textContent = item.content;
          });
        });

        if (copyBtn) {
          copyBtn.addEventListener("click", function () {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(contentEl.textContent || "").then(function () {
                copyBtn.textContent = "Copied!";
                setTimeout(function () { copyBtn.textContent = "Copy file"; }, 1500);
              }).catch(function () {});
            }
          });
        }

        var wfSeedEl = document.getElementById("wf-seed-data");
        if (wfSeedEl) {
          var seed = JSON.parse(wfSeedEl.textContent || "{}");
          var rows = Array.isArray(seed.initialRows) ? seed.initialRows : [];
          var categories = Array.isArray(seed.categories) ? seed.categories : [];
          var nextId = rows.reduce(function (m, r) { return Math.max(m, r.id || 0); }, 0) + 1;
          var selectedId = null;

          var nameInput = document.getElementById("wf-name");
          var priceInput = document.getElementById("wf-price");
          var stockInput = document.getElementById("wf-stock");
          var catSelect = document.getElementById("wf-category");
          var tbody = document.getElementById("wf-tbody");
          var msgEl = document.getElementById("wf-msg");

          categories.forEach(function (cat) {
            var opt = document.createElement("option");
            opt.value = cat;
            opt.textContent = cat;
            catSelect.appendChild(opt);
          });

          function showMsg(text, isWarn) {
            msgEl.textContent = text;
            msgEl.className = "wf-msg " + (isWarn ? "is-warn" : "is-ok");
            msgEl.hidden = false;
          }

          function renderGrid() {
            tbody.innerHTML = "";
            rows.forEach(function (row) {
              var tr = document.createElement("tr");
              if (row.id === selectedId) tr.className = "is-selected";
              [row.id, row.name, Number(row.price).toFixed(2), row.stock, row.category].forEach(function (val) {
                var td = document.createElement("td");
                td.textContent = String(val);
                tr.appendChild(td);
              });
              tr.addEventListener("click", function () {
                selectedId = row.id;
                nameInput.value = row.name;
                priceInput.value = String(row.price);
                stockInput.value = String(row.stock);
                catSelect.value = row.category;
                renderGrid();
              });
              tbody.appendChild(tr);
            });
          }

          function validateInputs() {
            var name = (nameInput.value || "").trim();
            var price = Number((priceInput.value || "").replace(",", "."));
            var stock = Number(stockInput.value || 0);
            if (!name) {
              showMsg("Warning: Name cannot be empty.", true);
              return null;
            }
            if (!Number.isFinite(price) || price <= 0) {
              showMsg("Warning: Price must be a valid number greater than 0.", true);
              return null;
            }
            return {
              name: name,
              price: price,
              stock: Number.isFinite(stock) ? Math.max(0, Math.floor(stock)) : 0,
              category: catSelect.value || categories[0] || "General"
            };
          }

          document.getElementById("wf-add").addEventListener("click", function () {
            var vals = validateInputs();
            if (!vals) return;
            rows.push({ id: nextId++, name: vals.name, price: vals.price, stock: vals.stock, category: vals.category });
            renderGrid();
            showMsg("Added successfully.", false);
          });

          document.getElementById("wf-update").addEventListener("click", function () {
            if (selectedId === null) {
              showMsg("Warning: Select a row first.", true);
              return;
            }
            var vals = validateInputs();
            if (!vals) return;
            rows = rows.map(function (r) {
              return r.id === selectedId ? Object.assign({}, r, vals) : r;
            });
            renderGrid();
            showMsg("Updated successfully.", false);
          });

          document.getElementById("wf-delete").addEventListener("click", function () {
            if (selectedId === null) {
              showMsg("Warning: Select a row first.", true);
              return;
            }
            rows = rows.filter(function (r) { return r.id !== selectedId; });
            selectedId = null;
            renderGrid();
            showMsg("Deleted successfully.", false);
          });

          renderGrid();
        }
      })();
    </script>
  </body>
</html>`;
}

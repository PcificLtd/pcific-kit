import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const cliRoot = path.resolve(__dirname, "..");

const kitRoot = path.resolve(cliRoot, "..");

const sdkRoot = path.resolve(cliRoot, "../sdk");

const sdkSrcDir = path.join(sdkRoot, "src");

const sdkDistDir = path.join(sdkRoot, "dist");

const openapiPath = path.join(kitRoot, "openapi", "openapi.json");

const skillPath = path.join(kitRoot, "skills", "pcific", "SKILL.md");

const targetRoot = path.join(cliRoot, "dist", "templates");

const targetTsDir = path.join(targetRoot, "sdk");

const targetJsDir = path.join(targetRoot, "sdk-js");

if (!existsSync(sdkSrcDir)) {
  console.error(`[pcific] Missing SDK source directory at ${sdkSrcDir}`);
  process.exit(1);
}

rmSync(targetRoot, { recursive: true, force: true });

mkdirSync(targetTsDir, { recursive: true });

for (const entry of readdirSync(sdkSrcDir)) {
  if (!entry.endsWith(".ts") || entry.endsWith(".test.ts")) {
    continue;
  }

  cpSync(path.join(sdkSrcDir, entry), path.join(targetTsDir, entry));
}

if (existsSync(sdkDistDir)) {
  mkdirSync(targetJsDir, { recursive: true });

  for (const entry of readdirSync(sdkDistDir)) {
    if (!entry.endsWith(".js") && !entry.endsWith(".d.ts")) {
      continue;
    }

    cpSync(path.join(sdkDistDir, entry), path.join(targetJsDir, entry));
  }
}

function isJsonRecord(node) {
  return node !== null && Object.prototype.toString.call(node) === "[object Object]";
}

function isStringText(value) {
  return Object.prototype.toString.call(value) === "[object String]";
}

function collectRefs(node, refs) {
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, refs);

    return;
  }

  if (!isJsonRecord(node)) return;

  if (isStringText(node.$ref) && node.$ref.startsWith("#/components/schemas/")) {
    refs.add(node.$ref.slice("#/components/schemas/".length));
  }

  for (const val of Object.values(node)) collectRefs(val, refs);
}

function stripExamples(node, inProperties = false) {
  if (Array.isArray(node)) {
    return node.map((item) => stripExamples(item, false));
  }

  if (!isJsonRecord(node)) return node;

  const out = {};

  for (const [key, value] of Object.entries(node)) {
    if (!inProperties && (key === "example" || key === "examples")) {
      continue;
    }

    out[key] = stripExamples(value, key === "properties");
  }

  return out;
}

function compactOpenApiSpec(spec) {
  const paths = {};
  const methods = new Set(["get", "post", "put", "patch", "delete"]);

  for (const [routePath, pathItem] of Object.entries(spec.paths ?? {})) {
    if (!isJsonRecord(pathItem)) continue;
    const slimItem = {};

    if (Array.isArray(pathItem.parameters)) {
      slimItem.parameters = stripExamples(pathItem.parameters);
    }

    for (const [verb, op] of Object.entries(pathItem)) {
      if (!methods.has(verb.toLowerCase()) || !isJsonRecord(op)) continue;
      const slimOp = {};

      for (const key of ["operationId", "summary", "description", "tags", "parameters", "requestBody", "security", "x-scopes", "x-idempotent"]) {
        if (op[key] !== undefined) {
          slimOp[key] =
            key === "requestBody" || key === "parameters" ? stripExamples(op[key]) : op[key];
        }
      }

      slimItem[verb] = slimOp;
    }

    paths[routePath] = slimItem;
  }

  const allSchemas = spec.components?.schemas ?? {};
  const needed = new Set();
  collectRefs(paths, needed);

  let prevSize = 0;

  while (needed.size > prevSize) {
    prevSize = needed.size;

    for (const name of needed) {
      if (allSchemas[name]) collectRefs(allSchemas[name], needed);
    }
  }

  const schemas = {};

  for (const name of needed) {
    if (allSchemas[name]) schemas[name] = stripExamples(allSchemas[name]);
  }

  return {
    openapi: spec.openapi,
    info: spec.info,
    servers: spec.servers,
    paths,
    components: { schemas },
  };
}

if (existsSync(openapiPath)) {
  const parsed = JSON.parse(readFileSync(openapiPath, "utf8"));
  writeFileSync(path.join(targetRoot, "openapi.json"), JSON.stringify(compactOpenApiSpec(parsed)), "utf8");
}

if (existsSync(skillPath)) {
  cpSync(skillPath, path.join(cliRoot, "dist", "SKILL.md"));
}

const uiSourceDir = path.join(kitRoot, "ui");

const targetUiDir = path.join(targetRoot, "ui");

const UI_EXCLUDED_DIRS = new Set(["node_modules", "dist", "tests"]);

const UI_EXCLUDED_FILES = new Set([
  "README.md",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "vitest.config.ts",
  "svelte.config.js",
]);

function copyUiTree(srcDir, destDir) {
  mkdirSync(destDir, { recursive: true });

  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    if (UI_EXCLUDED_DIRS.has(entry.name)) continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      copyUiTree(srcPath, destPath);
      continue;
    }

    if (
      UI_EXCLUDED_FILES.has(entry.name) ||
      /\.(test|spec)\.(ts|tsx|js|jsx)$/.test(entry.name)
    ) {
      continue;
    }

    cpSync(srcPath, destPath);
  }
}

if (existsSync(uiSourceDir)) {
  for (const sub of ["shared", "svelte", "react"]) {
    const subSrc = path.join(uiSourceDir, sub);

    if (existsSync(subSrc)) {
      copyUiTree(subSrc, path.join(targetUiDir, sub));
    }
  }
}

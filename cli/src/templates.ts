import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DetectedProject, PackageManager, ProjectFramework, ProjectLanguage } from "./detect.js";
import { CliError, DEFAULT_BASE_URL } from "./env.js";

export type ScaffoldMode = "copy" | "package";

export interface ScaffoldOptions {
  cwd: string;
  mode: ScaffoldMode;
  project: DetectedProject;
  baseUrl?: string;
  libDir?: string;
  withKit?: boolean;
  withRoute?: boolean;
  date?: string;
  overwriteRoute?: boolean;
  force?: boolean;
}

export interface ScaffoldResult {
  mode: ScaffoldMode;
  date: string;
  targetDir: string;
  clientFile: string;
  kitFile?: string;
  routeFile?: string;
  guideFile: string;
  filesWritten: string[];
  filesSkipped: string[];
}

export interface PcificGenerationMeta {
  mode: ScaffoldMode;
  date?: string;
  targetDir?: string;
  clientFile?: string;
  kitFile?: string;
  routeFile?: string;
}

const STAMP_PATTERN = /@pcific-generated\s+(\d{4}-\d{2}-\d{2})\s+mode=(copy|package)/;

/**
 * Returns true when file content carries a `@pcific-generated` stamp header,
 * indicating the CLI originally generated the file and may safely refresh it.
 */
export function hasGeneratedStamp(content: string): boolean {
  return content.includes("@pcific-generated");
}

function writeManagedFile(options: {
  cwd: string;
  outPath: string;
  content: string;
  force: boolean;
  written: string[];
  skipped: string[];
}): boolean {
  const relPath = path.relative(options.cwd, options.outPath).replace(/\\/g, "/");

  if (existsSync(options.outPath) && !options.force) {
    const existing = readFileSync(options.outPath, "utf8");

    if (!hasGeneratedStamp(existing)) {
      options.skipped.push(relPath);

      return false;
    }
  }

  mkdirSync(path.dirname(options.outPath), { recursive: true });
  writeFileSync(options.outPath, options.content, "utf8");
  options.written.push(relPath);

  return true;
}

/**
 * Resolves `target` relative to `cwd` and rejects absolute paths or any path
 * that escapes the workspace directory.
 */
export function resolveInsideWorkspace(cwd: string, target: string): string {
  const trimmed = target.trim();

  if (
    !trimmed ||
    trimmed.includes("\0") ||
    path.isAbsolute(trimmed) ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("\\") ||
    /^[A-Za-z]:[\\/]/.test(trimmed)
  ) {
    throw new CliError(`Invalid target directory "${target}". Path must stay inside the project workspace.`, {
      code: "INVALID_TARGET_DIR",
      tryThis: "Pass a relative path inside your project directory, such as src/lib or lib.",
    });
  }

  const root = path.resolve(cwd);
  const resolved = path.resolve(root, trimmed);
  const rel = path.relative(root, resolved);

  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new CliError(`Target directory "${target}" escapes the project workspace.`, {
      code: "INVALID_TARGET_DIR",
      tryThis: "Pass a relative path inside your project directory without '..' segments escaping the repo root.",
    });
  }

  return resolved;
}

export function formatIsoDate(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function makeStampHeader(date: string, mode: ScaffoldMode): string {
  return `// @pcific-generated ${date} mode=${mode}\n`;
}

function toPosixRelative(fromFile: string, toFile: string): string {
  const rel = path.relative(path.dirname(fromFile), toFile).replace(/\\/g, "/");

  return rel.startsWith(".") ? rel : `./${rel}`;
}

function stripTsExtensionForImport(filePath: string): string {
  if (filePath.endsWith(".ts")) {
    return `${filePath.slice(0, -3)}.js`;
  }

  return filePath;
}

/**
 * Resolves the bundled SDK template directory, supporting both compiled `dist/`
 * (from `npm pack`) and source-tree execution during Vitest/dev.
 */
export function resolveTemplateSourceDir(language: ProjectLanguage): string {
  const here = path.dirname(fileURLToPath(import.meta.url));

  const candidates =
    language === "javascript"
      ? [
          path.resolve(here, "templates/sdk-js"),
          path.resolve(here, "../dist/templates/sdk-js"),
          path.resolve(here, "../../sdk/dist"),
        ]
      : [
          path.resolve(here, "templates/sdk"),
          path.resolve(here, "../dist/templates/sdk"),
          path.resolve(here, "../../sdk/src"),
        ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new CliError(
    `Could not locate bundled PCIFIC ${language} SDK templates.`,
    {
      code: "MISSING_SDK_TEMPLATES",
      tryThis:
        language === "javascript"
          ? "Build @pcific/sdk and pcific first (npm run build), or use --mode package."
          : "Reinstall the pcific package or run npm run build inside packages/pcific-kit/cli.",
    },
  );
}

function createCopyClientInstanceTs(date: string): string {
  return [
    makeStampHeader(date, "copy").trimEnd(),
    'import { createPcificClient, type PcificClient } from "./client.js";',
    "",
    "interface RuntimeProcessGlobal {",
    "  process?: { env?: Record<string, string | undefined> };",
    "}",
    "",
    "function readRuntimeEnv(): Record<string, string | undefined> {",
    '  if (typeof globalThis !== "undefined" && "process" in globalThis) {',
    "    return (globalThis as RuntimeProcessGlobal).process?.env ?? {};",
    "  }",
    "",
    "  return {};",
    "}",
    "",
    "let cachedClient: PcificClient | undefined;",
    "",
    "/**",
    " * Lazily returns a cached PCIFIC client configured from PCIFIC_TEST_KEY / PCIFIC_LIVE_KEY",
    " * and optional PCIFIC_MARKETPLACE_ID in your runtime environment.",
    " */",
    "export function getPcific(): PcificClient {",
    "  if (!cachedClient) {",
    "    const runtimeEnv = readRuntimeEnv();",
    "    cachedClient = createPcificClient({",
    "      baseUrl: runtimeEnv.PCIFIC_BASE_URL,",
    "      marketplaceId: runtimeEnv.PCIFIC_MARKETPLACE_ID,",
    "    });",
    "  }",
    "",
    "  return cachedClient;",
    "}",
    "",
    'export { createPcificClient } from "./client.js";',
    "",
  ].join("\n");
}

function createCopyClientInstanceJs(date: string): string {
  return [
    makeStampHeader(date, "copy").trimEnd(),
    'import { createPcificClient } from "./client.js";',
    "",
    "let cachedClient;",
    "",
    "export function getPcific() {",
    "  if (!cachedClient) {",
    '    const runtimeEnv = typeof globalThis !== "undefined" && globalThis.process?.env ? globalThis.process.env : {};',
    "    cachedClient = createPcificClient({",
    "      baseUrl: runtimeEnv.PCIFIC_BASE_URL,",
    "      marketplaceId: runtimeEnv.PCIFIC_MARKETPLACE_ID,",
    "    });",
    "  }",
    "",
    "  return cachedClient;",
    "}",
    "",
    'export { createPcificClient } from "./client.js";',
    "",
  ].join("\n");
}

function createCopyClientInstanceDts(date: string): string {
  return [
    makeStampHeader(date, "copy").trimEnd(),
    'import type { PcificClient } from "./client.js";',
    'export { createPcificClient } from "./client.js";',
    "",
    "export declare function getPcific(): PcificClient;",
    "",
  ].join("\n");
}

function createPackageClientTs(date: string, withKit: boolean): string {
  const lines = [
    makeStampHeader(date, "package").trimEnd(),
    'import { createPcificClient, type PcificClient } from "@pcific/sdk";',
  ];

  if (withKit) {
    lines.push('export { createPcificKit, loadPcificKit, onPcificEvent } from "@pcific/sdk/kit";');
  }

  lines.push(
    "",
    "interface RuntimeProcessGlobal {",
    "  process?: { env?: Record<string, string | undefined> };",
    "}",
    "",
    "function readRuntimeEnv(): Record<string, string | undefined> {",
    '  if (typeof globalThis !== "undefined" && "process" in globalThis) {',
    "    return (globalThis as RuntimeProcessGlobal).process?.env ?? {};",
    "  }",
    "",
    "  return {};",
    "}",
    "",
    "let cachedClient: PcificClient | undefined;",
    "",
    "/**",
    " * Lazily returns a cached PCIFIC client configured from PCIFIC_TEST_KEY / PCIFIC_LIVE_KEY",
    " * and optional PCIFIC_MARKETPLACE_ID in your runtime environment.",
    " */",
    "export function getPcific(): PcificClient {",
    "  if (!cachedClient) {",
    "    const runtimeEnv = readRuntimeEnv();",
    "    cachedClient = createPcificClient({",
    "      baseUrl: runtimeEnv.PCIFIC_BASE_URL,",
    "      marketplaceId: runtimeEnv.PCIFIC_MARKETPLACE_ID,",
    "    });",
    "  }",
    "",
    "  return cachedClient;",
    "}",
    "",
    'export { createPcificClient, PcificApiError, PcificConfigError } from "@pcific/sdk";',
    "",
  );

  return lines.join("\n");
}

function createPackageClientJs(date: string, withKit: boolean): string {
  const lines = [
    makeStampHeader(date, "package").trimEnd(),
    'import { createPcificClient } from "@pcific/sdk";',
  ];

  if (withKit) {
    lines.push('export { createPcificKit, loadPcificKit, onPcificEvent } from "@pcific/sdk/kit";');
  }

  lines.push(
    "",
    "let cachedClient;",
    "",
    "export function getPcific() {",
    "  if (!cachedClient) {",
    '    const runtimeEnv = typeof globalThis !== "undefined" && globalThis.process?.env ? globalThis.process.env : {};',
    "    cachedClient = createPcificClient({",
    "      baseUrl: runtimeEnv.PCIFIC_BASE_URL,",
    "      marketplaceId: runtimeEnv.PCIFIC_MARKETPLACE_ID,",
    "    });",
    "  }",
    "",
    "  return cachedClient;",
    "}",
    "",
    'export { createPcificClient, PcificApiError, PcificConfigError } from "@pcific/sdk";',
    "",
  );

  return lines.join("\n");
}

export function shouldIncludeKitByDefault(framework: ProjectFramework): boolean {
  return framework !== "node" && framework !== "express" && framework !== "python";
}

export function shouldGenerateRouteByDefault(framework: ProjectFramework): boolean {
  return (
    framework === "nextjs-app" ||
    framework === "nextjs-pages" ||
    framework === "astro" ||
    framework === "sveltekit" ||
    framework === "remix" ||
    framework === "express"
  );
}

function resolveStarterRoutePath(
  cwd: string,
  framework: ProjectFramework,
  srcDir: "src" | "",
  libDir: string,
  language: ProjectLanguage,
): string {
  const ext = language === "typescript" ? "ts" : "js";
  const mjsExt = language === "typescript" ? "ts" : "mjs";

  if (framework === "nextjs-app") {
    const appBase = existsSync(path.join(cwd, "src", "app"))
      ? "src/app"
      : existsSync(path.join(cwd, "app"))
        ? "app"
        : srcDir
          ? "src/app"
          : "app";

    return path.join(appBase, "api", "pcific", "embed-session", `route.${ext}`);
  }

  if (framework === "nextjs-pages") {
    const pagesBase = existsSync(path.join(cwd, "src", "pages"))
      ? "src/pages"
      : existsSync(path.join(cwd, "pages"))
        ? "pages"
        : srcDir
          ? "src/pages"
          : "pages";

    return path.join(pagesBase, "api", "pcific", `embed-session.${ext}`);
  }

  if (framework === "astro") {
    return path.join("src", "pages", "api", "pcific", `embed-session.${ext}`);
  }

  if (framework === "sveltekit") {
    return path.join("src", "routes", "api", "pcific", "embed-session", `+server.${ext}`);
  }

  if (framework === "remix") {
    return path.join("app", "routes", `api.pcific.embed-session.${ext}`);
  }

  return path.join(libDir, `pcific-embed-route.${mjsExt}`);
}

function buildAllowedToolsBlock(isTs: boolean): string[] {
  if (isTs) {
    return [
      'type EmbedTool = "orbit" | "safeguard" | "ask-pcific" | "pixel-trace" | "message-check";',
      "",
      'const ALLOWED_TOOLS = new Set<EmbedTool>(["orbit", "safeguard", "ask-pcific", "pixel-trace", "message-check"]);',
      'const DEFAULT_TOOLS: EmbedTool[] = ["orbit", "safeguard", "ask-pcific", "pixel-trace"];',
      "",
      "function isAllowedTool(value: unknown): value is EmbedTool {",
      '  return typeof value === "string" && ALLOWED_TOOLS.has(value as EmbedTool);',
      "}",
      "",
      "function resolveRequestedTools(raw: unknown): EmbedTool[] | null {",
      "  if (raw === undefined) return [...DEFAULT_TOOLS];",
      "  if (!Array.isArray(raw) || raw.length === 0) return null;",
      "  const filtered: EmbedTool[] = [];",
      "  for (const entry of raw) {",
      "    if (!isAllowedTool(entry)) return null;",
      "    if (!filtered.includes(entry)) filtered.push(entry);",
      "  }",
      "  return filtered;",
      "}",
      "",
      "function readAppOrigin(): string | undefined {",
      "  const runtime = globalThis as { process?: { env?: Record<string, string | undefined> } };",
      "  const value = runtime.process?.env?.APP_ORIGIN?.trim();",
      "  return value ? value : undefined;",
      "}",
    ];
  }

  return [
    'const ALLOWED_TOOLS = new Set(["orbit", "safeguard", "ask-pcific", "pixel-trace", "message-check"]);',
    'const DEFAULT_TOOLS = ["orbit", "safeguard", "ask-pcific", "pixel-trace"];',
    "",
    "function resolveRequestedTools(raw) {",
    "  if (raw === undefined) return [...DEFAULT_TOOLS];",
    "  if (!Array.isArray(raw) || raw.length === 0) return null;",
    "  const filtered = [];",
    "  for (const entry of raw) {",
    '    if (typeof entry !== "string" || !ALLOWED_TOOLS.has(entry)) return null;',
    "    if (!filtered.includes(entry)) filtered.push(entry);",
    "  }",
    "  return filtered;",
    "}",
    "",
    "function readAppOrigin() {",
    "  const runtime = globalThis;",
    "  const value = runtime.process?.env?.APP_ORIGIN?.trim();",
    "  return value ? value : undefined;",
    "}",
  ];
}

function buildStarterRouteContent(
  framework: ProjectFramework,
  clientImport: string,
  language: ProjectLanguage,
): string {
  const isTs = language === "typescript";
  const toolHelpers = buildAllowedToolsBlock(isTs);

  if (framework === "nextjs-app") {
    return [
      `import { getPcific, PcificApiError } from "${clientImport}";`,
      "",
      ...toolHelpers,
      "",
      `export async function POST(request${isTs ? ": Request" : ""}) {`,
      "  // TODO: verify your signed-in user session before minting a PCIFIC embed session.",
      "  try {",
      "    const trustedOrigin = readAppOrigin() ?? new URL(request.url).origin;",
      '    const secFetchSite = request.headers.get("sec-fetch-site");',
      '    const requestOrigin = request.headers.get("origin");',
      "",
      '    if (secFetchSite === "cross-site" || (requestOrigin && requestOrigin !== trustedOrigin)) {',
      "      return Response.json(",
      "        {",
      '          error: "Cross-site embed session requests are not allowed.",',
      '          tryThis: "Call this endpoint from your own application origin and configure APP_ORIGIN on the server.",',
      "        },",
      "        { status: 403 },",
      "      );",
      "    }",
      "",
      "    const body = await request.json().catch(() => ({}));",
      "    const tools = resolveRequestedTools(body?.tools);",
      "",
      "    if (!tools) {",
      "      return Response.json(",
      "        {",
      '          error: "One or more requested tools are not allowed.",',
      '          tryThis: "Request only tools included in ALLOWED_TOOLS.",',
      "        },",
      "        { status: 400 },",
      "      );",
      "    }",
      "",
      "    const session = await getPcific().embed.createSession({ origin: trustedOrigin, tools });",
      "",
      "    return Response.json(session, { status: 201 });",
      "  } catch (failure) {",
      "    if (failure instanceof PcificApiError) {",
      "      return Response.json(",
      "        { error: failure.error, code: failure.code, tryThis: failure.tryThis },",
      "        { status: failure.status },",
      "      );",
      "    }",
      "",
      "    return Response.json(",
      "      {",
      '        error: "Could not create a PCIFIC embed session.",',
      '        tryThis: "Check PCIFIC_TEST_KEY in .env and run npx pcific doctor.",',
      "      },",
      "      { status: 500 },",
      "    );",
      "  }",
      "}",
      "",
    ].join("\n");
  }

  if (framework === "nextjs-pages") {
    return [
      `import { getPcific, PcificApiError } from "${clientImport}";`,
      "",
      ...toolHelpers,
      "",
      isTs
        ? "export default async function handler(req: { method?: string; headers: Record<string, string | string[] | undefined>; body?: { tools?: unknown } }, res: { status: (code: number) => { json: (body: Record<string, unknown>) => void } }) {"
        : "export default async function handler(req, res) {",
      "  // TODO: verify your signed-in user session before minting a PCIFIC embed session.",
      '  if (req.method !== "POST") {',
      '    res.status(405).json({ error: "Method not allowed.", tryThis: "Send a POST request to create an embed session." });',
      "    return;",
      "  }",
      "",
      "  try {",
      '    const host = typeof req.headers.host === "string" ? req.headers.host : "localhost:3000";',
      "    const trustedOrigin = readAppOrigin() ?? `https://${host}`;",
      '    const secFetchSite = req.headers["sec-fetch-site"];',
      '    const requestOrigin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;',
      "",
      '    if (secFetchSite === "cross-site" || (requestOrigin && requestOrigin !== trustedOrigin)) {',
      "      res.status(403).json({",
      '        error: "Cross-site embed session requests are not allowed.",',
      '        tryThis: "Call this endpoint from your own application origin and configure APP_ORIGIN on the server.",',
      "      });",
      "      return;",
      "    }",
      "",
      "    const tools = resolveRequestedTools(req.body?.tools);",
      "",
      "    if (!tools) {",
      "      res.status(400).json({",
      '        error: "One or more requested tools are not allowed.",',
      '        tryThis: "Request only tools included in ALLOWED_TOOLS.",',
      "      });",
      "      return;",
      "    }",
      "",
      "    const session = await getPcific().embed.createSession({ origin: trustedOrigin, tools });",
      "    res.status(201).json(session);",
      "  } catch (failure) {",
      "    if (failure instanceof PcificApiError) {",
      "      res.status(failure.status).json({ error: failure.error, code: failure.code, tryThis: failure.tryThis });",
      "      return;",
      "    }",
      "",
      '    res.status(500).json({ error: "Could not create a PCIFIC embed session.", tryThis: "Check PCIFIC_TEST_KEY in .env and run npx pcific doctor." });',
      "  }",
      "}",
      "",
    ].join("\n");
  }

  if (framework === "astro") {
    return [
      `import { getPcific, PcificApiError } from "${clientImport}";`,
      "",
      ...toolHelpers,
      "",
      `export async function POST({ request }${isTs ? ": { request: Request }" : ""}) {`,
      "  // TODO: verify your signed-in user session before minting a PCIFIC embed session.",
      "  try {",
      "    const trustedOrigin = readAppOrigin() ?? new URL(request.url).origin;",
      '    const secFetchSite = request.headers.get("sec-fetch-site");',
      '    const requestOrigin = request.headers.get("origin");',
      "",
      '    if (secFetchSite === "cross-site" || (requestOrigin && requestOrigin !== trustedOrigin)) {',
      "      return new Response(",
      '        JSON.stringify({ error: "Cross-site embed session requests are not allowed.", tryThis: "Call this endpoint from your own application origin and configure APP_ORIGIN on the server." }),',
      '        { status: 403, headers: { "content-type": "application/json" } },',
      "      );",
      "    }",
      "",
      "    const body = await request.json().catch(() => ({}));",
      "    const tools = resolveRequestedTools(body?.tools);",
      "",
      "    if (!tools) {",
      "      return new Response(",
      '        JSON.stringify({ error: "One or more requested tools are not allowed.", tryThis: "Request only tools included in ALLOWED_TOOLS." }),',
      '        { status: 400, headers: { "content-type": "application/json" } },',
      "      );",
      "    }",
      "",
      "    const session = await getPcific().embed.createSession({ origin: trustedOrigin, tools });",
      "",
      '    return new Response(JSON.stringify(session), { status: 201, headers: { "content-type": "application/json" } });',
      "  } catch (failure) {",
      "    if (failure instanceof PcificApiError) {",
      "      return new Response(",
      "        JSON.stringify({ error: failure.error, code: failure.code, tryThis: failure.tryThis }),",
      '        { status: failure.status, headers: { "content-type": "application/json" } },',
      "      );",
      "    }",
      "",
      "    return new Response(",
      '      JSON.stringify({ error: "Could not create a PCIFIC embed session.", tryThis: "Check PCIFIC_TEST_KEY in .env and run npx pcific doctor." }),',
      '      { status: 500, headers: { "content-type": "application/json" } },',
      "    );",
      "  }",
      "}",
      "",
    ].join("\n");
  }

  if (framework === "sveltekit") {
    return [
      `import { getPcific, PcificApiError } from "${clientImport}";`,
      "",
      ...toolHelpers,
      "",
      `export async function POST({ request, url }${isTs ? ": { request: Request; url: URL }" : ""}) {`,
      "  // TODO: verify your signed-in user session before minting a PCIFIC embed session.",
      "  try {",
      "    const trustedOrigin = readAppOrigin() ?? url.origin;",
      '    const secFetchSite = request.headers.get("sec-fetch-site");',
      '    const requestOrigin = request.headers.get("origin");',
      "",
      '    if (secFetchSite === "cross-site" || (requestOrigin && requestOrigin !== trustedOrigin)) {',
      "      return Response.json(",
      '        { error: "Cross-site embed session requests are not allowed.", tryThis: "Call this endpoint from your own application origin and configure APP_ORIGIN on the server." },',
      "        { status: 403 },",
      "      );",
      "    }",
      "",
      "    const body = await request.json().catch(() => ({}));",
      "    const tools = resolveRequestedTools(body?.tools);",
      "",
      "    if (!tools) {",
      "      return Response.json(",
      '        { error: "One or more requested tools are not allowed.", tryThis: "Request only tools included in ALLOWED_TOOLS." },',
      "        { status: 400 },",
      "      );",
      "    }",
      "",
      "    const session = await getPcific().embed.createSession({ origin: trustedOrigin, tools });",
      "",
      "    return Response.json(session, { status: 201 });",
      "  } catch (failure) {",
      "    if (failure instanceof PcificApiError) {",
      "      return Response.json({ error: failure.error, code: failure.code, tryThis: failure.tryThis }, { status: failure.status });",
      "    }",
      "",
      '    return Response.json({ error: "Could not create a PCIFIC embed session.", tryThis: "Check PCIFIC_TEST_KEY in .env and run npx pcific doctor." }, { status: 500 });',
      "  }",
      "}",
      "",
    ].join("\n");
  }

  if (framework === "remix") {
    return [
      `import { getPcific, PcificApiError } from "${clientImport}";`,
      "",
      ...toolHelpers,
      "",
      `export async function action({ request }${isTs ? ": { request: Request }" : ""}) {`,
      "  // TODO: verify your signed-in user session before minting a PCIFIC embed session.",
      "  try {",
      "    const trustedOrigin = readAppOrigin() ?? new URL(request.url).origin;",
      '    const secFetchSite = request.headers.get("sec-fetch-site");',
      '    const requestOrigin = request.headers.get("origin");',
      "",
      '    if (secFetchSite === "cross-site" || (requestOrigin && requestOrigin !== trustedOrigin)) {',
      "      return Response.json(",
      '        { error: "Cross-site embed session requests are not allowed.", tryThis: "Call this endpoint from your own application origin and configure APP_ORIGIN on the server." },',
      "        { status: 403 },",
      "      );",
      "    }",
      "",
      "    const body = await request.json().catch(() => ({}));",
      "    const tools = resolveRequestedTools(body?.tools);",
      "",
      "    if (!tools) {",
      "      return Response.json(",
      '        { error: "One or more requested tools are not allowed.", tryThis: "Request only tools included in ALLOWED_TOOLS." },',
      "        { status: 400 },",
      "      );",
      "    }",
      "",
      "    const session = await getPcific().embed.createSession({ origin: trustedOrigin, tools });",
      "",
      "    return Response.json(session, { status: 201 });",
      "  } catch (failure) {",
      "    if (failure instanceof PcificApiError) {",
      "      return Response.json({ error: failure.error, code: failure.code, tryThis: failure.tryThis }, { status: failure.status });",
      "    }",
      "",
      '    return Response.json({ error: "Could not create a PCIFIC embed session.", tryThis: "Check PCIFIC_TEST_KEY in .env and run npx pcific doctor." }, { status: 500 });',
      "  }",
      "}",
      "",
    ].join("\n");
  }

  return [
    `import { getPcific, PcificApiError } from "${clientImport}";`,
    "",
    ...toolHelpers,
    "",
    "/**",
    " * Mount this handler on POST /api/pcific/embed-session in your server.",
    " */",
    isTs
      ? "export async function handlePcificEmbedSession(req: { headers?: Record<string, string | string[] | undefined>; protocol?: string; body?: { tools?: unknown } }, res?: { status: (code: number) => { json: (body: Record<string, unknown>) => void } }) {"
      : "export async function handlePcificEmbedSession(req, res) {",
    "  // TODO: verify your signed-in user session before minting a PCIFIC embed session.",
    "  const respond = (status" + (isTs ? ": number" : "") + ", body" + (isTs ? ": Record<string, unknown>" : "") + ") => {",
    "    if (res) {",
    "      res.status(status).json(body);",
    "    }",
    "    return { status, body };",
    "  };",
    "",
    "  try {",
    '    const headers = req?.headers ?? {};',
    '    const host = typeof headers.host === "string" ? headers.host : "localhost:3000";',
    '    const proto = req?.protocol ?? "https";',
    "    const trustedOrigin = readAppOrigin() ?? `${proto}://${host}`;",
    '    const secFetchSite = headers["sec-fetch-site"];',
    '    const requestOrigin = typeof headers.origin === "string" ? headers.origin : undefined;',
    "",
    '    if (secFetchSite === "cross-site" || (requestOrigin && requestOrigin !== trustedOrigin)) {',
    "      return respond(403, {",
    '        error: "Cross-site embed session requests are not allowed.",',
    '        tryThis: "Call this endpoint from your own application origin and configure APP_ORIGIN on the server.",',
    "      });",
    "    }",
    "",
    "    const tools = resolveRequestedTools(req?.body?.tools);",
    "",
    "    if (!tools) {",
    "      return respond(400, {",
    '        error: "One or more requested tools are not allowed.",',
    '        tryThis: "Request only tools included in ALLOWED_TOOLS.",',
    "      });",
    "    }",
    "",
    "    const session = await getPcific().embed.createSession({ origin: trustedOrigin, tools });",
    "",
    "    return respond(201, session as Record<string, unknown>);".replace(
      isTs ? "" : " as Record<string, unknown>",
      "",
    ),
    "  } catch (failure) {",
    "    if (failure instanceof PcificApiError) {",
    "      return respond(failure.status, {",
    "        error: failure.error,",
    "        code: failure.code,",
    "        tryThis: failure.tryThis,",
    "      });",
    "    }",
    "",
    "    return respond(500, {",
    '      error: "Could not create a PCIFIC embed session.",',
    '      tryThis: "Check PCIFIC_TEST_KEY in .env and run npx pcific doctor.",',
    "    });",
    "  }",
    "}",
    "",
  ].join("\n");
}

export function buildPcificGuide(options: {
  mode: ScaffoldMode;
  date: string;
  baseUrl: string;
  clientImportPath: string;
  kitImportPath?: string;
  routePath?: string;
  targetDir: string;
}): string {
  const lines = [
    "# PCIFIC Integration Guide",
    "",
    `<!-- @pcific-generated ${options.date} mode=${options.mode} -->`,
    "",
    `- Mode: \`${options.mode}\``,
    `- Generated: \`${options.date}\``,
    `- Managed path: \`${options.targetDir}\``,
    `- Client import: \`${options.clientImportPath}\``,
  ];

  if (options.kitImportPath) {
    lines.push(`- PCIFIC Kit import: \`${options.kitImportPath}\``);
  }

  if (options.routePath) {
    lines.push(`- Embed session route: \`${options.routePath}\``);
  }

  lines.push(
    "",
    "## Docs and Changelog",
    "",
    `- Full docs for agents: ${options.baseUrl}/llms.txt`,
    `- Changes since this setup: ${options.baseUrl}/changelog.txt?since=${options.date}`,
    "",
    "## CLI Commands",
    "",
    "- Verify keys, usage, and local setup: `npx pcific doctor`",
    "- Check changelog and refresh generated SDK files: `npx pcific sync`",
    "- Push listing field schemas: `npx pcific schema push`",
    "- Start the local MCP server for coding agents: `npx pcific mcp`",
    "",
    "## Environment Rules",
    "",
    "- Local development, CLI commands, and coding agents use `PCIFIC_TEST_KEY` only (never `pcific_live_...`).",
    "- `.env` holds your test key and must stay listed in `.gitignore`.",
    "- Set `PCIFIC_LIVE_KEY` only in your production deployment environment.",
    "",
  );

  return lines.join("\n");
}

function isKitTemplateEntry(entry: string): boolean {
  return entry === "kit.ts" || entry === "kit.js" || entry === "kit.d.ts";
}

/**
 * Generates PCIFIC client files, optional PCIFIC Kit export, optional starter route,
 * and `PCIFIC.md` for Copy mode or Package mode.
 */
export function scaffoldProject(options: ScaffoldOptions): ScaffoldResult {
  const date = options.date ?? formatIsoDate();
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  const rawLibDir = (options.libDir ?? options.project.defaultLibDir).replace(/\/+$/, "") || ".";
  resolveInsideWorkspace(options.cwd, rawLibDir);
  const libDir = rawLibDir;
  const language = options.project.language;
  const withKit = options.withKit ?? shouldIncludeKitByDefault(options.project.framework);
  const withRoute = options.withRoute ?? shouldGenerateRouteByDefault(options.project.framework);
  const filesWritten: string[] = [];
  const filesSkipped: string[] = [];
  const force = Boolean(options.force);

  let targetDir: string;
  let clientFile: string;
  let kitFile: string | undefined;

  if (options.mode === "copy") {
    const destDir = resolveInsideWorkspace(options.cwd, path.join(libDir, "pcific"));
    mkdirSync(destDir, { recursive: true });
    targetDir = path.relative(options.cwd, destDir).replace(/\\/g, "/");

    const sourceDir = resolveTemplateSourceDir(language);
    const stamp = makeStampHeader(date, "copy");

    for (const entry of readdirSync(sourceDir)) {
      if (!withKit && isKitTemplateEntry(entry)) {
        continue;
      }

      if (language === "typescript" && (!entry.endsWith(".ts") || entry.endsWith(".test.ts"))) {
        continue;
      }

      if (language === "javascript" && !entry.endsWith(".js") && !entry.endsWith(".d.ts")) {
        continue;
      }

      const raw = readFileSync(path.join(sourceDir, entry), "utf8");
      let content = `${stamp}${raw}`;

      if (entry === "index.ts" || entry === "index.js" || entry === "index.d.ts") {
        content = `${content}\nexport { getPcific } from "./client-instance.js";\n`;
      }

      const outPath = path.join(destDir, entry);
      writeManagedFile({
        cwd: options.cwd,
        outPath,
        content,
        force,
        written: filesWritten,
        skipped: filesSkipped,
      });
    }

    if (language === "typescript") {
      const instancePath = path.join(destDir, "client-instance.ts");
      writeManagedFile({
        cwd: options.cwd,
        outPath: instancePath,
        content: createCopyClientInstanceTs(date),
        force,
        written: filesWritten,
        skipped: filesSkipped,
      });
      clientFile = path.relative(options.cwd, path.join(destDir, "index.ts")).replace(/\\/g, "/");
      kitFile = withKit
        ? path.relative(options.cwd, path.join(destDir, "kit.ts")).replace(/\\/g, "/")
        : undefined;
    } else {
      const instanceJsPath = path.join(destDir, "client-instance.js");
      const instanceDtsPath = path.join(destDir, "client-instance.d.ts");
      writeManagedFile({
        cwd: options.cwd,
        outPath: instanceJsPath,
        content: createCopyClientInstanceJs(date),
        force,
        written: filesWritten,
        skipped: filesSkipped,
      });
      writeManagedFile({
        cwd: options.cwd,
        outPath: instanceDtsPath,
        content: createCopyClientInstanceDts(date),
        force,
        written: filesWritten,
        skipped: filesSkipped,
      });
      clientFile = path.relative(options.cwd, path.join(destDir, "index.js")).replace(/\\/g, "/");
      kitFile = withKit
        ? path.relative(options.cwd, path.join(destDir, "kit.js")).replace(/\\/g, "/")
        : undefined;
    }
  } else {
    const destDir = resolveInsideWorkspace(options.cwd, libDir);
    mkdirSync(destDir, { recursive: true });
    targetDir = path.relative(options.cwd, destDir).replace(/\\/g, "/") || ".";
    const fileName = language === "typescript" ? "pcific.ts" : "pcific.mjs";
    const outPath = path.join(destDir, fileName);

    const content =
      language === "typescript"
        ? createPackageClientTs(date, withKit)
        : createPackageClientJs(date, withKit);

    writeManagedFile({
      cwd: options.cwd,
      outPath,
      content,
      force,
      written: filesWritten,
      skipped: filesSkipped,
    });
    clientFile = path.relative(options.cwd, outPath).replace(/\\/g, "/");
    kitFile = withKit ? "@pcific/sdk/kit" : undefined;
  }

  let routeFile: string | undefined;

  if (withRoute) {
    const relRoute = resolveStarterRoutePath(
      options.cwd,
      options.project.framework,
      options.project.srcDir,
      libDir,
      language,
    );

    const absRoute = resolveInsideWorkspace(options.cwd, relRoute);
    routeFile = relRoute.replace(/\\/g, "/");

    if (existsSync(absRoute) && !options.overwriteRoute && !force) {
      filesSkipped.push(routeFile);
    } else {
      mkdirSync(path.dirname(absRoute), { recursive: true });
      const absClient = path.join(options.cwd, clientFile);
      const clientImport = stripTsExtensionForImport(toPosixRelative(absRoute, absClient));
      writeFileSync(
        absRoute,
        buildStarterRouteContent(options.project.framework, clientImport, language),
        "utf8",
      );
      filesWritten.push(routeFile);
    }
  }

  const guidePath = path.join(options.cwd, "PCIFIC.md");

  const guideContent = buildPcificGuide({
    mode: options.mode,
    date,
    baseUrl,
    clientImportPath: `./${clientFile}`,
    kitImportPath: kitFile?.startsWith("@") ? kitFile : kitFile ? `./${kitFile}` : undefined,
    routePath: routeFile,
    targetDir,
  });

  writeManagedFile({
    cwd: options.cwd,
    outPath: guidePath,
    content: guideContent,
    force,
    written: filesWritten,
    skipped: filesSkipped,
  });

  return {
    mode: options.mode,
    date,
    targetDir,
    clientFile,
    kitFile,
    routeFile,
    guideFile: "PCIFIC.md",
    filesWritten,
    filesSkipped,
  };
}

export interface RefreshManagedCopyResult {
  date: string;
  filesUpdated: string[];
  filesSkipped: string[];
}

export interface PackageManagerCommandSpec {
  command: string;
  args: string[];
  display: string;
}

/**
 * Returns the list of managed Copy-mode files that would be refreshed by `pcific sync`.
 */
export function listManagedCopyFiles(options: {
  cwd: string;
  targetDir: string;
  language: ProjectLanguage;
  withKit?: boolean;
}): string[] {
  const absTarget = resolveInsideWorkspace(options.cwd, options.targetDir);
  const sourceDir = resolveTemplateSourceDir(options.language);

  const includeKit =
    options.withKit ??
    (existsSync(path.join(absTarget, "kit.ts")) || existsSync(path.join(absTarget, "kit.js")));

  const files: string[] = [];

  for (const entry of readdirSync(sourceDir)) {
    if (!includeKit && isKitTemplateEntry(entry)) {
      continue;
    }

    if (
      options.language === "typescript" &&
      (!entry.endsWith(".ts") || entry.endsWith(".test.ts"))
    ) {
      continue;
    }

    if (
      options.language === "javascript" &&
      !entry.endsWith(".js") &&
      !entry.endsWith(".d.ts")
    ) {
      continue;
    }

    files.push(path.relative(options.cwd, path.join(absTarget, entry)).replace(/\\/g, "/"));
  }

  if (options.language === "typescript") {
    files.push(path.relative(options.cwd, path.join(absTarget, "client-instance.ts")).replace(/\\/g, "/"));
  } else {
    files.push(path.relative(options.cwd, path.join(absTarget, "client-instance.js")).replace(/\\/g, "/"));
    files.push(path.relative(options.cwd, path.join(absTarget, "client-instance.d.ts")).replace(/\\/g, "/"));
  }

  if (existsSync(path.join(options.cwd, "PCIFIC.md"))) {
    files.push("PCIFIC.md");
  }

  return files;
}

/**
 * Refreshes ONLY the managed generated SDK files inside `targetDir` during `pcific sync`.
 * Never touches user starter routes or custom app files.
 */
export function refreshManagedCopyFiles(options: {
  cwd: string;
  targetDir: string;
  language: ProjectLanguage;
  baseUrl?: string;
  date?: string;
  withKit?: boolean;
  force?: boolean;
}): RefreshManagedCopyResult {
  const date = options.date ?? formatIsoDate();
  const absTarget = resolveInsideWorkspace(options.cwd, options.targetDir);
  mkdirSync(absTarget, { recursive: true });
  const force = Boolean(options.force);

  const includeKit =
    options.withKit ??
    (existsSync(path.join(absTarget, "kit.ts")) || existsSync(path.join(absTarget, "kit.js")));

  const sourceDir = resolveTemplateSourceDir(options.language);
  const stamp = makeStampHeader(date, "copy");
  const filesUpdated: string[] = [];
  const filesSkipped: string[] = [];

  for (const entry of readdirSync(sourceDir)) {
    if (!includeKit && isKitTemplateEntry(entry)) {
      continue;
    }

    if (
      options.language === "typescript" &&
      (!entry.endsWith(".ts") || entry.endsWith(".test.ts"))
    ) {
      continue;
    }

    if (
      options.language === "javascript" &&
      !entry.endsWith(".js") &&
      !entry.endsWith(".d.ts")
    ) {
      continue;
    }

    const raw = readFileSync(path.join(sourceDir, entry), "utf8");
    let content = `${stamp}${raw}`;

    if (entry === "index.ts" || entry === "index.js" || entry === "index.d.ts") {
      content = `${content}\nexport { getPcific } from "./client-instance.js";\n`;
    }

    const outPath = path.join(absTarget, entry);
    writeManagedFile({
      cwd: options.cwd,
      outPath,
      content,
      force,
      written: filesUpdated,
      skipped: filesSkipped,
    });
  }

  if (options.language === "typescript") {
    const instancePath = path.join(absTarget, "client-instance.ts");
    writeManagedFile({
      cwd: options.cwd,
      outPath: instancePath,
      content: createCopyClientInstanceTs(date),
      force,
      written: filesUpdated,
      skipped: filesSkipped,
    });
  } else {
    const instanceJsPath = path.join(absTarget, "client-instance.js");
    const instanceDtsPath = path.join(absTarget, "client-instance.d.ts");
    writeManagedFile({
      cwd: options.cwd,
      outPath: instanceJsPath,
      content: createCopyClientInstanceJs(date),
      force,
      written: filesUpdated,
      skipped: filesSkipped,
    });
    writeManagedFile({
      cwd: options.cwd,
      outPath: instanceDtsPath,
      content: createCopyClientInstanceDts(date),
      force,
      written: filesUpdated,
      skipped: filesSkipped,
    });
  }

  // Update PCIFIC.md generated date stamp if present and stamped (or --force).
  const guidePath = path.join(options.cwd, "PCIFIC.md");

  if (existsSync(guidePath)) {
    const existing = readFileSync(guidePath, "utf8");

    if (!force && !hasGeneratedStamp(existing)) {
      filesSkipped.push("PCIFIC.md");
    } else {
      const updated = existing
        .replace(/<!-- @pcific-generated \d{4}-\d{2}-\d{2} mode=copy -->/, `<!-- @pcific-generated ${date} mode=copy -->`)
        .replace(/- Generated: `\d{4}-\d{2}-\d{2}`/, `- Generated: \`${date}\``)
        .replace(/\?since=\d{4}-\d{2}-\d{2}/, `?since=${date}`);

      writeFileSync(guidePath, updated, "utf8");
      filesUpdated.push("PCIFIC.md");
    }
  }

  return { date, filesUpdated, filesSkipped };
}

/**
 * Reads generation metadata from `PCIFIC.md` or stamped files in the workspace.
 */
export function readPcificGenerationMeta(
  cwd: string,
  project: DetectedProject,
): PcificGenerationMeta | null {
  const guidePath = path.join(cwd, "PCIFIC.md");

  if (existsSync(guidePath)) {
    const content = readFileSync(guidePath, "utf8");
    const stampMatch = content.match(STAMP_PATTERN);
    const managedMatch = content.match(/^- Managed path: `([^`]+)`/m);
    const clientMatch = content.match(/^- Client import: `([^`]+)`/m);
    const kitMatch = content.match(/^- PCIFIC Kit import: `([^`]+)`/m);
    const routeMatch = content.match(/^- Embed session route: `([^`]+)`/m);

    if (stampMatch) {
      const mode: ScaffoldMode = stampMatch[2] === "package" ? "package" : "copy";

      return {
        mode,
        date: stampMatch[1],
        targetDir: managedMatch?.[1] ?? project.existingCopyDir,
        clientFile: clientMatch?.[1],
        kitFile: kitMatch?.[1],
        routeFile: routeMatch?.[1],
      };
    }
  }

  if (project.existingCopyDir) {
    const candidates = ["index.ts", "index.js", "client.ts", "client.js"];

    for (const file of candidates) {
      const candidatePath = path.join(cwd, project.existingCopyDir, file);

      if (!existsSync(candidatePath)) continue;
      const firstLine = readFileSync(candidatePath, "utf8").split(/\r?\n/, 1)[0] ?? "";
      const match = firstLine.match(STAMP_PATTERN);

      if (match) {
        return {
          mode: match[2] === "package" ? "package" : "copy",
          date: match[1],
          targetDir: project.existingCopyDir,
        };
      }
    }

    return {
      mode: "copy",
      targetDir: project.existingCopyDir,
    };
  }

  if (project.existingMode === "package") {
    return { mode: "package" };
  }

  return null;
}

export function packageInstallCommand(packageManager: PackageManager): PackageManagerCommandSpec {
  if (packageManager === "pnpm") {
    return { command: "pnpm", args: ["add", "@pcific/sdk"], display: "pnpm add @pcific/sdk" };
  }

  if (packageManager === "yarn") {
    return { command: "yarn", args: ["add", "@pcific/sdk"], display: "yarn add @pcific/sdk" };
  }

  if (packageManager === "bun") {
    return { command: "bun", args: ["add", "@pcific/sdk"], display: "bun add @pcific/sdk" };
  }

  return { command: "npm", args: ["install", "@pcific/sdk"], display: "npm install @pcific/sdk" };
}

export function packageUpdateCommand(packageManager: PackageManager): PackageManagerCommandSpec {
  if (packageManager === "pnpm") {
    return { command: "pnpm", args: ["update", "@pcific/sdk"], display: "pnpm update @pcific/sdk" };
  }

  if (packageManager === "yarn") {
    return { command: "yarn", args: ["upgrade", "@pcific/sdk"], display: "yarn upgrade @pcific/sdk" };
  }

  if (packageManager === "bun") {
    return { command: "bun", args: ["update", "@pcific/sdk"], display: "bun update @pcific/sdk" };
  }

  return { command: "npm", args: ["update", "@pcific/sdk"], display: "npm update @pcific/sdk" };
}

export function resolvePackageManagerBinary(
  command: string,
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform === "win32" && (command === "npm" || command === "pnpm" || command === "yarn")) {
    return `${command}.cmd`;
  }

  return command;
}

/**
 * Runs the detected package manager to install or update `@pcific/sdk`.
 */
export function runPackageManagerCommand(
  cwd: string,
  command: string,
  args: string[],
): Promise<void> {
  const binary = resolvePackageManagerBinary(command);

  return new Promise<void>((resolve, reject) => {
    execFile(binary, args, { cwd, timeout: 120_000 }, (error, _stdout, stderr) => {
      if (error) {
        const detail = stderr.trim() || error.message;
        reject(
          new CliError(`Failed to run "${command} ${args.join(" ")}": ${detail}`, {
            code: "PACKAGE_INSTALL_FAILED",
            tryThis: `Run "${command} ${args.join(" ")}" manually, or use --mode copy for zero dependencies.`,
          }),
        );

        return;
      }

      resolve();
    });
  });
}

import { execFile, execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { isJsonNumber, isJsonObject, isJsonString, type ApiJsonValue } from "./api/catalog.js";
import {
  BaseUrlError,
  DEFAULT_BASE_URL,
  callPcificTestApi,
  formatApiError,
  isStreamTty,
  normalizeBaseUrl,
  parseDotEnv,
  redactSecrets,
  resolveTestKey,
  type EnvRecord,
} from "./api/run.js";
import type { CliWritableStream } from "./api/search.js";

export interface GoLiveCommandOptions {
  cwd?: string;
  baseUrl?: string;
  plain?: boolean;
  json?: boolean;
  env?: EnvRecord;
  openBrowser?: (url: string) => Promise<boolean>;
  fetch?: typeof globalThis.fetch;
  stdout?: CliWritableStream;
  stderr?: CliWritableStream;
}

export type GoLiveCheckStatus = "pass" | "warn" | "fail" | "info";

export interface GoLiveCheck {
  id: string;
  label: string;
  status: GoLiveCheckStatus;
  detail: string;
  tryThis?: string;
}

interface GoLiveMarketplaceSummary {
  id: string;
  name?: string;
}

interface GoLiveEnvVars {
  PCIFIC_MODE: string;
  PCIFIC_LIVE_KEY: string;
  PCIFIC_MARKETPLACE_ID?: string;
}

function writeOut(stream: CliWritableStream, text: string): void {
  stream.write(`${redactSecrets(text)}\n`);
}

const SHELL_META_PATTERN = /[\r\n"'&|<>^%!]/;

export function validateBrowserUrl(rawUrl: string): URL | null {
  if (!rawUrl || SHELL_META_PATTERN.test(rawUrl)) {
    return null;
  }

  let parsed: URL;

  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }

  if (SHELL_META_PATTERN.test(parsed.toString())) {
    return null;
  }

  return parsed;
}

export function defaultOpenBrowser(url: string): Promise<boolean> {
  const parsed = validateBrowserUrl(url);

  if (!parsed) {
    return Promise.resolve(false);
  }

  const safeUrl = parsed.toString();

  return new Promise((resolve) => {
    const platform = process.platform;
    let command: string;
    let args: string[];

    if (platform === "darwin") {
      command = "open";
      args = [safeUrl];
    } else if (platform === "win32") {
      command = "powershell.exe";
      args = ["-NoProfile", "-NonInteractive", "-Command", "Start-Process", "--", safeUrl];
    } else {
      command = "xdg-open";
      args = [safeUrl];
    }

    try {
      const child = execFile(command, args, { timeout: 5000 }, (err) => {
        resolve(!err);
      });

      child.unref();
    } catch {
      resolve(false);
    }
  });
}

function isHeadlessEnv(
  env: EnvRecord,
  stdout: CliWritableStream,
  hasCustomOpener: boolean,
): boolean {
  if (env.CI === "true" || env.CI === "1") {
    return true;
  }

  if (hasCustomOpener) {
    return false;
  }

  if (!isStreamTty(stdout)) {
    return true;
  }

  if (process.platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY) {
    return true;
  }

  return false;
}

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".output",
  ".svelte-kit",
  ".vercel",
  "coverage",
  "target",
  "__pycache__",
  ".venv",
  "venv",
]);

const CODE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".go",
  ".rs",
  ".rb",
  ".php",
  ".astro",
  ".svelte",
  ".vue",
]);

interface LocalCodeScanResult {
  gitignoreExists: boolean;
  gitignoreHasEnv: boolean;
  localEnvHasLiveKey: boolean;
  liveKeyFiles: string[];
  usesPcificMode: boolean;
  usesPcificLiveKey: boolean;
  usesPackageSdkAutoAuth: boolean;
  hardcodedLiveKeyFiles: string[];
  filesScanned: number;
}

const TEST_FILE_PATTERN = /(^|\/)(__tests__|e2e)\/|\.(test|spec)\.[^./]+$/i;

const HARDCODED_LIVE_KEY_PATTERN = /["'`]pcific_live_[A-Za-z0-9_-]{6,}["'`]/;

function hasPcificSdkDependency(cwd: string): boolean {
  const pkgPath = path.join(cwd, "package.json");

  if (!existsSync(pkgPath)) {
    return false;
  }

  try {
    // SAFETY: JSON.parse returns JSON values matching ApiJsonValue.
    const parsed = JSON.parse(readFileSync(pkgPath, "utf8")) as ApiJsonValue;

    if (!isJsonObject(parsed)) {
      return false;
    }

    for (const section of ["dependencies", "devDependencies", "peerDependencies"]) {
      const deps = parsed[section];

      if (isJsonObject(deps) && "@pcific/sdk" in deps) {
        return true;
      }
    }
  } catch {
    return false;
  }

  return false;
}

function readGuideClientPath(cwd: string): string | undefined {
  const guidePath = path.join(cwd, "PCIFIC.md");

  if (!existsSync(guidePath)) {
    return undefined;
  }

  try {
    const content = readFileSync(guidePath, "utf8");
    const match = content.match(/^- Client import: `([^`]+)`/m);
    const raw = match?.[1]?.trim();

    if (!raw || raw.startsWith("@")) {
      return undefined;
    }

    const cleaned = raw.replace(/^\.\//, "");
    const abs = path.resolve(cwd, cleaned);
    const rel = path.relative(path.resolve(cwd), abs);

    if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      return undefined;
    }

    return existsSync(abs) && statSync(abs).isFile() ? abs : undefined;
  } catch {
    return undefined;
  }
}

function isExcludedRelativePath(relPosix: string): boolean {
  if (TEST_FILE_PATTERN.test(relPosix)) {
    return true;
  }

  const segments = relPosix.split("/");

  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i]!;

    if (IGNORED_DIRS.has(seg) || seg.startsWith(".")) {
      return true;
    }
  }

  return false;
}

function listGitCodeFiles(cwd: string): string[] | null {
  try {
    const raw = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 16 * 1024 * 1024,
    });

    const entries = raw.split("\0").filter((entry) => entry.length > 0);

    if (entries.length === 0) {
      return null;
    }

    const seen = new Set<string>();
    const results: string[] = [];

    for (const entry of entries) {
      const posix = entry.replace(/\\/g, "/");

      if (seen.has(posix) || isExcludedRelativePath(posix)) {
        continue;
      }

      seen.add(posix);

      const ext = path.extname(posix).toLowerCase();

      if (!CODE_EXTENSIONS.has(ext)) {
        continue;
      }

      const abs = path.join(cwd, entry);

      if (existsSync(abs)) {
        results.push(abs);
      }
    }

    return results;
  } catch {
    return null;
  }
}

function listFallbackCodeFiles(cwd: string, maxFiles = 5000, maxDepth = 10): string[] {
  const results: string[] = [];

  function walk(dir: string, depth: number): void {
    if (depth > maxDepth || results.length >= maxFiles) {
      return;
    }

    let entries;

    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (results.length >= maxFiles) {
        return;
      }

      const abs = path.join(dir, entry.name);
      const relPosix = path.relative(cwd, abs).replace(/\\/g, "/");

      if (entry.isDirectory()) {
        if (
          !IGNORED_DIRS.has(entry.name) &&
          !entry.name.startsWith(".") &&
          entry.name !== "__tests__" &&
          entry.name !== "e2e"
        ) {
          walk(abs, depth + 1);
        }

        continue;
      }

      if (!entry.isFile() || isExcludedRelativePath(relPosix)) {
        continue;
      }

      const ext = path.extname(entry.name).toLowerCase();

      if (!CODE_EXTENSIONS.has(ext)) {
        continue;
      }

      results.push(abs);
    }
  }

  walk(cwd, 0);

  return results;
}

function scanLocalCodebase(cwd: string): LocalCodeScanResult {
  const gitignorePath = path.join(cwd, ".gitignore");
  let gitignoreExists = false;
  let gitignoreHasEnv = false;

  if (existsSync(gitignorePath)) {
    gitignoreExists = true;
    const content = readFileSync(gitignorePath, "utf8");
    gitignoreHasEnv = content.split(/\r?\n/).some((line) => {
      const trimmed = line.trim();

      if (!trimmed || trimmed.startsWith("#")) {
        return false;
      }

      return (
        trimmed === ".env" ||
        trimmed === "/.env" ||
        trimmed === ".env*" ||
        trimmed === ".env.*" ||
        trimmed === "*.env"
      );
    });
  }

  let localEnvHasLiveKey = false;
  const liveKeyFiles: string[] = [];

  for (const filename of [".env", ".env.local"]) {
    const envPath = path.join(cwd, filename);

    if (existsSync(envPath)) {
      const parsed = parseDotEnv(readFileSync(envPath, "utf8"));
      const liveVal = parsed.get("PCIFIC_LIVE_KEY")?.trim() ?? "";

      if (liveVal && !liveVal.startsWith("<")) {
        localEnvHasLiveKey = true;
        liveKeyFiles.push(filename);
      }
    }
  }

  const hasSdkDep = hasPcificSdkDependency(cwd);
  const guideClientPath = readGuideClientPath(cwd);
  const candidateFiles = listGitCodeFiles(cwd) ?? listFallbackCodeFiles(cwd);

  const orderedFiles: string[] = [];
  const seen = new Set<string>();

  if (guideClientPath) {
    orderedFiles.push(guideClientPath);
    seen.add(path.resolve(guideClientPath));
  }

  for (const filePath of candidateFiles) {
    const resolved = path.resolve(filePath);

    if (!seen.has(resolved)) {
      seen.add(resolved);
      orderedFiles.push(filePath);
    }
  }

  let usesPcificMode = false;
  let usesPcificLiveKey = false;
  let importsPackageSdk = false;
  let callsCreatePcificClient = false;
  const hardcodedLiveKeyFiles: string[] = [];
  let filesScanned = 0;

  for (const filePath of orderedFiles) {
    filesScanned += 1;

    try {
      const text = readFileSync(filePath, "utf8");

      if (text.includes("PCIFIC_MODE")) {
        usesPcificMode = true;
      }

      if (text.includes("PCIFIC_LIVE_KEY")) {
        usesPcificLiveKey = true;
      }

      if (text.includes("@pcific/sdk")) {
        importsPackageSdk = true;
      }

      if (text.includes("createPcificClient")) {
        callsCreatePcificClient = true;
      }

      if (HARDCODED_LIVE_KEY_PATTERN.test(text)) {
        hardcodedLiveKeyFiles.push(path.relative(cwd, filePath).replace(/\\/g, "/"));
      }
    } catch {
      // Ignore unreadable files.
    }
  }

  const usesPackageSdkAutoAuth =
    hasSdkDep &&
    (importsPackageSdk || callsCreatePcificClient) &&
    hardcodedLiveKeyFiles.length === 0;

  return {
    gitignoreExists,
    gitignoreHasEnv,
    localEnvHasLiveKey,
    liveKeyFiles,
    usesPcificMode,
    usesPcificLiveKey,
    usesPackageSdkAutoAuth,
    hardcodedLiveKeyFiles,
    filesScanned,
  };
}

const GO_LIVE_HELP = [
  "Usage: pcific go-live [--no-open] [--base-url <url>] [--json] [--plain]",
  "",
  "Run a production readiness preflight check with your test key, open the PCIFIC",
  "dashboard Keys page for the human owner to create a live key, and print copy-ready",
  "production environment variables and secret commands.",
  "",
  "Never accepts or touches a live API key locally.",
].join("\n");

export async function runGoLiveCommand(
  args: string[],
  options: GoLiveCommandOptions = {},
): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const stdout: CliWritableStream = options.stdout ?? process.stdout;
  const stderr: CliWritableStream = options.stderr ?? process.stderr;

  let jsonFlag = Boolean(options.json) || args.includes("--json");
  let plainFlag = Boolean(options.plain) || args.includes("--plain");
  let noOpenFlag = false;
  let baseUrlFlag: string | undefined;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;

    if (arg === "--help" || arg === "-h") {
      writeOut(stdout, GO_LIVE_HELP);

      return 0;
    }

    if (arg === "--json") {
      jsonFlag = true;
      continue;
    }

    if (arg === "--plain") {
      plainFlag = true;
      continue;
    }

    if (arg === "--no-open") {
      noOpenFlag = true;
      continue;
    }

    if (arg === "--base-url" || arg.startsWith("--base-url=")) {
      const value = arg.startsWith("--base-url=") ? arg.slice("--base-url=".length) : args[i + 1];

      if (!value || (!arg.startsWith("--base-url=") && value.startsWith("-"))) {
        const err = {
          ok: false,
          code: "MISSING_FLAG_VALUE",
          error: "Missing value for --base-url.",
          tryThis: "Pass a URL, for example --base-url https://business.pcific.ai",
        };

        if (jsonFlag) {
          writeOut(stderr, JSON.stringify(err));
        } else {
          writeOut(stderr, `Error [${err.code}]: ${err.error}`);
          writeOut(stderr, `Try this: ${err.tryThis}`);
        }

        return 1;
      }

      if (!arg.startsWith("--base-url=")) {
        i += 1;
      }

      baseUrlFlag = value;
      continue;
    }

    const err = {
      ok: false,
      code: "UNKNOWN_FLAG",
      error: `Unknown argument "${arg}" for pcific go-live.`,
      tryThis: "Run pcific go-live --help to see supported options.",
    };

    if (jsonFlag) {
      writeOut(stderr, JSON.stringify(err));
    } else {
      writeOut(stderr, `Error [${err.code}]: ${err.error}`);
      writeOut(stderr, `Try this: ${err.tryThis}`);
    }

    return 1;
  }

  const keyResult = resolveTestKey(cwd, options.env);

  if (!keyResult.ok) {
    if (jsonFlag) {
      writeOut(stderr, JSON.stringify(keyResult));
    } else {
      writeOut(stderr, `Error [${keyResult.code}]: ${keyResult.error}`);
      writeOut(stderr, `Try this: ${keyResult.tryThis}`);
    }

    return 1;
  }

  let baseUrl: string;

  try {
    baseUrl = normalizeBaseUrl(
      baseUrlFlag ?? options.baseUrl ?? keyResult.baseUrl ?? DEFAULT_BASE_URL,
    );
  } catch (err) {
    if (err instanceof BaseUrlError) {
      if (jsonFlag) {
        writeOut(
          stderr,
          JSON.stringify({
            ok: false,
            code: err.code,
            error: err.message,
            tryThis: err.tryThis,
          }),
        );
      } else {
        writeOut(stderr, `Error [${err.code}]: ${err.message}`);
        writeOut(stderr, `Try this: ${err.tryThis}`);
      }

      return 1;
    }

    throw err;
  }

  const dashboardKeysUrl = `${baseUrl}/dashboard/keys`;
  const checks: GoLiveCheck[] = [];

  let marketplaceId: string | undefined = keyResult.marketplaceId;
  let marketplaceName: string | undefined;
  let keyFailed = false;

  try {
    const keyRes = await callPcificTestApi({
      method: "GET",
      path: "/api/v1/key",
      baseUrl,
      apiKey: keyResult.apiKey,
      fetchFn: options.fetch,
    });

    if (!keyRes.ok) {
      keyFailed = true;
      const err = keyRes.error ?? formatApiError(keyRes.status, keyRes.body, keyRes.requestId);
      checks.push({
        id: "test-key",
        label: "Test API key & shop identity",
        status: "fail",
        detail: `${err.code}: ${err.error}`,
        tryThis: err.tryThis,
      });
    } else {
      const body = isJsonObject(keyRes.body) ? keyRes.body : {};
      const mp = isJsonObject(body.marketplace) ? body.marketplace : undefined;

      if (mp && isJsonString(mp.id) && mp.id) {
        marketplaceId = mp.id;
      }

      if (mp && isJsonString(mp.name) && mp.name) {
        marketplaceName = mp.name;
      }

      const shopLabel = marketplaceName
        ? `${marketplaceName} (${marketplaceId ?? "id unknown"})`
        : marketplaceId
          ? `shop ${marketplaceId}`
          : "whole-business key (all shops)";

      checks.push({
        id: "test-key",
        label: "Test API key & shop identity",
        status: "pass",
        detail: `Valid test key (${String(body.prefix ?? "pcific_test_***")}) for ${shopLabel}.`,
      });
    }
  } catch (err) {
    keyFailed = true;
    checks.push({
      id: "test-key",
      label: "Test API key & shop identity",
      status: "fail",
      detail: `Network error calling /api/v1/key: ${err instanceof Error ? err.message : String(err)}`,
      tryThis: `Check your connection to ${baseUrl} and re-run \`pcific go-live\`.`,
    });
  }

  if (!keyFailed) {
    try {
      const catRes = await callPcificTestApi({
        method: "GET",
        path: "/api/v1/catalogue/status",
        baseUrl,
        apiKey: keyResult.apiKey,
        query: marketplaceId ? [["marketplaceId", marketplaceId]] : [],
        fetchFn: options.fetch,
      });

      if (!catRes.ok) {
        const err = catRes.error ?? formatApiError(catRes.status, catRes.body, catRes.requestId);
        checks.push({
          id: "catalogue",
          label: "Published listing schema",
          status: "warn",
          detail: `Could not verify catalogue status (${err.code}: ${err.error}).`,
          tryThis: "Run `npx pcific schema push --publish` if you use Orbit or Safeguard.",
        });
      } else {
        const body = isJsonObject(catRes.body) ? catRes.body : {};
        const catalogue = isJsonObject(body.catalogue) ? body.catalogue : {};
        const status = isJsonString(catalogue.status) ? catalogue.status : "none";
        const version = catalogue.version;
        const entryCount = isJsonNumber(catalogue.entryCount) ? catalogue.entryCount : 0;

        if (status === "published" && version !== null && version !== undefined) {
          checks.push({
            id: "catalogue",
            label: "Published listing schema",
            status: "pass",
            detail: `Published schema v${String(version)} active with ${entryCount} categor${entryCount === 1 ? "y" : "ies"}.`,
          });
        } else {
          checks.push({
            id: "catalogue",
            label: "Published listing schema",
            status: "warn",
            detail: "No listing schema version has been published yet.",
            tryThis: "Run `npx pcific schema push --publish` before switching Orbit or Safeguard live.",
          });
        }
      }
    } catch (err) {
      checks.push({
        id: "catalogue",
        label: "Published listing schema",
        status: "warn",
        detail: `Could not reach /api/v1/catalogue/status: ${err instanceof Error ? err.message : String(err)}`,
        tryThis: "Run `npx pcific schema push --publish` to verify your listing schema.",
      });
    }

    try {
      const whRes = await callPcificTestApi({
        method: "GET",
        path: "/api/v1/webhooks",
        baseUrl,
        apiKey: keyResult.apiKey,
        query: marketplaceId ? [["marketplaceId", marketplaceId]] : [],
        fetchFn: options.fetch,
      });

      if (!whRes.ok) {
        checks.push({
          id: "webhooks",
          label: "Webhook endpoints",
          status: "info",
          detail: `Skipped (HTTP ${whRes.status}; optional unless you receive async events).`,
          tryThis:
            "Create live webhook receivers in Dashboard > Webhooks if you use async notifications.",
        });
      } else {
        const body = isJsonObject(whRes.body) ? whRes.body : {};
        const endpoints = Array.isArray(body.endpoints) ? body.endpoints : [];
        const liveCount = endpoints.filter((ep) => isJsonObject(ep) && ep.test === false).length;
        const testCount = endpoints.filter((ep) => isJsonObject(ep) && ep.test === true).length;

        if (liveCount > 0) {
          checks.push({
            id: "webhooks",
            label: "Webhook endpoints",
            status: "pass",
            detail: `${liveCount} live endpoint${liveCount === 1 ? "" : "s"} and ${testCount} test endpoint${testCount === 1 ? "" : "s"} configured.`,
          });
        } else if (testCount > 0) {
          checks.push({
            id: "webhooks",
            label: "Webhook endpoints",
            status: "info",
            detail: `${testCount} test endpoint${testCount === 1 ? "" : "s"} configured, 0 live endpoints (optional; polling also works).`,
            tryThis:
              "Add your production HTTPS receiver in Dashboard > Webhooks if you rely on webhooks.",
          });
        } else {
          checks.push({
            id: "webhooks",
            label: "Webhook endpoints",
            status: "info",
            detail: "No webhook endpoints configured yet (optional; polling remains available).",
          });
        }
      }
    } catch {
      checks.push({
        id: "webhooks",
        label: "Webhook endpoints",
        status: "info",
        detail: "Could not check webhooks (optional; verify in Dashboard > Webhooks if needed).",
      });
    }
  }

  const scan = scanLocalCodebase(cwd);

  if (scan.gitignoreHasEnv) {
    checks.push({
      id: "gitignore",
      label: ".gitignore protects .env",
      status: "pass",
      detail: ".gitignore excludes .env so secrets are not committed.",
    });
  } else {
    checks.push({
      id: "gitignore",
      label: ".gitignore protects .env",
      status: "warn",
      detail: scan.gitignoreExists
        ? ".gitignore does not list .env."
        : "No .gitignore file found in this directory.",
      tryThis: "Add `.env` to `.gitignore` so API keys are never committed to git.",
    });
  }

  if (scan.localEnvHasLiveKey) {
    const filesLabel = scan.liveKeyFiles.length > 0 ? scan.liveKeyFiles.join(" and ") : ".env";
    checks.push({
      id: "local-live-key",
      label: "No live key in local .env",
      status: "warn",
      detail: `PCIFIC_LIVE_KEY appears to be set in your local ${filesLabel} file.`,
      tryThis:
        `Remove PCIFIC_LIVE_KEY from local ${filesLabel} and store it only in your hosting provider's production secrets.`,
    });
  } else {
    checks.push({
      id: "local-live-key",
      label: "No live key in local .env",
      status: "pass",
      detail: "Local .env and .env.local stay test-key-only.",
    });
  }

  if (scan.hardcodedLiveKeyFiles.length > 0) {
    checks.push({
      id: "codebase-key-selection",
      label: "Codebase key selection (PCIFIC_MODE / PCIFIC_LIVE_KEY)",
      status: "warn",
      detail: `Found a hardcoded pcific_live_ literal in ${scan.hardcodedLiveKeyFiles.join(", ")} (${scan.filesScanned} files checked).`,
      tryThis:
        "Remove hardcoded live API keys from source code and let createPcificClient() read PCIFIC_MODE, PCIFIC_TEST_KEY, and PCIFIC_LIVE_KEY from environment variables.",
    });
  } else if (scan.usesPackageSdkAutoAuth) {
    checks.push({
      id: "codebase-key-selection",
      label: "Codebase key selection (PCIFIC_MODE / PCIFIC_LIVE_KEY)",
      status: "pass",
      detail: `Uses @pcific/sdk (createPcificClient), which resolves PCIFIC_MODE, PCIFIC_TEST_KEY, and PCIFIC_LIVE_KEY automatically (${scan.filesScanned} files checked).`,
    });
  } else if (scan.usesPcificMode && scan.usesPcificLiveKey) {
    checks.push({
      id: "codebase-key-selection",
      label: "Codebase key selection (PCIFIC_MODE / PCIFIC_LIVE_KEY)",
      status: "pass",
      detail: `Found PCIFIC_MODE and PCIFIC_LIVE_KEY references in your codebase (${scan.filesScanned} files checked).`,
    });
  } else {
    const missing: string[] = [];

    if (!scan.usesPcificMode) {
      missing.push("PCIFIC_MODE");
    }

    if (!scan.usesPcificLiveKey) {
      missing.push("PCIFIC_LIVE_KEY");
    }

    checks.push({
      id: "codebase-key-selection",
      label: "Codebase key selection (PCIFIC_MODE / PCIFIC_LIVE_KEY)",
      status: "warn",
      detail: `Did not find ${missing.join(" and ")} in scanned source files (${scan.filesScanned} files checked).`,
      tryThis:
        "Select between PCIFIC_TEST_KEY and PCIFIC_LIVE_KEY using PCIFIC_MODE (defaulting to test outside production).",
    });
  }

  const runtimeEnv: EnvRecord = options.env ?? process.env;

  const shouldOpenBrowser =
    !keyFailed &&
    !noOpenFlag &&
    !jsonFlag &&
    !plainFlag &&
    !isHeadlessEnv(runtimeEnv, stdout, Boolean(options.openBrowser));

  let browserOpened = false;

  if (shouldOpenBrowser) {
    const opener = options.openBrowser ?? defaultOpenBrowser;
    browserOpened = await opener(dashboardKeysUrl);
  }

  const envVars: GoLiveEnvVars = {
    PCIFIC_MODE: "live",
    PCIFIC_LIVE_KEY: "<paste from dashboard>",
  };

  if (marketplaceId) {
    envVars.PCIFIC_MARKETPLACE_ID = marketplaceId;
  }

  const mpVercel = marketplaceId
    ? `\n  vercel env add PCIFIC_MARKETPLACE_ID production  # ${marketplaceId}`
    : "";

  const mpWrangler = marketplaceId
    ? `\n  wrangler secret put PCIFIC_MARKETPLACE_ID  # ${marketplaceId}`
    : "";

  const mpFly = marketplaceId ? ` PCIFIC_MARKETPLACE_ID="${marketplaceId}"` : "";
  const mpRailway = marketplaceId ? ` --set "PCIFIC_MARKETPLACE_ID=${marketplaceId}"` : "";

  const hostCommands = {
    vercel: `vercel env add PCIFIC_MODE production  # live\n  vercel env add PCIFIC_LIVE_KEY production${mpVercel}`,
    cloudflareWorkers: `wrangler secret put PCIFIC_MODE  # live\n  wrangler secret put PCIFIC_LIVE_KEY${mpWrangler}`,
    fly: `fly secrets set PCIFIC_MODE=live PCIFIC_LIVE_KEY="<paste from dashboard>"${mpFly}`,
    railway: `railway variables --set "PCIFIC_MODE=live" --set "PCIFIC_LIVE_KEY=<paste from dashboard>"${mpRailway}`,
  };

  const ready = !checks.some((check) => check.status === "fail");

  if (jsonFlag) {
    let marketplace: GoLiveMarketplaceSummary | null = null;

    if (marketplaceId) {
      marketplace = { id: marketplaceId };

      if (marketplaceName) {
        marketplace.name = marketplaceName;
      }
    }

    writeOut(
      stdout,
      JSON.stringify({
        ready,
        checks,
        marketplace,
        dashboardUrl: dashboardKeysUrl,
        browserOpened,
        envVars,
        hostCommands,
      }),
    );

    return keyFailed ? 1 : 0;
  }

  writeOut(stdout, "PCIFIC Go-Live Preflight");
  writeOut(stdout, "");

  for (const check of checks) {
    const tag =
      check.status === "pass"
        ? "[PASS]"
        : check.status === "warn"
          ? "[WARN]"
          : check.status === "fail"
            ? "[FAIL]"
            : "[INFO]";

    writeOut(stdout, `${tag} ${check.label}: ${check.detail}`);

    if (check.tryThis) {
      writeOut(stdout, `       Next: ${check.tryThis}`);
    }
  }

  if (keyFailed) {
    return 1;
  }

  writeOut(stdout, "");
  writeOut(
    stdout,
    "Create your live key in the PCIFIC dashboard (keep it out of AI chat and local .env):",
  );
  writeOut(stdout, `  ${dashboardKeysUrl}`);

  if (browserOpened) {
    writeOut(stdout, "  Opened in your browser.");
  }

  writeOut(stdout, "");
  writeOut(stdout, "Production environment variables:");

  for (const [key, value] of Object.entries(envVars)) {
    writeOut(stdout, `  ${key}=${value}`);
  }

  writeOut(stdout, "");
  writeOut(stdout, "Set production secrets in your host:");
  writeOut(stdout, "  Vercel:");
  writeOut(stdout, `  ${hostCommands.vercel}`);
  writeOut(stdout, "  Cloudflare Workers:");
  writeOut(stdout, `  ${hostCommands.cloudflareWorkers}`);
  writeOut(stdout, "  Fly.io:");
  writeOut(stdout, `  ${hostCommands.fly}`);
  writeOut(stdout, "  Railway:");
  writeOut(stdout, `  ${hostCommands.railway}`);

  return 0;
}

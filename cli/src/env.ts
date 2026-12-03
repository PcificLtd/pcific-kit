import { randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import path from "node:path";

export const DEFAULT_BASE_URL = "https://business.pcific.ai";

export class CliError extends Error {
  readonly code: string;
  readonly tryThis: string;

  constructor(message: string, options: { code?: string; tryThis: string }) {
    super(message);
    this.name = "CliError";
    this.code = options.code ?? "PCIFIC_CLI_ERROR";
    this.tryThis = options.tryThis;
  }
}

export interface GitignoreResult {
  status: "already-ignored" | "added" | "created";
  path: string;
}

export interface ResolveCliConfigFlags {
  baseUrl?: string;
  env?: Record<string, string | undefined>;
  allowReplaceDotEnvLiveKey?: boolean;
}

export interface ResolvedCliConfig {
  baseUrl: string;
  testKey?: string;
  testKeySource?: "process.env" | ".env" | ".env.local";
  marketplaceId?: string;
  mode: string;
  envFileExists: boolean;
  envFilePath: string;
  liveKeyPresent: boolean;
}

export interface ReadEnvFileOptions {
  includeLocal?: boolean;
}

const VALID_ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

function nonEmpty(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : undefined;
}

function unquoteEnvValue(raw: string): string {
  const trimmed = raw.trim();

  if (trimmed.startsWith('"')) {
    let result = "";

    for (let i = 1; i < trimmed.length; i += 1) {
      const ch = trimmed[i]!;

      if (ch === "\\" && i + 1 < trimmed.length) {
        const next = trimmed[i + 1]!;

        if (next === "n") result += "\n";
        else if (next === "r") result += "\r";
        else if (next === '"') result += '"';
        else if (next === "\\") result += "\\";
        else result += `\\${next}`;

        i += 1;

        continue;
      }

      if (ch === '"') {
        return result;
      }

      result += ch;
    }

    return result;
  }

  if (trimmed.startsWith("'")) {
    const closeIndex = trimmed.indexOf("'", 1);

    if (closeIndex !== -1) {
      return trimmed.slice(1, closeIndex);
    }

    return trimmed.slice(1);
  }

  const hashIndex = trimmed.indexOf("#");

  return (hashIndex === -1 ? trimmed : trimmed.slice(0, hashIndex)).trim();
}

function formatEnvValue(value: string): string {
  if (/[\r\n\0]/.test(value)) {
    throw new CliError("Environment value cannot contain newline or NUL characters.", {
      code: "INVALID_ENV_VALUE",
      tryThis: "Provide a single-line plain text value for .env entries.",
    });
  }

  if (/[\s#'"\\]/.test(value)) {
    const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

    return `"${escaped}"`;
  }

  return value;
}

function parseEnvLineKey(line: string): string | null {
  const trimmed = line.trim();

  if (!trimmed || trimmed.startsWith("#")) return null;
  const withoutExport = /^export\s+/.test(trimmed) ? trimmed.replace(/^export\s+/, "") : trimmed;
  const eqIndex = withoutExport.indexOf("=");

  if (eqIndex <= 0) return null;
  const key = withoutExport.slice(0, eqIndex).trim();

  return VALID_ENV_KEY.test(key) ? key : null;
}

export interface EnvEntries {
  [key: string]: string;
}

function parseEnvText(content: string): EnvEntries {
  const result: EnvEntries = {};

  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();

    if (!trimmed || trimmed.startsWith("#")) continue;
    const withoutExport = /^export\s+/.test(trimmed) ? trimmed.replace(/^export\s+/, "") : trimmed;
    const eqIndex = withoutExport.indexOf("=");

    if (eqIndex <= 0) continue;
    const key = withoutExport.slice(0, eqIndex).trim();

    if (!VALID_ENV_KEY.test(key)) continue;
    const rawValue = withoutExport.slice(eqIndex + 1);
    result[key] = unquoteEnvValue(rawValue);
  }

  return result;
}

/**
 * Parses `.env` (and `.env.local` by default, where `.env.local` overrides `.env`)
 * into a plain key-value map without executing anything.
 * Returns an empty object when neither file exists.
 */
export function readEnvFile(cwd: string, options: ReadEnvFileOptions = {}): EnvEntries {
  const includeLocal = options.includeLocal ?? true;
  const result: EnvEntries = {};
  const fileNames = includeLocal ? [".env", ".env.local"] : [".env"];

  for (const fileName of fileNames) {
    const envPath = path.join(cwd, fileName);

    if (!existsSync(envPath)) continue;
    const parsed = parseEnvText(readFileSync(envPath, "utf8"));

    for (const [key, value] of Object.entries(parsed)) {
      result[key] = value;
    }
  }

  return result;
}

/**
 * Merges `.env`, `.env.local` (overrides `.env`), and `processEnv` (highest precedence).
 */
export function readMergedProjectEnv(
  cwd: string,
  processEnv: Record<string, string | undefined> = process.env,
): EnvEntries {
  const merged: EnvEntries = { ...readEnvFile(cwd) };

  for (const [key, value] of Object.entries(processEnv)) {
    if (value !== undefined) {
      merged[key] = value;
    }
  }

  return merged;
}

/**
 * Throws a clear error if a live API key (`pcific_live_...`) is ever handed to CLI or MCP tooling.
 */
export function assertTestKeyOnly(key: string): void {
  if (key.trim().startsWith("pcific_live_")) {
    throw new CliError(
      "Refused to use a live PCIFIC API key (pcific_live_...) in the CLI.",
      {
        code: "LIVE_KEY_NOT_ALLOWED",
        tryThis:
          "Use a test key (pcific_test_...) in PCIFIC_TEST_KEY for local development, CLI, and MCP. Keep your live key only in your production server settings.",
      },
    );
  }
}

/**
 * Atomically updates, appends, or deletes (`null`) keys in `.env` using a private `0600` temporary file.
 * Preserves all unrelated lines and comments intact.
 */
export function writeEnvKeysAtomically(
  cwd: string,
  entries: Record<string, string | null | undefined>,
): string {
  const normalizedEntries = new Map<string, string>();
  const keysToDelete = new Set<string>();

  for (const [key, value] of Object.entries(entries)) {
    if (value === undefined) continue;

    if (!VALID_ENV_KEY.test(key)) {
      throw new CliError(`Invalid environment variable name "${key}".`, {
        code: "INVALID_ENV_KEY",
        tryThis: "Use uppercase letters, digits, and underscores such as PCIFIC_TEST_KEY.",
      });
    }

    if (value === null) {
      keysToDelete.add(key);

      continue;
    }

    if (key === "PCIFIC_TEST_KEY") {
      assertTestKeyOnly(value);
    }

    normalizedEntries.set(key, formatEnvValue(value));
  }

  const envPath = path.join(cwd, ".env");
  const existingContent = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  const existingLines = existingContent.length > 0 ? existingContent.split(/\r?\n/) : [];

  if (existingLines.length > 0 && existingLines[existingLines.length - 1] === "") {
    existingLines.pop();
  }

  const seenKeys = new Set<string>();
  const nextLines: string[] = [];

  for (const line of existingLines) {
    const key = parseEnvLineKey(line);

    if (key && keysToDelete.has(key)) {
      continue;
    }

    if (key && normalizedEntries.has(key)) {
      if (!seenKeys.has(key)) {
        nextLines.push(`${key}=${normalizedEntries.get(key)!}`);
        seenKeys.add(key);
      }

      continue;
    }

    nextLines.push(line);
  }

  for (const [key, value] of normalizedEntries.entries()) {
    if (!seenKeys.has(key)) {
      nextLines.push(`${key}=${value}`);
    }
  }

  const output = nextLines.length > 0 ? `${nextLines.join("\n")}\n` : "";
  const tempPath = path.join(cwd, `.env.pcific.${randomBytes(6).toString("hex")}.tmp`);
  let fd: number | null = null;

  try {
    fd = openSync(tempPath, "wx", 0o600);
    writeSync(fd, output, 0, "utf8");
    closeSync(fd);
    fd = null;
    chmodSync(tempPath, 0o600);
    renameSync(tempPath, envPath);
    chmodSync(envPath, 0o600);
  } catch (failure) {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // Ignore close error during cleanup.
      }
    }

    try {
      if (existsSync(tempPath)) unlinkSync(tempPath);
    } catch {
      // Ignore temp cleanup error.
    }

    throw failure;
  }

  return envPath;
}

function gitignoreCoversEnv(content: string): boolean {
  let ignored = false;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith("#")) continue;

    if (line === "!.env" || line === "!/.env") {
      ignored = false;

      continue;
    }

    if (
      line === ".env" ||
      line === "/.env" ||
      line === "**/.env" ||
      line === ".env*" ||
      line === "/.env*" ||
      line === "*.env"
    ) {
      ignored = true;
    }
  }

  return ignored;
}

/**
 * Ensures `.env` is ignored in `.gitignore`. Creates or updates `.gitignore` if needed.
 */
export function ensureEnvGitignored(cwd: string): GitignoreResult {
  const gitignorePath = path.join(cwd, ".gitignore");

  if (existsSync(gitignorePath)) {
    const content = readFileSync(gitignorePath, "utf8");

    if (gitignoreCoversEnv(content)) {
      return { status: "already-ignored", path: gitignorePath };
    }

    const prefix = content.length === 0 || content.endsWith("\n") ? "" : "\n";
    writeFileSync(gitignorePath, `${content}${prefix}.env\n`, "utf8");

    return { status: "added", path: gitignorePath };
  }

  writeFileSync(gitignorePath, ".env\n", "utf8");

  return { status: "created", path: gitignorePath };
}

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;

  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CliError(`Invalid base URL "${trimmed}".`, {
      code: "INVALID_BASE_URL",
      tryThis: `Pass a full http(s) URL such as "${DEFAULT_BASE_URL}" with --base-url or PCIFIC_BASE_URL.`,
    });
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new CliError(`Unsupported base URL protocol "${parsed.protocol}".`, {
      code: "INVALID_BASE_URL",
      tryThis: `Use an https:// or http:// URL such as "${DEFAULT_BASE_URL}".`,
    });
  }

  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
}

/**
 * Resolves CLI configuration from flags, process environment, and `.env`.
 * Always rejects live keys (`pcific_live_...`).
 */
export function resolveCliConfig(
  cwd: string,
  flags: ResolveCliConfigFlags = {},
): ResolvedCliConfig {
  const env = flags.env ?? process.env;
  const envFilePath = path.join(cwd, ".env");
  const localEnvPath = path.join(cwd, ".env.local");
  const envFileExists = existsSync(envFilePath) || existsSync(localEnvPath);
  const dotEnv = readEnvFile(cwd, { includeLocal: false });
  const localEnv = existsSync(localEnvPath) ? parseEnvText(readFileSync(localEnvPath, "utf8")) : {};
  const envFile: EnvEntries = { ...dotEnv, ...localEnv };

  const rawBaseUrl =
    nonEmpty(flags.baseUrl) ??
    nonEmpty(env.PCIFIC_BASE_URL) ??
    nonEmpty(envFile.PCIFIC_BASE_URL) ??
    DEFAULT_BASE_URL;

  const baseUrl = normalizeBaseUrl(rawBaseUrl);

  const procTestKey = nonEmpty(env.PCIFIC_TEST_KEY);
  const localTestKey = nonEmpty(localEnv.PCIFIC_TEST_KEY);
  const dotTestKey = nonEmpty(dotEnv.PCIFIC_TEST_KEY);
  const testKey = procTestKey ?? localTestKey ?? dotTestKey;

  const testKeySource = procTestKey
    ? "process.env"
    : localTestKey
      ? ".env.local"
      : dotTestKey
        ? ".env"
        : undefined;

  let effectiveTestKey = testKey;

  if (effectiveTestKey) {
    if (
      flags.allowReplaceDotEnvLiveKey &&
      testKeySource === ".env" &&
      effectiveTestKey.startsWith("pcific_live_")
    ) {
      effectiveTestKey = undefined;
    } else {
      assertTestKeyOnly(effectiveTestKey);
    }
  }

  const marketplaceId =
    nonEmpty(env.PCIFIC_MARKETPLACE_ID) ?? nonEmpty(envFile.PCIFIC_MARKETPLACE_ID);

  const mode = nonEmpty(env.PCIFIC_MODE) ?? nonEmpty(envFile.PCIFIC_MODE) ?? "test";
  const liveKeyPresent = Boolean(nonEmpty(env.PCIFIC_LIVE_KEY) ?? nonEmpty(envFile.PCIFIC_LIVE_KEY));

  return {
    baseUrl,
    testKey: effectiveTestKey,
    testKeySource: effectiveTestKey ? testKeySource : undefined,
    marketplaceId,
    mode,
    envFileExists,
    envFilePath,
    liveKeyPresent,
  };
}

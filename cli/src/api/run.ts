import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  findOperation,
  isJsonObject,
  isJsonString,
  loadOpenApiCatalog,
  type ApiJsonObject,
  type ApiJsonValue,
  type JsonSchema,
  type OpenApiOperation,
} from "./catalog.js";
import type { CliWritableStream } from "./search.js";

export const CLI_USER_AGENT = "pcific-cli/0.2.0";

export const DEFAULT_BASE_URL = "https://business.pcific.ai";

export type EnvRecord = { [key: string]: string | undefined };

export interface PcificRequestHeaders {
  Authorization: string;
  Accept: string;
  "User-Agent": string;
  "Idempotency-Key"?: string;
  "Content-Type"?: string;
}

export class BaseUrlError extends Error {
  readonly code = "INVALID_BASE_URL";
  readonly tryThis: string;

  constructor(message: string, tryThis: string) {
    super(message);
    this.name = "BaseUrlError";
    this.tryThis = tryThis;
  }
}

export interface ApiCommandOptions {
  cwd?: string;
  baseUrl?: string;
  plain?: boolean;
  json?: boolean;
  openapiPath?: string;
  env?: EnvRecord;
  fetch?: typeof globalThis.fetch;
  stdin?: NodeJS.ReadableStream;
  stdout?: CliWritableStream;
  stderr?: CliWritableStream;
}

export type ResolvedTestKey =
  | {
      ok: true;
      apiKey: string;
      marketplaceId?: string;
      baseUrl?: string;
    }
  | {
      ok: false;
      code: string;
      error: string;
      tryThis: string;
    };

export interface StructuredApiProblem {
  path?: string;
  problem?: string;
  tryThis?: string;
}

export interface StructuredApiError {
  status: number;
  code: string;
  error: string;
  tryThis: string;
  problems?: StructuredApiProblem[];
  requestId?: string;
}

export interface PcificApiCallResult {
  ok: boolean;
  status: number;
  url: string;
  method: string;
  headers: PcificRequestHeaders;
  requestId?: string;
  body: ApiJsonValue;
  rawText: string;
  error?: StructuredApiError;
}

export function isStreamTty(stream: CliWritableStream): boolean {
  return Boolean(stream.isTTY);
}

export function redactSecrets(text: string): string {
  return text
    .replace(
      /\bpcific_(test|live)_(?!safeguard\b|orbit\b|ask\b|message_check\b|pixel_trace\b|dispute_pack\b)[A-Za-z0-9_-]{6,}/g,
      "pcific_$1_***",
    )
    .replace(/whsec_[A-Za-z0-9_-]+/g, "whsec_***");
}

export function normalizeBaseUrl(raw?: string): string {
  const value = (raw ?? DEFAULT_BASE_URL).trim();

  if (!value) {
    return DEFAULT_BASE_URL;
  }

  let parsed: URL;

  try {
    parsed = new URL(value);
  } catch {
    throw new BaseUrlError(
      `Invalid base URL "${value}".`,
      `Pass a full http:// or https:// URL such as "${DEFAULT_BASE_URL}" with --base-url or PCIFIC_BASE_URL.`,
    );
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new BaseUrlError(
      `Unsupported base URL protocol "${parsed.protocol}". Only http:// and https:// are allowed.`,
      `Use an https:// or http:// URL such as "${DEFAULT_BASE_URL}" with --base-url or PCIFIC_BASE_URL.`,
    );
  }

  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
}

function parseEnvValue(rawValue: string): string {
  const trimmed = rawValue.trim();

  if (trimmed.length === 0) {
    return "";
  }

  const quote = trimmed[0];

  if (quote === '"' || quote === "'") {
    let out = "";

    for (let i = 1; i < trimmed.length; i += 1) {
      const ch = trimmed[i]!;

      if (quote === '"' && ch === "\\" && i + 1 < trimmed.length) {
        const next = trimmed[i + 1]!;

        if (next === "n") out += "\n";
        else if (next === "r") out += "\r";
        else if (next === "t") out += "\t";
        else out += next;

        i += 1;
        continue;
      }

      if (ch === quote) {
        return out;
      }

      out += ch;
    }

    return out;
  }

  const commentIdx = trimmed.indexOf("#");

  return commentIdx === -1 ? trimmed : trimmed.slice(0, commentIdx).trim();
}

export function parseDotEnv(raw: string): Map<string, string> {
  const result = new Map<string, string>();

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();

    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const line = trimmed.startsWith("export ") ? trimmed.slice("export ".length).trim() : trimmed;
    const eqIndex = line.indexOf("=");

    if (eqIndex <= 0) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();

    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }

    const value = parseEnvValue(line.slice(eqIndex + 1));
    result.set(key, value);
  }

  return result;
}

export function readMergedEnv(cwd: string, envOverride?: EnvRecord): Map<string, string> {
  const merged = new Map<string, string>();

  for (const filename of [".env", ".env.local"]) {
    const envFilePath = path.join(cwd, filename);

    if (existsSync(envFilePath)) {
      for (const [key, value] of parseDotEnv(readFileSync(envFilePath, "utf8"))) {
        merged.set(key, value);
      }
    }
  }

  const baseEnv: EnvRecord = envOverride ?? process.env;

  for (const [key, value] of Object.entries(baseEnv)) {
    if (value !== undefined) {
      merged.set(key, value);
    }
  }

  return merged;
}

export function resolveTestKey(cwd: string, envOverride?: EnvRecord): ResolvedTestKey {
  const merged = readMergedEnv(cwd, envOverride);
  const testKey = merged.get("PCIFIC_TEST_KEY")?.trim();
  const apiKey = merged.get("PCIFIC_API_KEY")?.trim();
  const liveKey = merged.get("PCIFIC_LIVE_KEY")?.trim();
  const marketplaceId = merged.get("PCIFIC_MARKETPLACE_ID")?.trim() || undefined;
  const baseUrl = merged.get("PCIFIC_BASE_URL")?.trim() || undefined;

  if (testKey) {
    if (testKey.startsWith("pcific_live_")) {
      return {
        ok: false,
        code: "LIVE_KEY_REFUSED",
        error:
          "Refusing to run with a live API key (pcific_live_***). The PCIFIC CLI only uses test keys.",
        tryThis:
          "Put a test key (pcific_test_...) in PCIFIC_TEST_KEY or run `npx pcific init` to link one. Keep live keys only in your hosting provider's production secrets.",
      };
    }

    if (!testKey.startsWith("pcific_test_")) {
      return {
        ok: false,
        code: "INVALID_TEST_KEY_FORMAT",
        error: "PCIFIC_TEST_KEY does not start with pcific_test_.",
        tryThis:
          "Set PCIFIC_TEST_KEY to a valid test key starting with pcific_test_, or run `npx pcific init` to link a new test key.",
      };
    }

    return { ok: true, apiKey: testKey, marketplaceId, baseUrl };
  }

  if (apiKey) {
    if (apiKey.startsWith("pcific_live_")) {
      return {
        ok: false,
        code: "LIVE_KEY_REFUSED",
        error:
          "Refusing to run with a live API key in PCIFIC_API_KEY (pcific_live_***). The PCIFIC CLI only uses test keys.",
        tryThis:
          "Store your test key in PCIFIC_TEST_KEY (starting with pcific_test_) and keep live keys only in your production host's secret manager.",
      };
    }

    if (apiKey.startsWith("pcific_test_")) {
      return { ok: true, apiKey, marketplaceId, baseUrl };
    }
  }

  if (liveKey) {
    return {
      ok: false,
      code: "LIVE_KEY_REFUSED",
      error:
        "Only PCIFIC_LIVE_KEY is set, and the PCIFIC CLI refuses to use live keys to prevent accidental production charges or changes.",
      tryThis:
        "Run `npx pcific init` to link a test key into .env as PCIFIC_TEST_KEY, then re-run this command.",
    };
  }

  return {
    ok: false,
    code: "MISSING_TEST_KEY",
    error: "No PCIFIC_TEST_KEY was found in your environment or .env file.",
    tryThis:
      "Run `npx pcific init` to link a test key into .env, or export PCIFIC_TEST_KEY=pcific_test_... and try again.",
  };
}

export function formatApiError(
  status: number,
  body: ApiJsonValue,
  requestIdHeader?: string,
): StructuredApiError {
  if (isJsonObject(body)) {
    const code = isJsonString(body.code) ? body.code : `HTTP_${status}`;

    const error = isJsonString(body.error)
      ? redactSecrets(body.error)
      : `PCIFIC API returned HTTP ${status}.`;

    const tryThis = isJsonString(body.tryThis)
      ? redactSecrets(body.tryThis)
      : "Check your parameters, permissions, and base URL, then try again.";

    const requestId = isJsonString(body.requestId) ? body.requestId : requestIdHeader;
    const problems: StructuredApiProblem[] = [];

    if (Array.isArray(body.problems)) {
      for (const entry of body.problems) {
        if (!isJsonObject(entry)) {
          continue;
        }

        const item: StructuredApiProblem = {};

        if (isJsonString(entry.path)) {
          item.path = entry.path;
        }

        if (isJsonString(entry.problem)) {
          item.problem = redactSecrets(entry.problem);
        }

        if (isJsonString(entry.tryThis)) {
          item.tryThis = redactSecrets(entry.tryThis);
        }

        problems.push(item);
      }
    }

    const structured: StructuredApiError = {
      status,
      code,
      error,
      tryThis,
    };

    if (problems.length > 0) {
      structured.problems = problems;
    }

    if (requestId) {
      structured.requestId = requestId;
    }

    return structured;
  }

  const fallback: StructuredApiError = {
    status,
    code: `HTTP_${status}`,
    error:
      isJsonString(body) && body.trim()
        ? redactSecrets(body.trim())
        : `PCIFIC API returned HTTP ${status}.`,
    tryThis: "Inspect the status code and retry once the underlying issue is fixed.",
  };

  if (requestIdHeader) {
    fallback.requestId = requestIdHeader;
  }

  return fallback;
}

export function buildQueryString(entries: ReadonlyArray<[string, string]>): string {
  if (entries.length === 0) {
    return "";
  }

  const params = new URLSearchParams();

  for (const [key, value] of entries) {
    params.set(key, value);
  }

  return `?${params.toString()}`;
}

export async function callPcificTestApi(params: {
  method: string;
  path: string;
  baseUrl: string;
  apiKey: string;
  query?: ReadonlyArray<[string, string]>;
  body?: ApiJsonValue;
  idempotencyKey?: string;
  fetchFn?: typeof globalThis.fetch;
}): Promise<PcificApiCallResult> {
  if (params.apiKey.startsWith("pcific_live_")) {
    throw new Error("Refusing to call PCIFIC API with a live key.");
  }

  const fetchImpl = params.fetchFn ?? globalThis.fetch;
  const method = params.method.toUpperCase();
  const queryString = buildQueryString(params.query ?? []);
  const url = `${normalizeBaseUrl(params.baseUrl)}${params.path}${queryString}`;

  const headers: PcificRequestHeaders = {
    Authorization: `Bearer ${params.apiKey}`,
    Accept: "application/json",
    "User-Agent": CLI_USER_AGENT,
  };

  if (method !== "GET") {
    headers["Idempotency-Key"] = params.idempotencyKey ?? randomUUID();
  }

  const fetchHeaders = new Headers();

  for (const [headerKey, headerValue] of Object.entries(headers)) {
    if (headerValue !== undefined) {
      fetchHeaders.set(headerKey, headerValue);
    }
  }

  const requestInit: RequestInit = {
    method,
    headers: fetchHeaders,
  };

  if (params.body !== undefined) {
    headers["Content-Type"] = "application/json";
    fetchHeaders.set("Content-Type", "application/json");
    requestInit.body = JSON.stringify(params.body);
  } else if (method !== "GET" && method !== "DELETE") {
    headers["Content-Type"] = "application/json";
    fetchHeaders.set("Content-Type", "application/json");
  }

  const response = await fetchImpl(url, requestInit);
  const rawText = await response.text();
  let parsedBody: ApiJsonValue = null;

  if (rawText.trim()) {
    try {
      // SAFETY: JSON.parse returns JSON values matching ApiJsonValue.
      parsedBody = JSON.parse(rawText) as ApiJsonValue;
    } catch {
      parsedBody = rawText;
    }
  }

  const requestId = response.headers.get("x-request-id") ?? undefined;

  const safeHeaders: PcificRequestHeaders = {
    ...headers,
    Authorization: "Bearer pcific_test_***",
  };

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      url,
      method,
      headers: safeHeaders,
      requestId,
      body: parsedBody,
      rawText,
      error: formatApiError(response.status, parsedBody, requestId),
    };
  }

  return {
    ok: true,
    status: response.status,
    url,
    method,
    headers: safeHeaders,
    requestId,
    body: parsedBody,
    rawText,
  };
}

function writeOut(stream: CliWritableStream, text: string): void {
  stream.write(`${redactSecrets(text)}\n`);
}

function writeErrorOut(
  stderr: CliWritableStream,
  useJson: boolean,
  payload: {
    code: string;
    error: string;
    tryThis: string;
    status?: number;
    requestId?: string;
    problems?: StructuredApiProblem[];
  },
): void {
  if (useJson) {
    writeOut(stderr, JSON.stringify({ ok: false, ...payload }));

    return;
  }

  const statusPart = payload.status ? ` (HTTP ${payload.status})` : "";
  writeOut(stderr, `Error [${payload.code}]${statusPart}: ${payload.error}`);

  if (payload.problems && payload.problems.length > 0) {
    for (const problem of payload.problems) {
      const location = problem.path ? `${problem.path}: ` : "";
      const next = problem.tryThis ? ` (${problem.tryThis})` : "";
      writeOut(stderr, `  - ${location}${problem.problem ?? "Invalid value"}${next}`);
    }
  }

  writeOut(stderr, `Try this: ${payload.tryThis}`);

  if (payload.requestId) {
    writeOut(stderr, `Request ID: ${payload.requestId}`);
  }
}

function formatSchemaType(schema: JsonSchema | undefined): string {
  if (!schema) {
    return "any";
  }

  if (schema.$circularRef) {
    return `ref(${schema.$circularRef})`;
  }

  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return `enum(${schema.enum.map((v) => JSON.stringify(v)).join(" | ")})`;
  }

  if (Array.isArray(schema.type)) {
    return schema.type.join(" | ");
  }

  if (schema.type === "array") {
    return `${formatSchemaType(schema.items)}[]`;
  }

  if (isJsonString(schema.type)) {
    return schema.type;
  }

  if (schema.properties) {
    return "object";
  }

  if (Array.isArray(schema.oneOf)) {
    return schema.oneOf.map((branch) => formatSchemaType(branch)).join(" | ");
  }

  if (Array.isArray(schema.anyOf)) {
    return schema.anyOf.map((branch) => formatSchemaType(branch)).join(" | ");
  }

  return "any";
}

interface DescribedField {
  name: string;
  type: string;
  required: boolean;
  description: string;
  enum?: ApiJsonValue[];
}

function flattenSchemaFields(
  schema: JsonSchema | undefined,
  prefix = "",
  depth = 0,
): DescribedField[] {
  if (!schema || depth > 3 || schema.$circularRef) {
    return [];
  }

  const fields: DescribedField[] = [];
  const props = schema.properties ?? {};
  const requiredSet = new Set(schema.required ?? []);

  for (const [name, propSchema] of Object.entries(props)) {
    const fullName = prefix ? `${prefix}.${name}` : name;

    const field: DescribedField = {
      name: fullName,
      type: formatSchemaType(propSchema),
      required: requiredSet.has(name),
      description: propSchema.description ?? "",
    };

    if (Array.isArray(propSchema.enum)) {
      field.enum = propSchema.enum;
    }

    fields.push(field);

    if (propSchema.properties && depth < 2) {
      fields.push(...flattenSchemaFields(propSchema, fullName, depth + 1));
    }
  }

  return fields;
}

function buildExampleCommand(op: OpenApiOperation): string {
  const parts = ["pcific", "api", op.operationId];

  for (const param of op.parameters) {
    if (param.in === "path") {
      parts.push("--param", `${param.name}=<${param.name}>`);
    }
  }

  if (op.exampleBody !== undefined && op.method !== "GET") {
    parts.push("--data", `'${JSON.stringify(op.exampleBody)}'`);
  }

  if (op.method !== "GET") {
    parts.push("--dry-run");
  }

  return parts.join(" ");
}

type KeyValueParseResult =
  | { ok: true; key: string; value: string }
  | { ok: false; error: string; tryThis: string };

function parseKeyValueArg(raw: string, flagName: string): KeyValueParseResult {
  const eqIndex = raw.indexOf("=");

  if (eqIndex <= 0) {
    return {
      ok: false,
      error: `Invalid ${flagName} value "${raw}". Expected key=value.`,
      tryThis: `Pass ${flagName} as key=value, for example ${flagName} id=abc123.`,
    };
  }

  return {
    ok: true,
    key: raw.slice(0, eqIndex),
    value: raw.slice(eqIndex + 1),
  };
}

function chunkToBuffer(chunk: string | Buffer | Uint8Array): Buffer {
  if (Buffer.isBuffer(chunk)) {
    return chunk;
  }

  if (chunk instanceof Uint8Array) {
    return Buffer.from(chunk);
  }

  return Buffer.from(chunk, "utf8");
}

async function readStreamText(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];

  for await (const chunk of stream) {
    // SAFETY: NodeJS.ReadableStream yields string | Buffer chunks in UTF-8/binary mode.
    chunks.push(chunkToBuffer(chunk as string | Buffer));
  }

  return Buffer.concat(chunks).toString("utf8");
}

function extractPathPlaceholders(routePath: string): string[] {
  const names: string[] = [];
  const regex = /\{([^}]+)\}/g;
  let match = regex.exec(routePath);

  while (match !== null) {
    names.push(match[1]!);
    match = regex.exec(routePath);
  }

  return names;
}

const API_HELP = [
  "Usage:",
  "  pcific api list [--tag <tag>] [--json] [--plain]",
  "  pcific api describe <operationId> [--json] [--plain]",
  "  pcific api [call] <operationId> [--param k=v] [--query k=v] [--data '<json>'|@file.json|-] [--dry-run] [--json] [--plain]",
  "",
  "Safety:",
  "  - Uses PCIFIC_TEST_KEY only. Live keys (pcific_live_...) are always refused.",
  "  - --dry-run is a local CLI preview only and never sends requests or ?dryRun=1.",
  "  - Non-GET calls automatically attach an Idempotency-Key header.",
].join("\n");

export async function runApiCommand(
  args: string[],
  options: ApiCommandOptions = {},
): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const stdout: CliWritableStream = options.stdout ?? process.stdout;
  const stderr: CliWritableStream = options.stderr ?? process.stderr;

  if (args.length === 0 || args[0] === "--help" || args[0] === "-h") {
    writeOut(stdout, API_HELP);

    return 0;
  }

  let jsonFlag = Boolean(options.json);
  let plainFlag = Boolean(options.plain);
  let dryRun = false;
  let tagFilter: string | undefined;
  let baseUrlFlag: string | undefined;
  let marketplaceIdFlag: string | undefined;
  let idempotencyKeyFlag: string | undefined;
  let dataArg: string | undefined;
  const pathParams = new Map<string, string>();
  const queryParams = new Map<string, string>();
  const positionals: string[] = [];

  const getUseJson = () => jsonFlag || (!plainFlag && !isStreamTty(stdout));

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;

    if (arg === "--help" || arg === "-h") {
      writeOut(stdout, API_HELP);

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

    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }

    if (arg === "--tag" || arg.startsWith("--tag=")) {
      const value = arg.startsWith("--tag=") ? arg.slice("--tag=".length) : args[i + 1];

      if (!value || (!arg.startsWith("--tag=") && value.startsWith("-"))) {
        writeErrorOut(stderr, getUseJson(), {
          code: "MISSING_FLAG_VALUE",
          error: "Missing value for --tag.",
          tryThis: "Pass a tag name, for example: pcific api list --tag Safeguard",
        });

        return 1;
      }

      if (!arg.startsWith("--tag=")) {
        i += 1;
      }

      tagFilter = value;
      continue;
    }

    if (arg === "--base-url" || arg.startsWith("--base-url=")) {
      const value = arg.startsWith("--base-url=") ? arg.slice("--base-url=".length) : args[i + 1];

      if (!value || (!arg.startsWith("--base-url=") && value.startsWith("-"))) {
        writeErrorOut(stderr, getUseJson(), {
          code: "MISSING_FLAG_VALUE",
          error: "Missing value for --base-url.",
          tryThis: "Pass a URL, for example --base-url https://business.pcific.ai",
        });

        return 1;
      }

      if (!arg.startsWith("--base-url=")) {
        i += 1;
      }

      baseUrlFlag = value;
      continue;
    }

    if (arg === "--marketplace-id" || arg.startsWith("--marketplace-id=")) {
      const value = arg.startsWith("--marketplace-id=")
        ? arg.slice("--marketplace-id=".length)
        : args[i + 1];

      if (!value || (!arg.startsWith("--marketplace-id=") && value.startsWith("-"))) {
        writeErrorOut(stderr, getUseJson(), {
          code: "MISSING_FLAG_VALUE",
          error: "Missing value for --marketplace-id.",
          tryThis: "Pass a shop id from GET /api/v1/marketplaces.",
        });

        return 1;
      }

      if (!arg.startsWith("--marketplace-id=")) {
        i += 1;
      }

      marketplaceIdFlag = value;
      continue;
    }

    if (arg === "--idempotency-key" || arg.startsWith("--idempotency-key=")) {
      const value = arg.startsWith("--idempotency-key=")
        ? arg.slice("--idempotency-key=".length)
        : args[i + 1];

      if (!value || (!arg.startsWith("--idempotency-key=") && value.startsWith("-"))) {
        writeErrorOut(stderr, getUseJson(), {
          code: "MISSING_FLAG_VALUE",
          error: "Missing value for --idempotency-key.",
          tryThis: "Pass a unique key between 1 and 255 ASCII characters.",
        });

        return 1;
      }

      if (!arg.startsWith("--idempotency-key=")) {
        i += 1;
      }

      idempotencyKeyFlag = value;
      continue;
    }

    if (arg === "--param" || arg === "-p" || arg.startsWith("--param=")) {
      const value = arg.startsWith("--param=") ? arg.slice("--param=".length) : args[i + 1];

      if (!value || (!arg.startsWith("--param=") && value.startsWith("-"))) {
        writeErrorOut(stderr, getUseJson(), {
          code: "MISSING_FLAG_VALUE",
          error: "Missing value for --param.",
          tryThis: "Pass a path parameter as key=value, for example --param id=abc123.",
        });

        return 1;
      }

      if (!arg.startsWith("--param=")) {
        i += 1;
      }

      const parsed = parseKeyValueArg(value, "--param");

      if (!parsed.ok) {
        writeErrorOut(stderr, getUseJson(), {
          code: "INVALID_PARAM",
          error: parsed.error,
          tryThis: parsed.tryThis,
        });

        return 1;
      }

      pathParams.set(parsed.key, parsed.value);
      continue;
    }

    if (arg === "--query" || arg === "-q" || arg.startsWith("--query=")) {
      const value = arg.startsWith("--query=") ? arg.slice("--query=".length) : args[i + 1];

      if (!value || (!arg.startsWith("--query=") && value.startsWith("-"))) {
        writeErrorOut(stderr, getUseJson(), {
          code: "MISSING_FLAG_VALUE",
          error: "Missing value for --query.",
          tryThis: "Pass a query parameter as key=value, for example --query limit=10.",
        });

        return 1;
      }

      if (!arg.startsWith("--query=")) {
        i += 1;
      }

      const parsed = parseKeyValueArg(value, "--query");

      if (!parsed.ok) {
        writeErrorOut(stderr, getUseJson(), {
          code: "INVALID_QUERY",
          error: parsed.error,
          tryThis: parsed.tryThis,
        });

        return 1;
      }

      if (queryParams.has(parsed.key)) {
        writeErrorOut(stderr, getUseJson(), {
          code: "QUERY_PARAMETER_REPEATED",
          error: `Query parameter "${parsed.key}" was passed more than once.`,
          tryThis: `Send --query ${parsed.key}=<value> only once; PCIFIC refuses repeated query parameters.`,
        });

        return 1;
      }

      queryParams.set(parsed.key, parsed.value);
      continue;
    }

    if (arg === "--data" || arg === "-d" || arg.startsWith("--data=")) {
      const value = arg.startsWith("--data=") ? arg.slice("--data=".length) : args[i + 1];

      if (
        value === undefined ||
        (!arg.startsWith("--data=") && value !== "-" && value.startsWith("-"))
      ) {
        writeErrorOut(stderr, getUseJson(), {
          code: "MISSING_FLAG_VALUE",
          error: "Missing value for --data.",
          tryThis: "Pass inline JSON ('{\"key\":\"value\"}'), @file.json, or - for stdin.",
        });

        return 1;
      }

      if (!arg.startsWith("--data=")) {
        i += 1;
      }

      dataArg = value;
      continue;
    }

    if (arg.startsWith("-")) {
      writeErrorOut(stderr, getUseJson(), {
        code: "UNKNOWN_FLAG",
        error: `Unknown flag "${arg}" for pcific api.`,
        tryThis: "Run pcific api --help to see supported flags.",
      });

      return 1;
    }

    positionals.push(arg);
  }

  const useJson = getUseJson();
  const subcommand = positionals[0];

  if (!subcommand) {
    writeOut(stdout, API_HELP);

    return 0;
  }

  const catalog = loadOpenApiCatalog({ openapiPath: options.openapiPath });

  if (subcommand === "list") {
    const ops = tagFilter
      ? catalog.operations.filter((op) =>
          op.tags.some((tag) => tag.toLowerCase() === tagFilter.toLowerCase()),
        )
      : catalog.operations;

    if (useJson) {
      const listPayload: ApiJsonObject = {
        total: ops.length,
        tags: catalog.tags,
        operations: ops.map((op) => ({
          operationId: op.operationId,
          method: op.method,
          path: op.path,
          tags: op.tags,
          summary: op.summary,
        })),
      };

      if (tagFilter) {
        listPayload.tag = tagFilter;
      }

      writeOut(stdout, JSON.stringify(listPayload));

      return 0;
    }

    writeOut(
      stdout,
      `PCIFIC API operations (${ops.length}${tagFilter ? ` tagged "${tagFilter}"` : ""}):`,
    );
    writeOut(stdout, "");

    for (const op of ops) {
      writeOut(stdout, `${op.operationId}  ${op.method} ${op.path}`);

      if (op.summary) {
        writeOut(stdout, `  ${op.summary}`);
      }
    }

    return 0;
  }

  if (subcommand === "describe") {
    const targetId = positionals.slice(1).join(" ").trim();

    if (!targetId) {
      writeErrorOut(stderr, useJson, {
        code: "MISSING_OPERATION_ID",
        error: "Missing operationId for `pcific api describe`.",
        tryThis: "Pass an operationId, for example: pcific api describe put-safeguard-settings",
      });

      return 1;
    }

    const op = findOperation(catalog, targetId);

    if (!op) {
      writeErrorOut(stderr, useJson, {
        code: "OPERATION_NOT_FOUND",
        error: `Unknown PCIFIC API operation "${targetId}".`,
        tryThis: `Run \`pcific search "${targetId}"\` or \`pcific api list\` to find the exact operationId.`,
      });

      return 1;
    }

    const pathParamDocs = op.parameters.filter((p) => p.in === "path");
    const queryParamDocs = op.parameters.filter((p) => p.in === "query");
    const bodyFields = flattenSchemaFields(op.requestBodySchema);
    const exampleCommand = buildExampleCommand(op);

    if (useJson) {
      writeOut(
        stdout,
        JSON.stringify({
          operationId: op.operationId,
          method: op.method,
          path: op.path,
          tags: op.tags,
          summary: op.summary,
          description: op.description,
          idempotent: op.idempotent,
          pathParameters: pathParamDocs,
          queryParameters: queryParamDocs,
          requestBodyRequired: op.requestBodyRequired,
          requestBodyContentTypes: op.requestBodyContentTypes,
          requestBodyFields: bodyFields,
          requestBodySchema: op.requestBodySchema,
          exampleBody: op.exampleBody,
          exampleCommand,
        }),
      );

      return 0;
    }

    writeOut(stdout, `${op.operationId} (${op.method} ${op.path})`);

    if (op.tags.length > 0) {
      writeOut(stdout, `Tags: ${op.tags.join(", ")}`);
    }

    if (op.summary) {
      writeOut(stdout, `Summary: ${op.summary}`);
    }

    if (op.description) {
      writeOut(stdout, `Permissions/Notes: ${op.description}`);
    }

    if (pathParamDocs.length > 0) {
      writeOut(stdout, "");
      writeOut(stdout, "Path parameters:");

      for (const param of pathParamDocs) {
        writeOut(
          stdout,
          `  - ${param.name} (${formatSchemaType(param.schema)}, required)${param.description ? `: ${param.description}` : ""}`,
        );
      }
    }

    if (queryParamDocs.length > 0) {
      writeOut(stdout, "");
      writeOut(stdout, "Query parameters:");

      for (const param of queryParamDocs) {
        writeOut(
          stdout,
          `  - ${param.name} (${formatSchemaType(param.schema)}, ${param.required ? "required" : "optional"})${param.description ? `: ${param.description}` : ""}`,
        );
      }
    }

    if (bodyFields.length > 0) {
      writeOut(stdout, "");
      writeOut(stdout, "JSON body fields:");

      for (const field of bodyFields) {
        const reqLabel = field.required ? "required" : "optional";
        writeOut(
          stdout,
          `  - ${field.name} (${field.type}, ${reqLabel})${field.description ? `: ${field.description}` : ""}`,
        );
      }
    } else if (op.requestBodyContentTypes.length > 0) {
      writeOut(stdout, "");
      writeOut(stdout, `Request body content types: ${op.requestBodyContentTypes.join(", ")}`);
    }

    writeOut(stdout, "");
    writeOut(stdout, `Example: ${exampleCommand}`);

    return 0;
  }

  const targetId =
    subcommand === "call"
      ? positionals.slice(1).join(" ").trim()
      : positionals.join(" ").trim();

  if (!targetId) {
    writeErrorOut(stderr, useJson, {
      code: "MISSING_OPERATION_ID",
      error: "Missing operationId for `pcific api`.",
      tryThis: 'Run `pcific search "safeguard settings"` or `pcific api list` to pick an operation.',
    });

    return 1;
  }

  const op = findOperation(catalog, targetId);

  if (!op) {
    writeErrorOut(stderr, useJson, {
      code: "OPERATION_NOT_FOUND",
      error: `Unknown PCIFIC API operation "${targetId}".`,
      tryThis: `Run \`pcific search "${targetId}"\` or \`pcific api list\` to find the exact operationId.`,
    });

    return 1;
  }

  const requiredPathNames = new Set<string>([
    ...extractPathPlaceholders(op.path),
    ...op.parameters.filter((p) => p.in === "path").map((p) => p.name),
  ]);

  const missingPathParams = [...requiredPathNames].filter((name) => !pathParams.has(name));

  if (missingPathParams.length > 0) {
    writeErrorOut(stderr, useJson, {
      code: "MISSING_PATH_PARAMETER",
      error: `Missing required path parameter${missingPathParams.length > 1 ? "s" : ""}: ${missingPathParams.join(", ")}.`,
      tryThis: `Supply ${missingPathParams.map((n) => `--param ${n}=<value>`).join(" ")} and retry.`,
    });

    return 1;
  }

  const resolvedPath = op.path.replace(/\{([^}]+)\}/g, (_match, paramName: string) =>
    encodeURIComponent(pathParams.get(paramName) ?? ""),
  );

  let parsedBody: ApiJsonValue | undefined;

  if (dataArg !== undefined) {
    let rawJsonText = dataArg;

    if (dataArg === "-") {
      rawJsonText = await readStreamText(options.stdin ?? process.stdin);
    } else if (dataArg.startsWith("@")) {
      const fileRef = dataArg.slice(1);
      const resolvedFile = path.isAbsolute(fileRef) ? fileRef : path.resolve(cwd, fileRef);

      if (!existsSync(resolvedFile)) {
        writeErrorOut(stderr, useJson, {
          code: "DATA_FILE_NOT_FOUND",
          error: `JSON data file not found at "${fileRef}".`,
          tryThis: "Check the path passed to --data @file.json and try again.",
        });

        return 1;
      }

      rawJsonText = readFileSync(resolvedFile, "utf8");
    }

    try {
      // SAFETY: JSON.parse returns JSON values matching ApiJsonValue.
      parsedBody = JSON.parse(rawJsonText) as ApiJsonValue;
    } catch (err) {
      writeErrorOut(stderr, useJson, {
        code: "INVALID_JSON",
        error: `Could not parse --data as JSON: ${err instanceof Error ? err.message : String(err)}`,
        tryThis: 'Pass valid JSON to --data, for example --data \'{"minimumScore":7}\'.',
      });

      return 1;
    }
  }

  const keyResult = resolveTestKey(cwd, options.env);

  if (!keyResult.ok) {
    if (!(dryRun && keyResult.code === "MISSING_TEST_KEY")) {
      writeErrorOut(stderr, useJson, {
        code: keyResult.code,
        error: keyResult.error,
        tryThis: keyResult.tryThis,
      });

      return 1;
    }
  }

  const mergedEnv = readMergedEnv(cwd, options.env);

  const marketplaceId =
    marketplaceIdFlag ??
    (keyResult.ok
      ? keyResult.marketplaceId
      : mergedEnv.get("PCIFIC_MARKETPLACE_ID")?.trim() || undefined);

  let baseUrl: string;

  try {
    baseUrl = normalizeBaseUrl(
      baseUrlFlag ??
        options.baseUrl ??
        (keyResult.ok ? keyResult.baseUrl : mergedEnv.get("PCIFIC_BASE_URL")?.trim()) ??
        catalog.serverUrl,
    );
  } catch (err) {
    if (err instanceof BaseUrlError) {
      writeErrorOut(stderr, useJson, {
        code: err.code,
        error: err.message,
        tryThis: err.tryThis,
      });

      return 1;
    }

    throw err;
  }

  const queryEntries: Array<[string, string]> = [...queryParams.entries()];

  const acceptsMarketplaceIdQuery = op.parameters.some(
    (p) => p.in === "query" && p.name === "marketplaceId",
  );

  if (marketplaceId && !queryParams.has("marketplaceId") && acceptsMarketplaceIdQuery) {
    queryEntries.push(["marketplaceId", marketplaceId]);
  }

  const fullUrl = `${baseUrl}${resolvedPath}${buildQueryString(queryEntries)}`;

  if (dryRun) {
    const previewHeaders: PcificRequestHeaders = {
      Authorization: "Bearer pcific_test_***",
      Accept: "application/json",
      "User-Agent": CLI_USER_AGENT,
    };

    if (op.method !== "GET") {
      previewHeaders["Idempotency-Key"] = idempotencyKeyFlag ?? "<generated-uuid-on-send>";
    }

    if (parsedBody !== undefined || (op.method !== "GET" && op.method !== "DELETE")) {
      previewHeaders["Content-Type"] = "application/json";
    }

    const previewHeaderObj: ApiJsonObject = {
      Authorization: previewHeaders.Authorization,
      Accept: previewHeaders.Accept,
      "User-Agent": previewHeaders["User-Agent"],
    };

    if (previewHeaders["Idempotency-Key"]) {
      previewHeaderObj["Idempotency-Key"] = previewHeaders["Idempotency-Key"];
    }

    if (previewHeaders["Content-Type"]) {
      previewHeaderObj["Content-Type"] = previewHeaders["Content-Type"];
    }

    const preview: ApiJsonObject = {
      dryRun: true,
      networkCallMade: false,
      operationId: op.operationId,
      method: op.method,
      url: fullUrl,
      headers: previewHeaderObj,
    };

    if (parsedBody !== undefined) {
      preview.body = parsedBody;
    }

    if (useJson) {
      writeOut(stdout, JSON.stringify(preview));
    } else {
      writeOut(stdout, "Dry run (local preview only, no network call made):");
      writeOut(stdout, `${op.method} ${fullUrl}`);
      writeOut(stdout, "Headers:");

      for (const [k, v] of Object.entries(previewHeaders)) {
        writeOut(stdout, `  ${k}: ${v}`);
      }

      if (parsedBody !== undefined) {
        writeOut(stdout, "Body:");
        writeOut(stdout, JSON.stringify(parsedBody, null, 2));
      }
    }

    return 0;
  }

  const apiKey = keyResult.ok ? keyResult.apiKey : "";

  try {
    const response = await callPcificTestApi({
      method: op.method,
      path: resolvedPath,
      baseUrl,
      apiKey,
      query: queryEntries,
      body: parsedBody,
      idempotencyKey: idempotencyKeyFlag,
      fetchFn: options.fetch,
    });

    if (!response.ok) {
      const apiError =
        response.error ?? formatApiError(response.status, response.body, response.requestId);

      writeErrorOut(stderr, useJson, apiError);

      return 1;
    }

    if (useJson) {
      writeOut(stdout, JSON.stringify(response.body));
    } else if (isJsonString(response.body)) {
      writeOut(stdout, response.body);
    } else {
      writeOut(stdout, JSON.stringify(response.body, null, 2));
    }

    return 0;
  } catch (err) {
    writeErrorOut(stderr, useJson, {
      code: "NETWORK_ERROR",
      error: `Request failed: ${err instanceof Error ? err.message : String(err)}`,
      tryThis: `Check your network connection and base URL (${baseUrl}), then retry.`,
    });

    return 1;
  }
}

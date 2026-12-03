import { randomUUID } from "node:crypto";
import {
  BaseUrlError,
  DEFAULT_BASE_URL,
  normalizeBaseUrl,
  redactSecrets,
} from "../api/run.js";
import { discoverSchemas } from "./discover.js";
import {
  isJsonObjectValue,
  loadLocalEnv,
  parseJsonText,
  type DiscoveredSchema,
} from "./helpers.js";

export type CliOutputSink =
  | (NodeJS.WritableStream & { isTTY?: boolean })
  | ((line: string) => void);

export interface SchemaCommandOptions {
  cwd?: string;
  baseUrl?: string;
  plain?: boolean;
  json?: boolean;
  fetch?: typeof globalThis.fetch;
  env?: Record<string, string | undefined>;
  stdout?: CliOutputSink;
  stderr?: CliOutputSink;
}

interface ParsedArgs {
  subcommand: string;
  file?: string;
  model?: string;
  category?: string;
  parent?: string;
  publish: boolean;
  about?: string;
  baseUrl?: string;
  dryRun: boolean;
  yes: boolean;
  plain: boolean;
  json: boolean;
  help: boolean;
}

type ParseSchemaArgsResult =
  | { ok: true; parsed: ParsedArgs }
  | { ok: false; code: "UNKNOWN_FLAG" | "MISSING_FLAG_VALUE"; error: string; tryThis: string; json: boolean };

interface ApiErrorPayload {
  code?: string;
  error?: string;
  tryThis?: string;
  problems?: Array<{
    category?: string;
    path?: string;
    where?: string;
    problem?: string;
    tryThis?: string;
  }>;
}

interface DraftComparison {
  publishedVersion: number | null;
  message?: string;
  added: string[];
  changed: string[];
  notInDraft: string[];
}

interface DraftResponse {
  categories?: Array<{
    category: string;
    parent: string | null;
    fieldCount: number;
    updatedAt?: string;
  }>;
  comparison?: DraftComparison;
}

interface PutCategoryResponse {
  category: string;
  parent: string | null;
  fieldCount: number;
  warnings?: Array<{
    path?: string;
    problem?: string;
    tryThis?: string;
  }>;
}

interface PublishVersionResponse {
  version: number;
  categories?: Array<{
    category: string;
    parent: string | null;
    fieldCount: number;
  }>;
  warnings?: Array<{
    path?: string;
    problem?: string;
    tryThis?: string;
  }>;
  about?: string;
}

interface UploadedCategorySummary {
  category: string;
  parent: string | null;
  fieldCount: number;
  inferredDescriptions: string[];
  warnings: Array<{ path?: string; problem?: string; tryThis?: string }>;
}

interface SchemaErrorJson {
  ok: false;
  code: string;
  error: string;
  tryThis: string;
  stage?: string;
  category?: string;
  status?: number;
  warnings?: string[];
  problems?: ApiErrorPayload["problems"];
  uploaded?: UploadedCategorySummary[];
}

function isWritableStreamSink(
  sink: CliOutputSink,
): sink is NodeJS.WritableStream & { isTTY?: boolean } {
  return "write" in sink;
}

function createLineWriter(
  sink: CliOutputSink | undefined,
  fallback: NodeJS.WritableStream,
): (line: string) => void {
  if (sink && !isWritableStreamSink(sink)) {
    return (line: string) => {
      sink(redactSecrets(line));
    };
  }

  const stream = sink ?? fallback;

  return (line: string) => {
    stream.write(`${redactSecrets(line)}\n`);
  };
}

function readSchemaFlagValue(
  args: string[],
  index: number,
  flag: string,
  tryThis: string,
): { ok: true; value: string; nextIndex: number } | { ok: false; error: string; tryThis: string } {
  const token = args[index]!;

  if (token.startsWith(`${flag}=`)) {
    const value = token.slice(flag.length + 1);

    if (!value) {
      return { ok: false, error: `Missing value for ${flag}.`, tryThis };
    }

    return { ok: true, value, nextIndex: index };
  }

  const next = args[index + 1];

  if (!next || next.startsWith("-")) {
    return { ok: false, error: `Missing value for ${flag}.`, tryThis };
  }

  return { ok: true, value: next, nextIndex: index + 1 };
}

function parseSchemaArgs(args: string[], options: SchemaCommandOptions): ParseSchemaArgsResult {
  const wantsJson = Boolean(options.json) || args.includes("--json");

  const parsed: ParsedArgs = {
    subcommand: "help",
    publish: false,
    dryRun: false,
    yes: false,
    plain: Boolean(options.plain),
    json: wantsJson,
    help: false,
  };

  const positionals: string[] = [];

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;

    if (arg === "--help" || arg === "-h") {
      parsed.help = true;
    } else if (arg === "--publish") {
      parsed.publish = true;
    } else if (arg === "--dry-run") {
      parsed.dryRun = true;
    } else if (arg === "--yes" || arg === "-y") {
      parsed.yes = true;
    } else if (arg === "--plain") {
      parsed.plain = true;
    } else if (arg === "--json") {
      parsed.json = true;
    } else if (arg === "--file" || arg.startsWith("--file=")) {
      const read = readSchemaFlagValue(
        args,
        index,
        "--file",
        "Pass a schema file path, for example --file schemas/phones.json.",
      );

      if (!read.ok) {
        return { ok: false, code: "MISSING_FLAG_VALUE", error: read.error, tryThis: read.tryThis, json: wantsJson };
      }

      parsed.file = read.value;
      index = read.nextIndex;
    } else if (arg === "--model" || arg.startsWith("--model=")) {
      const read = readSchemaFlagValue(
        args,
        index,
        "--model",
        "Pass a model or symbol name, for example --model PhoneListing.",
      );

      if (!read.ok) {
        return { ok: false, code: "MISSING_FLAG_VALUE", error: read.error, tryThis: read.tryThis, json: wantsJson };
      }

      parsed.model = read.value;
      index = read.nextIndex;
    } else if (arg === "--category" || arg.startsWith("--category=")) {
      const read = readSchemaFlagValue(
        args,
        index,
        "--category",
        "Pass a category name, for example --category Phones.",
      );

      if (!read.ok) {
        return { ok: false, code: "MISSING_FLAG_VALUE", error: read.error, tryThis: read.tryThis, json: wantsJson };
      }

      parsed.category = read.value;
      index = read.nextIndex;
    } else if (arg === "--parent" || arg.startsWith("--parent=")) {
      const read = readSchemaFlagValue(
        args,
        index,
        "--parent",
        "Pass a parent category name, for example --parent Electronics.",
      );

      if (!read.ok) {
        return { ok: false, code: "MISSING_FLAG_VALUE", error: read.error, tryThis: read.tryThis, json: wantsJson };
      }

      parsed.parent = read.value;
      index = read.nextIndex;
    } else if (arg === "--about" || arg.startsWith("--about=")) {
      const read = readSchemaFlagValue(
        args,
        index,
        "--about",
        'Pass a short description of your shop, for example --about "Used phones shop".',
      );

      if (!read.ok) {
        return { ok: false, code: "MISSING_FLAG_VALUE", error: read.error, tryThis: read.tryThis, json: wantsJson };
      }

      parsed.about = read.value;
      index = read.nextIndex;
    } else if (arg === "--base-url" || arg.startsWith("--base-url=")) {
      const read = readSchemaFlagValue(
        args,
        index,
        "--base-url",
        `Pass an http:// or https:// URL, for example --base-url ${DEFAULT_BASE_URL}.`,
      );

      if (!read.ok) {
        return { ok: false, code: "MISSING_FLAG_VALUE", error: read.error, tryThis: read.tryThis, json: wantsJson };
      }

      parsed.baseUrl = read.value;
      index = read.nextIndex;
    } else if (arg.startsWith("-")) {
      return {
        ok: false,
        code: "UNKNOWN_FLAG",
        error: `Unknown flag "${arg}" for pcific schema.`,
        tryThis: "Run pcific schema --help to see supported options.",
        json: wantsJson,
      };
    } else {
      positionals.push(arg);
    }
  }

  if (positionals.length > 0) {
    parsed.subcommand = positionals[0]!;
  }

  return { ok: true, parsed };
}

interface ParsedApiErrorDetails {
  code: string;
  error: string;
  tryThis: string;
  formattedText: string;
  problems?: ApiErrorPayload["problems"];
}

function parseApiError(status: number, rawBody: string): ParsedApiErrorDetails {
  let payload: ApiErrorPayload | null = null;

  try {
    const parsed = parseJsonText(rawBody);

    if (isJsonObjectValue(parsed)) {
      // SAFETY: Verified parsed JSON payload is a plain object; every field on ApiErrorPayload is optional.
      payload = parsed as ApiErrorPayload;
    }
  } catch {
    payload = null;
  }

  if (!payload) {
    const cleanBody = redactSecrets(rawBody || "Request failed.");
    const tryThis = "Check your API key, parameters, and base URL, then try again.";

    return {
      code: `HTTP_${status}`,
      error: `HTTP ${status}: ${cleanBody}`,
      tryThis,
      formattedText: `HTTP ${status}: ${cleanBody}`,
    };
  }

  const code = payload.code ?? `HTTP_${status}`;
  const errorText = redactSecrets(payload.error ?? "Request failed.");

  const tryThis = redactSecrets(
    payload.tryThis ?? "Fix the reported schema error and re-run pcific schema push.",
  );

  const lines: string[] = [];
  const heading = payload.code ? `${payload.code} (HTTP ${status})` : `HTTP ${status}`;
  lines.push(`${heading}: ${errorText}`);

  if (Array.isArray(payload.problems) && payload.problems.length > 0) {
    lines.push("Problems:");

    for (const item of payload.problems) {
      const place = item.path ?? item.where ?? "(root)";
      const desc = redactSecrets(item.problem ?? "Invalid field");
      const fix = item.tryThis ? ` -> ${redactSecrets(item.tryThis)}` : "";
      lines.push(`  - ${place}: ${desc}${fix}`);
    }
  }

  return {
    code,
    error: errorText,
    tryThis,
    formattedText: lines.join("\n"),
    problems: payload.problems,
  };
}

function emitSchemaError(
  out: (line: string) => void,
  err: (line: string) => void,
  asJson: boolean,
  payload: {
    code: string;
    error: string;
    tryThis: string;
    textHeading?: string;
    stage?: string;
    category?: string;
    status?: number;
    warnings?: string[];
    problems?: ApiErrorPayload["problems"];
    uploaded?: UploadedCategorySummary[];
  },
): void {
  const cleanError = redactSecrets(payload.error);
  const cleanTryThis = redactSecrets(payload.tryThis);

  if (asJson) {
    const jsonPayload: SchemaErrorJson = {
      ok: false,
      code: payload.code,
      error: cleanError,
      tryThis: cleanTryThis,
    };

    if (payload.stage !== undefined) jsonPayload.stage = payload.stage;

    if (payload.category !== undefined) jsonPayload.category = payload.category;

    if (payload.status !== undefined) jsonPayload.status = payload.status;

    if (payload.warnings !== undefined) jsonPayload.warnings = payload.warnings;

    if (payload.problems !== undefined) jsonPayload.problems = payload.problems;

    if (payload.uploaded !== undefined) jsonPayload.uploaded = payload.uploaded;

    out(JSON.stringify(jsonPayload, null, 2));

    return;
  }

  err(redactSecrets(payload.textHeading ?? cleanError));
  err(`Next: ${cleanTryThis}`);

  if (payload.warnings) {
    for (const warning of payload.warnings) {
      err(`Warning: ${warning}`);
    }
  }
}

function buildApiUrl(
  baseUrl: string,
  path: string,
  query: Record<string, string | undefined>,
): string {
  const cleanBase = baseUrl.replace(/\/+$/u, "");
  const url = new URL(`${cleanBase}${path}`);

  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value.length > 0) {
      url.searchParams.set(key, value);
    }
  }

  return url.toString();
}

function printDiscoverySummary(
  schemas: DiscoveredSchema[],
  warnings: string[],
  out: (line: string) => void,
  asJson: boolean,
): void {
  if (asJson) {
    out(
      JSON.stringify(
        {
          schemas: schemas.map((entry) => ({
            category: entry.category,
            source: entry.source,
            filePath: entry.filePath,
            symbolName: entry.symbolName,
            fieldCount: entry.fieldCount,
            inferredDescriptions: entry.inferredDescriptions,
            schema: entry.schema,
          })),
          warnings,
        },
        null,
        2,
      ),
    );

    return;
  }

  if (schemas.length === 0) {
    out("No listing schemas found.");
    out("Tip: Pass --file <path> pointing to a JSON Schema, Zod, TypeScript, or Prisma file.");
  } else {
    out(`Discovered ${schemas.length} schema${schemas.length === 1 ? "" : "s"}:`);

    for (const entry of schemas) {
      out(
        `  - ${entry.category} (${entry.fieldCount} field${entry.fieldCount === 1 ? "" : "s"}, source: ${entry.source}, file: ${entry.filePath})`,
      );

      if (entry.inferredDescriptions.length > 0) {
        out(
          `    Auto-generated descriptions (${entry.inferredDescriptions.length}): ${entry.inferredDescriptions.join(", ")}`,
        );
      }
    }
  }

  for (const warning of warnings) {
    out(`Warning: ${warning}`);
  }
}

function printUsage(out: (line: string) => void): void {
  out("Usage:");
  out("  pcific schema discover [--file <path>] [--model <name>] [--category <name>] [--json]");
  out("  pcific schema push [--file <path>] [--model <name>] [--category <name>] [--parent <name>]");
  out("                     [--publish] [--about \"...\"] [--dry-run] [--yes] [--plain] [--json]");
}

type ResolvedTestApiKey =
  | { ok: true; apiKey: string }
  | { ok: false; code: "LIVE_KEY_REFUSED" | "MISSING_TEST_KEY"; error: string; tryThis: string };

function resolveTestApiKey(env: Map<string, string>): ResolvedTestApiKey {
  const testKey = env.get("PCIFIC_TEST_KEY")?.trim();
  const apiKey = env.get("PCIFIC_API_KEY")?.trim();

  if (testKey && testKey.startsWith("pcific_live_")) {
    return {
      ok: false,
      code: "LIVE_KEY_REFUSED",
      error: "Refusing to run schema push with a live API key (pcific_live_***).",
      tryThis:
        "Set PCIFIC_TEST_KEY to a test key (pcific_test_...) with the listing-fields permission, or run `npx pcific init` to link one.",
    };
  }

  if (apiKey && apiKey.startsWith("pcific_live_") && !testKey) {
    return {
      ok: false,
      code: "LIVE_KEY_REFUSED",
      error: "Refusing to run schema push with a live API key in PCIFIC_API_KEY (pcific_live_***).",
      tryThis:
        "Set PCIFIC_TEST_KEY to a test key (pcific_test_...) and keep live keys only in your production host's secret manager.",
    };
  }

  if (!testKey) {
    if (env.get("PCIFIC_LIVE_KEY")?.trim()) {
      return {
        ok: false,
        code: "LIVE_KEY_REFUSED",
        error: "PCIFIC_TEST_KEY is not set, and schema push never uses PCIFIC_LIVE_KEY.",
        tryThis:
          "Set PCIFIC_TEST_KEY to a test key (pcific_test_...) in your environment or .env file, then re-run pcific schema push.",
      };
    }

    return {
      ok: false,
      code: "MISSING_TEST_KEY",
      error: "Missing PCIFIC_TEST_KEY.",
      tryThis:
        "Set PCIFIC_TEST_KEY in your environment or .env file to a test key (pcific_test_...) with the listing-fields permission.",
    };
  }

  return { ok: true, apiKey: testKey };
}

export async function runSchemaCommand(
  args: string[],
  options: SchemaCommandOptions = {},
): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const fetchFn = options.fetch ?? globalThis.fetch;
  const out = createLineWriter(options.stdout, process.stdout);
  const err = createLineWriter(options.stderr, process.stderr);

  const parsedResult = parseSchemaArgs(args, options);

  if (!parsedResult.ok) {
    emitSchemaError(out, err, parsedResult.json, {
      code: parsedResult.code,
      error: parsedResult.error,
      tryThis: parsedResult.tryThis,
    });

    return 1;
  }

  const parsed = parsedResult.parsed;

  if (parsed.help || parsed.subcommand === "help") {
    printUsage(out);

    return 0;
  }

  if (parsed.subcommand !== "discover" && parsed.subcommand !== "push") {
    emitSchemaError(out, err, parsed.json, {
      code: "UNKNOWN_SUBCOMMAND",
      error: `Unknown schema subcommand "${parsed.subcommand}". Expected "discover" or "push".`,
      tryThis: 'Run "pcific schema discover", "pcific schema push", or "pcific schema --help".',
    });

    return 1;
  }

  const env = loadLocalEnv(cwd, options.env);

  // Refuse live keys even on `push --dry-run`.
  if (parsed.subcommand === "push") {
    const precheckKey = resolveTestApiKey(env);

    if (!precheckKey.ok && precheckKey.code === "LIVE_KEY_REFUSED") {
      emitSchemaError(out, err, parsed.json, {
        code: precheckKey.code,
        error: precheckKey.error,
        tryThis: precheckKey.tryThis,
      });

      return 1;
    }
  }

  const discovery = discoverSchemas({
    cwd,
    file: parsed.file,
    model: parsed.model,
    category: parsed.category,
  });

  if (parsed.subcommand === "discover" || parsed.dryRun) {
    printDiscoverySummary(discovery.schemas, discovery.warnings, out, parsed.json);

    return discovery.schemas.length > 0 ? 0 : 1;
  }

  // `push` requires discovered schemas and a test key
  if (discovery.schemas.length === 0) {
    emitSchemaError(out, err, parsed.json, {
      code: "NO_SCHEMAS_FOUND",
      error: "No listing schemas were discovered to push.",
      tryThis:
        "Pass --file <path> pointing to a JSON Schema, Zod, TypeScript, or Prisma file, or add schemas under schemas/.",
      warnings: discovery.warnings,
    });

    return 1;
  }

  const keyResult = resolveTestApiKey(env);

  if (!keyResult.ok) {
    emitSchemaError(out, err, parsed.json, {
      code: keyResult.code,
      error: keyResult.error,
      tryThis: keyResult.tryThis,
    });

    return 1;
  }

  let baseUrl: string;

  try {
    baseUrl = normalizeBaseUrl(
      parsed.baseUrl ?? options.baseUrl ?? env.get("PCIFIC_BASE_URL")?.trim() ?? DEFAULT_BASE_URL,
    );
  } catch (error) {
    if (error instanceof BaseUrlError) {
      emitSchemaError(out, err, parsed.json, {
        code: error.code,
        error: error.message,
        tryThis: error.tryThis,
      });

      return 1;
    }

    throw error;
  }

  const apiKey = keyResult.apiKey;
  const marketplaceId = env.get("PCIFIC_MARKETPLACE_ID")?.trim() || undefined;

  const baseHeaders = (): Headers =>
    new Headers({
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    });

  // 1. Fetch existing draft to compare
  const beforeUrl = buildApiUrl(baseUrl, "/api/v1/schema-draft", { marketplaceId });
  let existingDraft: DraftResponse | null = null;

  try {
    const draftRes = await fetchFn(beforeUrl, {
      method: "GET",
      headers: baseHeaders(),
    });

    if (!draftRes.ok) {
      const bodyText = await draftRes.text();
      const apiErr = parseApiError(draftRes.status, bodyText);

      emitSchemaError(out, err, parsed.json, {
        code: apiErr.code,
        error: apiErr.error,
        tryThis: apiErr.tryThis,
        textHeading: `Could not read current schema draft:\n${apiErr.formattedText}`,
        stage: "get-draft",
        status: draftRes.status,
        problems: apiErr.problems,
      });

      return 1;
    }

    // SAFETY: GET /api/v1/schema-draft returns DraftResponse JSON on HTTP 200.
    existingDraft = (await draftRes.json()) as DraftResponse;
  } catch (error) {
    const message = `Failed to reach ${beforeUrl}: ${error instanceof Error ? error.message : String(error)}`;

    emitSchemaError(out, err, parsed.json, {
      code: "NETWORK_ERROR",
      error: message,
      tryThis: `Check your network connection and base URL (${baseUrl}), then retry.`,
      stage: "get-draft",
    });

    return 1;
  }

  const uploaded: Array<{
    category: string;
    parent: string | null;
    fieldCount: number;
    inferredDescriptions: string[];
    warnings: Array<{ path?: string; problem?: string; tryThis?: string }>;
  }> = [];

  // 2. Upload each category to draft
  for (const item of discovery.schemas) {
    const categoryName = item.category;

    const putUrl = buildApiUrl(
      baseUrl,
      `/api/v1/schema-draft/categories/${encodeURIComponent(categoryName)}`,
      {
        parent: parsed.parent,
        marketplaceId,
      },
    );

    const headers = baseHeaders();
    headers.set("Content-Type", "application/json");
    headers.set("Idempotency-Key", randomUUID());

    let putRes: Response;

    try {
      putRes = await fetchFn(putUrl, {
        method: "PUT",
        headers,
        body: JSON.stringify(item.schema),
      });
    } catch (error) {
      const message = `Failed to upload category "${categoryName}": ${error instanceof Error ? error.message : String(error)}`;

      emitSchemaError(out, err, parsed.json, {
        code: "NETWORK_ERROR",
        error: message,
        tryThis: `Check your network connection and base URL (${baseUrl}), then retry.`,
        stage: "put-category",
        category: categoryName,
      });

      return 1;
    }

    if (!putRes.ok) {
      const bodyText = await putRes.text();
      const apiErr = parseApiError(putRes.status, bodyText);

      emitSchemaError(out, err, parsed.json, {
        code: apiErr.code,
        error: apiErr.error,
        tryThis: apiErr.tryThis,
        textHeading: `Upload failed for category "${categoryName}":\n${apiErr.formattedText}`,
        stage: "put-category",
        category: categoryName,
        status: putRes.status,
        problems: apiErr.problems,
      });

      return 1;
    }

    // SAFETY: PUT /api/v1/schema-draft/categories/:category returns PutCategoryResponse JSON on HTTP 200.
    const putPayload = (await putRes.json()) as PutCategoryResponse;
    uploaded.push({
      category: putPayload.category ?? categoryName,
      parent: putPayload.parent ?? parsed.parent ?? null,
      fieldCount: putPayload.fieldCount ?? item.fieldCount,
      inferredDescriptions: item.inferredDescriptions,
      warnings: putPayload.warnings ?? [],
    });
  }

  // 3. Re-read draft to retrieve server comparison
  let afterDraft: DraftResponse | null = existingDraft;

  try {
    const afterRes = await fetchFn(beforeUrl, {
      method: "GET",
      headers: baseHeaders(),
    });

    if (afterRes.ok) {
      // SAFETY: GET /api/v1/schema-draft returns DraftResponse JSON on HTTP 200.
      afterDraft = (await afterRes.json()) as DraftResponse;
    }
  } catch {
    // Keep prior draft info if the follow-up read fails transiently.
  }

  // 4. Optionally publish version
  let published: PublishVersionResponse | null = null;

  if (parsed.publish) {
    const publishUrl = buildApiUrl(baseUrl, "/api/v1/schema-versions", { marketplaceId });
    const publishBody = parsed.about !== undefined ? { about: parsed.about } : {};

    let pubRes: Response;

    const publishHeaders = baseHeaders();
    publishHeaders.set("Content-Type", "application/json");
    publishHeaders.set("Idempotency-Key", randomUUID());

    try {
      pubRes = await fetchFn(publishUrl, {
        method: "POST",
        headers: publishHeaders,
        body: JSON.stringify(publishBody),
      });
    } catch (error) {
      const message = `Failed to publish schema version: ${error instanceof Error ? error.message : String(error)}`;

      emitSchemaError(out, err, parsed.json, {
        code: "NETWORK_ERROR",
        error: message,
        tryThis: `Check your network connection and base URL (${baseUrl}), then re-run pcific schema push --publish.`,
        stage: "publish",
        uploaded,
      });

      return 1;
    }

    if (!pubRes.ok) {
      const bodyText = await pubRes.text();
      const apiErr = parseApiError(pubRes.status, bodyText);

      emitSchemaError(out, err, parsed.json, {
        code: apiErr.code,
        error: apiErr.error,
        tryThis: apiErr.tryThis,
        textHeading: `Schema publish failed:\n${apiErr.formattedText}`,
        stage: "publish",
        status: pubRes.status,
        problems: apiErr.problems,
        uploaded,
      });

      return 1;
    }

    // SAFETY: POST /api/v1/schema-versions returns PublishVersionResponse JSON on HTTP 201.
    published = (await pubRes.json()) as PublishVersionResponse;
  }

  if (parsed.json) {
    out(
      JSON.stringify(
        {
          ok: true,
          uploaded,
          comparison: afterDraft?.comparison ?? null,
          published,
        },
        null,
        2,
      ),
    );

    return 0;
  }

  for (const entry of uploaded) {
    const parentNote = entry.parent ? ` (parent: ${entry.parent})` : "";
    out(`Uploaded "${entry.category}"${parentNote}: ${entry.fieldCount} fields.`);

    if (entry.inferredDescriptions.length > 0) {
      out(
        `  Note: auto-generated descriptions for ${entry.inferredDescriptions.join(", ")}. Refine them in your source schema for better AI accuracy.`,
      );
    }

    for (const warning of entry.warnings) {
      const place = warning.path || "(category)";
      out(`  Warning at ${place}: ${warning.problem ?? "Check schema"}${warning.tryThis ? ` (${warning.tryThis})` : ""}`);
    }
  }

  if (afterDraft?.comparison) {
    const cmp = afterDraft.comparison;
    out(`Draft comparison (${cmp.message ?? `published v${cmp.publishedVersion ?? "none"}`}):`);
    out(`  added: ${cmp.added.length > 0 ? cmp.added.join(", ") : "none"}`);
    out(`  changed: ${cmp.changed.length > 0 ? cmp.changed.join(", ") : "none"}`);
    out(`  notInDraft: ${cmp.notInDraft.length > 0 ? cmp.notInDraft.join(", ") : "none"}`);
  }

  if (published) {
    out(`Published schema version ${published.version}.`);

    for (const warning of published.warnings ?? []) {
      out(`  Publish warning: ${warning.problem ?? ""}`);
    }
  }

  return 0;
}

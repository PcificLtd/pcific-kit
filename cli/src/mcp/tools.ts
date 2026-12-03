import { randomUUID } from "node:crypto";
import {
  BaseUrlError,
  DEFAULT_BASE_URL,
  normalizeBaseUrl,
  readMergedEnv,
  redactSecrets,
} from "../api/run.js";

export type McpJsonValue =
  | string
  | number
  | boolean
  | null
  | McpJsonValue[]
  | { [key: string]: McpJsonValue };

export type McpJsonObject = { [key: string]: McpJsonValue };

export interface McpToolSchemaProperty {
  type: string;
  description: string;
  items?: { type: string };
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, McpToolSchemaProperty>;
    required?: string[];
  };
}

export interface McpToolResult {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

export interface McpToolContext {
  cwd: string;
  baseUrl: string;
  fetch: typeof globalThis.fetch;
  env?: Record<string, string | undefined>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface ResolvedMcpTestKey {
  apiKey?: string;
  marketplaceId?: string;
  baseUrl?: string;
  error?: string;
}

const SAFEGUARD_TERMINAL = new Set(["done", "questions", "failed"]);

const ORBIT_TERMINAL = new Set(["listing", "questions", "failed", "cancelled"]);

export function isMcpString(value: McpJsonValue | undefined): value is string {
  return typeof value === "string";
}

export function isMcpNumber(value: McpJsonValue | undefined): value is number {
  return typeof value === "number";
}

export function isMcpJsonObject(value: McpJsonValue | undefined): value is McpJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseMcpJsonValue(text: string): McpJsonValue {
  // SAFETY: JSON.parse returns only JSON primitives, arrays, or plain objects matching McpJsonValue.
  return JSON.parse(text) as McpJsonValue;
}

export function resolveMcpTestKey(
  cwd: string,
  envOverride?: Record<string, string | undefined>,
): ResolvedMcpTestKey {
  const env = readMergedEnv(cwd, envOverride);
  const baseUrl = env.get("PCIFIC_BASE_URL")?.trim() || undefined;
  // STRICT TEST-KEY-ONLY GUARD: Never load or send PCIFIC_LIVE_KEY.
  const candidate = env.get("PCIFIC_TEST_KEY")?.trim();

  if (candidate && candidate.startsWith("pcific_live_")) {
    return {
      baseUrl,
      error:
        "Refused: PCIFIC MCP only runs with test API keys (pcific_test_*). A live key (pcific_live_*) was found in PCIFIC_TEST_KEY. Replace it with a test key before using MCP tools.",
    };
  }

  if (!candidate) {
    return {
      baseUrl,
      error:
        "Missing PCIFIC_TEST_KEY. PCIFIC MCP only runs with test keys and never reads PCIFIC_LIVE_KEY. Set PCIFIC_TEST_KEY in your environment or .env file.",
    };
  }

  return {
    apiKey: candidate,
    marketplaceId: env.get("PCIFIC_MARKETPLACE_ID")?.trim() || undefined,
    baseUrl,
  };
}

export function redactSecret(text: string, secret?: string): string {
  let out = text;

  if (secret && secret.length >= 6) {
    out = out.split(secret).join("[REDACTED_KEY]");
  }

  return redactSecrets(out);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function toResult(payload: McpJsonValue | ApiCallError | undefined, isError = false, secretToRedact?: string): McpToolResult {
  const raw = JSON.stringify(payload ?? null, null, 2);

  const result: McpToolResult = {
    content: [{ type: "text", text: redactSecret(raw, secretToRedact) }],
  };

  if (isError) {
    result.isError = true;
  }

  return result;
}

function buildUrl(
  baseUrl: string,
  path: string,
  query: Record<string, string | number | boolean | undefined> = {},
  marketplaceId?: string,
): string {
  const cleanBase = normalizeBaseUrl(baseUrl || DEFAULT_BASE_URL);
  const url = new URL(`${cleanBase}${path}`);

  if (marketplaceId && query.marketplaceId === undefined) {
    url.searchParams.set("marketplaceId", marketplaceId);
  }

  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && String(value).length > 0) {
      url.searchParams.set(key, String(value));
    }
  }

  return url.toString();
}

interface ApiCallError {
  status: number;
  code: string;
  error: string;
  tryThis?: string;
  problems?: McpJsonValue[];
  requestId?: string;
}

interface ApiCallOutcome {
  ok: boolean;
  status: number;
  data?: McpJsonValue;
  error?: ApiCallError;
}

function apiOutcomeValue(outcome: ApiCallOutcome): McpJsonValue {
  if (outcome.ok) {
    return outcome.data ?? null;
  }

  const err = outcome.error;

  if (!err) return null;

  const obj: McpJsonObject = {};
  obj.status = err.status;
  obj.code = err.code;
  obj.error = err.error;

  if (err.tryThis !== undefined) obj.tryThis = err.tryThis;

  if (err.problems !== undefined) obj.problems = err.problems;

  if (err.requestId !== undefined) obj.requestId = err.requestId;

  return obj;
}

async function callApiJson(
  ctx: McpToolContext,
  params: {
    method: "GET" | "POST" | "PUT" | "DELETE";
    path: string;
    apiKey?: string;
    marketplaceId?: string;
    query?: Record<string, string | number | boolean | undefined>;
    body?: McpJsonValue;
    idempotent?: boolean;
  },
): Promise<ApiCallOutcome> {
  const url = buildUrl(ctx.baseUrl, params.path, params.query, params.marketplaceId);

  const headers = new Headers({
    Accept: "application/json",
  });

  if (params.apiKey) {
    headers.set("Authorization", `Bearer ${params.apiKey}`);
  }

  if (params.idempotent) {
    headers.set("Idempotency-Key", randomUUID());
  }

  let bodyText: string | undefined;

  if (params.body !== undefined) {
    headers.set("Content-Type", "application/json");
    bodyText = JSON.stringify(params.body);
  }

  let response: Response;

  try {
    response = await ctx.fetch(url, {
      method: params.method,
      headers,
      body: bodyText,
    });
  } catch (networkError) {
    return {
      ok: false,
      status: 0,
      error: {
        status: 0,
        code: "NETWORK_ERROR",
        error: redactSecret(
          networkError instanceof Error ? networkError.message : String(networkError),
          params.apiKey,
        ),
        tryThis: "Check network connectivity and the configured PCIFIC base URL, then try again.",
      },
    };
  }

  const rawText = await response.text();
  let parsed: McpJsonValue | undefined;

  if (rawText.length > 0) {
    try {
      parsed = parseMcpJsonValue(rawText);
    } catch {
      parsed = rawText;
    }
  }

  if (response.ok) {
    return { ok: true, status: response.status, data: parsed };
  }

  const obj = isMcpJsonObject(parsed) ? parsed : null;
  const errCode = obj && isMcpString(obj.code) ? obj.code : `HTTP_${response.status}`;

  const errMsg =
    obj && isMcpString(obj.error)
      ? obj.error
      : `PCIFIC API request failed with HTTP ${response.status}.`;

  const tryThis =
    obj && isMcpString(obj.tryThis)
      ? obj.tryThis
      : "Check the error code and parameters, then retry.";

  const problems = obj && Array.isArray(obj.problems) ? obj.problems : undefined;

  const requestId =
    obj && isMcpString(obj.requestId)
      ? obj.requestId
      : (response.headers.get("x-request-id") ?? undefined);

  return {
    ok: false,
    status: response.status,
    error: {
      status: response.status,
      code: errCode,
      error: errMsg,
      tryThis,
      problems,
      requestId,
    },
  };
}

function asRecord(value: McpJsonValue | undefined): McpJsonObject {
  return isMcpJsonObject(value) ? value : {};
}

function asNonEmptyString(value: McpJsonValue | undefined): string | undefined {
  return isMcpString(value) && value.trim().length > 0 ? value.trim() : undefined;
}

function asPositiveNumber(value: McpJsonValue | undefined, fallback: number): number {
  return isMcpNumber(value) && Number.isFinite(value) && value > 0 ? value : fallback;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: "pcific_doctor",
    description:
      "Check test API key identity, permissions, daily cap, usage, and catalogue readiness on PCIFIC.",
    inputSchema: {
      type: "object",
      properties: {
        marketplaceId: {
          type: "string",
          description: "Optional shop ID to scope the catalogue status check.",
        },
      },
    },
  },
  {
    name: "pcific_check_changelog",
    description: "Read PCIFIC API changelog entries from /changelog.txt (no API key required).",
    inputSchema: {
      type: "object",
      properties: {
        since: {
          type: "string",
          description: "Optional YYYY-MM-DD date to filter entries since that date.",
        },
      },
    },
  },
  {
    name: "pcific_get_docs",
    description:
      "Fetch plain-text PCIFIC documentation (/llms.txt, /docs/<slug>.txt, or /docs/<slug>/quick.txt). No API key required.",
    inputSchema: {
      type: "object",
      properties: {
        slug: {
          type: "string",
          description:
            "Optional documentation slug such as safeguard, listing-generation, ask-pcific, message-check, dispute-pack, webhooks, or listing-fields-by-hand. Omit for /llms.txt.",
        },
        quick: {
          type: "boolean",
          description: "When true with a slug, fetches /docs/<slug>/quick.txt.",
        },
      },
    },
  },
  {
    name: "pcific_schema_status",
    description:
      "Inspect the working schema draft categories, diff comparison against published version, and catalogue status.",
    inputSchema: {
      type: "object",
      properties: {
        marketplaceId: { type: "string", description: "Optional shop ID." },
      },
    },
  },
  {
    name: "pcific_test_safeguard",
    description:
      "Submit a test Safeguard review (POST /api/v1/safeguard/reviews) and poll until done, questions, or failed.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", description: "Listing category name." },
        listing: { type: "object", description: "Listing fields matching your schema." },
        images: {
          type: "array",
          items: { type: "string" },
          description: "Optional uploaded image IDs.",
        },
        sellerNotes: { type: "string", description: "Optional seller notes." },
        review: { type: "boolean", description: "Whether to include seller review guidance." },
        marketplaceId: { type: "string", description: "Optional shop ID." },
        timeoutMs: { type: "number", description: "Maximum polling wait in milliseconds (default 60000)." },
        pollIntervalMs: { type: "number", description: "Polling interval in milliseconds (default 1000)." },
      },
      required: ["listing"],
    },
  },
  {
    name: "pcific_test_orbit",
    description:
      "Submit a test Orbit listing run (POST /api/v1/listings) and poll until terminal state or seller questions.",
    inputSchema: {
      type: "object",
      properties: {
        notes: { type: "string", description: "Seller notes describing the item." },
        details: { type: "object", description: "Optional structured item details." },
        images: {
          type: "array",
          items: { type: "string" },
          description: "Optional uploaded image IDs.",
        },
        category: { type: "string", description: "Optional category name." },
        price: { type: "boolean", description: "Whether to estimate price." },
        safeguard: { type: "boolean", description: "Whether to run Safeguard on the draft." },
        marketplaceId: { type: "string", description: "Optional shop ID." },
        timeoutMs: { type: "number", description: "Maximum polling wait in milliseconds (default 60000)." },
        pollIntervalMs: { type: "number", description: "Polling interval in milliseconds (default 1000)." },
      },
    },
  },
  {
    name: "pcific_test_ask",
    description: "Run a test Ask PCIFIC question (POST /api/v1/ask-pcific).",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", description: "Customer question to ask." },
        quotes: { type: "boolean", description: "Include supporting quotes." },
        conversationId: { type: "string", description: "Optional conversation ID." },
        item: { type: "object", description: "Optional item context object." },
        marketplaceId: { type: "string", description: "Optional shop ID." },
      },
      required: ["question"],
    },
  },
  {
    name: "pcific_test_message_check",
    description: "Run a test Message Check call (POST /api/v1/message-check).",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Message text to check." },
        conversationId: { type: "string", description: "Optional conversation ID." },
        sender: { type: "object", description: "Optional sender metadata." },
        context: { type: "object", description: "Optional conversation context." },
        marketplaceId: { type: "string", description: "Optional shop ID." },
      },
      required: ["text"],
    },
  },
  {
    name: "pcific_list_logs",
    description:
      "List recent API request logs (GET /api/v1/logs) with optional filters so agents can inspect failures.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Number of logs to return (1 to 100)." },
        tool: {
          type: "string",
          description:
            "Filter by tool: orbit, safeguard, ask-pcific, pixel-trace, checkup, message-check, dispute-pack, or other.",
        },
        status: { type: "string", description: "Filter by status: failed or succeeded." },
        keyKind: { type: "string", description: "Filter by keyKind: test or live." },
        from: { type: "string", description: "Optional start date (YYYY-MM-DD or ISO 8601)." },
        to: { type: "string", description: "Optional end date (YYYY-MM-DD or ISO 8601)." },
        requestId: { type: "string", description: "Optional exact requestId UUID." },
        marketplaceId: { type: "string", description: "Optional shop ID." },
      },
    },
  },
  {
    name: "pcific_get_log",
    description:
      "Read one API request log's redacted sent and returned contents (GET /api/v1/logs/{requestId}).",
    inputSchema: {
      type: "object",
      properties: {
        requestId: {
          type: "string",
          description: "The requestId UUID or numeric log row ID from pcific_list_logs or X-Request-Id.",
        },
      },
      required: ["requestId"],
    },
  },
];

export async function executeMcpTool(
  name: string,
  rawArgs: McpJsonValue | undefined,
  ctx: McpToolContext,
): Promise<McpToolResult> {
  const args = asRecord(rawArgs);
  const sleep = ctx.sleep ?? defaultSleep;
  const now = ctx.now ?? (() => Date.now());
  const mergedEnv = readMergedEnv(ctx.cwd, ctx.env);
  let resolvedBaseUrl: string;

  try {
    resolvedBaseUrl = normalizeBaseUrl(
      ctx.baseUrl || mergedEnv.get("PCIFIC_BASE_URL")?.trim() || DEFAULT_BASE_URL,
    );
  } catch (error) {
    if (error instanceof BaseUrlError) {
      return toResult(
        {
          code: error.code,
          error: error.message,
          tryThis: error.tryThis,
        },
        true,
      );
    }

    throw error;
  }

  const effectiveCtx: McpToolContext = {
    ...ctx,
    baseUrl: resolvedBaseUrl,
  };

  if (name === "pcific_check_changelog") {
    const since = asNonEmptyString(args.since);
    const url = buildUrl(effectiveCtx.baseUrl, "/changelog.txt", { since });

    try {
      const response = await ctx.fetch(url, {
        method: "GET",
        headers: { Accept: "text/plain" },
      });

      const text = await response.text();

      if (!response.ok) {
        return toResult(
          {
            status: response.status,
            code: `HTTP_${response.status}`,
            error: `Could not read changelog from ${url}.`,
            tryThis: "Check the date format (YYYY-MM-DD) or try without the since filter.",
            body: text,
          },
          true,
        );
      }

      return toResult({ url, since: since ?? null, changelog: text });
    } catch (error) {
      return toResult(
        {
          code: "NETWORK_ERROR",
          error: error instanceof Error ? error.message : String(error),
          tryThis: "Check network connectivity and try again.",
        },
        true,
      );
    }
  }

  if (name === "pcific_get_docs") {
    const slug = asNonEmptyString(args.slug);
    const quick = args.quick === true;
    let docPath = "/llms.txt";

    if (slug && slug !== "llms") {
      if (!/^[a-z0-9][a-z0-9_-]*$/iu.test(slug)) {
        return toResult(
          {
            code: "INVALID_DOC_SLUG",
            error: `Invalid documentation slug "${slug}".`,
            tryThis:
              'Use a plain doc slug containing only letters, numbers, hyphens, or underscores (for example "safeguard" or "webhooks"), or omit slug to read /llms.txt.',
          },
          true,
        );
      }

      docPath = quick ? `/docs/${slug}/quick.txt` : `/docs/${slug}.txt`;
    }

    const url = buildUrl(effectiveCtx.baseUrl, docPath);

    try {
      const response = await ctx.fetch(url, {
        method: "GET",
        headers: { Accept: "text/plain" },
      });

      const text = await response.text();

      if (!response.ok) {
        return toResult(
          {
            status: response.status,
            code: `HTTP_${response.status}`,
            error: `Could not load documentation at ${docPath}.`,
            tryThis: "Call pcific_get_docs without a slug to inspect /llms.txt for valid doc slugs.",
            body: text,
          },
          true,
        );
      }

      return toResult({ path: docPath, content: text });
    } catch (error) {
      return toResult(
        {
          code: "NETWORK_ERROR",
          error: error instanceof Error ? error.message : String(error),
          tryThis: "Check network connectivity and try again.",
        },
        true,
      );
    }
  }

  const auth = resolveMcpTestKey(ctx.cwd, ctx.env);

  if (auth.error || !auth.apiKey) {
    return toResult(
      {
        code: "TEST_KEY_REQUIRED",
        error: auth.error ?? "Missing PCIFIC_TEST_KEY.",
        tryThis: "Set PCIFIC_TEST_KEY to a pcific_test_* key in your environment or .env file.",
      },
      true,
    );
  }

  const apiKey = auth.apiKey;
  const marketplaceId = asNonEmptyString(args.marketplaceId) ?? auth.marketplaceId;

  if (name === "pcific_doctor") {
    const [keyRes, usageRes, catalogueRes] = await Promise.all([
      callApiJson(effectiveCtx, { method: "GET", path: "/api/v1/key", apiKey }),
      callApiJson(effectiveCtx, { method: "GET", path: "/api/v1/usage", apiKey, marketplaceId }),
      callApiJson(effectiveCtx, { method: "GET", path: "/api/v1/catalogue/status", apiKey, marketplaceId }),
    ]);

    const hasError = !keyRes.ok || !usageRes.ok || !catalogueRes.ok;

    return toResult(
      {
        ok: !hasError,
        key: apiOutcomeValue(keyRes),
        usage: apiOutcomeValue(usageRes),
        catalogue: apiOutcomeValue(catalogueRes),
      },
      hasError,
      apiKey,
    );
  }

  if (name === "pcific_schema_status") {
    const [draftRes, catalogueRes] = await Promise.all([
      callApiJson(effectiveCtx, { method: "GET", path: "/api/v1/schema-draft", apiKey, marketplaceId }),
      callApiJson(effectiveCtx, { method: "GET", path: "/api/v1/catalogue/status", apiKey, marketplaceId }),
    ]);

    const hasError = !draftRes.ok || !catalogueRes.ok;

    return toResult(
      {
        ok: !hasError,
        draft: apiOutcomeValue(draftRes),
        catalogue: apiOutcomeValue(catalogueRes),
      },
      hasError,
      apiKey,
    );
  }

  if (name === "pcific_test_safeguard") {
    const body: McpJsonObject = {};

    for (const field of [
      "category",
      "listing",
      "images",
      "requirePhotos",
      "sellerNotes",
      "orbitRunId",
      "review",
      "faq",
      "rewrite",
      "modelTier",
      "listingRef",
    ]) {
      const value = args[field];

      if (value !== undefined) body[field] = value;
    }

    const createRes = await callApiJson(effectiveCtx, {
      method: "POST",
      path: "/api/v1/safeguard/reviews",
      apiKey,
      marketplaceId,
      body,
      idempotent: true,
    });

    if (!createRes.ok) {
      return toResult(createRes.error, true, apiKey);
    }

    const created = asRecord(createRes.data);
    const reviewId = asNonEmptyString(created.reviewId) ?? asNonEmptyString(created.id);
    const initialStatus = asNonEmptyString(created.status);

    if (!reviewId || (initialStatus && SAFEGUARD_TERMINAL.has(initialStatus))) {
      return toResult(created, initialStatus === "failed", apiKey);
    }

    const timeoutMs = asPositiveNumber(args.timeoutMs, 60_000);
    const pollIntervalMs = asPositiveNumber(args.pollIntervalMs, 1_000);
    const deadline = now() + timeoutMs;

    while (true) {
      const pollRes = await callApiJson(effectiveCtx, {
        method: "GET",
        path: `/api/v1/safeguard/reviews/${encodeURIComponent(reviewId)}`,
        apiKey,
        marketplaceId,
      });

      if (!pollRes.ok) {
        return toResult(pollRes.error, true, apiKey);
      }

      const snapshot = asRecord(pollRes.data);
      const status = asNonEmptyString(snapshot.status) ?? "";

      if (SAFEGUARD_TERMINAL.has(status)) {
        return toResult(snapshot, status === "failed", apiKey);
      }

      if (now() >= deadline) {
        return toResult(
          {
            timedOut: true,
            reviewId,
            lastSnapshot: snapshot,
            tryThis: `Poll GET /api/v1/safeguard/reviews/${reviewId} again or pass a higher timeoutMs.`,
          },
          true,
          apiKey,
        );
      }

      await sleep(pollIntervalMs);
    }
  }

  if (name === "pcific_test_orbit") {
    const body: McpJsonObject = {};

    for (const field of [
      "notes",
      "details",
      "images",
      "category",
      "price",
      "safeguard",
      "faq",
      "modelTier",
      "listingRef",
      "editChat",
    ]) {
      const value = args[field];

      if (value !== undefined) body[field] = value;
    }

    const createRes = await callApiJson(effectiveCtx, {
      method: "POST",
      path: "/api/v1/listings",
      apiKey,
      marketplaceId,
      body,
      idempotent: true,
    });

    if (!createRes.ok) {
      return toResult(createRes.error, true, apiKey);
    }

    const created = asRecord(createRes.data);
    const runId = asNonEmptyString(created.runId) ?? asNonEmptyString(created.id);
    const initialStatus = asNonEmptyString(created.status);

    if (!runId || (initialStatus && ORBIT_TERMINAL.has(initialStatus) && created.processing !== true)) {
      return toResult(created, initialStatus === "failed", apiKey);
    }

    const timeoutMs = asPositiveNumber(args.timeoutMs, 60_000);
    const pollIntervalMs = asPositiveNumber(args.pollIntervalMs, 1_000);
    const deadline = now() + timeoutMs;

    while (true) {
      const pollRes = await callApiJson(effectiveCtx, {
        method: "GET",
        path: `/api/v1/listings/${encodeURIComponent(runId)}`,
        apiKey,
        marketplaceId,
      });

      if (!pollRes.ok) {
        return toResult(pollRes.error, true, apiKey);
      }

      const snapshot = asRecord(pollRes.data);
      const status = asNonEmptyString(snapshot.status) ?? "";

      if (ORBIT_TERMINAL.has(status) && snapshot.processing !== true) {
        return toResult(snapshot, status === "failed", apiKey);
      }

      if (now() >= deadline) {
        return toResult(
          {
            timedOut: true,
            runId,
            lastSnapshot: snapshot,
            tryThis: `Poll GET /api/v1/listings/${runId} again or pass a higher timeoutMs.`,
          },
          true,
          apiKey,
        );
      }

      await sleep(pollIntervalMs);
    }
  }

  if (name === "pcific_test_ask") {
    const question = asNonEmptyString(args.question);

    if (!question) {
      return toResult(
        {
          code: "INVALID_FIELD",
          error: "question is required.",
          tryThis: 'Provide a non-empty "question" string.',
        },
        true,
        apiKey,
      );
    }

    const body: McpJsonObject = {};
    body.question = question;

    for (const field of ["quotes", "modelTier", "conversationId", "buyer", "item"]) {
      const value = args[field];

      if (value !== undefined) body[field] = value;
    }

    const res = await callApiJson(effectiveCtx, {
      method: "POST",
      path: "/api/v1/ask-pcific",
      apiKey,
      marketplaceId,
      body,
      idempotent: true,
    });

    return toResult(res.ok ? res.data : res.error, !res.ok, apiKey);
  }

  if (name === "pcific_test_message_check") {
    const text = asNonEmptyString(args.text);

    if (!text) {
      return toResult(
        {
          code: "INVALID_FIELD",
          error: "text is required.",
          tryThis: 'Provide a non-empty "text" string to check.',
        },
        true,
        apiKey,
      );
    }

    const body: McpJsonObject = {};
    body.text = text;

    for (const field of ["conversationId", "sender", "context", "confirmToken", "metadata"]) {
      const value = args[field];

      if (value !== undefined) body[field] = value;
    }

    const res = await callApiJson(effectiveCtx, {
      method: "POST",
      path: "/api/v1/message-check",
      apiKey,
      marketplaceId,
      body,
      idempotent: true,
    });

    return toResult(res.ok ? res.data : res.error, !res.ok, apiKey);
  }

  if (name === "pcific_list_logs") {
    const query = {
      limit: isMcpNumber(args.limit) ? args.limit : undefined,
      tool: asNonEmptyString(args.tool),
      status: asNonEmptyString(args.status),
      keyKind: asNonEmptyString(args.keyKind),
      from: asNonEmptyString(args.from),
      to: asNonEmptyString(args.to),
      requestId: asNonEmptyString(args.requestId),
    };

    const res = await callApiJson(effectiveCtx, {
      method: "GET",
      path: "/api/v1/logs",
      apiKey,
      marketplaceId,
      query,
    });

    return toResult(res.ok ? res.data : res.error, !res.ok, apiKey);
  }

  if (name === "pcific_get_log") {
    const requestId = asNonEmptyString(args.requestId);

    if (!requestId) {
      return toResult(
        {
          code: "INVALID_FIELD",
          error: "requestId is required.",
          tryThis: "Pass a requestId UUID or log row number returned by pcific_list_logs.",
        },
        true,
        apiKey,
      );
    }

    const res = await callApiJson(effectiveCtx, {
      method: "GET",
      path: `/api/v1/logs/${encodeURIComponent(requestId)}`,
      apiKey,
    });

    return toResult(res.ok ? res.data : res.error, !res.ok, apiKey);
  }

  return toResult(
    {
      code: "UNKNOWN_TOOL",
      error: `Unknown MCP tool "${name}".`,
      tryThis: "Call tools/list to see the supported PCIFIC MCP tools.",
    },
    true,
    apiKey,
  );
}

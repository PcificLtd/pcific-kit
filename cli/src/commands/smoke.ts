import { randomUUID } from "node:crypto";
import {
  isJsonNumber,
  isJsonObject,
  isJsonString,
  type ApiJsonObject,
  type ApiJsonValue,
} from "../api/catalog.js";
import {
  BaseUrlError,
  DEFAULT_BASE_URL,
  formatApiError,
  normalizeBaseUrl,
  redactSecrets,
  resolveTestKey,
  type EnvRecord,
} from "../api/run.js";
import type { CliWritableStream } from "../api/search.js";

export const SMOKE_TOOLS = [
  "message-check",
  "ask-pcific",
  "safeguard",
  "orbit",
  "pixel-trace",
  "dispute-pack",
] as const;

export type SmokeToolName = (typeof SMOKE_TOOLS)[number];

export interface SmokeToolReport {
  tool: SmokeToolName;
  status: "pass" | "skip" | "fail";
  httpStatus?: number;
  latencyMs: number;
  detail: string;
  tryThis?: string;
}

export interface SmokeSuiteResult {
  ok: boolean;
  baseUrl: string;
  marketplaceId?: string;
  scopes: string[];
  results: SmokeToolReport[];
  error?: {
    code: string;
    error: string;
    tryThis: string;
  };
}

export interface RunSmokeSuiteOptions {
  cwd?: string;
  baseUrl?: string;
  marketplaceId?: string;
  tools?: SmokeToolName[];
  env?: EnvRecord;
  fetch?: typeof globalThis.fetch;
}

export interface SmokeCommandOptions {
  cwd?: string;
  baseUrl?: string;
  plain?: boolean;
  json?: boolean;
  env?: EnvRecord;
  fetch?: typeof globalThis.fetch;
  stdout?: CliWritableStream;
  stderr?: CliWritableStream;
}

const VALID_SMOKE_TOOL_SET = new Set<string>(SMOKE_TOOLS);

function parseJsonBody(rawText: string): ApiJsonValue {
  if (!rawText.trim()) return null;

  try {
    // SAFETY: JSON.parse returns JSON values matching ApiJsonValue.
    return JSON.parse(rawText) as ApiJsonValue;
  } catch {
    return rawText;
  }
}

async function sendStubRequest(options: {
  fetchFn: typeof globalThis.fetch;
  baseUrl: string;
  apiKey: string;
  method: "GET" | "POST";
  routePath: string;
  marketplaceId?: string;
  body?: ApiJsonObject;
  stub?: boolean;
}): Promise<{ ok: boolean; status: number; body: ApiJsonValue; latencyMs: number; requestId?: string; networkError?: string }> {
  const url = new URL(`${options.baseUrl}${options.routePath}`);

  if (options.marketplaceId) {
    url.searchParams.set("marketplaceId", options.marketplaceId);
  }

  const headers = new Headers({
    Accept: "application/json",
    Authorization: `Bearer ${options.apiKey}`,
  });

  if (options.stub) {
    headers.set("X-PCIFIC-Test-AI", "stub");
  }

  if (options.method === "POST") {
    headers.set("Idempotency-Key", randomUUID());
  }

  let bodyText: string | undefined;

  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    bodyText = JSON.stringify(options.body);
  }

  const start = Date.now();

  try {
    const response = await options.fetchFn(url.toString(), {
      method: options.method,
      headers,
      body: bodyText,
    });

    const rawText = await response.text();
    const latencyMs = Date.now() - start;

    return {
      ok: response.ok,
      status: response.status,
      body: parseJsonBody(rawText),
      latencyMs,
      requestId: response.headers.get("x-request-id") ?? undefined,
    };
  } catch (failure) {
    return {
      ok: false,
      status: 0,
      body: null,
      latencyMs: Date.now() - start,
      networkError: redactSecrets(failure instanceof Error ? failure.message : String(failure)),
    };
  }
}

function resolveSchemaType(schema: ApiJsonObject): string | undefined {
  if (isJsonString(schema.type)) {
    return schema.type;
  }

  if (Array.isArray(schema.type)) {
    for (const entry of schema.type) {
      if (isJsonString(entry) && entry !== "null") {
        return entry;
      }
    }
  }

  if (isJsonObject(schema.properties)) return "object";

  if (schema.items !== undefined) return "array";

  return undefined;
}

function synthesizeMoneyValue(schema: ApiJsonObject, defaultCurrency: string): ApiJsonObject {
  const props = isJsonObject(schema.properties) ? schema.properties : {};
  const amountSchema = isJsonObject(props.amount) ? props.amount : {};
  const currencySchema = isJsonObject(props.currency) ? props.currency : {};

  let amount = 1000;

  if (isJsonNumber(amountSchema.const)) {
    amount = Math.max(0, Math.round(amountSchema.const));
  } else if (Array.isArray(amountSchema.enum) && isJsonNumber(amountSchema.enum[0])) {
    amount = Math.max(0, Math.round(amountSchema.enum[0]));
  } else {
    const min = isJsonNumber(amountSchema.minimum)
      ? Math.ceil(amountSchema.minimum)
      : isJsonNumber(amountSchema.exclusiveMinimum)
        ? Math.floor(amountSchema.exclusiveMinimum) + 1
        : 0;

    const max = isJsonNumber(amountSchema.maximum)
      ? Math.floor(amountSchema.maximum)
      : isJsonNumber(amountSchema.exclusiveMaximum)
        ? Math.ceil(amountSchema.exclusiveMaximum) - 1
        : undefined;

    amount = Math.max(min, amount);

    if (max !== undefined && amount > max) {
      amount = Math.max(min, max);
    }
  }

  let currency = defaultCurrency;

  if (isJsonString(currencySchema.const)) {
    currency = currencySchema.const;
  } else if (Array.isArray(currencySchema.enum) && isJsonString(currencySchema.enum[0])) {
    currency = currencySchema.enum[0];
  }

  return { amount, currency };
}

function synthesizeStringValue(schema: ApiJsonObject): string {
  const format = isJsonString(schema.format) ? schema.format : undefined;
  let value = "PCIFIC CLI smoke test value";

  if (format === "date-time") {
    value = new Date().toISOString();
  } else if (format === "date") {
    value = new Date().toISOString().slice(0, 10);
  } else if (format === "email") {
    value = "smoke@example.com";
  } else if (format === "uri" || format === "url") {
    value = "https://example.com/smoke";
  } else if (format === "uuid") {
    value = randomUUID();
  }

  const minLength = isJsonNumber(schema.minLength) ? Math.max(0, Math.ceil(schema.minLength)) : 0;
  const maxLength = isJsonNumber(schema.maxLength) ? Math.max(0, Math.floor(schema.maxLength)) : undefined;

  if (maxLength !== undefined && value.length > maxLength) {
    value = value.slice(0, maxLength);
  }

  while (value.length < minLength) {
    value = `${value}a`;
  }

  if (maxLength !== undefined && value.length > maxLength) {
    value = value.slice(0, maxLength);
  }

  return value;
}

function synthesizeNumberValue(schema: ApiJsonObject, isInteger: boolean): number {
  const min = isJsonNumber(schema.minimum)
    ? schema.minimum
    : isJsonNumber(schema.exclusiveMinimum)
      ? schema.exclusiveMinimum + (isInteger ? 1 : 0.1)
      : undefined;

  const max = isJsonNumber(schema.maximum)
    ? schema.maximum
    : isJsonNumber(schema.exclusiveMaximum)
      ? schema.exclusiveMaximum - (isInteger ? 1 : 0.1)
      : undefined;

  let value = min !== undefined ? min : 1;

  if (max !== undefined && value > max) {
    value = max;
  }

  if (min !== undefined && max !== undefined && min <= max) {
    value = (min + max) / 2;
  }

  if (isInteger) {
    value = Math.round(value);

    if (min !== undefined && value < min) value = Math.ceil(min);

    if (max !== undefined && value > max) value = Math.floor(max);
  }

  return value;
}

function synthesizeSchemaValue(
  schema: ApiJsonObject,
  defaultCurrency: string,
  depth = 0,
): ApiJsonValue {
  if (depth > 6) return "smoke";

  if (schema.const !== undefined) {
    return schema.const;
  }

  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    const nonNull = schema.enum.find((entry) => entry !== null);

    return nonNull !== undefined ? nonNull : (schema.enum[0] ?? "smoke");
  }

  if (schema["x-pcific-money"] === true) {
    return synthesizeMoneyValue(schema, defaultCurrency);
  }

  for (const branchKey of ["oneOf", "anyOf"] as const) {
    const branches = schema[branchKey];

    if (Array.isArray(branches) && branches.length > 0) {
      for (const branch of branches) {
        if (isJsonObject(branch) && branch.type !== "null") {
          return synthesizeSchemaValue(branch, defaultCurrency, depth + 1);
        }
      }
    }
  }

  if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
    const merged: ApiJsonObject = {};

    for (const branch of schema.allOf) {
      if (isJsonObject(branch)) {
        const sub = synthesizeSchemaValue(branch, defaultCurrency, depth + 1);

        if (isJsonObject(sub)) {
          Object.assign(merged, sub);
        }
      }
    }

    if (Object.keys(merged).length > 0) {
      return merged;
    }
  }

  const kind = resolveSchemaType(schema);

  if (kind === "string") return synthesizeStringValue(schema);

  if (kind === "integer") return synthesizeNumberValue(schema, true);

  if (kind === "number") return synthesizeNumberValue(schema, false);

  if (kind === "boolean") return true;

  if (kind === "array") {
    const minItems = isJsonNumber(schema.minItems) ? Math.max(0, Math.ceil(schema.minItems)) : 1;
    const itemSchema = isJsonObject(schema.items) ? schema.items : undefined;

    if (minItems === 0 || !itemSchema) return [];

    const items: ApiJsonValue[] = [];

    for (let i = 0; i < minItems; i += 1) {
      items.push(synthesizeSchemaValue(itemSchema, defaultCurrency, depth + 1));
    }

    return items;
  }

  if (kind === "object") {
    const out: ApiJsonObject = {};
    const props = isJsonObject(schema.properties) ? schema.properties : {};

    const requiredKeys = Array.isArray(schema.required)
      ? schema.required.filter(isJsonString)
      : [];

    const keysToFill =
      requiredKeys.length > 0 ? requiredKeys : Object.keys(props).slice(0, 3);

    for (const key of keysToFill) {
      const propSchema = isJsonObject(props[key]) ? props[key] : undefined;
      out[key] = propSchema
        ? synthesizeSchemaValue(propSchema, defaultCurrency, depth + 1)
        : "PCIFIC CLI smoke test value";
    }

    return out;
  }

  return "PCIFIC CLI smoke test value";
}

function schemaContainsMoneyField(node: ApiJsonValue): boolean {
  if (Array.isArray(node)) {
    return node.some((entry) => schemaContainsMoneyField(entry));
  }

  if (!isJsonObject(node)) return false;

  if (node["x-pcific-money"] === true) return true;

  return Object.values(node).some((val) => schemaContainsMoneyField(val));
}

async function discoverSafeguardSmokePayload(options: {
  fetchFn: typeof globalThis.fetch;
  baseUrl: string;
  apiKey: string;
  marketplaceId?: string;
}): Promise<{ category?: string; listing: ApiJsonObject }> {
  const fallbackListing: ApiJsonObject = {
    title: "PCIFIC CLI smoke test listing",
    description: "Synthetic stub verification run.",
  };

  const versionsRes = await sendStubRequest({
    ...options,
    method: "GET",
    routePath: "/api/v1/schema-versions",
  });

  if (!versionsRes.ok || !isJsonObject(versionsRes.body)) {
    return { listing: fallbackListing };
  }

  const versions = Array.isArray(versionsRes.body.versions) ? versionsRes.body.versions : [];

  const newestVersionObj = versions.find(
    (entry): entry is ApiJsonObject => isJsonObject(entry) && isJsonNumber(entry.version),
  );

  const newestVersion = newestVersionObj && isJsonNumber(newestVersionObj.version)
    ? newestVersionObj.version
    : undefined;

  const rawCategories = Array.isArray(versionsRes.body.newestCategories)
    ? versionsRes.body.newestCategories
    : [];

  const categories: Array<{ category: string; parent: string | null }> = [];

  for (const entry of rawCategories) {
    if (isJsonObject(entry) && isJsonString(entry.category)) {
      categories.push({
        category: entry.category,
        parent: isJsonString(entry.parent) ? entry.parent : null,
      });
    }
  }

  if (newestVersion === undefined || categories.length === 0) {
    return { listing: fallbackListing };
  }

  const chosen = categories.find((entry) => entry.parent === null) ?? categories[0]!;
  const parentByCategory = new Map(categories.map((entry) => [entry.category, entry.parent]));
  const lineage: string[] = [];
  const visited = new Set<string>();
  let cursor: string | null = chosen.category;

  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    lineage.unshift(cursor);
    cursor = parentByCategory.get(cursor) ?? null;
  }

  const schemas: ApiJsonObject[] = [];

  for (const catName of lineage) {
    const schemaRes = await sendStubRequest({
      ...options,
      method: "GET",
      routePath: `/api/v1/schema-versions/${newestVersion}/categories/${encodeURIComponent(catName)}`,
    });

    if (schemaRes.ok && isJsonObject(schemaRes.body)) {
      schemas.push(schemaRes.body);
    }
  }

  if (schemas.length === 0) {
    return { category: chosen.category, listing: fallbackListing };
  }

  let defaultCurrency = "GBP";

  if (schemas.some((schema) => schemaContainsMoneyField(schema))) {
    const settingsRes = await sendStubRequest({
      ...options,
      method: "GET",
      routePath: "/api/v1/orbit/settings",
    });

    if (settingsRes.ok && isJsonObject(settingsRes.body) && isJsonString(settingsRes.body.currency)) {
      defaultCurrency = settingsRes.body.currency;
    }
  }

  const listing: ApiJsonObject = {};

  for (const schema of schemas) {
    const generated = synthesizeSchemaValue(schema, defaultCurrency, 0);

    if (isJsonObject(generated)) {
      Object.assign(listing, generated);
    }
  }

  return {
    category: chosen.category,
    listing: Object.keys(listing).length > 0 ? listing : fallbackListing,
  };
}

async function runSingleToolSmoke(options: {
  tool: SmokeToolName;
  fetchFn: typeof globalThis.fetch;
  baseUrl: string;
  apiKey: string;
  marketplaceId?: string;
}): Promise<SmokeToolReport> {
  const { tool, fetchFn, baseUrl, apiKey, marketplaceId } = options;
  const runToken = randomUUID().slice(0, 8);

  if (tool === "message-check") {
    const res = await sendStubRequest({
      fetchFn,
      baseUrl,
      apiKey,
      marketplaceId,
      method: "POST",
      routePath: "/api/v1/message-check",
      body: { text: "PCIFIC CLI smoke check message." },
      stub: true,
    });

    if (res.ok) {
      return {
        tool,
        status: "pass",
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        detail: `Stub check passed (HTTP ${res.status}, ${res.latencyMs}ms).`,
      };
    }

    const err = res.networkError
      ? { error: res.networkError, tryThis: "Check network connectivity and retry `npx pcific smoke`." }
      : formatApiError(res.status, res.body, res.requestId);

    return {
      tool,
      status: "fail",
      httpStatus: res.status || undefined,
      latencyMs: res.latencyMs,
      detail: err.error,
      tryThis: err.tryThis,
    };
  }

  if (tool === "ask-pcific") {
    const res = await sendStubRequest({
      fetchFn,
      baseUrl,
      apiKey,
      marketplaceId,
      method: "POST",
      routePath: "/api/v1/ask-pcific",
      body: { question: "What is your return policy?" },
      stub: true,
    });

    if (res.ok) {
      return {
        tool,
        status: "pass",
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        detail: `Stub check passed (HTTP ${res.status}, ${res.latencyMs}ms).`,
      };
    }

    const err = res.networkError
      ? { error: res.networkError, tryThis: "Check network connectivity and retry `npx pcific smoke`." }
      : formatApiError(res.status, res.body, res.requestId);

    return {
      tool,
      status: "fail",
      httpStatus: res.status || undefined,
      latencyMs: res.latencyMs,
      detail: err.error,
      tryThis: err.tryThis,
    };
  }

  if (tool === "safeguard") {
    const start = Date.now();

    const discovered = await discoverSafeguardSmokePayload({
      fetchFn,
      baseUrl,
      apiKey,
      marketplaceId,
    });

    const requestBody: ApiJsonObject = {
      listing: discovered.listing,
      requirePhotos: false,
    };

    if (discovered.category) {
      requestBody.category = discovered.category;
    }

    const res = await sendStubRequest({
      fetchFn,
      baseUrl,
      apiKey,
      marketplaceId,
      method: "POST",
      routePath: "/api/v1/safeguard/reviews",
      body: requestBody,
      stub: true,
    });

    const totalMs = Date.now() - start;

    if (res.ok) {
      return {
        tool,
        status: "pass",
        httpStatus: res.status,
        latencyMs: totalMs,
        detail: `Stub check passed (HTTP ${res.status}, ${totalMs}ms).`,
      };
    }

    const err = res.networkError
      ? { error: res.networkError, tryThis: "Check network connectivity and retry `npx pcific smoke`." }
      : formatApiError(res.status, res.body, res.requestId);

    return {
      tool,
      status: "fail",
      httpStatus: res.status || undefined,
      latencyMs: totalMs,
      detail: err.error,
      tryThis: err.tryThis,
    };
  }

  if (tool === "orbit") {
    const res = await sendStubRequest({
      fetchFn,
      baseUrl,
      apiKey,
      marketplaceId,
      method: "POST",
      routePath: "/api/v1/listings",
      body: {
        notes: "PCIFIC CLI smoke check item in good condition.",
      },
      stub: true,
    });

    if (res.ok) {
      return {
        tool,
        status: "pass",
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        detail: `Stub check passed (HTTP ${res.status}, ${res.latencyMs}ms).`,
      };
    }

    const err = res.networkError
      ? { error: res.networkError, tryThis: "Check network connectivity and retry `npx pcific smoke`." }
      : formatApiError(res.status, res.body, res.requestId);

    return {
      tool,
      status: "fail",
      httpStatus: res.status || undefined,
      latencyMs: res.latencyMs,
      detail: err.error,
      tryThis: err.tryThis,
    };
  }

  if (tool === "pixel-trace") {
    const start = Date.now();

    const createRes = await sendStubRequest({
      fetchFn,
      baseUrl,
      apiKey,
      marketplaceId,
      method: "POST",
      routePath: "/api/v1/pixel-trace/captures",
      body: {
        listingId: `pcific-smoke-${runToken}`,
        listingTitle: "PCIFIC CLI Smoke Test",
      },
      stub: true,
    });

    if (!createRes.ok) {
      const err = createRes.networkError
        ? { error: createRes.networkError, tryThis: "Check network connectivity and retry `npx pcific smoke`." }
        : formatApiError(createRes.status, createRes.body, createRes.requestId);

      return {
        tool,
        status: "fail",
        httpStatus: createRes.status || undefined,
        latencyMs: createRes.latencyMs,
        detail: err.error,
        tryThis: err.tryThis,
      };
    }

    const bodyObj = isJsonObject(createRes.body) ? createRes.body : {};

    const captureId = isJsonString(bodyObj.id)
      ? bodyObj.id
      : isJsonString(bodyObj.captureId)
        ? bodyObj.captureId
        : undefined;

    let retractNote = "";

    if (captureId) {
      const retractRes = await sendStubRequest({
        fetchFn,
        baseUrl,
        apiKey,
        marketplaceId,
        method: "POST",
        routePath: `/api/v1/pixel-trace/captures/${encodeURIComponent(captureId)}/retract`,
        stub: true,
      });

      if (!retractRes.ok) {
        const err = retractRes.networkError
          ? { error: retractRes.networkError, tryThis: `Manually retract test capture ${captureId}.` }
          : formatApiError(retractRes.status, retractRes.body, retractRes.requestId);

        return {
          tool,
          status: "fail",
          httpStatus: retractRes.status || undefined,
          latencyMs: Date.now() - start,
          detail: `Created capture ${captureId}, but retract cleanup failed: ${err.error}`,
          tryThis: err.tryThis,
        };
      }

      retractNote = " + retracted";
    }

    const totalMs = Date.now() - start;

    return {
      tool,
      status: "pass",
      httpStatus: createRes.status,
      latencyMs: totalMs,
      detail: `Stub capture created${retractNote} (HTTP ${createRes.status}, ${totalMs}ms).`,
    };
  }

  // dispute-pack: seed test sale evidence for the same listingRef before starting the dispute
  const start = Date.now();
  const listingRef = `pcific-smoke-listing-${runToken}`;
  const buyerId = `pcific-smoke-buyer-${runToken}`;
  const orderId = `pcific-smoke-order-${runToken}`;
  const disputeId = `pcific-smoke-dispute-${runToken}`;

  const seedRes = await sendStubRequest({
    fetchFn,
    baseUrl,
    apiKey,
    marketplaceId,
    method: "POST",
    routePath: "/api/v1/dispute-pack/sales",
    body: {
      listingRef,
      buyerId,
      orderId,
      soldAt: new Date().toISOString(),
      price: { amount: 1000, currency: "GBP" },
    },
    stub: true,
  });

  if (!seedRes.ok) {
    const err = seedRes.networkError
      ? { error: seedRes.networkError, tryThis: "Check network connectivity and retry `npx pcific smoke`." }
      : formatApiError(seedRes.status, seedRes.body, seedRes.requestId);

    return {
      tool,
      status: "fail",
      httpStatus: seedRes.status || undefined,
      latencyMs: Date.now() - start,
      detail: `Could not seed Dispute Pack test evidence: ${err.error}`,
      tryThis: err.tryThis,
    };
  }

  const res = await sendStubRequest({
    fetchFn,
    baseUrl,
    apiKey,
    marketplaceId,
    method: "POST",
    routePath: "/api/v1/dispute-pack/disputes",
    body: {
      listingRef,
      buyerId,
      orderId,
      disputeId,
      reason: "smoke_test",
    },
    stub: true,
  });

  const totalMs = Date.now() - start;

  if (res.ok) {
    return {
      tool,
      status: "pass",
      httpStatus: res.status,
      latencyMs: totalMs,
      detail: `Stub check passed (HTTP ${res.status}, ${totalMs}ms).`,
    };
  }

  const err = res.networkError
    ? { error: res.networkError, tryThis: "Check network connectivity and retry `npx pcific smoke`." }
    : formatApiError(res.status, res.body, res.requestId);

  return {
    tool,
    status: "fail",
    httpStatus: res.status || undefined,
    latencyMs: totalMs,
    detail: err.error,
    tryThis: err.tryThis,
  };
}

export async function runSmokeSuite(options: RunSmokeSuiteOptions = {}): Promise<SmokeSuiteResult> {
  const cwd = options.cwd ?? process.cwd();
  const fetchFn = options.fetch ?? globalThis.fetch;
  const keyResult = resolveTestKey(cwd, options.env);

  if (!keyResult.ok) {
    return {
      ok: false,
      baseUrl: options.baseUrl ?? DEFAULT_BASE_URL,
      scopes: [],
      results: [],
      error: {
        code: keyResult.code,
        error: keyResult.error,
        tryThis: keyResult.tryThis,
      },
    };
  }

  let baseUrl: string;

  try {
    baseUrl = normalizeBaseUrl(options.baseUrl ?? keyResult.baseUrl ?? DEFAULT_BASE_URL);
  } catch (failure) {
    if (failure instanceof BaseUrlError) {
      return {
        ok: false,
        baseUrl: options.baseUrl ?? DEFAULT_BASE_URL,
        scopes: [],
        results: [],
        error: {
          code: failure.code,
          error: failure.message,
          tryThis: failure.tryThis,
        },
      };
    }

    throw failure;
  }

  const keyRes = await sendStubRequest({
    fetchFn,
    baseUrl,
    apiKey: keyResult.apiKey,
    method: "GET",
    routePath: "/api/v1/key",
  });

  if (!keyRes.ok) {
    const err = keyRes.networkError
      ? { code: "NETWORK_ERROR", error: keyRes.networkError, tryThis: "Check network connectivity and PCIFIC_BASE_URL, then retry." }
      : formatApiError(keyRes.status, keyRes.body, keyRes.requestId);

    return {
      ok: false,
      baseUrl,
      scopes: [],
      results: [],
      error: {
        code: err.code,
        error: err.error,
        tryThis: err.tryThis,
      },
    };
  }

  const keyBody = isJsonObject(keyRes.body) ? keyRes.body : {};
  const scopes: string[] = [];

  if (Array.isArray(keyBody.can)) {
    for (const item of keyBody.can) {
      if (isJsonString(item)) scopes.push(item);
    }
  }

  const mp = isJsonObject(keyBody.marketplace) ? keyBody.marketplace : undefined;

  const marketplaceId =
    options.marketplaceId ??
    keyResult.marketplaceId ??
    (mp && isJsonString(mp.id) ? mp.id : undefined);

  const selectedTools: SmokeToolName[] = options.tools && options.tools.length > 0
    ? options.tools
    : [...SMOKE_TOOLS];

  const scopeSet = new Set(scopes);
  const results: SmokeToolReport[] = [];

  for (const tool of selectedTools) {
    if (scopes.length > 0 && !scopeSet.has(tool)) {
      results.push({
        tool,
        status: "skip",
        latencyMs: 0,
        detail: `Skipped: test key does not include "${tool}" scope.`,
      });
      continue;
    }

    const report = await runSingleToolSmoke({
      tool,
      fetchFn,
      baseUrl,
      apiKey: keyResult.apiKey,
      marketplaceId,
    });

    results.push(report);
  }

  const ok = !results.some((entry) => entry.status === "fail");

  return {
    ok,
    baseUrl,
    marketplaceId,
    scopes,
    results,
  };
}

export function parseSmokeToolsCsv(rawCsv: string): { ok: true; tools: SmokeToolName[] } | { ok: false; error: string; tryThis: string } {
  const parts = rawCsv
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);

  if (parts.length === 0) {
    return {
      ok: false,
      error: "No tool names were provided to --tools.",
      tryThis: `Pass a comma-separated list of tools from: ${SMOKE_TOOLS.join(", ")}.`,
    };
  }

  const tools: SmokeToolName[] = [];

  for (const part of parts) {
    if (!VALID_SMOKE_TOOL_SET.has(part)) {
      return {
        ok: false,
        error: `Unknown smoke tool "${part}".`,
        tryThis: `Choose from: ${SMOKE_TOOLS.join(", ")}.`,
      };
    }

    // SAFETY: VALID_SMOKE_TOOL_SET checks exact membership in SMOKE_TOOLS.
    const tool = part as SmokeToolName;

    if (!tools.includes(tool)) {
      tools.push(tool);
    }
  }

  return { ok: true, tools };
}

const SMOKE_HELP = [
  "Usage: pcific smoke [--tools <csv>] [--base-url <url>] [--json] [--plain]",
  "",
  "Reads active scopes from GET /api/v1/key and runs one free synthetic stub request",
  "(X-PCIFIC-Test-AI: stub) per permitted tool without consuming credits or your daily test cap.",
  "",
  `Tools: ${SMOKE_TOOLS.join(", ")}`,
].join("\n");

function writeOut(stream: CliWritableStream, line: string): void {
  stream.write(`${redactSecrets(line)}\n`);
}

export async function runSmokeCommand(
  args: string[],
  options: SmokeCommandOptions = {},
): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const stdout: CliWritableStream = options.stdout ?? process.stdout;
  const stderr: CliWritableStream = options.stderr ?? process.stderr;

  let jsonFlag = Boolean(options.json);
  let baseUrlFlag: string | undefined;
  let toolsList: SmokeToolName[] | undefined;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;

    if (arg === "--help" || arg === "-h") {
      writeOut(stdout, SMOKE_HELP);

      return 0;
    }

    if (arg === "--json") {
      jsonFlag = true;
      continue;
    }

    if (arg === "--plain") {
      continue;
    }

    if (arg === "--base-url" || arg.startsWith("--base-url=")) {
      const value = arg.startsWith("--base-url=") ? arg.slice("--base-url=".length) : args[i + 1];

      if (!value || (!arg.startsWith("--base-url=") && value.startsWith("-"))) {
        const err = {
          ok: false,
          code: "MISSING_FLAG_VALUE",
          error: "Missing value for --base-url.",
          tryThis: `Pass a URL, for example --base-url ${DEFAULT_BASE_URL}`,
        };

        if (jsonFlag) writeOut(stdout, JSON.stringify(err));
        else writeOut(stderr, `Error [${err.code}]: ${err.error}\nNext: ${err.tryThis}`);

        return 1;
      }

      if (!arg.startsWith("--base-url=")) i += 1;
      baseUrlFlag = value;
      continue;
    }

    if (arg === "--tools" || arg.startsWith("--tools=")) {
      const value = arg.startsWith("--tools=") ? arg.slice("--tools=".length) : args[i + 1];

      if (!value || (!arg.startsWith("--tools=") && value.startsWith("-"))) {
        const err = {
          ok: false,
          code: "MISSING_FLAG_VALUE",
          error: "Missing value for --tools.",
          tryThis: `Pass a comma-separated list, for example --tools message-check,safeguard`,
        };

        if (jsonFlag) writeOut(stdout, JSON.stringify(err));
        else writeOut(stderr, `Error [${err.code}]: ${err.error}\nNext: ${err.tryThis}`);

        return 1;
      }

      if (!arg.startsWith("--tools=")) i += 1;
      const parsed = parseSmokeToolsCsv(value);

      if (!parsed.ok) {
        const err = { ok: false, code: "INVALID_TOOL", error: parsed.error, tryThis: parsed.tryThis };

        if (jsonFlag) writeOut(stdout, JSON.stringify(err));
        else writeOut(stderr, `Error [${err.code}]: ${err.error}\nNext: ${err.tryThis}`);

        return 1;
      }

      toolsList = parsed.tools;
      continue;
    }

    const err = {
      ok: false,
      code: "UNKNOWN_FLAG",
      error: `Unknown argument "${arg}" for pcific smoke.`,
      tryThis: "Run pcific smoke --help to see supported options.",
    };

    if (jsonFlag) writeOut(stdout, JSON.stringify(err));
    else writeOut(stderr, `Error [${err.code}]: ${err.error}\nNext: ${err.tryThis}`);

    return 1;
  }

  const suite = await runSmokeSuite({
    cwd,
    baseUrl: baseUrlFlag ?? options.baseUrl,
    tools: toolsList,
    env: options.env,
    fetch: options.fetch,
  });

  if (suite.error) {
    if (jsonFlag) {
      writeOut(stdout, JSON.stringify({ ok: false, ...suite.error }));
    } else {
      writeOut(stderr, `Error [${suite.error.code}]: ${suite.error.error}`);
      writeOut(stderr, `Next: ${suite.error.tryThis}`);
    }

    return 1;
  }

  if (jsonFlag) {
    writeOut(
      stdout,
      JSON.stringify({
        command: "smoke",
        ok: suite.ok,
        baseUrl: suite.baseUrl,
        marketplaceId: suite.marketplaceId ?? null,
        scopes: suite.scopes,
        results: suite.results,
      }),
    );

    return suite.ok ? 0 : 1;
  }

  writeOut(stdout, `PCIFIC Smoke Check (${suite.baseUrl})`);
  writeOut(stdout, "");

  for (const item of suite.results) {
    const tag = item.status === "pass" ? "[PASS]" : item.status === "skip" ? "[SKIP]" : "[FAIL]";
    writeOut(stdout, `${tag} ${item.tool}: ${item.detail}`);

    if (item.tryThis) {
      writeOut(stdout, `       Next: ${item.tryThis}`);
    }
  }

  return suite.ok ? 0 : 1;
}

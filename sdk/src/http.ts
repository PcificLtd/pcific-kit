import { PcificApiError, type PcificProblem } from "./errors.js";
import { isBoolean, isJsonObject, isString, parseJsonValue, type JsonValue } from "./json.js";
import { serializeFormData } from "./multipart.js";
import { signRequest } from "./verify.js";

export interface RequestOptions {
  marketplaceId?: string;
  idempotencyKey?: string | false;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  testAiStub?: boolean;
}

export interface HttpClientConfig {
  baseUrl: string;
  apiKey: string;
  signingSecret?: string;
  marketplaceId?: string;
  testAiStub?: boolean;
  fetch: typeof globalThis.fetch;
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  random: () => number;
}

interface InternalRequestParams extends RequestOptions {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  jsonBody?: JsonValue | object;
  formData?: FormData;
  binaryBody?: { bytes: Uint8Array; contentType: string };
  accept?: string;
  auth?: boolean;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const TEXT_ENCODER = new TextEncoder();

function isExplicitIdempotencyKey(value: string | false | undefined): value is string {
  return typeof value === "string";
}

function parseRetryAfterMs(headerValue: string | null, nowMs: number): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();

  if (/^\d+$/u.test(trimmed)) {
    return Number(trimmed) * 1000;
  }

  const dateMs = Date.parse(trimmed);

  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - nowMs);
  }

  return null;
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function decodeProblems(value: JsonValue | undefined): PcificProblem[] {
  if (!Array.isArray(value)) return [];
  const problems: PcificProblem[] = [];

  for (const item of value) {
    if (!isJsonObject(item)) continue;
    const problem: PcificProblem = {};

    if (isString(item.path)) problem.path = item.path;

    if (isString(item.where)) problem.where = item.where;

    if (isString(item.problem)) problem.problem = item.problem;

    if (isString(item.tryThis)) problem.tryThis = item.tryThis;

    if (isString(item.category)) problem.category = item.category;
    problems.push(problem);
  }

  return problems;
}

async function parseApiError(response: Response): Promise<PcificApiError> {
  const requestIdFromHeader = response.headers.get("x-request-id") ?? undefined;
  let rawBody: JsonValue | undefined;

  try {
    const text = await response.text();

    if (text.length > 0) {
      try {
        rawBody = parseJsonValue(text);
      } catch {
        rawBody = text;
      }
    }
  } catch {
    rawBody = undefined;
  }

  if (isJsonObject(rawBody)) {
    return new PcificApiError({
      status: response.status,
      code: isString(rawBody.code) ? rawBody.code : `HTTP_${response.status}`,
      error: isString(rawBody.error)
        ? rawBody.error
        : `PCIFIC API request failed with HTTP ${response.status}.`,
      tryThis: isString(rawBody.tryThis)
        ? rawBody.tryThis
        : "Inspect the response status and request parameters, then try again.",
      where: isString(rawBody.where) ? rawBody.where : undefined,
      retryable: isBoolean(rawBody.retryable) ? rawBody.retryable : isRetryableStatus(response.status),
      problems: decodeProblems(rawBody.problems),
      requestId: isString(rawBody.requestId) ? rawBody.requestId : requestIdFromHeader,
      existingId: isString(rawBody.existingId) ? rawBody.existingId : undefined,
      rawBody,
    });
  }

  return new PcificApiError({
    status: response.status,
    code: `HTTP_${response.status}`,
    error: `PCIFIC API request failed with HTTP ${response.status}.`,
    tryThis: "Retry the request if it is a transient server error, or contact PCIFIC support with the requestId.",
    retryable: isRetryableStatus(response.status),
    requestId: requestIdFromHeader,
    rawBody,
  });
}

export class PcificHttpClient {
  readonly config: HttpClientConfig;

  constructor(config: Partial<HttpClientConfig> & { apiKey: string }) {
    this.config = {
      baseUrl: (config.baseUrl ?? "https://business.pcific.ai").replace(/\/+$/u, ""),
      apiKey: config.apiKey,
      signingSecret: config.signingSecret,
      marketplaceId: config.marketplaceId,
      testAiStub: config.testAiStub,
      fetch: config.fetch ?? globalThis.fetch,
      maxRetries: config.maxRetries ?? 3,
      baseDelayMs: config.baseDelayMs ?? 250,
      maxDelayMs: config.maxDelayMs ?? 10_000,
      sleep: config.sleep ?? defaultSleep,
      now: config.now ?? (() => Date.now()),
      random: config.random ?? (() => Math.random()),
    };
  }

  private buildUrl(
    path: string,
    query?: Record<string, string | number | boolean | undefined | null>,
    marketplaceId?: string,
  ): string {
    const url = new URL(`${this.config.baseUrl}${path}`);
    const effectiveMarketplace = marketplaceId ?? this.config.marketplaceId;

    if (effectiveMarketplace && (!query || query.marketplaceId === undefined)) {
      url.searchParams.set("marketplaceId", effectiveMarketplace);
    }

    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null) {
          url.searchParams.set(key, String(value));
        }
      }
    }

    return url.toString();
  }

  private computeBackoffMs(attempt: number, retryAfterHeader: string | null): number {
    const retryAfterMs = parseRetryAfterMs(retryAfterHeader, this.config.now());

    if (retryAfterMs !== null) {
      return Math.min(retryAfterMs, Math.max(this.config.maxDelayMs, retryAfterMs));
    }

    const exp = Math.min(this.config.maxDelayMs, this.config.baseDelayMs * 2 ** attempt);
    const jitter = Math.floor(exp * 0.25 * this.config.random());

    return Math.min(this.config.maxDelayMs, exp + jitter);
  }

  private async prepareBody(params: InternalRequestParams): Promise<{
    bodyBytes: Uint8Array | undefined;
    contentType: string | undefined;
  }> {
    if (params.formData) {
      const serialized = await serializeFormData(params.formData);

      return { bodyBytes: serialized.body, contentType: serialized.contentType };
    }

    if (params.binaryBody) {
      return { bodyBytes: params.binaryBody.bytes, contentType: params.binaryBody.contentType };
    }

    if (params.jsonBody !== undefined) {
      return {
        bodyBytes: TEXT_ENCODER.encode(JSON.stringify(params.jsonBody)),
        contentType: "application/json",
      };
    }

    return { bodyBytes: undefined, contentType: undefined };
  }

  async send(params: InternalRequestParams): Promise<Response> {
    const url = this.buildUrl(params.path, params.query, params.marketplaceId);
    const { bodyBytes, contentType } = await this.prepareBody(params);

    const isMutating = MUTATING_METHODS.has(params.method);

    const idempotencyKey =
      params.idempotencyKey === false
        ? undefined
        : isExplicitIdempotencyKey(params.idempotencyKey)
          ? params.idempotencyKey
          : isMutating
            ? crypto.randomUUID()
            : undefined;

    const useAuth = params.auth !== false;
    const useStub = params.testAiStub ?? this.config.testAiStub;

    let attempt = 0;

    while (true) {
      const headers = new Headers(params.headers);

      if (useAuth) {
        headers.set("Authorization", `Bearer ${this.config.apiKey}`);
      }

      if (contentType) {
        headers.set("Content-Type", contentType);
      }

      if (params.accept) {
        headers.set("Accept", params.accept);
      } else if (!headers.has("Accept")) {
        headers.set("Accept", "application/json");
      }

      if (idempotencyKey) {
        headers.set("Idempotency-Key", idempotencyKey);
      }

      if (useStub) {
        headers.set("X-PCIFIC-Test-AI", "stub");
      }

      if (useAuth && this.config.signingSecret) {
        const signature = await signRequest({
          method: params.method,
          url,
          bodyBytes,
          secret: this.config.signingSecret,
          timestamp: Math.floor(this.config.now() / 1000),
        });

        headers.set("PCIFIC-Signature", signature);
      }

      let response: Response;

      try {
        // SAFETY: Uint8Array is a valid Fetch BodyInit buffer view in standard Fetch APIs.
        const bodyInit = bodyBytes as BodyInit | undefined;
        response = await this.config.fetch(url, {
          method: params.method,
          headers,
          body: bodyInit,
          signal: params.signal,
        });
      } catch (networkError) {
        if (params.signal?.aborted || attempt >= this.config.maxRetries) {
          throw networkError;
        }

        const delayMs = this.computeBackoffMs(attempt, null);
        attempt += 1;
        await this.config.sleep(delayMs);
        continue;
      }

      if (response.ok) {
        return response;
      }

      if (isRetryableStatus(response.status) && attempt < this.config.maxRetries && !params.signal?.aborted) {
        const delayMs = this.computeBackoffMs(attempt, response.headers.get("retry-after"));

        try {
          await response.arrayBuffer();
        } catch {
          // Ignore drain errors on retryable failures.
        }

        attempt += 1;
        await this.config.sleep(delayMs);
        continue;
      }

      throw await parseApiError(response);
    }
  }

  async requestJson<T>(params: InternalRequestParams): Promise<T> {
    const response = await this.send(params);
    const text = await response.text();

    // SAFETY: Caller requests the documented response type T for this endpoint; 204 endpoints use requestVoid.
    return parseJsonValue(text) as T;
  }

  async requestBinary(params: InternalRequestParams): Promise<Uint8Array> {
    const response = await this.send(params);

    return new Uint8Array(await response.arrayBuffer());
  }

  async requestVoid(params: InternalRequestParams): Promise<void> {
    await this.send(params);
  }

  async requestStream(params: InternalRequestParams): Promise<ReadableStream<Uint8Array>> {
    const response = await this.send({ ...params, accept: "text/event-stream" });

    if (!response.body) {
      throw new PcificApiError({
        status: response.status,
        code: "EMPTY_STREAM",
        error: "PCIFIC returned an empty response body for the event stream.",
        tryThis: "Retry the request or fall back to polling GET.",
      });
    }

    return response.body;
  }
}

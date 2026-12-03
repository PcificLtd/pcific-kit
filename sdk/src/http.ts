import { PcificApiError, type PcificProblem } from "./errors.js";
import { isBoolean, isJsonObject, isString, parseJsonValue, type JsonValue } from "./json.js";
import { serializeFormData } from "./multipart.js";
import { signRequest } from "./verify.js";

export type FailOpenErrorHandler = (cause: unknown, context: { method: string; path: string }) => void;

export type FailOpenResult<T, TFailOpen extends boolean = false> = true extends TFailOpen ? T | null : T;

export interface RequestOptions<TFailOpen extends boolean = boolean> {
  marketplaceId?: string;
  idempotencyKey?: string | false;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  testAiStub?: boolean;
  timeoutMs?: number;
  maxRetries?: number;
  failOpen?: TFailOpen;
  onError?: FailOpenErrorHandler;
}

export type StreamRequestOptions = Omit<RequestOptions<false>, "failOpen">;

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
  onError?: FailOpenErrorHandler;
}

export interface InternalRequestParams<TFailOpen extends boolean = boolean>
  extends RequestOptions<TFailOpen> {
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

const NON_RETRYABLE_429_CODES = new Set([
  "TEST_DAILY_CAP_REACHED",
  "SPEND_LIMIT_REACHED",
  "OUT_OF_CREDITS",
]);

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

function defaultFailOpenErrorHandler(cause: unknown, context: { method: string; path: string }): void {
  console.warn(`[pcific] failOpen suppressed error for ${context.method} ${context.path}:`, cause);
}

export function buildEffectiveSignal(signal?: AbortSignal, timeoutMs?: number): AbortSignal | undefined {
  if (timeoutMs === undefined) {
    return signal;
  }

  const timeoutSignal = AbortSignal.timeout(timeoutMs);

  if (!signal) {
    return timeoutSignal;
  }

  return AbortSignal.any([signal, timeoutSignal]);
}

function abortReasonOf(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) {
    return signal.reason;
  }

  if (typeof DOMException !== "undefined" && signal.reason instanceof DOMException) {
    return signal.reason;
  }

  return new DOMException("The operation was aborted.", "AbortError");
}

async function sleepWithSignal(
  ms: number,
  sleepFn: (durationMs: number) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  if (!signal) {
    await sleepFn(ms);

    return;
  }

  if (signal.aborted) {
    throw abortReasonOf(signal);
  }

  if (sleepFn === defaultSleep) {
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        reject(abortReasonOf(signal));
      };

      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);

      signal.addEventListener("abort", onAbort, { once: true });
    });

    return;
  }

  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      reject(abortReasonOf(signal));
    };

    signal.addEventListener("abort", onAbort, { once: true });

    sleepFn(ms).then(
      () => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

/**
 * Wraps a ReadableStream so aborting `signal` (including `AbortSignal.timeout`) immediately
 * cancels the underlying reader and errors any consumer reading the stream.
 */
function wrapStreamWithAbortSignal(
  source: ReadableStream<Uint8Array>,
  signal: AbortSignal | undefined,
): ReadableStream<Uint8Array> {
  if (!signal) return source;

  const reader = source.getReader();
  let cleanupAbort: (() => void) | undefined;

  const detach = () => {
    cleanupAbort?.();
    cleanupAbort = undefined;
  };

  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (signal.aborted) {
        const reason = abortReasonOf(signal);
        void reader.cancel(reason).catch(() => {});
        controller.error(reason);

        return;
      }

      const onAbort = () => {
        detach();
        const reason = abortReasonOf(signal);
        void reader.cancel(reason).catch(() => {});

        try {
          controller.error(reason);
        } catch {
          // Stream may already be closed or errored.
        }
      };

      signal.addEventListener("abort", onAbort, { once: true });
      cleanupAbort = () => {
        signal.removeEventListener("abort", onAbort);
      };
    },
    async pull(controller) {
      if (signal.aborted) {
        detach();
        const reason = abortReasonOf(signal);
        void reader.cancel(reason).catch(() => {});
        controller.error(reason);

        return;
      }

      try {
        const { value, done } = await reader.read();

        if (signal.aborted) {
          detach();

          return;
        }

        if (done) {
          detach();
          controller.close();

          return;
        }

        controller.enqueue(value);
      } catch (err) {
        detach();

        try {
          controller.error(err);
        } catch {
          // Stream already errored by abort listener.
        }
      }
    },
    async cancel(reason) {
      detach();
      await reader.cancel(reason).catch(() => {});
    },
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
    const code = isString(rawBody.code) ? rawBody.code : `HTTP_${response.status}`;

    const defaultRetryable =
      response.status === 429 && NON_RETRYABLE_429_CODES.has(code)
        ? false
        : isRetryableStatus(response.status);

    return new PcificApiError({
      status: response.status,
      code,
      error: isString(rawBody.error)
        ? rawBody.error
        : `PCIFIC API request failed with HTTP ${response.status}.`,
      tryThis: isString(rawBody.tryThis)
        ? rawBody.tryThis
        : "Inspect the response status and request parameters, then try again.",
      where: isString(rawBody.where) ? rawBody.where : undefined,
      retryable: isBoolean(rawBody.retryable) ? rawBody.retryable : defaultRetryable,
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
      onError: config.onError,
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

  private computeBackoffMs(attempt: number, retryAfterMs: number | null): number {
    if (retryAfterMs !== null) {
      return Math.min(retryAfterMs, this.config.maxDelayMs);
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

  private reportFailOpenError(cause: unknown, params: InternalRequestParams): void {
    const handler = params.onError ?? this.config.onError ?? defaultFailOpenErrorHandler;
    handler(cause, { method: params.method, path: params.path });
  }

  async send(params: InternalRequestParams, prebuiltSignal?: AbortSignal): Promise<Response> {
    const url = this.buildUrl(params.path, params.query, params.marketplaceId);
    const { bodyBytes, contentType } = await this.prepareBody(params);

    const isMutating = MUTATING_METHODS.has(params.method);
    const disableMutatingRetry = isMutating && params.idempotencyKey === false;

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
    const maxRetries = disableMutatingRetry ? 0 : (params.maxRetries ?? this.config.maxRetries);
    const effectiveSignal = prebuiltSignal ?? buildEffectiveSignal(params.signal, params.timeoutMs);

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

      if (effectiveSignal?.aborted) {
        throw abortReasonOf(effectiveSignal);
      }

      let response: Response;

      try {
        // SAFETY: Uint8Array is a valid Fetch BodyInit buffer view in standard Fetch APIs.
        const bodyInit = bodyBytes as BodyInit | undefined;
        response = await this.config.fetch(url, {
          method: params.method,
          headers,
          body: bodyInit,
          signal: effectiveSignal,
        });
      } catch (networkError) {
        if (effectiveSignal?.aborted || attempt >= maxRetries) {
          throw networkError;
        }

        const delayMs = this.computeBackoffMs(attempt, null);
        attempt += 1;
        await sleepWithSignal(delayMs, this.config.sleep, effectiveSignal);
        continue;
      }

      if (response.ok) {
        return response;
      }

      const apiError = await parseApiError(response);

      if (
        !isRetryableStatus(response.status) ||
        attempt >= maxRetries ||
        effectiveSignal?.aborted
      ) {
        throw apiError;
      }

      if (response.status === 429) {
        if (apiError.retryable === false || NON_RETRYABLE_429_CODES.has(apiError.code)) {
          throw apiError;
        }
      } else if (apiError.retryable === false) {
        throw apiError;
      }

      const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"), this.config.now());

      if (retryAfterMs !== null && retryAfterMs > this.config.maxDelayMs) {
        throw apiError;
      }

      const delayMs = this.computeBackoffMs(attempt, retryAfterMs);
      attempt += 1;
      await sleepWithSignal(delayMs, this.config.sleep, effectiveSignal);
    }
  }

  async requestJson<T, TFailOpen extends boolean = false>(
    params: InternalRequestParams<TFailOpen>,
  ): Promise<FailOpenResult<T, TFailOpen>> {
    try {
      const response = await this.send(params);
      const text = await response.text();

      // SAFETY: Caller requests the documented response type T for this endpoint; 204 endpoints use requestVoid.
      return parseJsonValue(text) as FailOpenResult<T, TFailOpen>;
    } catch (error) {
      if (params.failOpen) {
        this.reportFailOpenError(error, params);

        // SAFETY: When params.failOpen is true, true extends TFailOpen so FailOpenResult<T, TFailOpen> includes null.
        return null as FailOpenResult<T, TFailOpen>;
      }

      throw error;
    }
  }

  async requestBinary<T = Uint8Array, TFailOpen extends boolean = false>(
    params: InternalRequestParams<TFailOpen>,
  ): Promise<FailOpenResult<T, TFailOpen>> {
    try {
      const response = await this.send(params);

      // SAFETY: Default T is Uint8Array for binary endpoints.
      return new Uint8Array(await response.arrayBuffer()) as FailOpenResult<T, TFailOpen>;
    } catch (error) {
      if (params.failOpen) {
        this.reportFailOpenError(error, params);

        // SAFETY: When params.failOpen is true, true extends TFailOpen so FailOpenResult<T, TFailOpen> includes null.
        return null as FailOpenResult<T, TFailOpen>;
      }

      throw error;
    }
  }

  async requestVoid(params: InternalRequestParams): Promise<void> {
    try {
      await this.send(params);
    } catch (error) {
      if (params.failOpen) {
        this.reportFailOpenError(error, params);

        return;
      }

      throw error;
    }
  }

  async requestStream(
    params: Omit<InternalRequestParams<false>, "failOpen">,
  ): Promise<ReadableStream<Uint8Array>> {
    const effectiveSignal = buildEffectiveSignal(params.signal, params.timeoutMs);
    const response = await this.send({ ...params, accept: "text/event-stream" }, effectiveSignal);

    if (!response.body) {
      throw new PcificApiError({
        status: response.status,
        code: "EMPTY_STREAM",
        error: "PCIFIC returned an empty response body for the event stream.",
        tryThis: "Retry the request or fall back to polling GET.",
      });
    }

    return wrapStreamWithAbortSignal(response.body, effectiveSignal);
  }
}

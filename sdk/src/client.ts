import { resolvePcificAuth, type PcificMode, type ResolvePcificAuthOptions } from "./auth.js";
import { PcificStreamError } from "./errors.js";
import {
  PcificHttpClient,
  type FailOpenErrorHandler,
  type FailOpenResult,
  type RequestOptions,
  type StreamRequestOptions,
} from "./http.js";
import { isJsonObject, isString, parseJsonValue, type JsonObject } from "./json.js";
import { normalizeUpload, type UploadInput } from "./multipart.js";
import { parseSseStream, type SseFrame } from "./sse.js";
import type {
  AccountKeyResponse,
  AccountMarketplacesResponse,
  AccountMeResponse,
  AccountSettingsResponse,
  AccountUpdateSettingsResponse,
  AccountUsageResponse,
  AskPcificResponse,
  AskPcificSettingsResponse,
  AskPcificStreamChunk,
  AskPcificUpdateSettingsResponse,
  CatalogueDraftResponse,
  CataloguePublishInput,
  CataloguePublishResponse,
  CataloguePutCategoryResponse,
  CatalogueStatusResponse,
  DisputePackCaptureListingResponse,
  DisputePackCreateDisputeResponse,
  DisputePackDisputeResponse,
  DisputePackPushListingResponse,
  DisputePackRecordMessageResponse,
  DisputePackRecordSaleResponse,
  DisputePackRecordTrackingResponse,
  DisputePackReleaseDisputeResponse,
  EmbedBrandingResponse,
  EmbedSessionResponse,
  EmbedUpdateBrandingResponse,
  ImageGetResponse,
  ImageUploadResponse,
  MessageCheckFlagsResponse,
  MessageCheckPolicyResponse,
  MessageCheckPresentResponse,
  MessageCheckResponse,
  MessageCheckReviewFlagResponse,
  MessageCheckUpdatePolicyResponse,
  MessageCheckVerifyOnlineResponse,
  OrbitAnswerQuestionsResponse,
  OrbitCancelResponse,
  OrbitChatResponse,
  OrbitCheckResponse,
  OrbitCreateListingResponse,
  OrbitListingResponse,
  OrbitOutcomeResponse,
  OrbitPublishResponse,
  OrbitRetryResponse,
  OrbitSettingsResponse,
  OrbitSubmitEditsResponse,
  OrbitUpdateSettingsResponse,
  PcificWebhookEvent,
  PixelTraceCaptureResponse,
  PixelTraceCertificateResponse,
  PixelTraceCheckPhotoResponse,
  PixelTraceCompleteCaptureResponse,
  PixelTraceConfirmTestCaptureResponse,
  PixelTraceCreateCaptureResponse,
  PixelTraceRetractCaptureResponse,
  PixelTraceUploadTestPhotoResponse,
  SafeguardAnswerQuestionsResponse,
  SafeguardCreateReviewResponse,
  SafeguardRetryResponse,
  SafeguardReviewResponse,
  SafeguardSettingsResponse,
  SafeguardUpdateSettingsResponse,
  WebhookCreateInput,
  WebhookCreateResponse,
  WebhookGetResponse,
  WebhookListResponse,
  WebhookUpdateInput,
  WebhookUpdateResponse,
} from "./types.js";
import {
  parseWebhookEvent,
  verifyMessageCheckReceipt,
  verifyPixelTraceManifest,
  verifyWebhookSignature,
  type JsonWebKeySet,
  type ParseWebhookEventOptions,
  type VerifyMessageCheckReceiptOptions,
  type VerifyMessageCheckReceiptResult,
  type VerifyPixelTraceManifestOptions,
  type VerifyPixelTraceManifestResult,
  type VerifyWebhookSignatureOptions,
  type VerifyWebhookSignatureResult,
} from "./verify.js";

export interface PcificClientOptions extends ResolvePcificAuthOptions {
  baseUrl?: string;
  signingSecret?: string;
  marketplaceId?: string;
  testAiStub?: boolean;
  fetch?: typeof globalThis.fetch;
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
  aiNoticeTtlMs?: number;
  onError?: FailOpenErrorHandler;
}

export interface MoneyMinorUnits {
  amount: number;
  currency: string;
}

export interface WaitOptions<TSnapshot = JsonObject, TFailOpen extends boolean = boolean>
  extends RequestOptions<TFailOpen> {
  mode?: "sse" | "poll";
  pollIntervalMs?: number;
  timeoutMs?: number;
  onStatus?: (snapshot: TSnapshot) => void;
}

export interface GetAiNoticeOptions<TFailOpen extends boolean = boolean>
  extends RequestOptions<TFailOpen> {
  ttlMs?: number;
  forceRefresh?: boolean;
}

export interface CreateListingInput {
  notes?: string | null;
  details?: JsonObject | null;
  images?: string[] | null;
  category?: string | null;
  price?: boolean | null;
  safeguard?: boolean | null;
  faq?: boolean | null;
  modelTier?: "standard" | "ultra-fast" | null;
  listingRef?: string | null;
  editChat?: boolean | null;
}

export interface CreateReviewInput {
  category?: string | null;
  listing?: JsonObject | null;
  images?: string[] | null;
  requirePhotos?: boolean | null;
  sellerNotes?: string | null;
  orbitRunId?: string | null;
  review?: boolean | null;
  faq?: boolean | null;
  rewrite?: boolean | string[] | null;
  modelTier?: "standard" | "ultra-fast" | null;
  listingRef?: string | null;
}

export interface AskPcificInput {
  question: string;
  quotes?: boolean;
  modelTier?: "standard" | "ultra-fast" | null;
  conversationId?: string | null;
  buyer?: { accountId?: string | null } | null;
  item?: {
    id?: string | number | null;
    type?: string | null;
    title?: string | null;
    url?: string | null;
    reservedForAccountId?: string | null;
    price?: MoneyMinorUnits;
    details?: Record<string, string | number | boolean | null> | null;
  } | null;
}

export interface MessageCheckSender {
  id?: string;
  accountCreatedAt?: string;
  accountAgeDays?: number;
  completedOrders?: number;
}

export interface MessageCheckInput {
  text: string;
  conversationId?: string;
  sender?: MessageCheckSender;
  context?: {
    orderPlaced?: boolean;
    recentMessages?: Array<{ text: string; fromSender: boolean }>;
  };
  confirmToken?: string;
  metadata?: JsonObject;
}

export interface MessageCheckPresentInput {
  conversationId?: string;
  messages: Array<{
    id: string;
    text: string;
    sender?: MessageCheckSender;
    context?: { orderPlaced?: boolean };
  }>;
}

export interface MessageCheckVerifyOnlineInput {
  receipt: string;
  text: string;
  maskedText?: string;
  conversationId?: string;
  senderId?: string;
}

export interface DisputePackPushListingInput {
  listingRef: string;
  listing: JsonObject | string;
  occurredAt?: string;
  photos?: UploadInput[];
}

export interface DisputePackRecordSaleInput {
  listingRef: string;
  buyerId: string;
  orderId: string;
  soldAt: string;
  price: MoneyMinorUnits;
}

export interface DisputePackRecordMessageInput {
  listingRef: string;
  buyerId: string;
  role: "buyer" | "seller";
  messageId: string;
  sentAt: string;
  text: string;
  attachments?: Array<{ name?: string; contentType?: string }>;
}

export interface DisputePackRecordTrackingInput {
  listingRef?: string;
  orderId: string;
  carrier: string;
  trackingNumber: string;
  events?: Array<{ at?: string; status?: string; location?: string }>;
  deliveredAt?: string | null;
}

export interface DisputePackCreateDisputeInput {
  listingRef: string;
  buyerId: string;
  orderId: string;
  disputeId: string;
  reason: string;
  note?: string;
  sellerEmail?: string;
}

export interface EmbedSessionInput {
  origin: string;
  tools: Array<"orbit" | "safeguard" | "ask-pcific" | "pixel-trace" | "message-check">;
  minutes?: number;
  chat?: {
    conversationId?: string;
    sender: MessageCheckSender & { id: string };
    orderPlaced?: boolean;
  };
}

export interface CataloguePutCategoryOptions<TFailOpen extends boolean = boolean>
  extends RequestOptions<TFailOpen> {
  parent?: string;
}

const DEFAULT_AI_NOTICE_TTL_MS = 5 * 60 * 1000;

const DEFAULT_MESSAGE_CHECK_TIMEOUT_MS = 1_500;

const DEFAULT_MESSAGE_CHECK_MAX_RETRIES = 0;

const ORBIT_TERMINAL_STATUSES = new Set(["listing", "questions", "failed", "cancelled"]);

const SAFEGUARD_TERMINAL_STATUSES = new Set(["done", "questions", "failed"]);

function encodePathSegment(segment: string): string {
  return encodeURIComponent(segment);
}

function isStringId(value: string | CreateListingInput | CreateReviewInput): value is string {
  return typeof value === "string";
}

function isRawListingJson(value: JsonObject | string): value is string {
  return typeof value === "string";
}

interface StreamErrorFrame {
  error?: string;
  code?: string;
  tryThis?: string;
}

function hasSnapshotStatus(value: OrbitListingResponse | SafeguardReviewResponse): value is OrbitListingResponse | SafeguardReviewResponse {
  return typeof value === "object" && value !== null && "status" in value;
}

function parseStreamErrorFrame(rawData: string): StreamErrorFrame {
  try {
    const parsed = parseJsonValue(rawData);

    if (isJsonObject(parsed)) {
      return {
        error: isString(parsed.error) ? parsed.error : undefined,
        code: isString(parsed.code) ? parsed.code : undefined,
        tryThis: isString(parsed.tryThis) ? parsed.tryThis : undefined,
      };
    }
  } catch {
    // Non-JSON error frame
  }

  return {};
}

export class PcificClient {
  readonly mode: PcificMode;
  readonly http: PcificHttpClient;

  private readonly aiNoticeCache = new Map<string, { value: string; expiresAt: number }>();
  private readonly defaultAiNoticeTtlMs: number;
  private readonly defaultOnError?: FailOpenErrorHandler;

  constructor(options: PcificClientOptions = {}) {
    const auth = resolvePcificAuth(options);
    this.mode = auth.mode;
    this.defaultAiNoticeTtlMs = options.aiNoticeTtlMs ?? DEFAULT_AI_NOTICE_TTL_MS;
    this.defaultOnError = options.onError;
    this.http = new PcificHttpClient({
      apiKey: auth.apiKey,
      baseUrl: options.baseUrl,
      signingSecret: options.signingSecret,
      marketplaceId: options.marketplaceId,
      testAiStub: options.testAiStub,
      fetch: options.fetch,
      maxRetries: options.maxRetries,
      baseDelayMs: options.baseDelayMs,
      maxDelayMs: options.maxDelayMs,
      sleep: options.sleep,
      now: options.now,
      random: options.random,
      onError: options.onError,
    });
  }

  private async runSafe<T>(
    context: { method: string; path: string },
    fn: () => Promise<T>,
    options?: RequestOptions,
  ): Promise<T | null> {
    try {
      return await fn();
    } catch (error) {
      const handler = options?.onError ?? this.defaultOnError;

      if (handler) {
        handler(error, context);
      } else {
        console.warn(`[pcific] disputePack.safe suppressed error for ${context.method} ${context.path}:`, error);
      }

      return null;
    }
  }

  /**
   * Reads and caches the shop's aiNotice from GET /api/v1/marketplace/settings.
   * Explicitly preserves "" (empty string) as a cached valid value (never treating "" as a cache miss).
   */
  async getAiNotice<TFailOpen extends boolean = false>(
    options?: GetAiNoticeOptions<TFailOpen>,
  ): Promise<FailOpenResult<string, TFailOpen>> {
    const cacheKey = options?.marketplaceId ?? this.http.config.marketplaceId ?? "__default__";
    const nowMs = this.http.config.now();
    const ttlMs = options?.ttlMs ?? this.defaultAiNoticeTtlMs;

    if (!options?.forceRefresh && this.aiNoticeCache.has(cacheKey)) {
      const entry = this.aiNoticeCache.get(cacheKey)!;

      if (entry.expiresAt > nowMs) {
        return entry.value;
      }
    }

    const settings = await this.account.getSettings(options);

    if (settings === null) {
      // SAFETY: settings is only null when failOpen is true, so FailOpenResult<string, TFailOpen> includes null.
      return null as FailOpenResult<string, TFailOpen>;
    }

    const notice = isString(settings.aiNotice) ? settings.aiNotice : "";
    this.aiNoticeCache.set(cacheKey, { value: notice, expiresAt: nowMs + ttlMs });

    return notice;
  }

  invalidateAiNoticeCache(marketplaceId?: string): void {
    if (marketplaceId === undefined) {
      this.aiNoticeCache.clear();

      return;
    }

    this.aiNoticeCache.delete(marketplaceId);
  }

  // --- Images ----------------------------------------------------------------

  readonly images = {
    upload: async <TFailOpen extends boolean = false>(
      files: UploadInput[],
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<ImageUploadResponse, TFailOpen>> => {
      const formData = new FormData();
      files.forEach((file, index) => {
        const normalized = normalizeUpload(file, `photo-${index + 1}.jpg`, "image/jpeg");
        formData.append("photos", normalized.blob, normalized.filename);
      });

      return this.http.requestJson<ImageUploadResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/images",
        formData,
      });
    },

    get: <TFailOpen extends boolean = false>(
      id: string,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<ImageGetResponse, TFailOpen>> =>
      this.http.requestJson<ImageGetResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: `/api/v1/images/${encodePathSegment(id)}`,
      }),

    delete: (id: string, options?: RequestOptions): Promise<void> =>
      this.http.requestVoid({
        ...options,
        method: "DELETE",
        path: `/api/v1/images/${encodePathSegment(id)}`,
      }),
  };

  // --- Orbit -----------------------------------------------------------------

  readonly orbit = {
    createListing: <TFailOpen extends boolean = false>(
      input: CreateListingInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<OrbitCreateListingResponse, TFailOpen>> =>
      this.http.requestJson<OrbitCreateListingResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/listings",
        jsonBody: input,
      }),

    getListing: <TFailOpen extends boolean = false>(
      id: string,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<OrbitListingResponse, TFailOpen>> =>
      this.http.requestJson<OrbitListingResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: `/api/v1/listings/${encodePathSegment(id)}`,
      }),

    streamListing: async function* (
      this: PcificClient,
      idOrInput: string | CreateListingInput,
      options?: StreamRequestOptions,
    ): AsyncGenerator<SseFrame<OrbitListingResponse>, void, undefined> {
      const stream = isStringId(idOrInput)
        ? await this.http.requestStream({
            ...options,
            method: "GET",
            path: `/api/v1/listings/${encodePathSegment(idOrInput)}`,
          })
        : await this.http.requestStream({
            ...options,
            method: "POST",
            path: "/api/v1/listings",
            jsonBody: idOrInput,
          });

      yield* parseSseStream<OrbitListingResponse>(stream);
    }.bind(this),

    waitForListing: async <TFailOpen extends boolean = false>(
      idOrInput: string | CreateListingInput,
      options?: WaitOptions<OrbitListingResponse, TFailOpen>,
    ): Promise<FailOpenResult<OrbitListingResponse, TFailOpen>> => {
      const path = isStringId(idOrInput)
        ? `/api/v1/listings/${encodePathSegment(idOrInput)}`
        : "/api/v1/listings";

      const method = isStringId(idOrInput) ? "GET" : "POST";

      try {
        if (options?.mode !== "poll") {
          let lastSnapshot: OrbitListingResponse | undefined;

          const streamOptions: StreamRequestOptions = {
            marketplaceId: options?.marketplaceId,
            idempotencyKey: options?.idempotencyKey,
            signal: options?.signal,
            headers: options?.headers,
            testAiStub: options?.testAiStub,
            timeoutMs: options?.timeoutMs,
            maxRetries: options?.maxRetries,
            onError: options?.onError,
          };

          for await (const frame of this.orbit.streamListing(idOrInput, streamOptions)) {
            if (frame.event === "status" && hasSnapshotStatus(frame.data)) {
              lastSnapshot = frame.data;
              options?.onStatus?.(frame.data);
            } else if (frame.event === "done") {
              return frame.data;
            } else if (frame.event === "error") {
              if (hasSnapshotStatus(frame.data)) {
                return frame.data;
              }

              const errInfo = parseStreamErrorFrame(frame.rawData);
              throw new PcificStreamError(errInfo.error ?? "Orbit stream failed.", {
                code: errInfo.code,
                tryThis: errInfo.tryThis,
                payload: frame.rawData,
              });
            }
          }

          if (lastSnapshot) return lastSnapshot;
          throw new PcificStreamError("Orbit event stream closed before reaching a terminal state.");
        }

        const pollRequestOptions: RequestOptions<false> = {
          marketplaceId: options.marketplaceId,
          idempotencyKey: options.idempotencyKey,
          signal: options.signal,
          headers: options.headers,
          testAiStub: options.testAiStub,
          maxRetries: options.maxRetries,
          failOpen: false,
        };

        const id = isStringId(idOrInput)
          ? idOrInput
          : String((await this.orbit.createListing(idOrInput, pollRequestOptions)).runId ?? "");

        const pollIntervalMs = options.pollIntervalMs ?? 1000;
        const timeoutMs = options.timeoutMs ?? 180_000;
        const deadline = this.http.config.now() + timeoutMs;

        while (true) {
          const snapshot = await this.orbit.getListing(id, pollRequestOptions);
          options.onStatus?.(snapshot);

          if (ORBIT_TERMINAL_STATUSES.has(snapshot.status) && snapshot.processing !== true) {
            return snapshot;
          }

          if (this.http.config.now() >= deadline) {
            return snapshot;
          }

          await this.http.config.sleep(pollIntervalMs);
        }
      } catch (error) {
        if (options?.failOpen) {
          const handler = options.onError ?? this.defaultOnError;

          if (handler) {
            handler(error, { method, path });
          } else {
            console.warn(`[pcific] failOpen suppressed error for ${method} ${path}:`, error);
          }

          // SAFETY: When options.failOpen is true, true extends TFailOpen so FailOpenResult includes null.
          return null as FailOpenResult<OrbitListingResponse, TFailOpen>;
        }

        throw error;
      }
    },

    answerQuestions: <TFailOpen extends boolean = false>(
      id: string,
      answers: Array<{ id: string; answer: string }>,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<OrbitAnswerQuestionsResponse, TFailOpen>> =>
      this.http.requestJson<OrbitAnswerQuestionsResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/answers`,
        jsonBody: { answers },
      }),

    retry: <TFailOpen extends boolean = false>(
      id: string,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<OrbitRetryResponse, TFailOpen>> =>
      this.http.requestJson<OrbitRetryResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/retry`,
      }),

    cancel: <TFailOpen extends boolean = false>(
      id: string,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<OrbitCancelResponse, TFailOpen>> =>
      this.http.requestJson<OrbitCancelResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/cancel`,
      }),

    publish: <TFailOpen extends boolean = false>(
      id: string,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<OrbitPublishResponse, TFailOpen>> =>
      this.http.requestJson<OrbitPublishResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/publish`,
      }),

    check: <TFailOpen extends boolean = false>(
      id: string,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<OrbitCheckResponse, TFailOpen>> =>
      this.http.requestJson<OrbitCheckResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/check`,
      }),

    submitEdits: <TFailOpen extends boolean = false>(
      id: string,
      item: JsonObject,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<OrbitSubmitEditsResponse, TFailOpen>> =>
      this.http.requestJson<OrbitSubmitEditsResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/edits`,
        jsonBody: { item },
      }),

    chat: <TFailOpen extends boolean = false>(
      id: string,
      input: { message: string } | { accept: true },
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<OrbitChatResponse, TFailOpen>> =>
      this.http.requestJson<OrbitChatResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/chat`,
        jsonBody: input,
      }),

    reportOutcome: <TFailOpen extends boolean = false>(
      id: string,
      input: {
        event: "published" | "abandoned";
        changes?: Array<{ field: string; percentChanged: number }>;
        finalListing?: JsonObject | null;
      },
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<OrbitOutcomeResponse, TFailOpen>> =>
      this.http.requestJson<OrbitOutcomeResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/outcome`,
        jsonBody: input,
      }),

    getSettings: <TFailOpen extends boolean = false>(
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<OrbitSettingsResponse, TFailOpen>> =>
      this.http.requestJson<OrbitSettingsResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/orbit/settings",
      }),

    updateSettings: <TFailOpen extends boolean = false>(
      settings: JsonObject,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<OrbitUpdateSettingsResponse, TFailOpen>> =>
      this.http.requestJson<OrbitUpdateSettingsResponse, TFailOpen>({
        ...options,
        method: "PUT",
        path: "/api/v1/orbit/settings",
        jsonBody: settings,
      }),
  };

  // --- Safeguard -------------------------------------------------------------

  readonly safeguard = {
    createReview: <TFailOpen extends boolean = false>(
      input: CreateReviewInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<SafeguardCreateReviewResponse, TFailOpen>> =>
      this.http.requestJson<SafeguardCreateReviewResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/safeguard/reviews",
        jsonBody: input,
      }),

    getReview: <TFailOpen extends boolean = false>(
      id: string,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<SafeguardReviewResponse, TFailOpen>> =>
      this.http.requestJson<SafeguardReviewResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: `/api/v1/safeguard/reviews/${encodePathSegment(id)}`,
      }),

    streamReview: async function* (
      this: PcificClient,
      idOrInput: string | CreateReviewInput,
      options?: StreamRequestOptions,
    ): AsyncGenerator<SseFrame<SafeguardReviewResponse>, void, undefined> {
      const stream = isStringId(idOrInput)
        ? await this.http.requestStream({
            ...options,
            method: "GET",
            path: `/api/v1/safeguard/reviews/${encodePathSegment(idOrInput)}`,
          })
        : await this.http.requestStream({
            ...options,
            method: "POST",
            path: "/api/v1/safeguard/reviews",
            jsonBody: idOrInput,
          });

      yield* parseSseStream<SafeguardReviewResponse>(stream);
    }.bind(this),

    waitForReview: async <TFailOpen extends boolean = false>(
      idOrInput: string | CreateReviewInput,
      options?: WaitOptions<SafeguardReviewResponse, TFailOpen>,
    ): Promise<FailOpenResult<SafeguardReviewResponse, TFailOpen>> => {
      const path = isStringId(idOrInput)
        ? `/api/v1/safeguard/reviews/${encodePathSegment(idOrInput)}`
        : "/api/v1/safeguard/reviews";

      const method = isStringId(idOrInput) ? "GET" : "POST";

      try {
        if (options?.mode !== "poll") {
          let lastSnapshot: SafeguardReviewResponse | undefined;

          const streamOptions: StreamRequestOptions = {
            marketplaceId: options?.marketplaceId,
            idempotencyKey: options?.idempotencyKey,
            signal: options?.signal,
            headers: options?.headers,
            testAiStub: options?.testAiStub,
            timeoutMs: options?.timeoutMs,
            maxRetries: options?.maxRetries,
            onError: options?.onError,
          };

          for await (const frame of this.safeguard.streamReview(idOrInput, streamOptions)) {
            if (frame.event === "status" && hasSnapshotStatus(frame.data)) {
              lastSnapshot = frame.data;
              options?.onStatus?.(frame.data);
            } else if (frame.event === "done") {
              return frame.data;
            } else if (frame.event === "error") {
              if (hasSnapshotStatus(frame.data)) {
                return frame.data;
              }

              const errInfo = parseStreamErrorFrame(frame.rawData);
              throw new PcificStreamError(errInfo.error ?? "Safeguard stream failed.", {
                code: errInfo.code,
                tryThis: errInfo.tryThis,
                payload: frame.rawData,
              });
            }
          }

          if (lastSnapshot) return lastSnapshot;
          throw new PcificStreamError("Safeguard event stream closed before reaching a terminal state.");
        }

        const pollRequestOptions: RequestOptions<false> = {
          marketplaceId: options.marketplaceId,
          idempotencyKey: options.idempotencyKey,
          signal: options.signal,
          headers: options.headers,
          testAiStub: options.testAiStub,
          maxRetries: options.maxRetries,
          failOpen: false,
        };

        const id = isStringId(idOrInput)
          ? idOrInput
          : String((await this.safeguard.createReview(idOrInput, pollRequestOptions)).reviewId ?? "");

        const pollIntervalMs = options.pollIntervalMs ?? 1000;
        const timeoutMs = options.timeoutMs ?? 180_000;
        const deadline = this.http.config.now() + timeoutMs;

        while (true) {
          const snapshot = await this.safeguard.getReview(id, pollRequestOptions);
          options.onStatus?.(snapshot);

          if (SAFEGUARD_TERMINAL_STATUSES.has(snapshot.status)) {
            return snapshot;
          }

          if (this.http.config.now() >= deadline) {
            return snapshot;
          }

          await this.http.config.sleep(pollIntervalMs);
        }
      } catch (error) {
        if (options?.failOpen) {
          const handler = options.onError ?? this.defaultOnError;

          if (handler) {
            handler(error, { method, path });
          } else {
            console.warn(`[pcific] failOpen suppressed error for ${method} ${path}:`, error);
          }

          // SAFETY: When options.failOpen is true, true extends TFailOpen so FailOpenResult includes null.
          return null as FailOpenResult<SafeguardReviewResponse, TFailOpen>;
        }

        throw error;
      }
    },

    answerQuestions: <TFailOpen extends boolean = false>(
      id: string,
      answers: Array<{ id: string; answer: string }>,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<SafeguardAnswerQuestionsResponse, TFailOpen>> =>
      this.http.requestJson<SafeguardAnswerQuestionsResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/safeguard/reviews/${encodePathSegment(id)}/answers`,
        jsonBody: { answers },
      }),

    retry: <TFailOpen extends boolean = false>(
      id: string,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<SafeguardRetryResponse, TFailOpen>> =>
      this.http.requestJson<SafeguardRetryResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/safeguard/reviews/${encodePathSegment(id)}/retry`,
      }),

    getSettings: <TFailOpen extends boolean = false>(
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<SafeguardSettingsResponse, TFailOpen>> =>
      this.http.requestJson<SafeguardSettingsResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/safeguard/settings",
      }),

    updateSettings: <TFailOpen extends boolean = false>(
      settings: JsonObject,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<SafeguardUpdateSettingsResponse, TFailOpen>> =>
      this.http.requestJson<SafeguardUpdateSettingsResponse, TFailOpen>({
        ...options,
        method: "PUT",
        path: "/api/v1/safeguard/settings",
        jsonBody: settings,
      }),
  };

  // --- Ask PCIFIC ------------------------------------------------------------

  readonly askPcific = {
    ask: <TFailOpen extends boolean = false>(
      input: AskPcificInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<AskPcificResponse, TFailOpen>> =>
      this.http.requestJson<AskPcificResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/ask-pcific",
        jsonBody: input,
      }),

    askStream: async function* (
      this: PcificClient,
      input: AskPcificInput,
      options?: StreamRequestOptions,
    ): AsyncGenerator<SseFrame<AskPcificStreamChunk>, void, undefined> {
      const stream = await this.http.requestStream({
        ...options,
        method: "POST",
        path: "/api/v1/ask-pcific",
        jsonBody: input,
      });

      yield* parseSseStream<AskPcificStreamChunk>(stream);
    }.bind(this),

    getSettings: <TFailOpen extends boolean = false>(
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<AskPcificSettingsResponse, TFailOpen>> =>
      this.http.requestJson<AskPcificSettingsResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/ask-pcific/settings",
      }),

    updateSettings: <TFailOpen extends boolean = false>(
      settings: JsonObject,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<AskPcificUpdateSettingsResponse, TFailOpen>> =>
      this.http.requestJson<AskPcificUpdateSettingsResponse, TFailOpen>({
        ...options,
        method: "PUT",
        path: "/api/v1/ask-pcific/settings",
        jsonBody: settings,
      }),
  };

  // --- PixelTrace ------------------------------------------------------------

  readonly pixelTrace = {
    createCapture: <TFailOpen extends boolean = false>(
      input: { listingId: string; listingTitle?: string; listingRef?: string | null },
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<PixelTraceCreateCaptureResponse, TFailOpen>> =>
      this.http.requestJson<PixelTraceCreateCaptureResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/pixel-trace/captures",
        jsonBody: input,
      }),

    getCapture: <TFailOpen extends boolean = false>(
      captureId: string,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<PixelTraceCaptureResponse, TFailOpen>> =>
      this.http.requestJson<PixelTraceCaptureResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: `/api/v1/pixel-trace/captures/${encodePathSegment(captureId)}`,
      }),

    completeCapture: <TFailOpen extends boolean = false>(
      captureId: string,
      input: { marketplaceName?: string; listingUrl?: string } = {},
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<PixelTraceCompleteCaptureResponse, TFailOpen>> =>
      this.http.requestJson<PixelTraceCompleteCaptureResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/pixel-trace/captures/${encodePathSegment(captureId)}/complete`,
        jsonBody: input,
      }),

    publishCapture: <TFailOpen extends boolean = false>(
      captureId: string,
      input: { marketplaceName?: string; listingUrl?: string } = {},
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<PixelTraceCompleteCaptureResponse, TFailOpen>> =>
      this.pixelTrace.completeCapture(captureId, input, options),

    retractCapture: <TFailOpen extends boolean = false>(
      captureId: string,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<PixelTraceRetractCaptureResponse, TFailOpen>> =>
      this.http.requestJson<PixelTraceRetractCaptureResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/pixel-trace/captures/${encodePathSegment(captureId)}/retract`,
      }),

    checkPhoto: async <TFailOpen extends boolean = false>(
      photo: UploadInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<PixelTraceCheckPhotoResponse, TFailOpen>> => {
      const normalized = normalizeUpload(photo, "photo.jpg", "image/jpeg");
      const bytes = new Uint8Array(await normalized.blob.arrayBuffer());

      return this.http.requestJson<PixelTraceCheckPhotoResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/pixel-trace/check",
        binaryBody: { bytes, contentType: normalized.contentType },
      });
    },

    getCertificate: <TFailOpen extends boolean = false>(
      code: string,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<PixelTraceCertificateResponse, TFailOpen>> =>
      this.http.requestJson<PixelTraceCertificateResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: `/api/v1/pixel-trace/certificates/${encodePathSegment(code)}`,
        auth: false,
      }),

    getJwks: <TFailOpen extends boolean = false>(
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<JsonWebKeySet, TFailOpen>> =>
      this.http.requestJson<JsonWebKeySet, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/pixel-trace/jwks.json",
        auth: false,
      }),

    verifyManifest: (
      input: Omit<VerifyPixelTraceManifestOptions, "fetch" | "jwksUrl"> & { jwksUrl?: string },
    ): Promise<VerifyPixelTraceManifestResult> =>
      verifyPixelTraceManifest({
        ...input,
        jwksUrl: input.jwksUrl ?? `${this.http.config.baseUrl}/api/v1/pixel-trace/jwks.json`,
        fetch: this.http.config.fetch,
      }),

    uploadTestPhoto: async <TFailOpen extends boolean = false>(
      captureId: string,
      photo: UploadInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<PixelTraceUploadTestPhotoResponse, TFailOpen>> => {
      const normalized = normalizeUpload(photo, "photo.jpg", "image/jpeg");
      const bytes = new Uint8Array(await normalized.blob.arrayBuffer());

      return this.http.requestJson<PixelTraceUploadTestPhotoResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/pixel-trace/captures/${encodePathSegment(captureId)}/test-photos`,
        binaryBody: { bytes, contentType: normalized.contentType },
      });
    },

    confirmTestCapture: <TFailOpen extends boolean = false>(
      captureId: string,
      input: { photoIds?: string[] } = {},
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<PixelTraceConfirmTestCaptureResponse, TFailOpen>> =>
      this.http.requestJson<PixelTraceConfirmTestCaptureResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/pixel-trace/captures/${encodePathSegment(captureId)}/test-confirm`,
        jsonBody: input,
      }),
  };

  // --- Message Check ---------------------------------------------------------

  readonly messageCheck = {
    check: <TFailOpen extends boolean = false>(
      input: MessageCheckInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<MessageCheckResponse, TFailOpen>> => {
      const body: MessageCheckInput = { text: input.text };

      if (input.conversationId !== undefined) body.conversationId = input.conversationId;

      if (input.sender !== undefined) body.sender = input.sender;

      if (input.context !== undefined) body.context = input.context;

      if (input.confirmToken !== undefined) body.confirmToken = input.confirmToken;

      if (input.metadata !== undefined) body.metadata = input.metadata;

      return this.http.requestJson<MessageCheckResponse, TFailOpen>({
        ...options,
        timeoutMs: options?.timeoutMs ?? DEFAULT_MESSAGE_CHECK_TIMEOUT_MS,
        maxRetries: options?.maxRetries ?? DEFAULT_MESSAGE_CHECK_MAX_RETRIES,
        method: "POST",
        path: "/api/v1/message-check",
        jsonBody: body,
      });
    },

    present: <TFailOpen extends boolean = false>(
      input: MessageCheckPresentInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<MessageCheckPresentResponse, TFailOpen>> =>
      this.http.requestJson<MessageCheckPresentResponse, TFailOpen>({
        ...options,
        timeoutMs: options?.timeoutMs ?? DEFAULT_MESSAGE_CHECK_TIMEOUT_MS,
        maxRetries: options?.maxRetries ?? DEFAULT_MESSAGE_CHECK_MAX_RETRIES,
        method: "POST",
        path: "/api/v1/message-check/present",
        jsonBody: input,
      }),

    verifyReceiptOnline: <TFailOpen extends boolean = false>(
      input: MessageCheckVerifyOnlineInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<MessageCheckVerifyOnlineResponse, TFailOpen>> => {
      const body: MessageCheckVerifyOnlineInput = {
        receipt: input.receipt,
        text: input.text,
      };

      if (input.maskedText !== undefined) body.maskedText = input.maskedText;

      if (input.conversationId !== undefined) body.conversationId = input.conversationId;

      if (input.senderId !== undefined) body.senderId = input.senderId;

      return this.http.requestJson<MessageCheckVerifyOnlineResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/message-check/receipts/verify",
        jsonBody: body,
      });
    },

    verifyReceiptOffline: (
      input: Omit<VerifyMessageCheckReceiptOptions, "fetch" | "jwksUrl"> & { jwksUrl?: string },
    ): Promise<VerifyMessageCheckReceiptResult> =>
      verifyMessageCheckReceipt({
        ...input,
        jwksUrl: input.jwksUrl ?? `${this.http.config.baseUrl}/.well-known/jwks.json`,
        fetch: this.http.config.fetch,
      }),

    getPolicy: <TFailOpen extends boolean = false>(
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<MessageCheckPolicyResponse, TFailOpen>> =>
      this.http.requestJson<MessageCheckPolicyResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/message-check/policy",
      }),

    updatePolicy: <TFailOpen extends boolean = false>(
      policy: JsonObject,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<MessageCheckUpdatePolicyResponse, TFailOpen>> =>
      this.http.requestJson<MessageCheckUpdatePolicyResponse, TFailOpen>({
        ...options,
        method: "PUT",
        path: "/api/v1/message-check/policy",
        jsonBody: policy,
      }),

    listFlags: <TFailOpen extends boolean = false>(
      query?: { verdict?: string; review?: string; limit?: number; before?: string },
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<MessageCheckFlagsResponse, TFailOpen>> =>
      this.http.requestJson<MessageCheckFlagsResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/message-check/flags",
        query,
      }),

    reviewFlag: <TFailOpen extends boolean = false>(
      id: string,
      review: "correct" | "wrong" | null,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<MessageCheckReviewFlagResponse, TFailOpen>> =>
      this.http.requestJson<MessageCheckReviewFlagResponse, TFailOpen>({
        ...options,
        method: "PUT",
        path: `/api/v1/message-check/flags/${encodePathSegment(id)}/review`,
        jsonBody: { review },
      }),
  };

  // --- Dispute Pack ----------------------------------------------------------

  readonly disputePack = {
    pushListing: <TFailOpen extends boolean = false>(
      input: DisputePackPushListingInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<DisputePackPushListingResponse, TFailOpen>> => {
      const formData = new FormData();
      formData.append("listingRef", input.listingRef);
      formData.append(
        "listing",
        isRawListingJson(input.listing) ? input.listing : JSON.stringify(input.listing),
      );

      if (input.occurredAt !== undefined) {
        formData.append("occurredAt", input.occurredAt);
      }

      if (input.photos) {
        input.photos.forEach((photo, index) => {
          const normalized = normalizeUpload(photo, `photo-${index + 1}.jpg`, "image/jpeg");
          formData.append("photos", normalized.blob, normalized.filename);
        });
      }

      return this.http.requestJson<DisputePackPushListingResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/dispute-pack/listings",
        formData,
      });
    },

    captureListing: <TFailOpen extends boolean = false>(
      input: { listingRef: string; url: string; occurredAt?: string },
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<DisputePackCaptureListingResponse, TFailOpen>> =>
      this.http.requestJson<DisputePackCaptureListingResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/dispute-pack/listings/capture",
        jsonBody: input,
      }),

    recordSale: <TFailOpen extends boolean = false>(
      input: DisputePackRecordSaleInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<DisputePackRecordSaleResponse, TFailOpen>> =>
      this.http.requestJson<DisputePackRecordSaleResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/dispute-pack/sales",
        jsonBody: {
          listingRef: input.listingRef,
          buyerId: input.buyerId,
          orderId: input.orderId,
          soldAt: input.soldAt,
          price: {
            amount: input.price.amount,
            currency: input.price.currency,
          },
        },
      }),

    recordMessage: <TFailOpen extends boolean = false>(
      input: DisputePackRecordMessageInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<DisputePackRecordMessageResponse, TFailOpen>> => {
      const body: DisputePackRecordMessageInput = {
        listingRef: input.listingRef,
        buyerId: input.buyerId,
        role: input.role,
        messageId: input.messageId,
        sentAt: input.sentAt,
        text: input.text,
      };

      if (input.attachments !== undefined) body.attachments = input.attachments;

      return this.http.requestJson<DisputePackRecordMessageResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/dispute-pack/messages",
        jsonBody: body,
      });
    },

    recordTracking: <TFailOpen extends boolean = false>(
      input: DisputePackRecordTrackingInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<DisputePackRecordTrackingResponse, TFailOpen>> =>
      this.http.requestJson<DisputePackRecordTrackingResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/dispute-pack/tracking",
        jsonBody: input,
      }),

    createDispute: <TFailOpen extends boolean = false>(
      input: DisputePackCreateDisputeInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<DisputePackCreateDisputeResponse, TFailOpen>> =>
      this.http.requestJson<DisputePackCreateDisputeResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/dispute-pack/disputes",
        jsonBody: input,
      }),

    getDispute: <TFailOpen extends boolean = false>(
      id: string,
      query?: { version?: number },
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<DisputePackDisputeResponse, TFailOpen>> =>
      this.http.requestJson<DisputePackDisputeResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: `/api/v1/dispute-pack/disputes/${encodePathSegment(id)}`,
        query,
      }),

    getDisputePdf: <TFailOpen extends boolean = false>(
      id: string,
      query?: { version?: number },
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<Uint8Array, TFailOpen>> =>
      this.http.requestBinary<Uint8Array, TFailOpen>({
        ...options,
        method: "GET",
        path: `/api/v1/dispute-pack/disputes/${encodePathSegment(id)}/pdf`,
        query,
        accept: "application/pdf",
      }),

    releaseDispute: <TFailOpen extends boolean = false>(
      id: string,
      input: JsonObject,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<DisputePackReleaseDisputeResponse, TFailOpen>> =>
      this.http.requestJson<DisputePackReleaseDisputeResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: `/api/v1/dispute-pack/disputes/${encodePathSegment(id)}/release`,
        jsonBody: input,
      }),

    /**
     * Fail-open wrappers for background Dispute Pack hooks (checkout, messaging, shipping)
     * that log errors via onError / console.warn and return null instead of throwing.
     */
    safe: {
      pushListing: (
        input: DisputePackPushListingInput,
        options?: RequestOptions,
      ): Promise<DisputePackPushListingResponse | null> =>
        this.runSafe(
          { method: "POST", path: "/api/v1/dispute-pack/listings" },
          () => this.disputePack.pushListing(input, { ...options, failOpen: false }),
          options,
        ),

      captureListing: (
        input: { listingRef: string; url: string; occurredAt?: string },
        options?: RequestOptions,
      ): Promise<DisputePackCaptureListingResponse | null> =>
        this.runSafe(
          { method: "POST", path: "/api/v1/dispute-pack/listings/capture" },
          () => this.disputePack.captureListing(input, { ...options, failOpen: false }),
          options,
        ),

      recordSale: (
        input: DisputePackRecordSaleInput,
        options?: RequestOptions,
      ): Promise<DisputePackRecordSaleResponse | null> =>
        this.runSafe(
          { method: "POST", path: "/api/v1/dispute-pack/sales" },
          () => this.disputePack.recordSale(input, { ...options, failOpen: false }),
          options,
        ),

      recordMessage: (
        input: DisputePackRecordMessageInput,
        options?: RequestOptions,
      ): Promise<DisputePackRecordMessageResponse | null> =>
        this.runSafe(
          { method: "POST", path: "/api/v1/dispute-pack/messages" },
          () => this.disputePack.recordMessage(input, { ...options, failOpen: false }),
          options,
        ),

      recordTracking: (
        input: DisputePackRecordTrackingInput,
        options?: RequestOptions,
      ): Promise<DisputePackRecordTrackingResponse | null> =>
        this.runSafe(
          { method: "POST", path: "/api/v1/dispute-pack/tracking" },
          () => this.disputePack.recordTracking(input, { ...options, failOpen: false }),
          options,
        ),

      createDispute: (
        input: DisputePackCreateDisputeInput,
        options?: RequestOptions,
      ): Promise<DisputePackCreateDisputeResponse | null> =>
        this.runSafe(
          { method: "POST", path: "/api/v1/dispute-pack/disputes" },
          () => this.disputePack.createDispute(input, { ...options, failOpen: false }),
          options,
        ),

      releaseDispute: (
        id: string,
        input: JsonObject,
        options?: RequestOptions,
      ): Promise<DisputePackReleaseDisputeResponse | null> =>
        this.runSafe(
          { method: "POST", path: `/api/v1/dispute-pack/disputes/${encodePathSegment(id)}/release` },
          () => this.disputePack.releaseDispute(id, input, { ...options, failOpen: false }),
          options,
        ),
    },
  };

  // --- Embed -----------------------------------------------------------------

  readonly embed = {
    createSession: <TFailOpen extends boolean = false>(
      input: EmbedSessionInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<EmbedSessionResponse, TFailOpen>> =>
      this.http.requestJson<EmbedSessionResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/embed-sessions",
        jsonBody: input,
      }),

    getBranding: <TFailOpen extends boolean = false>(
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<EmbedBrandingResponse, TFailOpen>> =>
      this.http.requestJson<EmbedBrandingResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/embed/branding",
      }),

    updateBranding: <TFailOpen extends boolean = false>(
      branding: JsonObject,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<EmbedUpdateBrandingResponse, TFailOpen>> =>
      this.http.requestJson<EmbedUpdateBrandingResponse, TFailOpen>({
        ...options,
        method: "PUT",
        path: "/api/v1/embed/branding",
        jsonBody: branding,
      }),
  };

  // --- Webhooks --------------------------------------------------------------

  readonly webhooks = {
    verifySignature: (
      options: VerifyWebhookSignatureOptions,
    ): Promise<VerifyWebhookSignatureResult> => verifyWebhookSignature(options),

    parseEvent: (
      rawBody: string | Uint8Array,
      signatureHeader: string | null | undefined,
      secret: string,
      options?: ParseWebhookEventOptions,
    ): Promise<PcificWebhookEvent> => parseWebhookEvent(rawBody, signatureHeader, secret, options),

    list: <TFailOpen extends boolean = false>(
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<WebhookListResponse, TFailOpen>> =>
      this.http.requestJson<WebhookListResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/webhooks",
      }),

    create: <TFailOpen extends boolean = false>(
      input: WebhookCreateInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<WebhookCreateResponse, TFailOpen>> =>
      this.http.requestJson<WebhookCreateResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/webhooks",
        jsonBody: input,
      }),

    get: <TFailOpen extends boolean = false>(
      id: string,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<WebhookGetResponse, TFailOpen>> =>
      this.http.requestJson<WebhookGetResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: `/api/v1/webhooks/${encodePathSegment(id)}`,
      }),

    update: <TFailOpen extends boolean = false>(
      id: string,
      input: WebhookUpdateInput,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<WebhookUpdateResponse, TFailOpen>> =>
      this.http.requestJson<WebhookUpdateResponse, TFailOpen>({
        ...options,
        method: "PUT",
        path: `/api/v1/webhooks/${encodePathSegment(id)}`,
        jsonBody: input,
      }),

    delete: (id: string, options?: RequestOptions): Promise<void> =>
      this.http.requestVoid({
        ...options,
        method: "DELETE",
        path: `/api/v1/webhooks/${encodePathSegment(id)}`,
      }),
  };

  // --- Catalogue & Schema Drafts ---------------------------------------------

  readonly catalogue = {
    getStatus: <TFailOpen extends boolean = false>(
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<CatalogueStatusResponse, TFailOpen>> =>
      this.http.requestJson<CatalogueStatusResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/catalogue/status",
      }),

    getDraft: <TFailOpen extends boolean = false>(
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<CatalogueDraftResponse, TFailOpen>> =>
      this.http.requestJson<CatalogueDraftResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/schema-draft",
      }),

    putCategory: <TFailOpen extends boolean = false>(
      category: string,
      schema: JsonObject,
      options?: CataloguePutCategoryOptions<TFailOpen>,
    ): Promise<FailOpenResult<CataloguePutCategoryResponse, TFailOpen>> => {
      const { parent, ...requestOptions } = options ?? {};

      return this.http.requestJson<CataloguePutCategoryResponse, TFailOpen>({
        ...requestOptions,
        method: "PUT",
        path: `/api/v1/schema-draft/categories/${encodePathSegment(category)}`,
        query: parent !== undefined ? { parent } : undefined,
        jsonBody: schema,
      });
    },

    deleteCategory: (category: string, options?: RequestOptions): Promise<void> =>
      this.http.requestVoid({
        ...options,
        method: "DELETE",
        path: `/api/v1/schema-draft/categories/${encodePathSegment(category)}`,
      }),

    publish: <TFailOpen extends boolean = false>(
      input: CataloguePublishInput = {},
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<CataloguePublishResponse, TFailOpen>> =>
      this.http.requestJson<CataloguePublishResponse, TFailOpen>({
        ...options,
        method: "POST",
        path: "/api/v1/schema-versions",
        jsonBody: input,
      }),
  };

  // --- Account ---------------------------------------------------------------

  readonly account = {
    getKey: <TFailOpen extends boolean = false>(
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<AccountKeyResponse, TFailOpen>> =>
      this.http.requestJson<AccountKeyResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/key",
      }),

    getMe: <TFailOpen extends boolean = false>(
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<AccountMeResponse, TFailOpen>> =>
      this.http.requestJson<AccountMeResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/me",
      }),

    getUsage: <TFailOpen extends boolean = false>(
      query?: { keyKind?: "live" | "test"; from?: string; to?: string },
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<AccountUsageResponse, TFailOpen>> =>
      this.http.requestJson<AccountUsageResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/usage",
        query,
      }),

    listMarketplaces: <TFailOpen extends boolean = false>(
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<AccountMarketplacesResponse, TFailOpen>> =>
      this.http.requestJson<AccountMarketplacesResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/marketplaces",
      }),

    getSettings: <TFailOpen extends boolean = false>(
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<AccountSettingsResponse, TFailOpen>> =>
      this.http.requestJson<AccountSettingsResponse, TFailOpen>({
        ...options,
        method: "GET",
        path: "/api/v1/marketplace/settings",
      }),

    updateSettings: <TFailOpen extends boolean = false>(
      settings: JsonObject,
      options?: RequestOptions<TFailOpen>,
    ): Promise<FailOpenResult<AccountUpdateSettingsResponse, TFailOpen>> =>
      this.http.requestJson<AccountUpdateSettingsResponse, TFailOpen>({
        ...options,
        method: "PUT",
        path: "/api/v1/marketplace/settings",
        jsonBody: settings,
      }),
  };
}

export function createPcificClient(options: PcificClientOptions = {}): PcificClient {
  return new PcificClient(options);
}

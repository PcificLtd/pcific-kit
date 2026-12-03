import { resolvePcificAuth, type PcificMode, type ResolvePcificAuthOptions } from "./auth.js";
import { PcificStreamError } from "./errors.js";
import { PcificHttpClient, type RequestOptions } from "./http.js";
import { isJsonObject, isString, type JsonObject } from "./json.js";
import { normalizeUpload, type UploadInput } from "./multipart.js";
import { parseSseStream, type SseFrame } from "./sse.js";
import {
  verifyMessageCheckReceipt,
  verifyPixelTraceManifest,
  type JsonWebKeySet,
  type VerifyMessageCheckReceiptOptions,
  type VerifyMessageCheckReceiptResult,
  type VerifyPixelTraceManifestOptions,
  type VerifyPixelTraceManifestResult,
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
}

export interface MoneyMinorUnits {
  amount: number;
  currency: string;
}

export interface WaitOptions extends RequestOptions {
  mode?: "sse" | "poll";
  pollIntervalMs?: number;
  timeoutMs?: number;
  onStatus?: (snapshot: JsonObject) => void;
}

export interface GetAiNoticeOptions extends RequestOptions {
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

const DEFAULT_AI_NOTICE_TTL_MS = 5 * 60 * 1000;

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

export class PcificClient {
  readonly mode: PcificMode;
  readonly http: PcificHttpClient;

  private readonly aiNoticeCache = new Map<string, { value: string; expiresAt: number }>();
  private readonly defaultAiNoticeTtlMs: number;

  constructor(options: PcificClientOptions = {}) {
    const auth = resolvePcificAuth(options);
    this.mode = auth.mode;
    this.defaultAiNoticeTtlMs = options.aiNoticeTtlMs ?? DEFAULT_AI_NOTICE_TTL_MS;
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
    });
  }

  /**
   * Reads and caches the shop's aiNotice from GET /api/v1/marketplace/settings.
   * Explicitly preserves "" (empty string) as a cached valid value (never treating "" as a cache miss).
   */
  async getAiNotice(options: GetAiNoticeOptions = {}): Promise<string> {
    const cacheKey = options.marketplaceId ?? this.http.config.marketplaceId ?? "__default__";
    const nowMs = this.http.config.now();
    const ttlMs = options.ttlMs ?? this.defaultAiNoticeTtlMs;

    if (!options.forceRefresh && this.aiNoticeCache.has(cacheKey)) {
      const entry = this.aiNoticeCache.get(cacheKey)!;

      if (entry.expiresAt > nowMs) {
        return entry.value;
      }
    }

    const settings = await this.account.getSettings(options);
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
    upload: async (
      files: UploadInput[],
      options?: RequestOptions,
    ): Promise<{ images: JsonObject[]; problems?: JsonObject[] }> => {
      const formData = new FormData();
      files.forEach((file, index) => {
        const normalized = normalizeUpload(file, `photo-${index + 1}.jpg`, "image/jpeg");
        formData.append("photos", normalized.blob, normalized.filename);
      });

      return this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/images",
        formData,
      });
    },

    get: (id: string, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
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
    createListing: (input: CreateListingInput, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/listings",
        jsonBody: input,
      }),

    getListing: (id: string, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "GET",
        path: `/api/v1/listings/${encodePathSegment(id)}`,
      }),

    streamListing: async function* (
      this: PcificClient,
      idOrInput: string | CreateListingInput,
      options?: RequestOptions,
    ): AsyncGenerator<SseFrame<JsonObject>, void, undefined> {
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

      yield* parseSseStream<JsonObject>(stream);
    }.bind(this),

    waitForListing: async (
      idOrInput: string | CreateListingInput,
      options: WaitOptions = {},
    ): Promise<JsonObject> => {
      if (options.mode !== "poll") {
        let lastSnapshot: JsonObject | undefined;

        for await (const frame of this.orbit.streamListing(idOrInput, options)) {
          if (frame.event === "status" && isJsonObject(frame.data)) {
            lastSnapshot = frame.data;
            options.onStatus?.(frame.data);
          } else if (frame.event === "done") {
            return frame.data;
          } else if (frame.event === "error") {
            if (isJsonObject(frame.data) && "status" in frame.data) {
              return frame.data;
            }

            throw new PcificStreamError(
              isJsonObject(frame.data) && isString(frame.data.error)
                ? frame.data.error
                : "Orbit stream failed.",
              {
                code: isJsonObject(frame.data) && isString(frame.data.code) ? frame.data.code : undefined,
                tryThis: isJsonObject(frame.data) && isString(frame.data.tryThis) ? frame.data.tryThis : undefined,
                payload: frame.data,
              },
            );
          }
        }

        if (lastSnapshot) return lastSnapshot;
        throw new PcificStreamError("Orbit event stream closed before reaching a terminal state.");
      }

      const id = isStringId(idOrInput)
        ? idOrInput
        : String((await this.orbit.createListing(idOrInput, options)).runId ?? "");

      const pollIntervalMs = options.pollIntervalMs ?? 1000;
      const timeoutMs = options.timeoutMs ?? 180_000;
      const deadline = this.http.config.now() + timeoutMs;

      while (true) {
        const snapshot = await this.orbit.getListing(id, options);
        options.onStatus?.(snapshot);
        const status = isString(snapshot.status) ? snapshot.status : "";

        if (ORBIT_TERMINAL_STATUSES.has(status) && snapshot.processing !== true) {
          return snapshot;
        }

        if (this.http.config.now() >= deadline) {
          return snapshot;
        }

        await this.http.config.sleep(pollIntervalMs);
      }
    },

    answerQuestions: (
      id: string,
      answers: Array<{ id: string; answer: string }>,
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/answers`,
        jsonBody: { answers },
      }),

    retry: (id: string, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/retry`,
      }),

    cancel: (id: string, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/cancel`,
      }),

    publish: (id: string, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/publish`,
      }),

    check: (id: string, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/check`,
      }),

    submitEdits: (id: string, item: JsonObject, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/edits`,
        jsonBody: { item },
      }),

    chat: (
      id: string,
      input: { message: string } | { accept: true },
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/chat`,
        jsonBody: input,
      }),

    reportOutcome: (
      id: string,
      input: {
        event: "published" | "abandoned";
        changes?: Array<{ field: string; percentChanged: number }>;
        finalListing?: JsonObject | null;
      },
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/listings/${encodePathSegment(id)}/outcome`,
        jsonBody: input,
      }),

    getSettings: (options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({ ...options, method: "GET", path: "/api/v1/orbit/settings" }),

    updateSettings: (settings: JsonObject, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "PUT",
        path: "/api/v1/orbit/settings",
        jsonBody: settings,
      }),
  };

  // --- Safeguard -------------------------------------------------------------

  readonly safeguard = {
    createReview: (input: CreateReviewInput, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/safeguard/reviews",
        jsonBody: input,
      }),

    getReview: (id: string, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "GET",
        path: `/api/v1/safeguard/reviews/${encodePathSegment(id)}`,
      }),

    streamReview: async function* (
      this: PcificClient,
      idOrInput: string | CreateReviewInput,
      options?: RequestOptions,
    ): AsyncGenerator<SseFrame<JsonObject>, void, undefined> {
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

      yield* parseSseStream<JsonObject>(stream);
    }.bind(this),

    waitForReview: async (
      idOrInput: string | CreateReviewInput,
      options: WaitOptions = {},
    ): Promise<JsonObject> => {
      if (options.mode !== "poll") {
        let lastSnapshot: JsonObject | undefined;

        for await (const frame of this.safeguard.streamReview(idOrInput, options)) {
          if (frame.event === "status" && isJsonObject(frame.data)) {
            lastSnapshot = frame.data;
            options.onStatus?.(frame.data);
          } else if (frame.event === "done") {
            return frame.data;
          } else if (frame.event === "error") {
            if (isJsonObject(frame.data) && "status" in frame.data) {
              return frame.data;
            }

            throw new PcificStreamError(
              isJsonObject(frame.data) && isString(frame.data.error)
                ? frame.data.error
                : "Safeguard stream failed.",
              {
                code: isJsonObject(frame.data) && isString(frame.data.code) ? frame.data.code : undefined,
                tryThis: isJsonObject(frame.data) && isString(frame.data.tryThis) ? frame.data.tryThis : undefined,
                payload: frame.data,
              },
            );
          }
        }

        if (lastSnapshot) return lastSnapshot;
        throw new PcificStreamError("Safeguard event stream closed before reaching a terminal state.");
      }

      const id = isStringId(idOrInput)
        ? idOrInput
        : String((await this.safeguard.createReview(idOrInput, options)).reviewId ?? "");

      const pollIntervalMs = options.pollIntervalMs ?? 1000;
      const timeoutMs = options.timeoutMs ?? 180_000;
      const deadline = this.http.config.now() + timeoutMs;

      while (true) {
        const snapshot = await this.safeguard.getReview(id, options);
        options.onStatus?.(snapshot);
        const status = isString(snapshot.status) ? snapshot.status : "";

        if (SAFEGUARD_TERMINAL_STATUSES.has(status)) {
          return snapshot;
        }

        if (this.http.config.now() >= deadline) {
          return snapshot;
        }

        await this.http.config.sleep(pollIntervalMs);
      }
    },

    answerQuestions: (
      id: string,
      answers: Array<{ id: string; answer: string }>,
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/safeguard/reviews/${encodePathSegment(id)}/answers`,
        jsonBody: { answers },
      }),

    retry: (id: string, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/safeguard/reviews/${encodePathSegment(id)}/retry`,
      }),

    getSettings: (options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({ ...options, method: "GET", path: "/api/v1/safeguard/settings" }),

    updateSettings: (settings: JsonObject, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "PUT",
        path: "/api/v1/safeguard/settings",
        jsonBody: settings,
      }),
  };

  // --- Ask PCIFIC ------------------------------------------------------------

  readonly askPcific = {
    ask: (input: AskPcificInput, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/ask-pcific",
        jsonBody: input,
      }),

    askStream: async function* (
      this: PcificClient,
      input: AskPcificInput,
      options?: RequestOptions,
    ): AsyncGenerator<SseFrame<JsonObject>, void, undefined> {
      const stream = await this.http.requestStream({
        ...options,
        method: "POST",
        path: "/api/v1/ask-pcific",
        jsonBody: input,
      });

      yield* parseSseStream<JsonObject>(stream);
    }.bind(this),

    getSettings: (options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({ ...options, method: "GET", path: "/api/v1/ask-pcific/settings" }),

    updateSettings: (settings: JsonObject, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "PUT",
        path: "/api/v1/ask-pcific/settings",
        jsonBody: settings,
      }),
  };

  // --- PixelTrace ------------------------------------------------------------

  readonly pixelTrace = {
    createCapture: (
      input: { listingId: string; listingTitle?: string; listingRef?: string | null },
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/pixel-trace/captures",
        jsonBody: input,
      }),

    getCapture: (captureId: string, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "GET",
        path: `/api/v1/pixel-trace/captures/${encodePathSegment(captureId)}`,
      }),

    completeCapture: (
      captureId: string,
      input: { marketplaceName?: string; listingUrl?: string } = {},
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/pixel-trace/captures/${encodePathSegment(captureId)}/complete`,
        jsonBody: input,
      }),

    publishCapture: (
      captureId: string,
      input: { marketplaceName?: string; listingUrl?: string } = {},
      options?: RequestOptions,
    ): Promise<JsonObject> => this.pixelTrace.completeCapture(captureId, input, options),

    retractCapture: (captureId: string, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/pixel-trace/captures/${encodePathSegment(captureId)}/retract`,
      }),

    checkPhoto: async (photo: UploadInput, options?: RequestOptions): Promise<JsonObject> => {
      const normalized = normalizeUpload(photo, "photo.jpg", "image/jpeg");
      const bytes = new Uint8Array(await normalized.blob.arrayBuffer());

      return this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/pixel-trace/check",
        binaryBody: { bytes, contentType: normalized.contentType },
      });
    },

    getCertificate: (code: string, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "GET",
        path: `/api/v1/pixel-trace/certificates/${encodePathSegment(code)}`,
        auth: false,
      }),

    getJwks: (options?: RequestOptions): Promise<JsonWebKeySet> =>
      this.http.requestJson({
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

    uploadTestPhoto: async (
      captureId: string,
      photo: UploadInput,
      options?: RequestOptions,
    ): Promise<JsonObject> => {
      const normalized = normalizeUpload(photo, "photo.jpg", "image/jpeg");
      const bytes = new Uint8Array(await normalized.blob.arrayBuffer());

      return this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/pixel-trace/captures/${encodePathSegment(captureId)}/test-photos`,
        binaryBody: { bytes, contentType: normalized.contentType },
      });
    },

    confirmTestCapture: (
      captureId: string,
      input: { photoIds?: string[] } = {},
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/pixel-trace/captures/${encodePathSegment(captureId)}/test-confirm`,
        jsonBody: input,
      }),
  };

  // --- Message Check ---------------------------------------------------------

  readonly messageCheck = {
    check: (input: MessageCheckInput, options?: RequestOptions): Promise<JsonObject> => {
      const body: MessageCheckInput = { text: input.text };

      if (input.conversationId !== undefined) body.conversationId = input.conversationId;

      if (input.sender !== undefined) body.sender = input.sender;

      if (input.context !== undefined) body.context = input.context;

      if (input.confirmToken !== undefined) body.confirmToken = input.confirmToken;

      if (input.metadata !== undefined) body.metadata = input.metadata;

      return this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/message-check",
        jsonBody: body,
      });
    },

    present: (input: MessageCheckPresentInput, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/message-check/present",
        jsonBody: input,
      }),

    verifyReceiptOnline: (
      input: MessageCheckVerifyOnlineInput,
      options?: RequestOptions,
    ): Promise<JsonObject> => {
      const body: MessageCheckVerifyOnlineInput = {
        receipt: input.receipt,
        text: input.text,
      };

      if (input.maskedText !== undefined) body.maskedText = input.maskedText;

      if (input.conversationId !== undefined) body.conversationId = input.conversationId;

      if (input.senderId !== undefined) body.senderId = input.senderId;

      return this.http.requestJson({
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

    getPolicy: (options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({ ...options, method: "GET", path: "/api/v1/message-check/policy" }),

    updatePolicy: (policy: JsonObject, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "PUT",
        path: "/api/v1/message-check/policy",
        jsonBody: policy,
      }),

    listFlags: (
      query?: { verdict?: string; review?: string; limit?: number; before?: string },
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "GET",
        path: "/api/v1/message-check/flags",
        query,
      }),

    reviewFlag: (
      id: string,
      review: "correct" | "wrong" | null,
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "PUT",
        path: `/api/v1/message-check/flags/${encodePathSegment(id)}/review`,
        jsonBody: { review },
      }),
  };

  // --- Dispute Pack ----------------------------------------------------------

  readonly disputePack = {
    pushListing: (input: DisputePackPushListingInput, options?: RequestOptions): Promise<JsonObject> => {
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

      return this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/dispute-pack/listings",
        formData,
      });
    },

    captureListing: (
      input: { listingRef: string; url: string; occurredAt?: string },
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/dispute-pack/listings/capture",
        jsonBody: input,
      }),

    recordSale: (input: DisputePackRecordSaleInput, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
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

    recordMessage: (
      input: DisputePackRecordMessageInput,
      options?: RequestOptions,
    ): Promise<JsonObject> => {
      const body: DisputePackRecordMessageInput = {
        listingRef: input.listingRef,
        buyerId: input.buyerId,
        role: input.role,
        messageId: input.messageId,
        sentAt: input.sentAt,
        text: input.text,
      };

      if (input.attachments !== undefined) body.attachments = input.attachments;

      return this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/dispute-pack/messages",
        jsonBody: body,
      });
    },

    recordTracking: (
      input: DisputePackRecordTrackingInput,
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/dispute-pack/tracking",
        jsonBody: input,
      }),

    createDispute: (
      input: DisputePackCreateDisputeInput,
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/dispute-pack/disputes",
        jsonBody: input,
      }),

    getDispute: (
      id: string,
      query?: { version?: number },
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "GET",
        path: `/api/v1/dispute-pack/disputes/${encodePathSegment(id)}`,
        query,
      }),

    getDisputePdf: (
      id: string,
      query?: { version?: number },
      options?: RequestOptions,
    ): Promise<Uint8Array> =>
      this.http.requestBinary({
        ...options,
        method: "GET",
        path: `/api/v1/dispute-pack/disputes/${encodePathSegment(id)}/pdf`,
        query,
        accept: "application/pdf",
      }),

    releaseDispute: (id: string, input: JsonObject, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: `/api/v1/dispute-pack/disputes/${encodePathSegment(id)}/release`,
        jsonBody: input,
      }),
  };

  // --- Embed -----------------------------------------------------------------

  readonly embed = {
    createSession: (input: EmbedSessionInput, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "POST",
        path: "/api/v1/embed-sessions",
        jsonBody: input,
      }),

    getBranding: (options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({ ...options, method: "GET", path: "/api/v1/embed/branding" }),

    updateBranding: (branding: JsonObject, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
        ...options,
        method: "PUT",
        path: "/api/v1/embed/branding",
        jsonBody: branding,
      }),
  };

  // --- Account ---------------------------------------------------------------

  readonly account = {
    getKey: (options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({ ...options, method: "GET", path: "/api/v1/key" }),

    getMe: (options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({ ...options, method: "GET", path: "/api/v1/me" }),

    getUsage: (
      query?: { keyKind?: "live" | "test"; from?: string; to?: string },
      options?: RequestOptions,
    ): Promise<JsonObject> =>
      this.http.requestJson({ ...options, method: "GET", path: "/api/v1/usage", query }),

    listMarketplaces: (options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({ ...options, method: "GET", path: "/api/v1/marketplaces" }),

    getSettings: (options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({ ...options, method: "GET", path: "/api/v1/marketplace/settings" }),

    updateSettings: (settings: JsonObject, options?: RequestOptions): Promise<JsonObject> =>
      this.http.requestJson({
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

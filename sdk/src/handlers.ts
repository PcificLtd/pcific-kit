import {
  createPcificClient,
  type AskPcificInput,
  type CreateListingInput,
  type CreateReviewInput,
  type EmbedSessionInput,
  type PcificClient,
} from "./client.js";
import { PcificApiError, toEndUserMessage } from "./errors.js";
import {
  isBoolean,
  isJsonObject,
  isNumber,
  isString,
  parseJsonValue,
  type JsonObject,
  type JsonValue,
} from "./json.js";
import type { UploadInput } from "./multipart.js";

export type EmbedToolName = "orbit" | "safeguard" | "ask-pcific" | "pixel-trace" | "message-check";

const STANDARD_EMBED_TOOLS: readonly EmbedToolName[] = [
  "orbit",
  "safeguard",
  "ask-pcific",
  "pixel-trace",
];

const ALL_EMBED_TOOLS: readonly EmbedToolName[] = [
  ...STANDARD_EMBED_TOOLS,
  "message-check",
];

const EMBED_TOOL_SET = new Set<string>(ALL_EMBED_TOOLS);

export interface EmbedSessionUser {
  id: string;
  accountCreatedAt?: string;
  accountAgeDays?: number;
  completedOrders?: number;
}

export interface EmbedSessionChatContext {
  conversationId?: string;
  orderPlaced?: boolean;
}

export type RouteErrorCallback = (cause: unknown, request: Request) => void;

export interface EmbedSessionHandlerOptions {
  pcific?: PcificClient;
  /**
   * Required authentication callback that returns the signed-in user for this request,
   * or null if the caller is unauthenticated (the handler responds with HTTP 401).
   */
  getUser: (request: Request) => Promise<EmbedSessionUser | null> | EmbedSessionUser | null;
  /**
   * Server-side callback required whenever a session includes "message-check".
   * Verifies that the signed-in user belongs to the requested conversation and returns
   * server-verified `conversationId` and `orderPlaced` values, or null to deny access (HTTP 403).
   */
  getChatContext?: (
    request: Request,
    context: { user: EmbedSessionUser; conversationId?: string },
  ) => Promise<EmbedSessionChatContext | null> | EmbedSessionChatContext | null;
  allowedTools?: readonly EmbedToolName[];
  appOrigin?: string | readonly string[];
  minutes?: number;
  errorOverrides?: Record<string, string>;
  onError?: RouteErrorCallback;
}

export interface OrbitHandlerOptions {
  pcific?: PcificClient;
  getUser?: (request: Request) => Promise<EmbedSessionUser | null> | EmbedSessionUser | null;
  defaultOptions?: Partial<CreateListingInput>;
  timeoutMs?: number;
  errorOverrides?: Record<string, string>;
  onError?: RouteErrorCallback;
}

export interface SafeguardHandlerOptions {
  pcific?: PcificClient;
  getUser?: (request: Request) => Promise<EmbedSessionUser | null> | EmbedSessionUser | null;
  defaultOptions?: Partial<CreateReviewInput>;
  timeoutMs?: number;
  errorOverrides?: Record<string, string>;
  onError?: RouteErrorCallback;
}

export interface AskPcificHandlerOptions {
  pcific?: PcificClient;
  getBuyer?: (
    request: Request,
  ) => Promise<{ accountId?: string | null } | null> | { accountId?: string | null } | null;
  getItem?: (
    request: Request,
    body: AskPcificInput,
  ) => Promise<AskPcificInput["item"]> | AskPcificInput["item"];
  defaultOptions?: Partial<Omit<AskPcificInput, "question">>;
  timeoutMs?: number;
  errorOverrides?: Record<string, string>;
  onError?: RouteErrorCallback;
}

interface NodeLikeGlobal {
  process?: { env?: Record<string, string | undefined> };
}

function isStringOrigin(value: string | readonly string[] | undefined): value is string {
  return typeof value === "string";
}

function isStringFormEntry(value: FormDataEntryValue | null): value is string {
  return typeof value === "string";
}

function isBlobEntry(value: FormDataEntryValue): value is File {
  return typeof value !== "string";
}

function readEnvVar(name: string): string | undefined {
  if (typeof globalThis !== "undefined" && "process" in globalThis) {
    // SAFETY: Verified "process" exists on globalThis; reading optional env var works in Node and edge runtimes.
    const value = (globalThis as NodeLikeGlobal).process?.env?.[name]?.trim();

    return value && value.length > 0 ? value : undefined;
  }

  return undefined;
}

function jsonResponse<T>(payload: T, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

function sseResponse(stream: ReadableStream<Uint8Array>): Response {
  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
}

function mapErrorStatus(cause: unknown): number {
  if (cause instanceof PcificApiError) {
    if (cause.status === 429) return 429;

    if (cause.status >= 400 && cause.status < 500) {
      return cause.status === 401 || cause.status === 402 || cause.status === 403 ? 503 : 400;
    }

    return 502;
  }

  return 500;
}

function handlerErrorResponse(
  error: string,
  tryThis: string,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  return jsonResponse({ error, tryThis }, status, extraHeaders);
}

function safeErrorResponse(
  cause: unknown,
  request: Request,
  options: {
    onError?: RouteErrorCallback;
    errorOverrides?: Record<string, string>;
  },
): Response {
  options.onError?.(cause, request);

  const message = toEndUserMessage(cause, options.errorOverrides);

  return handlerErrorResponse(
    message,
    "Please try again in a moment, or contact support if this keeps happening.",
    mapErrorStatus(cause),
  );
}

function isEmbedToolName(value: string): value is EmbedToolName {
  return EMBED_TOOL_SET.has(value);
}

function normalizeOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw);

    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }

    return parsed.origin === "null" ? null : parsed.origin;
  } catch {
    return null;
  }
}

function resolveAllowedOrigins(
  request: Request,
  configured: string | readonly string[] | undefined,
): string[] {
  const candidates: string[] = [];

  if (isStringOrigin(configured)) {
    candidates.push(configured);
  } else if (Array.isArray(configured)) {
    candidates.push(...configured);
  } else {
    const envOrigin = readEnvVar("APP_ORIGIN");

    if (envOrigin) {
      candidates.push(...envOrigin.split(",").map((s) => s.trim()).filter(Boolean));
    } else {
      const reqOrigin = normalizeOrigin(request.url);

      if (reqOrigin) candidates.push(reqOrigin);
    }
  }

  const normalized: string[] = [];

  for (const candidate of candidates) {
    const origin = normalizeOrigin(candidate);

    if (origin && !normalized.includes(origin)) {
      normalized.push(origin);
    }
  }

  return normalized;
}

async function readOptionalJsonBody(request: Request): Promise<JsonObject | null> {
  const text = await request.text();

  if (text.trim().length === 0) {
    return {};
  }

  let parsed: JsonValue;

  try {
    parsed = parseJsonValue(text);
  } catch {
    return null;
  }

  return isJsonObject(parsed) ? parsed : null;
}

function wantsSse(request: Request): boolean {
  const accept = request.headers.get("accept") ?? "";

  return accept.includes("text/event-stream");
}

function parseOptionalBoolField(value: FormDataEntryValue | null): boolean | undefined {
  if (!isStringFormEntry(value)) return undefined;

  if (value === "true" || value === "1") return true;

  if (value === "false" || value === "0") return false;

  return undefined;
}

function parseModelTier(value: JsonValue | undefined): "standard" | "ultra-fast" | null | undefined {
  if (value === null) return null;

  if (value === "standard" || value === "ultra-fast") return value;

  return undefined;
}

function parseStringList(value: JsonValue | undefined): string[] | null | undefined {
  if (value === null) return null;

  if (Array.isArray(value)) return value.filter(isString);

  return undefined;
}

function parseListingBody(
  body: JsonObject,
  defaults?: Partial<CreateListingInput>,
): CreateListingInput {
  const input: CreateListingInput = { ...defaults };

  if (isString(body.notes) || body.notes === null) input.notes = body.notes;

  if (isJsonObject(body.details) || body.details === null) input.details = body.details;

  const images = parseStringList(body.images);

  if (images !== undefined) input.images = images;

  if (isString(body.category) || body.category === null) input.category = body.category;

  if (isBoolean(body.price) || body.price === null) input.price = body.price;

  if (isBoolean(body.safeguard) || body.safeguard === null) input.safeguard = body.safeguard;

  if (isBoolean(body.faq) || body.faq === null) input.faq = body.faq;

  const modelTier = parseModelTier(body.modelTier);

  if (modelTier !== undefined) input.modelTier = modelTier;

  if (isString(body.listingRef) || body.listingRef === null) input.listingRef = body.listingRef;

  if (isBoolean(body.editChat) || body.editChat === null) input.editChat = body.editChat;

  return input;
}

function parseReviewBody(
  body: JsonObject,
  defaults?: Partial<CreateReviewInput>,
): CreateReviewInput {
  const input: CreateReviewInput = { ...defaults };

  if (isString(body.category) || body.category === null) input.category = body.category;

  if (isJsonObject(body.listing) || body.listing === null) input.listing = body.listing;

  const images = parseStringList(body.images);

  if (images !== undefined) input.images = images;

  if (isBoolean(body.requirePhotos) || body.requirePhotos === null) {
    input.requirePhotos = body.requirePhotos;
  }

  if (isString(body.sellerNotes) || body.sellerNotes === null) input.sellerNotes = body.sellerNotes;

  if (isString(body.orbitRunId) || body.orbitRunId === null) input.orbitRunId = body.orbitRunId;

  if (isBoolean(body.review) || body.review === null) input.review = body.review;

  if (isBoolean(body.faq) || body.faq === null) input.faq = body.faq;

  if (isBoolean(body.rewrite) || body.rewrite === null) {
    input.rewrite = body.rewrite;
  } else if (Array.isArray(body.rewrite)) {
    input.rewrite = body.rewrite.filter(isString);
  }

  const modelTier = parseModelTier(body.modelTier);

  if (modelTier !== undefined) input.modelTier = modelTier;

  if (isString(body.listingRef) || body.listingRef === null) input.listingRef = body.listingRef;

  return input;
}

function parseAskItemDetails(
  value: JsonValue | undefined,
): Record<string, string | number | boolean | null> | null | undefined {
  if (value === null) return null;

  if (!isJsonObject(value)) return undefined;
  const result: Record<string, string | number | boolean | null> = {};

  for (const [k, v] of Object.entries(value)) {
    if (v === null || isString(v) || isNumber(v) || isBoolean(v)) {
      result[k] = v;
    }
  }

  return result;
}

function parseAskItem(value: JsonValue | undefined): AskPcificInput["item"] {
  if (value === null || value === undefined) return value;

  if (!isJsonObject(value)) return undefined;
  const item: NonNullable<AskPcificInput["item"]> = {};

  if (isString(value.id) || isNumber(value.id) || value.id === null) item.id = value.id;

  if (isString(value.type) || value.type === null) item.type = value.type;

  if (isString(value.title) || value.title === null) item.title = value.title;

  if (isString(value.url) || value.url === null) item.url = value.url;

  if (isString(value.reservedForAccountId) || value.reservedForAccountId === null) {
    item.reservedForAccountId = value.reservedForAccountId;
  }

  if (isJsonObject(value.price) && isNumber(value.price.amount) && isString(value.price.currency)) {
    item.price = { amount: value.price.amount, currency: value.price.currency };
  }

  const details = parseAskItemDetails(value.details);

  if (details !== undefined) item.details = details;

  return item;
}

function parseAskBody(
  body: JsonObject,
  question: string,
  defaults?: Partial<Omit<AskPcificInput, "question">>,
): AskPcificInput {
  const input: AskPcificInput = { ...defaults, question };

  if (isBoolean(body.quotes)) input.quotes = body.quotes;

  const modelTier = parseModelTier(body.modelTier);

  if (modelTier !== undefined) input.modelTier = modelTier;

  if (isString(body.conversationId) || body.conversationId === null) {
    input.conversationId = body.conversationId;
  }

  const parsedItem = parseAskItem(body.item);

  if (parsedItem !== undefined) input.item = parsedItem;

  return input;
}

function getClient(provided?: PcificClient): PcificClient {
  return provided ?? createPcificClient();
}

/**
 * Web Standard route handler (`Request -> Response`) for minting short-lived PCIFIC embed sessions.
 * Requires `getUser` to authenticate callers, enforces origin & allowedTools checks, binds
 * chat sender identity and purchase status to server-verified callbacks (`getUser` and `getChatContext`),
 * avoids combining `message-check` with other tools by default (True ZDR compatibility),
 * and hides raw upstream errors.
 */
export function createEmbedSessionHandler(
  options: EmbedSessionHandlerOptions,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") {
      return handlerErrorResponse(
        "Method not allowed for embed sessions.",
        "Send a POST request to this endpoint to create an embed session.",
        405,
        { allow: "POST" },
      );
    }

    const allowedOrigins = resolveAllowedOrigins(request, options.appOrigin);
    const originHeader = request.headers.get("origin");
    const refererHeader = request.headers.get("referer");

    let incomingOrigin: string | null = null;

    if (originHeader !== null) {
      incomingOrigin = normalizeOrigin(originHeader);

      if (incomingOrigin === null || !allowedOrigins.includes(incomingOrigin)) {
        return handlerErrorResponse(
          "Request origin is not allowed.",
          "Send the request from an allowed https:// shop page origin, or add your shop origin to appOrigin in createEmbedSessionHandler.",
          403,
        );
      }
    } else if (refererHeader !== null) {
      incomingOrigin = normalizeOrigin(refererHeader);

      if (incomingOrigin === null || !allowedOrigins.includes(incomingOrigin)) {
        return handlerErrorResponse(
          "Request referer origin is not allowed.",
          "Send the request from an allowed https:// shop page origin, or add your shop origin to appOrigin in createEmbedSessionHandler.",
          403,
        );
      }
    }

    const targetOrigin = incomingOrigin ?? allowedOrigins[0];

    if (!targetOrigin) {
      return handlerErrorResponse(
        "Unable to determine an allowed origin for this embed session.",
        "Pass appOrigin to createEmbedSessionHandler or set the APP_ORIGIN environment variable, for example https://your-shop.example.",
        403,
      );
    }

    try {
      const user = await options.getUser(request);

      if (!user || !user.id) {
        return handlerErrorResponse(
          "Authentication is required to create an embed session.",
          "Sign in to your account and try the request again.",
          401,
        );
      }

      const body = await readOptionalJsonBody(request);

      if (!body) {
        return handlerErrorResponse(
          "Request body must be a valid JSON object.",
          'Send a JSON object with Content-Type: application/json, for example {"tools":["orbit"]}, or send an empty body to use the default tools.',
          400,
        );
      }

      const allowedTools =
        options.allowedTools ?? (options.getChatContext ? ALL_EMBED_TOOLS : STANDARD_EMBED_TOOLS);

      let tools: EmbedToolName[];

      if (body.tools === undefined) {
        if (allowedTools.length === 0) {
          return handlerErrorResponse(
            "No embed tools are enabled on this endpoint.",
            "Configure allowedTools in createEmbedSessionHandler with at least one tool name.",
            400,
          );
        }

        const allowsChat = allowedTools.includes("message-check");
        const allowsOtherTools = allowedTools.some((tool) => tool !== "message-check");

        if (allowsChat && allowsOtherTools) {
          return handlerErrorResponse(
            'Omitted "tools" cannot combine "message-check" with other tools by default.',
            'Send "tools": ["message-check"] for chat sessions, or send only the non-chat tools you need (for example ["orbit", "safeguard"]).',
            400,
          );
        }

        tools = [...allowedTools];
      } else if (Array.isArray(body.tools) && body.tools.length > 0) {
        tools = [];

        for (const item of body.tools) {
          if (!isString(item) || !isEmbedToolName(item) || !allowedTools.includes(item)) {
            return handlerErrorResponse(
              "One or more requested tools are not allowed for this endpoint.",
              `Send only allowed tool names in "tools": ${allowedTools.join(", ")}.`,
              400,
            );
          }

          if (!tools.includes(item)) {
            tools.push(item);
          }
        }
      } else {
        return handlerErrorResponse(
          '"tools" must be a non-empty list of tool names.',
          `Send "tools" as an array containing one or more of: ${allowedTools.join(", ")}.`,
          400,
        );
      }

      const sessionInput: EmbedSessionInput = {
        origin: targetOrigin,
        tools,
      };

      if (options.minutes !== undefined) {
        sessionInput.minutes = options.minutes;
      } else if (isNumber(body.minutes)) {
        sessionInput.minutes = body.minutes;
      }

      if (tools.includes("message-check")) {
        if (!options.getChatContext) {
          return handlerErrorResponse(
            '"message-check" sessions require server-side conversation verification.',
            "Pass a getChatContext callback to createEmbedSessionHandler to verify conversation access and return server-authoritative orderPlaced status.",
            500,
          );
        }

        const chatBody = isJsonObject(body.chat) ? body.chat : undefined;

        const requestedConversationId =
          chatBody && isString(chatBody.conversationId) && chatBody.conversationId.trim().length > 0
            ? chatBody.conversationId
            : undefined;

        const chatContext = await options.getChatContext(request, {
          user,
          conversationId: requestedConversationId,
        });

        if (!chatContext) {
          return handlerErrorResponse(
            "You do not have access to this conversation.",
            "Open a conversation your signed-in account belongs to, or sign in with the right account and try again.",
            403,
          );
        }

        sessionInput.chat = {
          conversationId: chatContext.conversationId,
          orderPlaced: chatContext.orderPlaced,
          sender: {
            id: user.id,
            accountCreatedAt: user.accountCreatedAt,
            accountAgeDays: user.accountAgeDays,
            completedOrders: user.completedOrders,
          },
        };
      }

      const client = getClient(options.pcific);
      const session = await client.embed.createSession(sessionInput);

      return jsonResponse(session, 200);
    } catch (error) {
      return safeErrorResponse(error, request, options);
    }
  };
}

/**
 * Web Standard route handler (`Request -> Response`) for Orbit listing generation.
 * Supports `multipart/form-data` (uploads photos to PCIFIC Images first), JSON input,
 * GET status reads (`?id=<runId>`), and Server-Sent Events (`Accept: text/event-stream`) relay.
 */
export function createOrbitHandler(
  options: OrbitHandlerOptions = {},
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    try {
      if (options.getUser) {
        const user = await options.getUser(request);

        if (!user || !user.id) {
          return handlerErrorResponse(
            "Authentication is required to use Orbit.",
            "Sign in to your account and try the request again.",
            401,
          );
        }
      }

      const client = getClient(options.pcific);

      if (request.method === "GET") {
        const url = new URL(request.url);
        const id = url.searchParams.get("id") ?? url.searchParams.get("runId");

        if (!id) {
          return handlerErrorResponse(
            "Missing listing id query parameter.",
            "Include ?id=<runId> (or ?runId=<runId>) in the request URL.",
            400,
          );
        }

        if (wantsSse(request)) {
          const stream = await client.http.requestStream({
            method: "GET",
            path: `/api/v1/listings/${encodeURIComponent(id)}`,
            timeoutMs: options.timeoutMs,
            signal: request.signal,
          });

          return sseResponse(stream);
        }

        const listing = await client.orbit.getListing(id, {
          timeoutMs: options.timeoutMs,
          signal: request.signal,
        });

        return jsonResponse(listing, 200);
      }

      if (request.method !== "POST") {
        return handlerErrorResponse(
          "Method not allowed for Orbit.",
          "Send POST to create a listing or GET with ?id=<runId> to read a listing status.",
          405,
          { allow: "GET, POST" },
        );
      }

      const contentType = request.headers.get("content-type") ?? "";
      let input: CreateListingInput = { ...options.defaultOptions };

      if (contentType.includes("multipart/form-data")) {
        const form = await request.formData();
        const photoFiles: UploadInput[] = [];

        for (const fieldName of ["photos", "photo"]) {
          for (const entry of form.getAll(fieldName)) {
            if (isBlobEntry(entry)) {
              photoFiles.push(entry);
            }
          }
        }

        const detailsRaw = form.get("details");

        if (isStringFormEntry(detailsRaw) && detailsRaw.trim().length > 0) {
          let parsedDetails: JsonValue;

          try {
            parsedDetails = parseJsonValue(detailsRaw);
          } catch {
            return handlerErrorResponse(
              'The "details" form field must be a valid JSON object.',
              'Send "details" as a JSON object string, for example {"brand":"Apple"}, or leave it blank.',
              400,
            );
          }

          if (!isJsonObject(parsedDetails)) {
            return handlerErrorResponse(
              'The "details" form field must be a JSON object.',
              'Send "details" as a JSON object string, for example {"brand":"Apple"}, or leave it blank.',
              400,
            );
          }

          input.details = parsedDetails;
        }

        if (photoFiles.length > 0) {
          const uploaded = await client.images.upload(photoFiles, {
            timeoutMs: options.timeoutMs,
            signal: request.signal,
          });

          input.images = uploaded.images.map((img) => img.id);
        }

        const notes = form.get("notes");

        if (isStringFormEntry(notes) && notes.length > 0) input.notes = notes;

        const category = form.get("category");

        if (isStringFormEntry(category) && category.length > 0) input.category = category;

        const listingRef = form.get("listingRef");

        if (isStringFormEntry(listingRef) && listingRef.length > 0) input.listingRef = listingRef;

        const price = parseOptionalBoolField(form.get("price"));

        if (price !== undefined) input.price = price;

        const safeguard = parseOptionalBoolField(form.get("safeguard"));

        if (safeguard !== undefined) input.safeguard = safeguard;

        const faq = parseOptionalBoolField(form.get("faq"));

        if (faq !== undefined) input.faq = faq;

        const editChat = parseOptionalBoolField(form.get("editChat"));

        if (editChat !== undefined) input.editChat = editChat;
      } else {
        const body = await readOptionalJsonBody(request);

        if (!body) {
          return handlerErrorResponse(
            "Request body must be a valid JSON object.",
            'Send a JSON object with Content-Type: application/json (for example {"notes":"iPhone 13 128GB"}) or upload photos as multipart/form-data.',
            400,
          );
        }

        input = parseListingBody(body, options.defaultOptions);
      }

      if (wantsSse(request)) {
        const stream = await client.http.requestStream({
          method: "POST",
          path: "/api/v1/listings",
          jsonBody: input,
          timeoutMs: options.timeoutMs,
          signal: request.signal,
        });

        return sseResponse(stream);
      }

      const created = await client.orbit.createListing(input, {
        timeoutMs: options.timeoutMs,
        signal: request.signal,
      });

      return jsonResponse(created, 202);
    } catch (error) {
      return safeErrorResponse(error, request, options);
    }
  };
}

/**
 * Web Standard route handler (`Request -> Response`) for Safeguard listing reviews.
 * Supports POST review creation (JSON, `?wait=true`, or SSE relay) and GET status/SSE (`?id=<reviewId>`).
 */
export function createSafeguardHandler(
  options: SafeguardHandlerOptions = {},
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    try {
      if (options.getUser) {
        const user = await options.getUser(request);

        if (!user || !user.id) {
          return handlerErrorResponse(
            "Authentication is required to use Safeguard.",
            "Sign in to your account and try the request again.",
            401,
          );
        }
      }

      const client = getClient(options.pcific);
      const url = new URL(request.url);

      if (request.method === "GET") {
        const id = url.searchParams.get("id") ?? url.searchParams.get("reviewId");

        if (!id) {
          return handlerErrorResponse(
            "Missing review id query parameter.",
            "Include ?id=<reviewId> (or ?reviewId=<reviewId>) in the request URL.",
            400,
          );
        }

        if (wantsSse(request)) {
          const stream = await client.http.requestStream({
            method: "GET",
            path: `/api/v1/safeguard/reviews/${encodeURIComponent(id)}`,
            timeoutMs: options.timeoutMs,
            signal: request.signal,
          });

          return sseResponse(stream);
        }

        const review = await client.safeguard.getReview(id, {
          timeoutMs: options.timeoutMs,
          signal: request.signal,
        });

        return jsonResponse(review, 200);
      }

      if (request.method !== "POST") {
        return handlerErrorResponse(
          "Method not allowed for Safeguard.",
          "Send POST to start a review or GET with ?id=<reviewId> to read review status.",
          405,
          { allow: "GET, POST" },
        );
      }

      const body = await readOptionalJsonBody(request);

      if (!body) {
        return handlerErrorResponse(
          "Request body must be a valid JSON object.",
          'Send a JSON object with Content-Type: application/json containing your listing details, for example {"category":"Phones","listing":{"title":"iPhone 13"}}.',
          400,
        );
      }

      const input = parseReviewBody(body, options.defaultOptions);

      if (wantsSse(request)) {
        const stream = await client.http.requestStream({
          method: "POST",
          path: "/api/v1/safeguard/reviews",
          jsonBody: input,
          timeoutMs: options.timeoutMs,
          signal: request.signal,
        });

        return sseResponse(stream);
      }

      if (url.searchParams.get("wait") === "true") {
        const completed = await client.safeguard.waitForReview(input, {
          timeoutMs: options.timeoutMs,
          signal: request.signal,
        });

        return jsonResponse(completed, 200);
      }

      const created = await client.safeguard.createReview(input, {
        timeoutMs: options.timeoutMs,
        signal: request.signal,
      });

      return jsonResponse(created, 202);
    } catch (error) {
      return safeErrorResponse(error, request, options);
    }
  };
}

/**
 * Web Standard route handler (`Request -> Response`) for Ask PCIFIC buyer Q&A.
 * Supports JSON and SSE streaming (`Accept: text/event-stream`) with server-authoritative
 * `getBuyer` and `getItem` hooks.
 */
export function createAskPcificHandler(
  options: AskPcificHandlerOptions = {},
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") {
      return handlerErrorResponse(
        "Method not allowed for Ask PCIFIC.",
        'Send a POST request with Content-Type: application/json, for example {"question":"What is the return policy?"}.',
        405,
        { allow: "POST" },
      );
    }

    try {
      const body = await readOptionalJsonBody(request);

      if (!body) {
        return handlerErrorResponse(
          "Request body must be a valid JSON object.",
          'Send a JSON object with Content-Type: application/json, for example {"question":"What is the return policy?"}.',
          400,
        );
      }

      if (!isString(body.question) || body.question.trim().length === 0) {
        return handlerErrorResponse(
          "Please enter a question before sending.",
          'Include a non-empty "question" string in the JSON request body.',
          400,
        );
      }

      const input = parseAskBody(body, body.question, options.defaultOptions);

      if (options.getBuyer) {
        input.buyer = await options.getBuyer(request);
      }

      if (options.getItem) {
        input.item = await options.getItem(request, input);
      }

      const client = getClient(options.pcific);

      if (wantsSse(request)) {
        const stream = await client.http.requestStream({
          method: "POST",
          path: "/api/v1/ask-pcific",
          jsonBody: input,
          timeoutMs: options.timeoutMs,
          signal: request.signal,
        });

        return sseResponse(stream);
      }

      const answer = await client.askPcific.ask(input, {
        timeoutMs: options.timeoutMs,
        signal: request.signal,
      });

      return jsonResponse(answer, 200);
    } catch (error) {
      return safeErrorResponse(error, request, options);
    }
  };
}

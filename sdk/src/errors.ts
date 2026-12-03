import type { JsonValue } from "./json.js";

export interface PcificProblem {
  path?: string;
  where?: string;
  problem?: string;
  tryThis?: string;
  category?: string;
}

export interface PcificApiErrorInit {
  status: number;
  code: string;
  error: string;
  tryThis: string;
  where?: string;
  retryable?: boolean;
  problems?: PcificProblem[];
  requestId?: string;
  existingId?: string;
  rawBody?: JsonValue;
}

export class PcificConfigError extends Error {
  readonly code: string;
  readonly tryThis: string;

  constructor(message: string, options: { code?: string; tryThis?: string } = {}) {
    super(message);
    this.name = "PcificConfigError";
    this.code = options.code ?? "PCIFIC_CONFIG_ERROR";
    this.tryThis = options.tryThis ?? "Check your PCIFIC API key and PCIFIC_MODE environment variables.";
  }
}

export class PcificApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly error: string;
  readonly tryThis: string;
  readonly where?: string;
  readonly retryable: boolean;
  readonly problems: PcificProblem[];
  readonly requestId?: string;
  readonly existingId?: string;
  readonly rawBody?: JsonValue;

  constructor(init: PcificApiErrorInit) {
    super(init.tryThis ? `${init.error} ${init.tryThis}` : init.error);
    this.name = "PcificApiError";
    this.status = init.status;
    this.code = init.code;
    this.error = init.error;
    this.tryThis = init.tryThis;
    this.where = init.where;
    this.retryable = init.retryable ?? false;
    this.problems = init.problems ?? [];
    this.requestId = init.requestId;
    this.existingId = init.existingId;
    this.rawBody = init.rawBody;
  }
}

export class PcificStreamError extends Error {
  readonly code?: string;
  readonly tryThis?: string;
  readonly payload?: JsonValue;

  constructor(message: string, options: { code?: string; tryThis?: string; payload?: JsonValue } = {}) {
    super(message);
    this.name = "PcificStreamError";
    this.code = options.code;
    this.tryThis = options.tryThis;
    this.payload = options.payload;
  }
}

export class PcificWebhookError extends Error {
  readonly code: string;
  readonly tryThis: string;
  readonly reason: string;

  constructor(message: string, options: { code: string; tryThis: string; reason: string }) {
    super(options.tryThis ? `${message} ${options.tryThis}` : message);
    this.name = "PcificWebhookError";
    this.code = options.code;
    this.tryThis = options.tryThis;
    this.reason = options.reason;
  }
}

const DEFAULT_FALLBACK_END_USER_MESSAGE = "Something went wrong. Please try again in a moment.";

const END_USER_ERROR_MESSAGES = new Map<string, string>([
  [
    "ORBIT_PHOTOS_DONT_MATCH",
    "These photos seem to show different items. Please upload photos of one item at a time.",
  ],
  [
    "ORBIT_NO_CATEGORY",
    "We couldn't match this item to a category. Please choose a category and try again.",
  ],
  [
    "ORBIT_UNFINISHED",
    "We couldn't finish drafting your listing just now. Please try again in a moment.",
  ],
  ["ORBIT_TIMED_OUT", "Building your listing took longer than expected. Please try again."],
  ["ORBIT_STOPPED", "This listing draft was stopped before it finished. You can start a new one."],
  ["ORBIT_MODEL_FAILED", "We couldn't generate your listing right now. Please try again shortly."],
  [
    "ORBIT_PROCESSING_EXPIRED",
    "This draft expired before it finished. Please start a fresh listing.",
  ],
  ["NO_PHOTOS", "Please add at least one photo and try again."],
  ["TOO_MANY_PHOTOS", "Too many photos were uploaded. Please remove a few and try again."],
  [
    "PHOTOS_TOO_LARGE",
    "One or more photos are too large. Please use smaller image files and try again.",
  ],
  ["PHOTOS_REQUIRED", "Photos are required for this listing. Please add at least one photo."],
  ["PHOTOS_REFUSED", "One or more photos could not be accepted. Please try different photos."],
  [
    "PHOTO_UPLOAD_BUSINESS_BUSY",
    "Photo uploads are busy right now. Please wait a moment and try again.",
  ],
  ["PHOTO_UPLOAD_BUSY", "Photo uploads are busy right now. Please wait a moment and try again."],
  [
    "PHOTO_UPLOAD_TIMEOUT",
    "Uploading your photos took too long. Please check your connection and try again.",
  ],
  ["NOTES_TOO_SHORT", "Please add a few more details about your item and try again."],
  ["NOTES_TOO_LONG", "Your item notes are too long. Please shorten them and try again."],
  [
    "NOTHING_TO_LIST",
    "Please add photos or a short description of your item before continuing.",
  ],
  [
    "SAFEGUARD_POLL_TIMEOUT",
    "Checking your listing is taking longer than expected. Please try again in a moment.",
  ],
  [
    "SAFEGUARD_TIMED_OUT",
    "Checking your listing is taking longer than expected. Please try again in a moment.",
  ],
  ["SAFEGUARD_BUSY", "Listing checks are busy right now. Please wait a moment and try again."],
  [
    "SAFEGUARD_UNFINISHED",
    "We couldn't finish checking your listing just now. Please try again.",
  ],
  [
    "SAFEGUARD_MODEL_FAILED",
    "We couldn't check your listing right now. Please try again shortly.",
  ],
  ["ASK_QUESTION_MISSING", "Please enter a question before sending."],
  ["ASK_QUESTION_TOO_LONG", "Your question is too long. Please shorten it and try again."],
  [
    "ASK_CHAT_TOO_FAST",
    "You're sending questions a bit quickly. Please wait a moment and try again.",
  ],
  ["ASK_TIMEOUT", "Finding an answer took too long. Please try asking again."],
  ["ASK_MODEL_FAILED", "We couldn't answer your question right now. Please try again shortly."],
  ["ASK_EMPTY_ANSWER", "We couldn't find an answer right now. Please try rephrasing your question."],
  [
    "PIXEL_TRACE_TOO_MANY_REQUESTS",
    "Too many photo checks at once. Please wait a moment and try again.",
  ],
  ["PIXEL_TRACE_TOO_FEW_PHOTOS", "Please take a few more photos before confirming."],
  [
    "PIXEL_TRACE_GROUP_FULL",
    "This photo set is full. Please remove a photo before adding another.",
  ],
  ["PIXEL_TRACE_TOO_LARGE", "That photo is too large. Please try a smaller image."],
  ["PIXEL_TRACE_NOT_JPEG", "Please upload a JPEG photo and try again."],
  [
    "PIXEL_TRACE_PHOTO_REFUSED",
    "That photo could not be verified. Please retake it clearly and try again.",
  ],
  [
    "PIXEL_TRACE_CAPTURE_CLOSED",
    "This photo capture session has closed. Please start a new one.",
  ],
  ["PIXEL_TRACE_SHOT_EXPIRED", "That photo session timed out. Please take the photo again."],
  [
    "RATE_LIMITED",
    "We're receiving a lot of requests right now. Please wait a moment and try again.",
  ],
  ["TOO_MANY_ATTEMPTS", "Too many attempts. Please wait a few minutes before trying again."],
  [
    "OUT_OF_CREDITS",
    "This feature is temporarily unavailable. Please try again later or contact support.",
  ],
  [
    "TEST_DAILY_CAP_REACHED",
    "This feature is temporarily unavailable right now. Please try again later.",
  ],
  [
    "SPEND_LIMIT_REACHED",
    "This feature is temporarily unavailable right now. Please try again later.",
  ],
  [
    "BACKEND_UNAVAILABLE",
    "This service is temporarily unavailable. Please try again in a moment.",
  ],
  [
    "TIMEOUT",
    "The request took too long to finish. Please check your connection and try again.",
  ],
  ["ABORTED", "The request was cancelled before it finished. Please try again."],
  [
    "NETWORK_ERROR",
    "We couldn't reach the service right now. Please check your connection and try again.",
  ],
]);

interface CodedObject {
  code: string;
}

interface NamedObject {
  name: string;
}

function isCodedObject(value: unknown): value is CodedObject {
  if (typeof value !== "object" || value === null || !("code" in value)) {
    return false;
  }

  return typeof value.code === "string" && value.code.length > 0;
}

function isNamedObject(value: unknown): value is NamedObject {
  if (typeof value !== "object" || value === null || !("name" in value)) {
    return false;
  }

  return typeof value.name === "string";
}

function extractErrorCode(cause: unknown): string | undefined {
  if (
    cause instanceof PcificApiError ||
    cause instanceof PcificStreamError ||
    cause instanceof PcificWebhookError ||
    cause instanceof PcificConfigError
  ) {
    return cause.code;
  }

  if (isCodedObject(cause)) {
    return cause.code;
  }

  if (isNamedObject(cause)) {
    if (cause.name === "TimeoutError") {
      return "TIMEOUT";
    }

    if (cause.name === "AbortError") {
      return "ABORTED";
    }
  }

  if (cause instanceof TypeError) {
    return "NETWORK_ERROR";
  }

  if (cause instanceof Error) {
    const msg = cause.message.toLowerCase();

    if (msg.includes("timed out") || msg.includes("timeout")) {
      return "TIMEOUT";
    }

    if (msg.includes("abort")) {
      return "ABORTED";
    }

    if (
      msg.includes("fetch failed") ||
      msg.includes("network") ||
      msg.includes("econnrefused") ||
      msg.includes("enotfound")
    ) {
      return "NETWORK_ERROR";
    }
  }

  return undefined;
}

/**
 * Translates a PCIFIC SDK, API, stream, timeout, or network error into safe, plain-language
 * copy for buyers and sellers. Never leaks raw JSON, HTTP status codes, or upstream hostnames.
 */
export function toEndUserMessage(
  cause: unknown,
  overrides?: Record<string, string>,
  fallback?: string,
): string {
  const code = extractErrorCode(cause);

  if (code !== undefined) {
    if (overrides && Object.prototype.hasOwnProperty.call(overrides, code)) {
      return overrides[code]!;
    }

    const mapped = END_USER_ERROR_MESSAGES.get(code);

    if (mapped !== undefined) {
      return mapped;
    }
  }

  return fallback ?? DEFAULT_FALLBACK_END_USER_MESSAGE;
}

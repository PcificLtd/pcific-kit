import { PcificWebhookError } from "./errors.js";
import { isBoolean, isJsonObject, isNumber, isString, parseJsonValue, type JsonObject, type JsonValue } from "./json.js";
import {
  WEBHOOK_EVENT_TYPES,
  type PcificWebhookEvent,
  type WebhookEventError,
  type WebhookEventType,
  type WebhookSuggestedEmail,
} from "./types.js";

export interface Ed25519Jwk {
  kty: "OKP";
  crv: "Ed25519";
  x: string;
  kid: string;
  use?: string;
  alg?: string;
}

export interface JsonWebKeySet {
  keys: Ed25519Jwk[];
}

export interface SignRequestOptions {
  method: string;
  url: string;
  bodyBytes?: Uint8Array;
  secret: string;
  timestamp?: number;
}

export interface VerifyWebhookSignatureOptions {
  rawBody: string | Uint8Array;
  signatureHeader: string | null | undefined;
  secret: string;
  toleranceSeconds?: number;
  now?: number;
}

export type VerifyWebhookSignatureResult =
  | { valid: true; timestamp: number }
  | { valid: false; reason: string };

export interface VerifyPixelTraceManifestOptions {
  manifest: string;
  signature: string;
  keyId: string;
  jwksUrl?: string;
  jwks?: JsonWebKeySet;
  allowTest?: boolean;
  fetch?: typeof globalThis.fetch;
  cacheTtlMs?: number;
  now?: number;
}

export type VerifyPixelTraceManifestResult =
  | {
      valid: true;
      keyId: string;
      manifest: JsonObject;
    }
  | {
      valid: false;
      reason: string;
      error: string;
    };

export interface ParsedMcr1Receipt {
  format: "mcr1";
  verdict: "allow" | "mask_warn" | "confirm" | "block";
  enforce: boolean;
  shadow: boolean;
  expires: number;
  expiresAt: string;
  checkId: string;
}

export interface VerifyMessageCheckReceiptOptions {
  receipt: string;
  text: string;
  maskedText?: string;
  conversationId?: string;
  senderId?: string;
  jwksUrl?: string;
  jwks?: JsonWebKeySet;
  fetch?: typeof globalThis.fetch;
  cacheTtlMs?: number;
  now?: number;
}

export type VerifyMessageCheckReceiptResult =
  | {
      valid: true;
      verdict: string;
      enforce: boolean;
      shadow: boolean;
      checkId: string;
      expiresAt: string;
      claims: JsonObject;
    }
  | {
      valid: false;
      reason: string;
      error: string;
      parsed?: ParsedMcr1Receipt;
    };

const DEFAULT_JWKS_URL = "https://business.pcific.ai/api/v1/pixel-trace/jwks.json";

const DEFAULT_JWKS_TTL_MS = 5 * 60 * 1000;

const DEFAULT_WEBHOOK_TOLERANCE_SECONDS = 300;

const TEXT_ENCODER = new TextEncoder();

const TEXT_DECODER = new TextDecoder("utf-8");

const jwksCache = new Map<string, { jwks: JsonWebKeySet; expiresAt: number }>();

export function clearJwksCache(): void {
  jwksCache.clear();
}

function isStringBody(value: string | Uint8Array): value is string {
  return typeof value === "string";
}

function isEd25519Jwk(value: JsonValue): value is Ed25519Jwk & JsonObject {
  if (!isJsonObject(value)) return false;

  return value.kty === "OKP" && value.crv === "Ed25519" && isString(value.x) && isString(value.kid);
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";

  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }

  return out;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/u.test(hex)) {
    return null;
  }

  const bytes = new Uint8Array(hex.length / 2);

  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }

  return bytes;
}

function decodeBase64Url(input: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/u.test(input)) return null;
  const padded = input.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (input.length % 4)) % 4);

  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);

    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    return bytes;
  } catch {
    return null;
  }
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;

  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }

  return diff === 0;
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);

  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  return copy.buffer;
}

async function hmacSha256Bytes(secret: string, payload: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    TEXT_ENCODER.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const sig = await crypto.subtle.sign("HMAC", key, toArrayBuffer(payload));

  return new Uint8Array(sig);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", TEXT_ENCODER.encode(value));

  return bytesToHex(new Uint8Array(digest));
}

function parseSignatureHeader(header: string | null | undefined): { timestamp: number; signature: Uint8Array } | null {
  if (header === null || header === undefined || header.trim() === "") {
    return null;
  }

  let timestamp: number | undefined;
  let signature: Uint8Array | undefined;
  let tCount = 0;
  let v1Count = 0;

  for (const part of header.split(",")) {
    const eq = part.indexOf("=");

    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();

    if (key === "t") {
      tCount += 1;

      if (/^-?\d+$/u.test(value)) {
        const parsed = Number(value);

        if (Number.isSafeInteger(parsed)) timestamp = parsed;
      }
    } else if (key === "v1") {
      v1Count += 1;
      const decoded = hexToBytes(value);

      if (decoded && decoded.length === 32) {
        signature = decoded;
      }
    }
  }

  if (tCount !== 1 || v1Count !== 1 || timestamp === undefined || signature === undefined) {
    return null;
  }

  return { timestamp, signature };
}

/**
 * Signs an outbound API request using PCIFIC's request signing contract:
 * HMAC-SHA256 over "{t}.{METHOD}.{pathname}{search}.{exact body bytes}".
 */
export async function signRequest(options: SignRequestOptions): Promise<string> {
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
  const parsed = new URL(options.url);
  const pathAndQuery = `${parsed.pathname}${parsed.search}`;
  const prefix = TEXT_ENCODER.encode(`${timestamp}.${options.method.toUpperCase()}.${pathAndQuery}.`);
  const body = options.bodyBytes ?? new Uint8Array(0);
  const mac = await hmacSha256Bytes(options.secret, concatBytes(prefix, body));

  return `t=${timestamp},v1=${bytesToHex(mac)}`;
}

/**
 * Verifies an inbound PCIFIC webhook PCIFIC-Signature header using constant-time comparison:
 * HMAC-SHA256 over "{t}.{rawBody}".
 */
export async function verifyWebhookSignature(
  options: VerifyWebhookSignatureOptions,
): Promise<VerifyWebhookSignatureResult> {
  const parsed = parseSignatureHeader(options.signatureHeader);

  if (!parsed) {
    return { valid: false, reason: "invalid_header" };
  }

  const nowSeconds = options.now ?? Math.floor(Date.now() / 1000);
  const tolerance = options.toleranceSeconds ?? DEFAULT_WEBHOOK_TOLERANCE_SECONDS;

  if (Math.abs(nowSeconds - parsed.timestamp) > tolerance) {
    return { valid: false, reason: "timestamp_out_of_range" };
  }

  const prefix = TEXT_ENCODER.encode(`${parsed.timestamp}.`);
  const bodyBytes = isStringBody(options.rawBody) ? TEXT_ENCODER.encode(options.rawBody) : options.rawBody;
  const expected = await hmacSha256Bytes(options.secret, concatBytes(prefix, bodyBytes));

  if (!timingSafeEqualBytes(expected, parsed.signature)) {
    return { valid: false, reason: "signature_mismatch" };
  }

  return { valid: true, timestamp: parsed.timestamp };
}

const WEBHOOK_EVENT_TYPE_SET = new Set<string>(WEBHOOK_EVENT_TYPES);

function isWebhookEventType(value: string): value is WebhookEventType {
  return WEBHOOK_EVENT_TYPE_SET.has(value);
}

export interface ParseWebhookEventOptions {
  toleranceSeconds?: number;
  now?: number;
}

/**
 * Verifies a PCIFIC webhook's `PCIFIC-Signature` header, parses the raw JSON payload,
 * validates its envelope shape, and returns a narrowed `PcificWebhookEvent` discriminated union.
 */
function parseWebhookError(value: JsonValue | undefined): WebhookEventError | null | undefined {
  if (value === undefined) return undefined;

  if (value === null) return null;

  if (isJsonObject(value) && isString(value.error) && isString(value.code)) {
    return {
      error: value.error,
      code: value.code,
      tryThis: isString(value.tryThis) ? value.tryThis : undefined,
    };
  }

  return undefined;
}

function parseSuggestedEmail(value: JsonValue | undefined): WebhookSuggestedEmail | null | undefined {
  if (value === undefined) return undefined;

  if (value === null) return null;

  if (
    isJsonObject(value) &&
    isString(value.subject) &&
    isString(value.body) &&
    isString(value.pdfUrl) &&
    isString(value.pdfFileName) &&
    isString(value.note)
  ) {
    return {
      to: isString(value.to) ? value.to : null,
      subject: value.subject,
      body: value.body,
      sellerLink: isString(value.sellerLink) ? value.sellerLink : null,
      pdfUrl: value.pdfUrl,
      pdfFileName: value.pdfFileName,
      note: value.note,
    };
  }

  return undefined;
}

function parseStringArray(value: JsonValue | undefined): string[] | undefined {
  if (!Array.isArray(value)) return undefined;

  return value.filter(isString);
}

function parseReleasedBy(value: JsonValue | undefined): { type: string; name: string } | undefined {
  if (isJsonObject(value) && isString(value.type) && isString(value.name)) {
    return { type: value.type, name: value.name };
  }

  return undefined;
}

function buildWebhookEvent(
  envelope: { id: string; createdAt: string; marketplaceId: string; test: boolean },
  type: WebhookEventType,
  data: JsonObject & { id: string; resource: string; status: string },
): PcificWebhookEvent {
  switch (type) {
    case "orbit.draft_ready":
      return { ...envelope, type, data: { id: data.id, resource: "orbit", status: data.status } };
    case "orbit.price_ready":
      return { ...envelope, type, data: { id: data.id, resource: "orbit", status: data.status } };
    case "orbit.safeguard_ready":
      return { ...envelope, type, data: { id: data.id, resource: "orbit", status: data.status } };
    case "orbit.finished":
      return { ...envelope, type, data: { id: data.id, resource: "orbit", status: data.status } };
    case "orbit.failed":
      return {
        ...envelope,
        type,
        data: {
          id: data.id,
          resource: "orbit",
          status: data.status,
          error: parseWebhookError(data.error),
        },
      };
    case "safeguard.review_finished":
      return {
        ...envelope,
        type,
        data: {
          id: data.id,
          resource: "safeguard",
          status: data.status,
          error: parseWebhookError(data.error),
        },
      };
    case "pixeltrace.capture_ready":
      return { ...envelope, type, data: { id: data.id, resource: "pixeltrace", status: data.status } };
    case "pixeltrace.capture_completed":
      return { ...envelope, type, data: { id: data.id, resource: "pixeltrace", status: data.status } };
    case "ask.document_changed":
      return { ...envelope, type, data: { id: data.id, resource: "document", status: data.status } };
    case "message_check.flagged":
      return { ...envelope, type, data: { id: data.id, resource: "message_check_flag", status: data.status } };
    case "dispute_pack.ready":
      return {
        ...envelope,
        type,
        data: {
          id: data.id,
          resource: "dispute_pack",
          status: data.status,
          disputeId: isString(data.disputeId) ? data.disputeId : undefined,
          listingCode: isString(data.listingCode) ? data.listingCode : undefined,
          version: isNumber(data.version) ? data.version : undefined,
          reportUrl: isString(data.reportUrl) ? data.reportUrl : undefined,
          pdfUrl: isString(data.pdfUrl) ? data.pdfUrl : undefined,
          suggestedEmail: parseSuggestedEmail(data.suggestedEmail),
          error: parseWebhookError(data.error),
        },
      };
    case "dispute_pack.released":
      return {
        ...envelope,
        type,
        data: {
          id: data.id,
          resource: "dispute_pack",
          status: data.status,
          releaseId: isString(data.releaseId) ? data.releaseId : undefined,
          disputeId: isString(data.disputeId) ? data.disputeId : undefined,
          listingCode: isString(data.listingCode) ? data.listingCode : undefined,
          version: isNumber(data.version) ? data.version : undefined,
          sections: parseStringArray(data.sections),
          delivery: isString(data.delivery) ? data.delivery : undefined,
          link: isString(data.link) ? data.link : data.link === null ? null : undefined,
          linkShown: isBoolean(data.linkShown) ? data.linkShown : undefined,
          expiresAt: isString(data.expiresAt) ? data.expiresAt : data.expiresAt === null ? null : undefined,
          pdfUrl: isString(data.pdfUrl) ? data.pdfUrl : undefined,
          releasedBy: parseReleasedBy(data.releasedBy),
          revokedAt: isString(data.revokedAt) ? data.revokedAt : data.revokedAt === null ? null : undefined,
          suggestedEmail: parseSuggestedEmail(data.suggestedEmail),
        },
      };
    case "dispute_pack.email_problem":
      return {
        ...envelope,
        type,
        data: {
          id: data.id,
          resource: "dispute_pack",
          status: data.status,
          disputeId: isString(data.disputeId) ? data.disputeId : undefined,
          listingCode: isString(data.listingCode) ? data.listingCode : undefined,
          emailId: isString(data.emailId) ? data.emailId : undefined,
          email: isString(data.email) ? data.email : undefined,
          to: isString(data.to) ? data.to : undefined,
          problem: isString(data.problem) ? data.problem : undefined,
          message: isString(data.message) ? data.message : undefined,
        },
      };
    case "webhook.test":
      return { ...envelope, type, data: { id: data.id, resource: "test", status: data.status } };
  }
}

export async function parseWebhookEvent(
  rawBody: string | Uint8Array,
  signatureHeader: string | null | undefined,
  secret: string,
  options: ParseWebhookEventOptions = {},
): Promise<PcificWebhookEvent> {
  const sig = await verifyWebhookSignature({
    rawBody,
    signatureHeader,
    secret,
    toleranceSeconds: options.toleranceSeconds,
    now: options.now,
  });

  if (!sig.valid) {
    if (sig.reason === "timestamp_out_of_range") {
      throw new PcificWebhookError(
        "The webhook signature timestamp is outside the allowed tolerance window.",
        {
          code: "WEBHOOK_SIGNATURE_EXPIRED",
          reason: sig.reason,
          tryThis:
            "Check your server clock synchronization (NTP) or pass a larger toleranceSeconds option if replaying archived deliveries.",
        },
      );
    }

    if (sig.reason === "invalid_header") {
      throw new PcificWebhookError(
        "The PCIFIC-Signature header is missing or malformed.",
        {
          code: "WEBHOOK_SIGNATURE_MISSING",
          reason: sig.reason,
          tryThis:
            'Pass the exact "PCIFIC-Signature" request header value (format "t=<unix>,v1=<hex>") to parseEvent().',
        },
      );
    }

    throw new PcificWebhookError(
      "The webhook signature does not match the raw request body and secret.",
      {
        code: "WEBHOOK_SIGNATURE_INVALID",
        reason: sig.reason,
        tryThis:
          "Pass the exact raw body bytes before JSON parsing and verify you are using the signing secret for this webhook endpoint.",
      },
    );
  }

  const text = isStringBody(rawBody) ? rawBody : TEXT_DECODER.decode(rawBody);
  let parsed: JsonValue;

  try {
    parsed = parseJsonValue(text);
  } catch {
    throw new PcificWebhookError("The webhook body is not valid JSON.", {
      code: "WEBHOOK_INVALID_JSON",
      reason: "invalid_json",
      tryThis: "Pass the raw UTF-8 JSON body received from PCIFIC without modifying or re-encoding it.",
    });
  }

  if (
    !isJsonObject(parsed) ||
    !isString(parsed.id) ||
    !isString(parsed.createdAt) ||
    !isString(parsed.marketplaceId) ||
    !isBoolean(parsed.test) ||
    !isString(parsed.type) ||
    !isWebhookEventType(parsed.type) ||
    !isJsonObject(parsed.data) ||
    !isString(parsed.data.id) ||
    !isString(parsed.data.resource) ||
    !isString(parsed.data.status)
  ) {
    throw new PcificWebhookError(
      "The webhook payload does not match PCIFIC's webhook event envelope.",
      {
        code: "WEBHOOK_INVALID_PAYLOAD",
        reason: "invalid_payload",
        tryThis:
          "Ensure the request originated from PCIFIC and includes id, createdAt, marketplaceId, test, a known type, and data.{id, resource, status}.",
      },
    );
  }

  return buildWebhookEvent(
    {
      id: parsed.id,
      createdAt: parsed.createdAt,
      marketplaceId: parsed.marketplaceId,
      test: parsed.test,
    },
    parsed.type,
    {
      ...parsed.data,
      id: parsed.data.id,
      resource: parsed.data.resource,
      status: parsed.data.status,
    },
  );
}

async function fetchJwks(
  url: string,
  fetchFn: typeof globalThis.fetch,
  ttlMs: number,
  nowMs: number,
  forceRefresh: boolean,
): Promise<JsonWebKeySet | null> {
  if (!forceRefresh) {
    const cached = jwksCache.get(url);

    if (cached && cached.expiresAt > nowMs) {
      return cached.jwks;
    }
  }

  const response = await fetchFn(url, {
    method: "GET",
    headers: { accept: "application/json" },
  });

  if (!response.ok) {
    return null;
  }

  const text = await response.text();
  let parsed: JsonValue;

  try {
    parsed = parseJsonValue(text);
  } catch {
    return null;
  }

  if (!isJsonObject(parsed) || !Array.isArray(parsed.keys)) {
    return null;
  }

  const keys: Ed25519Jwk[] = [];

  for (const item of parsed.keys) {
    if (isEd25519Jwk(item)) {
      keys.push(item);
    }
  }

  const jwks: JsonWebKeySet = { keys };
  jwksCache.set(url, { jwks, expiresAt: nowMs + ttlMs });

  return jwks;
}

async function resolveEd25519Key(
  kid: string,
  options: {
    jwks?: JsonWebKeySet;
    jwksUrl?: string;
    fetch?: typeof globalThis.fetch;
    cacheTtlMs?: number;
    now?: number;
  },
): Promise<CryptoKey | null> {
  const findKey = (set: JsonWebKeySet | null): Ed25519Jwk | undefined =>
    set?.keys.find((k) => k.kid === kid && k.kty === "OKP" && k.crv === "Ed25519" && k.x.length > 0);

  let jwk: Ed25519Jwk | undefined;

  if (options.jwks) {
    jwk = findKey(options.jwks);
  } else {
    const url = options.jwksUrl ?? DEFAULT_JWKS_URL;
    const fetchFn = options.fetch ?? globalThis.fetch;
    const ttlMs = options.cacheTtlMs ?? DEFAULT_JWKS_TTL_MS;
    const nowMs = (options.now ?? Math.floor(Date.now() / 1000)) * 1000;

    const first = await fetchJwks(url, fetchFn, ttlMs, nowMs, false);
    jwk = findKey(first);

    if (!jwk) {
      // Unknown kid: refresh JWKS once in case PCIFIC rotated its signing key.
      const refreshed = await fetchJwks(url, fetchFn, ttlMs, nowMs, true);
      jwk = findKey(refreshed);
    }
  }

  if (!jwk) return null;

  return crypto.subtle.importKey(
    "jwk",
    { kty: "OKP", crv: "Ed25519", x: jwk.x },
    { name: "Ed25519" },
    false,
    ["verify"],
  );
}

function isPixelTraceTestKeyId(kid: string): boolean {
  return kid === "test" || kid.startsWith("test-");
}

/**
 * Verifies a PixelTrace signed manifest offline using PCIFIC's Ed25519 JWKS
 * (GET /api/v1/pixel-trace/jwks.json or /.well-known/jwks.json).
 */
export async function verifyPixelTraceManifest(
  options: VerifyPixelTraceManifestOptions,
): Promise<VerifyPixelTraceManifestResult> {
  const allowTest = options.allowTest ?? false;

  if (!allowTest && isPixelTraceTestKeyId(options.keyId)) {
    return {
      valid: false,
      reason: "test_key_rejected",
      error: `Key "${options.keyId}" is a PixelTrace test signing key. Pass allowTest: true only in non-production testing.`,
    };
  }

  const signatureBytes = decodeBase64Url(options.signature);

  if (!signatureBytes || signatureBytes.length !== 64) {
    return {
      valid: false,
      reason: "invalid_signature_encoding",
      error: "The PixelTrace signature is not a valid 64-byte base64url Ed25519 signature.",
    };
  }

  const publicKey = await resolveEd25519Key(options.keyId, {
    jwks: options.jwks,
    jwksUrl: options.jwksUrl,
    fetch: options.fetch,
    cacheTtlMs: options.cacheTtlMs,
    now: options.now,
  });

  if (!publicKey) {
    return {
      valid: false,
      reason: "unknown_kid",
      error: `No active Ed25519 key with kid "${options.keyId}" was found in the JWKS.`,
    };
  }

  const verified = await crypto.subtle.verify(
    "Ed25519",
    publicKey,
    toArrayBuffer(signatureBytes),
    TEXT_ENCODER.encode(options.manifest),
  );

  if (!verified) {
    return {
      valid: false,
      reason: "signature_mismatch",
      error: "The Ed25519 signature does not match the manifest bytes.",
    };
  }

  let parsed: JsonValue;

  try {
    parsed = parseJsonValue(options.manifest);
  } catch {
    return {
      valid: false,
      reason: "invalid_manifest_json",
      error: "The signed manifest is not valid JSON.",
    };
  }

  if (!isJsonObject(parsed)) {
    return {
      valid: false,
      reason: "invalid_manifest_json",
      error: "The signed manifest must be a JSON object.",
    };
  }

  if (!allowTest) {
    if (parsed.test === true) {
      return {
        valid: false,
        reason: "test_manifest_rejected",
        error: "The signed manifest has test: true and cannot be accepted in production verification.",
      };
    }

    if (parsed.test !== false) {
      return {
        valid: false,
        reason: "legacy_manifest_rejected",
        error: "The signed manifest lacks a signed test: false flag and cannot be accepted in production verification.",
      };
    }
  }

  return {
    valid: true,
    keyId: options.keyId,
    manifest: parsed,
  };
}

function formatSimpleUuid(simple: string): string | null {
  if (!/^[0-9a-fA-F]{32}$/u.test(simple)) return null;
  const lower = simple.toLowerCase();

  return `${lower.slice(0, 8)}-${lower.slice(8, 12)}-${lower.slice(12, 16)}-${lower.slice(16, 20)}-${lower.slice(20)}`;
}

/**
 * Structurally parses a PCIFIC Message Check mcr1 receipt token without verifying its server-side MAC.
 */
export function parseMessageCheckReceipt(receipt: string): ParsedMcr1Receipt | null {
  const parts = receipt.trim().split(".");

  if (parts.length !== 7 || parts[0] !== "mcr1") return null;

  const verdict = parts[1];

  if (verdict !== "allow" && verdict !== "mask_warn" && verdict !== "confirm" && verdict !== "block") {
    return null;
  }

  const enforceBit = parts[2];

  if (enforceBit !== "0" && enforceBit !== "1") return null;

  const expiresRaw = parts[3]!;

  if (!/^\d+$/u.test(expiresRaw)) return null;
  const expires = Number(expiresRaw);

  if (!Number.isSafeInteger(expires)) return null;

  const checkId = formatSimpleUuid(parts[4]!);

  if (!checkId) return null;

  if (!/^[0-9a-fA-F]{32}$/u.test(parts[5]!) || !/^[0-9a-fA-F]{32}$/u.test(parts[6]!)) {
    return null;
  }

  const enforce = enforceBit === "1";

  return {
    format: "mcr1",
    verdict,
    enforce,
    shadow: !enforce,
    expires,
    expiresAt: new Date(expires * 1000).toISOString(),
    checkId,
  };
}

/**
 * Verifies a Message Check receipt offline when given an Ed25519 JWS receipt,
 * or reports clearly when given a server-HMAC mcr1 receipt that requires online verification
 * via POST /api/v1/message-check/receipts/verify (client.messageCheck.verifyReceiptOnline).
 */
export async function verifyMessageCheckReceipt(
  options: VerifyMessageCheckReceiptOptions,
): Promise<VerifyMessageCheckReceiptResult> {
  const token = options.receipt.trim();
  const nowSeconds = options.now ?? Math.floor(Date.now() / 1000);

  if (token.startsWith("mcr1.")) {
    const parsed = parseMessageCheckReceipt(token);

    if (!parsed) {
      return {
        valid: false,
        reason: "malformed_receipt",
        error: "This mcr1 Message Check receipt is malformed.",
      };
    }

    if (parsed.expires <= nowSeconds) {
      return {
        valid: false,
        reason: "expired",
        error: "This Message Check receipt has expired (receipts last 5 minutes).",
        parsed,
      };
    }

    return {
      valid: false,
      reason: "mcr1_requires_online_verification",
      error:
        "mcr1 receipts are signed with PCIFIC's server secret and cannot be verified offline. Call client.messageCheck.verifyReceiptOnline() (POST /api/v1/message-check/receipts/verify).",
      parsed,
    };
  }

  const parts = token.split(".");

  if (parts.length !== 3) {
    return {
      valid: false,
      reason: "malformed_receipt",
      error: "Unrecognised Message Check receipt format.",
    };
  }

  const headerB64 = parts[0]!;
  const payloadB64 = parts[1]!;
  const sigB64 = parts[2]!;
  const headerBytes = decodeBase64Url(headerB64);
  const payloadBytes = decodeBase64Url(payloadB64);
  const sigBytes = decodeBase64Url(sigB64);

  if (!headerBytes || !payloadBytes || !sigBytes || sigBytes.length !== 64) {
    return {
      valid: false,
      reason: "malformed_receipt",
      error: "The JWS Message Check receipt has invalid base64url encoding.",
    };
  }

  let headerJson: JsonValue;
  let claimsJson: JsonValue;

  try {
    headerJson = parseJsonValue(TEXT_DECODER.decode(headerBytes));
    claimsJson = parseJsonValue(TEXT_DECODER.decode(payloadBytes));
  } catch {
    return {
      valid: false,
      reason: "malformed_receipt",
      error: "The JWS Message Check receipt header or payload is not valid JSON.",
    };
  }

  if (!isJsonObject(headerJson) || !isJsonObject(claimsJson)) {
    return {
      valid: false,
      reason: "malformed_receipt",
      error: "The JWS Message Check receipt header and payload must be JSON objects.",
    };
  }

  if (headerJson.alg !== "EdDSA" || !isString(headerJson.kid) || headerJson.kid.trim() === "") {
    return {
      valid: false,
      reason: "invalid_header",
      error: 'The JWS receipt header must specify alg "EdDSA" and a non-empty kid.',
    };
  }

  const publicKey = await resolveEd25519Key(headerJson.kid, {
    jwks: options.jwks,
    jwksUrl: options.jwksUrl,
    fetch: options.fetch,
    cacheTtlMs: options.cacheTtlMs,
    now: nowSeconds,
  });

  if (!publicKey) {
    return {
      valid: false,
      reason: "unknown_kid",
      error: `No active Ed25519 key with kid "${headerJson.kid}" was found in the JWKS.`,
    };
  }

  const signingInput = TEXT_ENCODER.encode(`${headerB64}.${payloadB64}`);

  const sigValid = await crypto.subtle.verify(
    "Ed25519",
    publicKey,
    toArrayBuffer(sigBytes),
    signingInput,
  );

  if (!sigValid) {
    return {
      valid: false,
      reason: "signature_mismatch",
      error: "The receipt's Ed25519 signature is invalid.",
    };
  }

  const exp = isNumber(claimsJson.exp) ? claimsJson.exp : undefined;

  if (exp === undefined || exp <= nowSeconds) {
    return {
      valid: false,
      reason: "expired",
      error: "This Message Check receipt has expired.",
    };
  }

  const expectedTextHash = isString(claimsJson.textSha256)
    ? claimsJson.textSha256
    : isString(claimsJson.messageSha256)
      ? claimsJson.messageSha256
      : undefined;

  if (expectedTextHash !== undefined) {
    const actualTextHash = await sha256Hex(options.text);

    if (!timingSafeEqualBytes(TEXT_ENCODER.encode(actualTextHash), TEXT_ENCODER.encode(expectedTextHash.toLowerCase()))) {
      return {
        valid: false,
        reason: "text_mismatch",
        error: "The message text does not match the hash signed into this receipt.",
      };
    }
  }

  const verdict = isString(claimsJson.verdict) ? claimsJson.verdict : "";
  const enforce = claimsJson.enforce === true;

  if (verdict === "mask_warn" && enforce && options.maskedText === undefined) {
    return {
      valid: false,
      reason: "masked_text_required",
      error: "maskedText is required to verify an enforced mask_warn receipt.",
    };
  }

  if (options.maskedText !== undefined && isString(claimsJson.maskedTextSha256)) {
    const actualMaskedHash = await sha256Hex(options.maskedText);

    if (
      !timingSafeEqualBytes(
        TEXT_ENCODER.encode(actualMaskedHash),
        TEXT_ENCODER.encode(claimsJson.maskedTextSha256.toLowerCase()),
      )
    ) {
      return {
        valid: false,
        reason: "masked_text_mismatch",
        error: "The maskedText does not match the hash signed into this receipt.",
      };
    }
  }

  if (isString(claimsJson.conversationId) && claimsJson.conversationId !== (options.conversationId ?? "")) {
    return {
      valid: false,
      reason: "conversation_mismatch",
      error: "The conversationId does not match this receipt.",
    };
  }

  if (isString(claimsJson.senderId) && claimsJson.senderId !== (options.senderId ?? "")) {
    return {
      valid: false,
      reason: "sender_mismatch",
      error: "The senderId does not match this receipt.",
    };
  }

  return {
    valid: true,
    verdict,
    enforce,
    shadow: !enforce,
    checkId: isString(claimsJson.checkId) ? claimsJson.checkId : "",
    expiresAt: new Date(exp * 1000).toISOString(),
    claims: claimsJson,
  };
}

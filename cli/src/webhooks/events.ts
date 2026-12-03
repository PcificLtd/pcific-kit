import { createHmac, randomUUID } from "node:crypto";

export type WebhookJsonValue =
  | string
  | number
  | boolean
  | null
  | WebhookJsonValue[]
  | { [key: string]: WebhookJsonValue };

export type WebhookJsonObject = { [key: string]: WebhookJsonValue };

export const WEBHOOK_EVENT_TYPES = [
  "orbit.draft_ready",
  "orbit.price_ready",
  "orbit.safeguard_ready",
  "orbit.finished",
  "orbit.failed",
  "safeguard.review_finished",
  "pixeltrace.capture_ready",
  "pixeltrace.capture_completed",
  "ask.document_changed",
  "message_check.flagged",
  "dispute_pack.ready",
  "dispute_pack.released",
  "dispute_pack.email_problem",
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

const EVENT_SET = new Set<string>(WEBHOOK_EVENT_TYPES);

export function isWebhookEventType(value: string): value is WebhookEventType {
  return EVENT_SET.has(value);
}

export interface SampleSuggestedEmail {
  to: string | null;
  subject: string;
  body: string;
  sellerLink: string | null;
  pdfUrl: string;
  pdfFileName: string;
  note: string;
}

export interface SampleWebhookEventData {
  id: string;
  resource: string;
  status: string;
  error?: { code: string; error: string } | null;
  disputeId?: string;
  listingCode?: string;
  version?: number;
  reportUrl?: string;
  pdfUrl?: string;
  suggestedEmail?: SampleSuggestedEmail | null;
  releaseId?: string;
  sections?: string[];
  delivery?: string;
  link?: string | null;
  linkShown?: boolean;
  expiresAt?: string | null;
  releasedBy?: { type: string; name: string };
  revokedAt?: string | null;
  emailId?: string;
  email?: string;
  to?: string;
  problem?: string;
  message?: string;
}

export interface SampleWebhookEnvelope {
  id: string;
  type: WebhookEventType;
  createdAt: string;
  marketplaceId: string;
  test: boolean;
  data: SampleWebhookEventData | WebhookJsonObject;
}

export interface BuildSampleWebhookOptions {
  marketplaceId?: string;
  test?: boolean;
  eventId?: string;
  createdAt?: string;
}

const DEFAULT_SAMPLE_MARKETPLACE_ID = "00000000-0000-4000-8000-000000000001";

function isStringPayload(value: string | Uint8Array): value is string {
  return typeof value === "string";
}

function buildEventData(eventType: WebhookEventType): SampleWebhookEventData {
  const resourceId = randomUUID();
  const shortId = resourceId.slice(0, 8);

  switch (eventType) {
    case "orbit.draft_ready":
      return {
        id: resourceId,
        resource: "orbit",
        status: "listing",
      };
    case "orbit.price_ready":
      return {
        id: resourceId,
        resource: "orbit",
        status: "listing",
      };
    case "orbit.safeguard_ready":
      return {
        id: resourceId,
        resource: "orbit",
        status: "listing",
      };
    case "orbit.finished":
      return {
        id: resourceId,
        resource: "orbit",
        status: "listing",
      };
    case "orbit.failed":
      return {
        id: resourceId,
        resource: "orbit",
        status: "failed",
      };
    case "safeguard.review_finished":
      return {
        id: resourceId,
        resource: "safeguard",
        status: "done",
      };
    case "pixeltrace.capture_ready":
      return {
        id: resourceId,
        resource: "pixeltrace",
        status: "ready",
      };
    case "pixeltrace.capture_completed":
      return {
        id: resourceId,
        resource: "pixeltrace",
        status: "completed",
      };
    case "ask.document_changed":
      return {
        id: resourceId,
        resource: "document",
        status: "ready",
      };
    case "message_check.flagged":
      return {
        id: resourceId,
        resource: "message_check_flag",
        status: "block",
      };
    case "dispute_pack.ready":
      return {
        id: resourceId,
        resource: "dispute_pack",
        status: "ready",
        error: null,
        disputeId: `disp_${shortId}`,
        listingCode: `lst_${shortId}`,
        version: 1,
        reportUrl: `https://business.pcific.ai/api/v1/dispute-pack/disputes/${resourceId}?version=1`,
        pdfUrl: `https://business.pcific.ai/api/v1/dispute-pack/disputes/${resourceId}/pdf?version=1`,
        suggestedEmail: null,
      };
    case "dispute_pack.released": {
      const releaseId = randomUUID();
      const releasePdfUrl = `https://business.pcific.ai/api/v1/dispute-pack/releases/${releaseId}/pdf`;

      return {
        id: resourceId,
        resource: "dispute_pack",
        status: "released",
        releaseId,
        disputeId: `disp_${shortId}`,
        listingCode: `lst_${shortId}`,
        version: 1,
        sections: ["summary", "timeline", "evidence"],
        delivery: "pdf",
        link: null,
        linkShown: false,
        expiresAt: null,
        pdfUrl: releasePdfUrl,
        releasedBy: { type: "api_key", name: "Test key" },
        revokedAt: null,
        suggestedEmail: {
          to: "seller@example.com",
          subject: `Evidence for order ord_${shortId}`,
          body: "Please find the dispute evidence attached as a PDF.",
          sellerLink: null,
          pdfUrl: releasePdfUrl,
          pdfFileName: `dispute-evidence-order-ord-${shortId}.pdf`,
          note: "Download the PDF from pdfUrl and attach it, named as pdfFileName, before you send this email.",
        },
      };
    }

    case "dispute_pack.email_problem":
      return {
        id: resourceId,
        resource: "dispute_pack",
        disputeId: `disp_${shortId}`,
        listingCode: `lst_${shortId}`,
        emailId: randomUUID(),
        email: "sellerRelease",
        to: "seller@example.com",
        status: "bounced",
        problem: "bounced",
        message:
          "The seller's mail server refused this email. Check the address with the seller, or send the suggested email another way.",
      };
  }
}

export function buildSampleWebhookEvent(
  eventType: WebhookEventType,
  options: BuildSampleWebhookOptions = {},
): SampleWebhookEnvelope {
  return {
    id: options.eventId ?? randomUUID(),
    type: eventType,
    createdAt: options.createdAt ?? new Date().toISOString(),
    marketplaceId: options.marketplaceId ?? DEFAULT_SAMPLE_MARKETPLACE_ID,
    test: options.test ?? true,
    data: buildEventData(eventType),
  };
}

/**
 * Produces the exact `PCIFIC-Signature` header value (`t=<unix>,v1=<hex>`):
 * HMAC-SHA256 over `${timestamp}.${rawBody}` using `secret` as UTF-8 bytes.
 */
export function signWebhookPayload(
  rawBody: string | Uint8Array,
  secret: string,
  timestamp: number = Math.floor(Date.now() / 1000),
): string {
  const hmac = createHmac("sha256", secret);
  hmac.update(`${timestamp}.`);

  if (isStringPayload(rawBody)) {
    hmac.update(rawBody, "utf8");
  } else {
    hmac.update(rawBody);
  }

  return `t=${timestamp},v1=${hmac.digest("hex")}`;
}

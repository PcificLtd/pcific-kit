import type {
  Error as PcificErrorResponse,
  OrbitCancelled,
  OrbitFailed,
  OrbitListing,
  OrbitQuestions,
  OrbitWorking,
  PcificPaths,
  SafeguardDone,
  SafeguardFailed,
  SafeguardWorking,
  ToolError,
} from "./generated-types.js";
import type { JsonObject } from "./json.js";

// --- Images ------------------------------------------------------------------

export type ImageUploadResponse = PcificPaths["/api/v1/images"]["post"]["response"];

export type ImageGetResponse = PcificPaths["/api/v1/images/{id}"]["get"]["response"];

// --- Orbit -------------------------------------------------------------------

export type OrbitCreateListingResponse = PcificPaths["/api/v1/listings"]["post"]["response"];

export type OrbitListingResponse = PcificPaths["/api/v1/listings/{id}"]["get"]["response"];

export type OrbitAnswerQuestionsResponse = PcificPaths["/api/v1/listings/{id}/answers"]["post"]["response"];

export type OrbitRetryResponse = PcificPaths["/api/v1/listings/{id}/retry"]["post"]["response"];

export type OrbitCancelResponse = PcificPaths["/api/v1/listings/{id}/cancel"]["post"]["response"];

export type OrbitPublishResponse = PcificPaths["/api/v1/listings/{id}/publish"]["post"]["response"];

export type OrbitCheckResponse = PcificPaths["/api/v1/listings/{id}/check"]["post"]["response"];

export type OrbitSubmitEditsResponse = PcificPaths["/api/v1/listings/{id}/edits"]["post"]["response"];

export type OrbitChatResponse = PcificPaths["/api/v1/listings/{id}/chat"]["post"]["response"];

export type OrbitOutcomeResponse = PcificPaths["/api/v1/listings/{id}/outcome"]["post"]["response"];

export type OrbitSettingsResponse = PcificPaths["/api/v1/orbit/settings"]["get"]["response"];

export type OrbitUpdateSettingsResponse = PcificPaths["/api/v1/orbit/settings"]["put"]["response"];

// --- Safeguard ---------------------------------------------------------------

export type SafeguardCreateReviewResponse = PcificPaths["/api/v1/safeguard/reviews"]["post"]["response"];

export type SafeguardReviewResponse = PcificPaths["/api/v1/safeguard/reviews/{id}"]["get"]["response"];

export type SafeguardAnswerQuestionsResponse = PcificPaths["/api/v1/safeguard/reviews/{id}/answers"]["post"]["response"];

export type SafeguardRetryResponse = PcificPaths["/api/v1/safeguard/reviews/{id}/retry"]["post"]["response"];

export type SafeguardSettingsResponse = PcificPaths["/api/v1/safeguard/settings"]["get"]["response"];

export type SafeguardUpdateSettingsResponse = PcificPaths["/api/v1/safeguard/settings"]["put"]["response"];

// --- Ask PCIFIC --------------------------------------------------------------

export type AskPcificResponse = PcificPaths["/api/v1/ask-pcific"]["post"]["response"];

export type AskPcificSettingsResponse = PcificPaths["/api/v1/ask-pcific/settings"]["get"]["response"];

export type AskPcificUpdateSettingsResponse = PcificPaths["/api/v1/ask-pcific/settings"]["put"]["response"];

// --- PixelTrace --------------------------------------------------------------

export type PixelTraceCreateCaptureResponse = PcificPaths["/api/v1/pixel-trace/captures"]["post"]["response"];

export type PixelTraceCaptureResponse = PcificPaths["/api/v1/pixel-trace/captures/{captureId}"]["get"]["response"];

export type PixelTraceCompleteCaptureResponse =
  PcificPaths["/api/v1/pixel-trace/captures/{captureId}/complete"]["post"]["response"];

export type PixelTraceRetractCaptureResponse =
  PcificPaths["/api/v1/pixel-trace/captures/{captureId}/retract"]["post"]["response"];

export type PixelTraceCheckPhotoResponse = PcificPaths["/api/v1/pixel-trace/check"]["post"]["response"];

export type PixelTraceCertificateResponse =
  PcificPaths["/api/v1/pixel-trace/certificates/{code}"]["get"]["response"];

export type PixelTraceUploadTestPhotoResponse =
  PcificPaths["/api/v1/pixel-trace/captures/{captureId}/test-photos"]["post"]["response"];

export type PixelTraceConfirmTestCaptureResponse =
  PcificPaths["/api/v1/pixel-trace/captures/{captureId}/test-confirm"]["post"]["response"];

// --- Message Check -----------------------------------------------------------

export type MessageCheckResponse = PcificPaths["/api/v1/message-check"]["post"]["response"];

export type MessageCheckPresentResponse = PcificPaths["/api/v1/message-check/present"]["post"]["response"];

export type MessageCheckVerifyOnlineResponse =
  PcificPaths["/api/v1/message-check/receipts/verify"]["post"]["response"];

export type MessageCheckPolicyResponse = PcificPaths["/api/v1/message-check/policy"]["get"]["response"];

export type MessageCheckUpdatePolicyResponse = PcificPaths["/api/v1/message-check/policy"]["put"]["response"];

export type MessageCheckFlagsResponse = PcificPaths["/api/v1/message-check/flags"]["get"]["response"];

export type MessageCheckReviewFlagResponse =
  PcificPaths["/api/v1/message-check/flags/{id}/review"]["put"]["response"];

// --- Dispute Pack ------------------------------------------------------------

export type DisputePackPushListingResponse = PcificPaths["/api/v1/dispute-pack/listings"]["post"]["response"];

export type DisputePackCaptureListingResponse =
  PcificPaths["/api/v1/dispute-pack/listings/capture"]["post"]["response"];

export type DisputePackRecordSaleResponse = PcificPaths["/api/v1/dispute-pack/sales"]["post"]["response"];

export type DisputePackRecordMessageResponse = PcificPaths["/api/v1/dispute-pack/messages"]["post"]["response"];

export type DisputePackRecordTrackingResponse = PcificPaths["/api/v1/dispute-pack/tracking"]["post"]["response"];

export type DisputePackCreateDisputeResponse = PcificPaths["/api/v1/dispute-pack/disputes"]["post"]["response"];

export type DisputePackDisputeResponse = PcificPaths["/api/v1/dispute-pack/disputes/{id}"]["get"]["response"];

export type DisputePackReleaseDisputeResponse =
  PcificPaths["/api/v1/dispute-pack/disputes/{id}/release"]["post"]["response"];

// --- Embed -------------------------------------------------------------------

export type EmbedSessionResponse = PcificPaths["/api/v1/embed-sessions"]["post"]["response"];

export type EmbedBrandingResponse = PcificPaths["/api/v1/embed/branding"]["get"]["response"];

export type EmbedUpdateBrandingResponse = PcificPaths["/api/v1/embed/branding"]["put"]["response"];

// --- Account -----------------------------------------------------------------

export type AccountKeyResponse = PcificPaths["/api/v1/key"]["get"]["response"];

export type AccountMeResponse = PcificPaths["/api/v1/me"]["get"]["response"];

export type AccountUsageResponse = PcificPaths["/api/v1/usage"]["get"]["response"];

export type AccountMarketplacesResponse = PcificPaths["/api/v1/marketplaces"]["get"]["response"];

export type AccountSettingsResponse = PcificPaths["/api/v1/marketplace/settings"]["get"]["response"];

export type AccountUpdateSettingsResponse = PcificPaths["/api/v1/marketplace/settings"]["put"]["response"];

// --- Webhooks ----------------------------------------------------------------

export type WebhookListResponse = PcificPaths["/api/v1/webhooks"]["get"]["response"];

export type WebhookCreateInput = PcificPaths["/api/v1/webhooks"]["post"]["body"];

export type WebhookCreateResponse = PcificPaths["/api/v1/webhooks"]["post"]["response"];

export type WebhookGetResponse = PcificPaths["/api/v1/webhooks/{id}"]["get"]["response"];

export type WebhookUpdateInput = PcificPaths["/api/v1/webhooks/{id}"]["put"]["body"];

export type WebhookUpdateResponse = PcificPaths["/api/v1/webhooks/{id}"]["put"]["response"];

// --- Catalogue & Schema Drafts -----------------------------------------------

export type CatalogueStatusResponse = PcificPaths["/api/v1/catalogue/status"]["get"]["response"];

export type CatalogueDraftResponse = PcificPaths["/api/v1/schema-draft"]["get"]["response"];

export type CataloguePutCategoryResponse =
  PcificPaths["/api/v1/schema-draft/categories/{category}"]["put"]["response"];

export type CataloguePublishInput = PcificPaths["/api/v1/schema-versions"]["post"]["body"];

export type CataloguePublishResponse = PcificPaths["/api/v1/schema-versions"]["post"]["response"];

// --- Discriminated Union Webhook Events --------------------------------------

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
  "webhook.test",
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export interface WebhookEventError {
  error: string;
  code: string;
  tryThis?: string;
}

export interface WebhookSuggestedEmail {
  to: string | null;
  subject: string;
  body: string;
  sellerLink: string | null;
  pdfUrl: string;
  pdfFileName: string;
  note: string;
}

interface WebhookEventEnvelope {
  id: string;
  createdAt: string;
  marketplaceId: string;
  test: boolean;
}

export interface OrbitDraftReadyWebhookEvent extends WebhookEventEnvelope {
  type: "orbit.draft_ready";
  data: {
    id: string;
    resource: "orbit";
    status: string;
  };
}

export interface OrbitPriceReadyWebhookEvent extends WebhookEventEnvelope {
  type: "orbit.price_ready";
  data: {
    id: string;
    resource: "orbit";
    status: string;
  };
}

export interface OrbitSafeguardReadyWebhookEvent extends WebhookEventEnvelope {
  type: "orbit.safeguard_ready";
  data: {
    id: string;
    resource: "orbit";
    status: string;
  };
}

export interface OrbitFinishedWebhookEvent extends WebhookEventEnvelope {
  type: "orbit.finished";
  data: {
    id: string;
    resource: "orbit";
    status: string;
  };
}

export interface OrbitFailedWebhookEvent extends WebhookEventEnvelope {
  type: "orbit.failed";
  data: {
    id: string;
    resource: "orbit";
    status: string;
    error?: WebhookEventError | null;
  };
}

export interface SafeguardReviewFinishedWebhookEvent extends WebhookEventEnvelope {
  type: "safeguard.review_finished";
  data: {
    id: string;
    resource: "safeguard";
    status: string;
    error?: WebhookEventError | null;
  };
}

export interface PixelTraceCaptureReadyWebhookEvent extends WebhookEventEnvelope {
  type: "pixeltrace.capture_ready";
  data: {
    id: string;
    resource: "pixeltrace";
    status: string;
  };
}

export interface PixelTraceCaptureCompletedWebhookEvent extends WebhookEventEnvelope {
  type: "pixeltrace.capture_completed";
  data: {
    id: string;
    resource: "pixeltrace";
    status: string;
  };
}

export interface AskDocumentChangedWebhookEvent extends WebhookEventEnvelope {
  type: "ask.document_changed";
  data: {
    id: string;
    resource: "document";
    status: string;
  };
}

export interface MessageCheckFlaggedWebhookEvent extends WebhookEventEnvelope {
  type: "message_check.flagged";
  data: {
    id: string;
    resource: "message_check_flag";
    status: string;
  };
}

export interface DisputePackReadyWebhookEvent extends WebhookEventEnvelope {
  type: "dispute_pack.ready";
  data: {
    id: string;
    resource: "dispute_pack";
    status: string;
    disputeId?: string;
    listingCode?: string;
    version?: number;
    reportUrl?: string;
    pdfUrl?: string;
    suggestedEmail?: WebhookSuggestedEmail | null;
    error?: WebhookEventError | null;
  };
}

export interface DisputePackReleasedWebhookEvent extends WebhookEventEnvelope {
  type: "dispute_pack.released";
  data: {
    id: string;
    resource: "dispute_pack";
    status: string;
    releaseId?: string;
    disputeId?: string;
    listingCode?: string;
    version?: number;
    sections?: string[];
    delivery?: string;
    link?: string | null;
    linkShown?: boolean;
    expiresAt?: string | null;
    pdfUrl?: string;
    releasedBy?: { type: string; name: string };
    revokedAt?: string | null;
    suggestedEmail?: WebhookSuggestedEmail | null;
  };
}

export interface DisputePackEmailProblemWebhookEvent extends WebhookEventEnvelope {
  type: "dispute_pack.email_problem";
  data: {
    id: string;
    resource: "dispute_pack";
    status: string;
    disputeId?: string;
    listingCode?: string;
    emailId?: string;
    email?: string;
    to?: string;
    problem?: string;
    message?: string;
  };
}

export interface WebhookTestEvent extends WebhookEventEnvelope {
  type: "webhook.test";
  data: {
    id: string;
    resource: "test";
    status: string;
  };
}

export type PcificWebhookEvent =
  | OrbitDraftReadyWebhookEvent
  | OrbitPriceReadyWebhookEvent
  | OrbitSafeguardReadyWebhookEvent
  | OrbitFinishedWebhookEvent
  | OrbitFailedWebhookEvent
  | SafeguardReviewFinishedWebhookEvent
  | PixelTraceCaptureReadyWebhookEvent
  | PixelTraceCaptureCompletedWebhookEvent
  | AskDocumentChangedWebhookEvent
  | MessageCheckFlaggedWebhookEvent
  | DisputePackReadyWebhookEvent
  | DisputePackReleasedWebhookEvent
  | DisputePackEmailProblemWebhookEvent
  | WebhookTestEvent;

export type WebhookEvent = PcificWebhookEvent;

export type AskPcificStreamChunk =
  | { type: "text"; text: string }
  | { type: "quote"; text: string; sourceNumber: number; documentId?: string; document?: string; section?: number; heading?: string }
  | { type: "page"; title: string; url: string; tag?: string; documentId?: string }
  | AskPcificResponse
  | JsonObject;

export type {
  OrbitCancelled,
  OrbitFailed,
  OrbitListing,
  OrbitQuestions,
  OrbitWorking,
  PcificErrorResponse,
  PcificPaths,
  SafeguardDone,
  SafeguardFailed,
  SafeguardWorking,
  ToolError,
};

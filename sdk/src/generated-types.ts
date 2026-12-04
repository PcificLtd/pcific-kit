/**
 * Auto-generated from PCIFIC's OpenAPI 3.1 specification by scripts/generate-sdk-types.ts.
 * Do not edit manually; run `npx tsx scripts/generate-sdk-types.ts` to regenerate.
 */

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export type WebhookEvent = {
  id: string;
  createdAt: string;
  marketplaceId: string;
  test: boolean;
  type: "orbit.draft_ready" | "orbit.price_ready" | "orbit.safeguard_ready" | "orbit.finished" | "orbit.failed" | "safeguard.review_finished" | "pixeltrace.capture_ready" | "pixeltrace.capture_completed" | "ask.document_changed" | "message_check.flagged" | "dispute_pack.ready" | "dispute_pack.released" | "dispute_pack.email_problem" | "webhook.test";
  data: {
    id: string;
    resource: "orbit" | "safeguard" | "pixeltrace" | "document" | "message-check" | "dispute_pack" | "test";
    status: string;
    error?: {
      error: string;
      code: string;
      tryThis: string;
    } | null;
    version?: number;
    reportUrl?: string;
    pdfUrl?: string;
  };
};

export type OrbitWorking = {
  id: string;
  status: "working";
  runId: string;
  processing: boolean;
  deadlineAt: string | null;
  parts: {
    listing: string;
    price: string;
    safeguard: string;
    faq: string;
  };
  publishReady: boolean;
  tryThis: string;
  expiresAt?: string;
  questions?: Array<{
    id: string;
    question: string;
    field?: string;
    options?: Array<string>;
  }>;
  warnings?: Array<string>;
  item?: JsonObject;
  pcific?: {
    release: string;
    category: string | null;
    schemaVersion: number;
    complete: boolean;
    unfilled: Array<{
      field?: string;
      reason?: string;
    }>;
    sources: Record<string, {
      from?: "seller" | "photo" | "web" | "ai";
      quote?: string;
      link?: string;
    }>;
    prices: Record<string, {
      amount?: number;
      currency?: string;
      display?: string;
    }>;
    price?: {
      status: "pending" | "priced" | "no_price" | "not_available";
      currency?: string;
      quickSale?: number;
      recommended?: number;
      patient?: number;
      sources?: Array<{
        link?: string;
        price?: number;
        brand?: string;
        model?: string;
        reference?: string;
        variant?: string;
      }>;
      reason?: string;
    };
    images: Array<{
      id?: string;
      width?: number;
      height?: number;
      preview?: string;
      expiresAt?: string;
      listing?: {
        url?: string;
        format?: "webp" | "avif" | "jpeg";
      };
    }>;
    warnings: Array<string>;
    safeguard?: {
      status: "pending";
    } | SafeguardWorking | SafeguardDone | SafeguardFailed | {
      status: "failed";
      error: ToolError;
    };
    modelTier?: {
      requested: string;
      handledBy: string;
      message: string | null;
    };
    testAiStub?: boolean;
  };
  error?: ToolError;
  retry?: string;
  listingRef?: string;
  version?: number;
  versions?: Array<{
    version: number;
    item: JsonObject;
    source: string;
    changed: Array<string>;
    review: string;
    reviewId?: string;
    notes?: JsonObject;
    publishOnPass: boolean;
    messages?: Array<{
      role: string;
      text: string;
      changes?: JsonObject;
    }>;
    savedAt?: string;
  }>;
  published?: boolean;
  liveVersion?: number | null;
  editChat?: boolean;
  proposal?: JsonObject;
  testAiStub?: boolean;
};

export type OrbitQuestions = {
  id: string;
  status: "questions";
  runId: string;
  processing: boolean;
  deadlineAt: string | null;
  parts: {
    listing: string;
    price: string;
    safeguard: string;
    faq: string;
  };
  publishReady: boolean;
  tryThis?: string;
  expiresAt: string;
  questions: Array<{
    id: string;
    question: string;
    field?: string;
    options?: Array<string>;
  }>;
  warnings?: Array<string>;
  item?: JsonObject;
  pcific?: {
    release: string;
    category: string | null;
    schemaVersion: number;
    complete: boolean;
    unfilled: Array<{
      field?: string;
      reason?: string;
    }>;
    sources: Record<string, {
      from?: "seller" | "photo" | "web" | "ai";
      quote?: string;
      link?: string;
    }>;
    prices: Record<string, {
      amount?: number;
      currency?: string;
      display?: string;
    }>;
    price?: {
      status: "pending" | "priced" | "no_price" | "not_available";
      currency?: string;
      quickSale?: number;
      recommended?: number;
      patient?: number;
      sources?: Array<{
        link?: string;
        price?: number;
        brand?: string;
        model?: string;
        reference?: string;
        variant?: string;
      }>;
      reason?: string;
    };
    images: Array<{
      id?: string;
      width?: number;
      height?: number;
      preview?: string;
      expiresAt?: string;
      listing?: {
        url?: string;
        format?: "webp" | "avif" | "jpeg";
      };
    }>;
    warnings: Array<string>;
    safeguard?: {
      status: "pending";
    } | SafeguardWorking | SafeguardDone | SafeguardFailed | {
      status: "failed";
      error: ToolError;
    };
    modelTier?: {
      requested: string;
      handledBy: string;
      message: string | null;
    };
    testAiStub?: boolean;
  };
  error?: ToolError;
  retry?: string;
  listingRef?: string;
  version?: number;
  versions?: Array<{
    version: number;
    item: JsonObject;
    source: string;
    changed: Array<string>;
    review: string;
    reviewId?: string;
    notes?: JsonObject;
    publishOnPass: boolean;
    messages?: Array<{
      role: string;
      text: string;
      changes?: JsonObject;
    }>;
    savedAt?: string;
  }>;
  published?: boolean;
  liveVersion?: number | null;
  editChat?: boolean;
  proposal?: JsonObject;
  testAiStub?: boolean;
};

export type OrbitListing = {
  id: string;
  status: "listing";
  runId: string;
  processing: boolean;
  deadlineAt: string | null;
  parts: {
    listing: string;
    price: string;
    safeguard: string;
    faq: string;
  };
  publishReady: boolean;
  tryThis?: string;
  expiresAt?: string;
  questions?: Array<{
    id: string;
    question: string;
    field?: string;
    options?: Array<string>;
  }>;
  warnings?: Array<string>;
  item: JsonObject;
  pcific: {
    release: string;
    category: string | null;
    schemaVersion: number;
    complete: boolean;
    unfilled: Array<{
      field?: string;
      reason?: string;
    }>;
    sources: Record<string, {
      from?: "seller" | "photo" | "web" | "ai";
      quote?: string;
      link?: string;
    }>;
    prices: Record<string, {
      amount?: number;
      currency?: string;
      display?: string;
    }>;
    price?: {
      status: "pending" | "priced" | "no_price" | "not_available";
      currency?: string;
      quickSale?: number;
      recommended?: number;
      patient?: number;
      sources?: Array<{
        link?: string;
        price?: number;
        brand?: string;
        model?: string;
        reference?: string;
        variant?: string;
      }>;
      reason?: string;
    };
    images: Array<{
      id?: string;
      width?: number;
      height?: number;
      preview?: string;
      expiresAt?: string;
      listing?: {
        url?: string;
        format?: "webp" | "avif" | "jpeg";
      };
    }>;
    warnings: Array<string>;
    safeguard?: {
      status: "pending";
    } | SafeguardWorking | SafeguardDone | SafeguardFailed | {
      status: "failed";
      error: ToolError;
    };
    modelTier?: {
      requested: string;
      handledBy: string;
      message: string | null;
    };
    testAiStub?: boolean;
  };
  error?: ToolError;
  retry?: string;
  listingRef?: string;
  version?: number;
  versions?: Array<{
    version: number;
    item: JsonObject;
    source: string;
    changed: Array<string>;
    review: string;
    reviewId?: string;
    notes?: JsonObject;
    publishOnPass: boolean;
    messages?: Array<{
      role: string;
      text: string;
      changes?: JsonObject;
    }>;
    savedAt?: string;
  }>;
  published?: boolean;
  liveVersion?: number | null;
  editChat?: boolean;
  proposal?: JsonObject;
  testAiStub?: boolean;
};

export type OrbitFailed = {
  id: string;
  status: "failed";
  runId: string;
  processing: boolean;
  deadlineAt: string | null;
  parts: {
    listing: string;
    price: string;
    safeguard: string;
    faq: string;
  };
  publishReady: boolean;
  tryThis?: string;
  expiresAt?: string;
  questions?: Array<{
    id: string;
    question: string;
    field?: string;
    options?: Array<string>;
  }>;
  warnings?: Array<string>;
  item?: JsonObject;
  pcific?: {
    release?: string;
    category?: string | null;
    schemaVersion?: number;
    complete?: boolean;
    unfilled?: Array<{
      field?: string;
      reason?: string;
    }>;
    sources?: Record<string, {
      from?: "seller" | "photo" | "web" | "ai";
      quote?: string;
      link?: string;
    }>;
    prices?: Record<string, {
      amount?: number;
      currency?: string;
      display?: string;
    }>;
    price?: {
      status: "pending" | "priced" | "no_price" | "not_available";
      currency?: string;
      quickSale?: number;
      recommended?: number;
      patient?: number;
      sources?: Array<{
        link?: string;
        price?: number;
        brand?: string;
        model?: string;
        reference?: string;
        variant?: string;
      }>;
      reason?: string;
    };
    images: Array<{
      id?: string;
      width?: number;
      height?: number;
      preview?: string;
      expiresAt?: string;
      listing?: {
        url?: string;
        format?: "webp" | "avif" | "jpeg";
      };
    }>;
    warnings?: Array<string>;
    safeguard?: {
      status: "pending";
    } | SafeguardWorking | SafeguardDone | SafeguardFailed | {
      status: "failed";
      error: ToolError;
    };
    modelTier?: {
      requested: string;
      handledBy: string;
      message: string | null;
    };
    testAiStub?: boolean;
  };
  error: ToolError;
  retry: string;
  listingRef?: string;
  version?: number;
  versions?: Array<{
    version: number;
    item: JsonObject;
    source: string;
    changed: Array<string>;
    review: string;
    reviewId?: string;
    notes?: JsonObject;
    publishOnPass: boolean;
    messages?: Array<{
      role: string;
      text: string;
      changes?: JsonObject;
    }>;
    savedAt?: string;
  }>;
  published?: boolean;
  liveVersion?: number | null;
  editChat?: boolean;
  proposal?: JsonObject;
  testAiStub?: boolean;
};

export type OrbitCancelled = {
  id: string;
  status: "cancelled";
  runId: string;
  processing: boolean;
  deadlineAt: string | null;
  parts: {
    listing: string;
    price: string;
    safeguard: string;
    faq: string;
  };
  publishReady: boolean;
  tryThis?: string;
  expiresAt?: string;
  questions?: Array<{
    id: string;
    question: string;
    field?: string;
    options?: Array<string>;
  }>;
  warnings?: Array<string>;
  item?: JsonObject;
  pcific?: {
    release: string;
    category: string | null;
    schemaVersion: number;
    complete: boolean;
    unfilled: Array<{
      field?: string;
      reason?: string;
    }>;
    sources: Record<string, {
      from?: "seller" | "photo" | "web" | "ai";
      quote?: string;
      link?: string;
    }>;
    prices: Record<string, {
      amount?: number;
      currency?: string;
      display?: string;
    }>;
    price?: {
      status: "pending" | "priced" | "no_price" | "not_available";
      currency?: string;
      quickSale?: number;
      recommended?: number;
      patient?: number;
      sources?: Array<{
        link?: string;
        price?: number;
        brand?: string;
        model?: string;
        reference?: string;
        variant?: string;
      }>;
      reason?: string;
    };
    images: Array<{
      id?: string;
      width?: number;
      height?: number;
      preview?: string;
      expiresAt?: string;
      listing?: {
        url?: string;
        format?: "webp" | "avif" | "jpeg";
      };
    }>;
    warnings: Array<string>;
    safeguard?: {
      status: "pending";
    } | SafeguardWorking | SafeguardDone | SafeguardFailed | {
      status: "failed";
      error: ToolError;
    };
    modelTier?: {
      requested: string;
      handledBy: string;
      message: string | null;
    };
    testAiStub?: boolean;
  };
  error?: ToolError;
  retry?: string;
  listingRef?: string;
  version?: number;
  versions?: Array<{
    version: number;
    item: JsonObject;
    source: string;
    changed: Array<string>;
    review: string;
    reviewId?: string;
    notes?: JsonObject;
    publishOnPass: boolean;
    messages?: Array<{
      role: string;
      text: string;
      changes?: JsonObject;
    }>;
    savedAt?: string;
  }>;
  published?: boolean;
  liveVersion?: number | null;
  editChat?: boolean;
  proposal?: JsonObject;
  testAiStub?: boolean;
};

export type SafeguardWorking = {
  id: string;
  status: "working";
  reviewId: string;
  modelTier?: {
    requested: string;
    handledBy: string;
    message: string | null;
  };
  score?: number;
  passed?: boolean;
  minimumScore?: number;
  verdict?: {
    name?: string;
    meaning?: string;
  };
  banned?: {
    isBanned?: boolean;
    kind?: string;
    reason?: string | null;
  };
  review?: {
    summary?: string;
    fixes?: Array<{
      field?: string;
      target?: "photos";
      importance?: "important" | "minor" | "warning";
      problem?: string;
      fix?: string;
    }>;
  };
  questions?: Array<string>;
  sellerQuestions?: Array<{
    id: string;
    question: string;
    field?: string;
    options?: Array<string>;
    target?: "photos";
  }>;
  sources?: Array<{
    url?: string;
    title?: string;
    finding?: string;
  }>;
  faq?: Array<{
    question?: string;
    answer?: string | null;
    needsSeller?: boolean;
  }>;
  rewrite?: Array<{
    field: string;
    before: JsonValue;
    after: JsonValue;
  }>;
  rewriteSkippedReason?: string;
  changes?: Array<{
    field: string;
    before: JsonValue;
    after: JsonValue;
    questionId: string;
    quote: string;
    supportingAnswers?: Array<{
      questionId: string;
      quote: string;
    }>;
  }>;
  listing?: JsonObject;
  pcific?: {
    release?: string;
    category?: string;
    schemaVersion?: number;
    model?: string;
    priceProblems?: Array<{
      path: string;
      problem: string;
      tryThis: string;
    }>;
    prices?: Record<string, {
      amount: number;
      currency: string;
      display: string;
    }>;
    warnings?: Array<string>;
    orbitRunId?: string;
  };
  expiresAt?: string;
  tryThis: string;
  error?: ToolError;
  retry?: string;
  release?: string;
  warnings?: Array<string>;
  testAiStub?: boolean;
};

export type SafeguardDone = {
  id: string;
  status: "done";
  reviewId: string;
  modelTier?: {
    requested: string;
    handledBy: string;
    message: string | null;
  };
  score?: number;
  passed?: boolean;
  minimumScore?: number;
  verdict?: {
    name?: string;
    meaning?: string;
  };
  banned?: {
    isBanned?: boolean;
    kind?: string;
    reason?: string | null;
  };
  review?: {
    summary?: string;
    fixes?: Array<{
      field?: string;
      target?: "photos";
      importance?: "important" | "minor" | "warning";
      problem?: string;
      fix?: string;
    }>;
  };
  questions?: Array<string>;
  sellerQuestions?: Array<{
    id: string;
    question: string;
    field?: string;
    options?: Array<string>;
    target?: "photos";
  }>;
  sources?: Array<{
    url?: string;
    title?: string;
    finding?: string;
  }>;
  faq?: Array<{
    question?: string;
    answer?: string | null;
    needsSeller?: boolean;
  }>;
  rewrite?: Array<{
    field: string;
    before: JsonValue;
    after: JsonValue;
  }>;
  rewriteSkippedReason?: string;
  changes?: Array<{
    field: string;
    before: JsonValue;
    after: JsonValue;
    questionId: string;
    quote: string;
    supportingAnswers?: Array<{
      questionId: string;
      quote: string;
    }>;
  }>;
  listing?: JsonObject;
  pcific?: {
    release?: string;
    category?: string;
    schemaVersion?: number;
    model?: string;
    priceProblems?: Array<{
      path: string;
      problem: string;
      tryThis: string;
    }>;
    prices?: Record<string, {
      amount: number;
      currency: string;
      display: string;
    }>;
    warnings?: Array<string>;
    orbitRunId?: string;
  };
  expiresAt?: string;
  tryThis?: string;
  error?: ToolError;
  retry?: string;
  release?: string;
  warnings?: Array<string>;
  testAiStub?: boolean;
};

export type SafeguardFailed = {
  id: string;
  status: "failed";
  reviewId: string;
  modelTier?: {
    requested: string;
    handledBy: string;
    message: string | null;
  };
  score?: number;
  passed?: boolean;
  minimumScore?: number;
  verdict?: {
    name?: string;
    meaning?: string;
  };
  banned?: {
    isBanned?: boolean;
    kind?: string;
    reason?: string | null;
  };
  review?: {
    summary?: string;
    fixes?: Array<{
      field?: string;
      target?: "photos";
      importance?: "important" | "minor" | "warning";
      problem?: string;
      fix?: string;
    }>;
  };
  questions?: Array<string>;
  sellerQuestions?: Array<{
    id: string;
    question: string;
    field?: string;
    options?: Array<string>;
    target?: "photos";
  }>;
  sources?: Array<{
    url?: string;
    title?: string;
    finding?: string;
  }>;
  faq?: Array<{
    question?: string;
    answer?: string | null;
    needsSeller?: boolean;
  }>;
  rewrite?: Array<{
    field: string;
    before: JsonValue;
    after: JsonValue;
  }>;
  rewriteSkippedReason?: string;
  changes?: Array<{
    field: string;
    before: JsonValue;
    after: JsonValue;
    questionId: string;
    quote: string;
    supportingAnswers?: Array<{
      questionId: string;
      quote: string;
    }>;
  }>;
  listing?: JsonObject;
  pcific?: {
    release?: string;
    category?: string;
    schemaVersion?: number;
    model?: string;
    priceProblems?: Array<{
      path: string;
      problem: string;
      tryThis: string;
    }>;
    prices?: Record<string, {
      amount: number;
      currency: string;
      display: string;
    }>;
    warnings?: Array<string>;
    orbitRunId?: string;
  };
  expiresAt?: string;
  tryThis?: string;
  error: ToolError;
  retry: string;
  release?: string;
  warnings?: Array<string>;
  testAiStub?: boolean;
};

export type ToolError = {
  error: string;
  code: "SAFEGUARD_TIMED_OUT" | "ORBIT_TIMED_OUT" | "ORBIT_STOPPED" | "ORBIT_UNFINISHED" | "ORBIT_NO_CATEGORY" | "ORBIT_PHOTOS_DONT_MATCH" | "ORBIT_MODEL_FAILED" | "AI_PROVIDERS_BLOCKED" | "CURRENCY_NOT_IN_SCHEMA" | "SAFEGUARD_BUSY" | "SAFEGUARD_UNFINISHED" | "SAFEGUARD_MODEL_FAILED" | "BYO_PROVIDER_ERROR" | "SAFEGUARD_STOPPED" | "SAFEGUARD_NOT_SAVED" | "DISPUTE_PACK_MODEL_FAILED" | "DISPUTE_PACK_PDF_TOO_LARGE" | "DISPUTE_PACK_PDF_TOO_LONG" | "TEST_AI_MODE_MISMATCH" | "INVALID_TEST_AI_MODE" | "MARKETPLACE_ID_REQUIRED" | "INVALID_ADDRESS" | "QUERY_PARAMETER_REPEATED" | "INVALID_JSON" | "INVALID_FIELD" | "INVALID_SETTING" | "INVALID_IDEMPOTENCY_KEY" | "MESSAGE_CHECK_FIELD_INVALID" | "INVALID_BODY" | "MESSAGE_CHECK_RECEIPT_INVALID" | "MESSAGE_CHECK_POLICY_INVALID" | "INVALID_TOOL" | "INVALID_PROFILE_LABEL" | "CANNOT_DELETE_DEFAULT_PROFILE" | "PROMPT_SLOT_EMPTY" | "PROMPT_SLOT_TOO_LONG" | "INVALID_EVENT_SOURCE" | "INVALID_DAYS" | "NO_TRAFFIC_YET" | "INVALID_DECISION_OPTION" | "INVALID_LISTING_REF" | "INVALID_OUTCOME" | "INVALID_OUTCOME_SOURCE" | "INVALID_PRICE_PENCE" | "ZDR_SIMULATION_UNAVAILABLE" | "EMPTY_QUESTION" | "INVALID_MONITORING_RANGE" | "SPEND_LIMITS_REJECTED" | "INVALID_FAILURES" | "INVALID_REQUEST_FILTERS" | "INVALID_REQUEST_ID" | "LOG_EXPORT_TOO_LARGE" | "ASK_QUESTION_MISSING" | "ASK_QUESTION_INVALID" | "ASK_QUESTION_TOO_LONG" | "ASK_ACCOUNT_ID_INVALID" | "ASK_PRICE_INVALID" | "ASK_QUOTES_INVALID" | "MODEL_TIER_INVALID" | "INVALID_ITEM" | "ASK_ITEM_ID_NOT_ALLOWED" | "ASK_CHATS_OFF" | "ASK_ITEM_LOOKUP_NOT_CONFIGURED" | "INVALID_ITEM_SOURCE" | "INVALID_LIMIT" | "INVALID_DOCUMENT_TAGS" | "DOCUMENT_TITLE_MISSING" | "DOCUMENT_CONTENT_MISSING" | "DOCUMENT_FILE_MISSING" | "INVALID_UPLOAD" | "DOCUMENT_TITLE_TOO_LONG" | "DOCUMENT_ADDRESS_NOT_ALLOWED" | "DOCUMENT_EMPTY" | "DOCUMENT_NOT_HTML" | "DECISION_MISSING" | "NOT_A_FORM" | "NO_PHOTOS" | "NOTHING_TO_LIST" | "NOTES_TOO_SHORT" | "NOTES_TOO_LONG" | "LISTING_REQUIRED" | "CATEGORY_REQUIRED" | "INVALID_LISTING" | "NOTHING_TO_DO" | "QUERY_PARAMETER_UNKNOWN" | "PIXEL_TRACE_LISTING_ID_INVALID" | "MODEL_TIER_NOT_SUPPORTED" | "PIXEL_TRACE_NO_PHOTO" | "PIXEL_TRACE_CONFIRM_INVALID" | "PIXEL_TRACE_LISTING_URL_INVALID" | "PIXEL_TRACE_DEVICE_KEY_INVALID" | "PIXEL_TRACE_SHOT_INVALID" | "PIXEL_TRACE_UPLOAD_CUT_SHORT" | "PIXEL_TRACE_UPLOAD_INCOMPLETE" | "PIXEL_TRACE_EVIDENCE_INVALID" | "MISSING_API_KEY" | "UNAUTHORIZED" | "KEY_REVOKED" | "KEY_EXPIRED" | "SIGNATURE_REQUIRED" | "SIGNATURE_INVALID" | "SIGNATURE_EXPIRED" | "OUT_OF_CREDITS" | "BUSINESS_SUSPENDED" | "LIVE_KEYS_OFF" | "KEY_NOT_ALLOWED" | "WEBHOOK_TEST_ONLY" | "WEBHOOK_STREAM_TEST_ONLY" | "EMBED_SESSION_ZDR_MESSAGE_CHECK_ONLY" | "ASK_TURNED_OFF" | "REVIEW_MODE_NEEDS_DASHBOARD" | "DOCUMENT_DECISION_NEEDS_DASHBOARD" | "ORBIT_TURNED_OFF" | "SAFEGUARD_TURNED_OFF" | "DISPUTE_PACK_OFF_DASHBOARD_ONLY" | "EMAIL_SETTINGS_DASHBOARD_ONLY" | "PIXEL_TRACE_TURNED_OFF" | "PIXEL_TRACE_TEST_KEY_ONLY" | "PIXEL_TRACE_PHONE_ONLY" | "PIXEL_TRACE_MOVE_CODE_WRONG" | "PIXEL_TRACE_MOVE_LOCKED" | "PIXEL_TRACE_SIGNATURE_INVALID" | "KEY_LINK_NOT_FOR_BROWSERS" | "MARKETPLACE_NOT_FOUND" | "WRONG_SHOP" | "NOT_FOUND" | "REQUEST_NOT_FOUND" | "ASK_CONVERSATION_NOT_FOUND" | "ASK_ITEM_NOT_FOUND" | "ORBIT_LISTING_NOT_FOUND" | "DISPUTE_PACK_NO_EVIDENCE" | "UNSUBSCRIBE_LINK_INVALID" | "TEAM_ADDRESS_LINK_INVALID" | "METHOD_NOT_ALLOWED" | "SIGNATURE_REPLAYED" | "WEBHOOK_LIMIT" | "IDEMPOTENCY_KEY_IN_USE" | "WEBHOOK_UPDATE_INVALID" | "PROFILE_EXISTS" | "PROMPT_SLOT_LOCKED" | "PROMPT_HARNESS_FROZEN" | "INTEGRATION_WATCHDOG_ACTIVE" | "SLOT_IN_COOLDOWN" | "REVISION_ALREADY_DECIDED" | "DISPUTE_EVIDENCE_HELD" | "LAST_MARKETPLACE" | "SETTINGS_CONFLICT" | "ASK_NO_DOCUMENTS" | "ASK_NO_ITEM_SOURCE" | "DOCUMENT_LIMIT_REACHED" | "DOCUMENT_NOT_A_WEB_PAGE" | "VERSION_NOT_WAITING" | "ORBIT_NO_SCHEMA" | "PRICING_OFF" | "SAFEGUARD_OFF" | "LISTING_NOT_READY" | "ORBIT_PROCESSING_EXPIRED" | "OUTCOME_ALREADY_REPORTED" | "MONITORING_OFF" | "REQUEST_REFUSED" | "NO_CHANGES" | "EDIT_CHAT_OFF" | "NO_PROPOSED_CHANGE" | "CHANGE_NOT_APPLIED" | "SAFEGUARD_NO_SCHEMA" | "ORBIT_LISTING_NOT_READY" | "REVIEW_NOT_READY" | "NO_OPEN_QUESTIONS" | "TOO_MANY_ANSWER_ROUNDS" | "DISPUTE_PACK_OFF" | "BATCH_ALREADY_STORING" | "ORDER_EXISTS" | "MESSAGE_EXISTS" | "ORDER_OTHER_LISTING" | "DISPUTE_EXISTS" | "EVIDENCE_CHANGED" | "REPORT_NOT_READY" | "DISPUTE_CLOSED" | "REPORT_ALREADY_WRITING" | "EMAIL_SENDING_OFF" | "PIXEL_TRACE_TEST_GROUPS_FULL" | "PIXEL_TRACE_GROUP_FULL" | "PIXEL_TRACE_TEST_PHOTOS_FULL" | "PIXEL_TRACE_PHOTOS_CHANGED" | "PIXEL_TRACE_TOO_FEW_PHOTOS" | "PIXEL_TRACE_NOT_CONFIRMED" | "PIXEL_TRACE_RETRACTED" | "PIXEL_TRACE_PREFIX_RESERVED" | "PIXEL_TRACE_PREFIX_TAKEN" | "PIXEL_TRACE_LINK_ALREADY_OPENED" | "PIXEL_TRACE_CAMERA_NOT_OPENED" | "PIXEL_TRACE_STILL_SENDING" | "PIXEL_TRACE_SHOT_USED" | "KEY_LINK_NOT_READY" | "KEY_LINK_ALREADY_CONNECTED" | "BODY_TOO_LARGE" | "LOGO_TOO_LARGE" | "CSS_TOO_LARGE" | "SCHEMA_TOO_LARGE" | "SCHEMA_EXPORT_TOO_LARGE" | "DOCUMENT_FILE_TOO_LARGE" | "DOCUMENT_TOO_LARGE" | "DOCUMENTS_FULL" | "PHOTOS_TOO_LARGE" | "PIXEL_TRACE_TOO_LARGE" | "RATE_LIMITED" | "TEST_DAILY_CAP_REACHED" | "SPEND_LIMIT_REACHED" | "WEBHOOK_STREAM_LIMIT" | "WEBHOOK_TEST_QUEUE_FULL" | "MONTHLY_EDIT_CAP_REACHED" | "ASK_CHAT_TOO_FAST" | "DOCUMENT_UPLOAD_LIMIT" | "DOCUMENT_REFRESH_TOO_SOON" | "PHOTO_UPLOAD_BUSINESS_BUSY" | "TOO_MANY_ATTEMPTS" | "PIXEL_TRACE_TOO_MANY_REQUESTS" | "INTERNAL" | "SCHEMA_INTEGRITY" | "ORBIT_LISTING_UNREADABLE" | "PIXEL_TRACE_PHOTO_FAILED" | "KEY_LINK_UNREADABLE_KEY" | "BACKEND_UNAVAILABLE" | "ASK_ITEM_LOOKUP_FAILED" | "ASK_MODEL_FAILED" | "ASK_EMPTY_ANSWER" | "DOCUMENT_FETCH_FAILED" | "PHOTO_STORAGE_FAILED" | "EDIT_CHAT_FAILED" | "PIXEL_TRACE_STORAGE_FAILED" | "KEY_CHECK_UNAVAILABLE" | "SPEND_LIMIT_CHECK_FAILED" | "CREDIT_CHECK_FAILED" | "WEBHOOK_LOOKUP_FAILED" | "REQUEST_CONTENTS_UNAVAILABLE" | "DOCUMENT_UPLOAD_BUSY" | "PHOTO_UPLOAD_BUSY" | "DISPUTE_PACK_STORAGE_FAILED" | "DISPUTE_PACK_IMPORT_BUSY" | "PIXEL_TRACE_SIGNING_KEY_UNAVAILABLE" | "ASK_TIMEOUT" | "WEBHOOK_URL_INVALID" | "WEBHOOK_EVENTS_INVALID" | "IDEMPOTENCY_KEY_REUSED" | "LOGO_NOT_PNG" | "LOGO_DAMAGED" | "LOGO_SIZE" | "LOGO_NOT_TRANSPARENT" | "SCAN_NOT_ALLOWED" | "SCAN_UNREACHABLE" | "SCAN_TIMED_OUT" | "SCAN_TOO_LARGE" | "SCHEMA_STORAGE_FULL" | "SCHEMA_INVALID" | "CATEGORY_INVALID" | "TOO_MANY_CATEGORIES" | "NOTHING_TO_PUBLISH" | "PUBLISH_INVALID" | "DOCUMENT_UNREADABLE" | "TOO_MANY_PHOTOS" | "PHOTOS_REFUSED" | "PHOTOS_NOT_FOUND" | "CATEGORY_NOT_FOUND" | "UNKNOWN_QUESTION" | "PHOTOS_REQUIRED" | "REWRITE_NO_FIELDS" | "UNKNOWN_FIELD" | "RULE_CANNOT_DELIVER" | "PHOTO_URL_REFUSED" | "CAPTURE_URL_NOT_ALLOWED" | "CAPTURE_NOT_A_LISTING" | "CAPTURE_FETCH_FAILED" | "DISPUTE_PACK_TOO_LARGE" | "PIXEL_TRACE_PHOTO_REFUSED" | "PIXEL_TRACE_NOT_JPEG" | "DOCUMENT_UPLOAD_TIMEOUT" | "PHOTO_UPLOAD_TIMEOUT" | "DOCUMENT_TYPE_NOT_SUPPORTED" | "PIXEL_TRACE_CONTENT_TYPE" | "RELEASE_REVOKED" | "RELEASE_EXPIRED" | "SELLER_LINK_EXPIRED" | "SELLER_LINK_REVOKED" | "PIXEL_TRACE_CAPTURE_CLOSED" | "PIXEL_TRACE_SHOT_EXPIRED";
  tryThis: string;
  where?: string;
  requestId?: string;
  retryable?: boolean;
  docs?: string;
};

export type Error = {
  error: string;
  code: "SAFEGUARD_TIMED_OUT" | "ORBIT_TIMED_OUT" | "ORBIT_STOPPED" | "ORBIT_UNFINISHED" | "ORBIT_NO_CATEGORY" | "ORBIT_PHOTOS_DONT_MATCH" | "ORBIT_MODEL_FAILED" | "AI_PROVIDERS_BLOCKED" | "CURRENCY_NOT_IN_SCHEMA" | "SAFEGUARD_BUSY" | "SAFEGUARD_UNFINISHED" | "SAFEGUARD_MODEL_FAILED" | "BYO_PROVIDER_ERROR" | "SAFEGUARD_STOPPED" | "SAFEGUARD_NOT_SAVED" | "DISPUTE_PACK_MODEL_FAILED" | "DISPUTE_PACK_PDF_TOO_LARGE" | "DISPUTE_PACK_PDF_TOO_LONG" | "TEST_AI_MODE_MISMATCH" | "INVALID_TEST_AI_MODE" | "MARKETPLACE_ID_REQUIRED" | "INVALID_ADDRESS" | "QUERY_PARAMETER_REPEATED" | "INVALID_JSON" | "INVALID_FIELD" | "INVALID_SETTING" | "INVALID_IDEMPOTENCY_KEY" | "MESSAGE_CHECK_FIELD_INVALID" | "INVALID_BODY" | "MESSAGE_CHECK_RECEIPT_INVALID" | "MESSAGE_CHECK_POLICY_INVALID" | "INVALID_TOOL" | "INVALID_PROFILE_LABEL" | "CANNOT_DELETE_DEFAULT_PROFILE" | "PROMPT_SLOT_EMPTY" | "PROMPT_SLOT_TOO_LONG" | "INVALID_EVENT_SOURCE" | "INVALID_DAYS" | "NO_TRAFFIC_YET" | "INVALID_DECISION_OPTION" | "INVALID_LISTING_REF" | "INVALID_OUTCOME" | "INVALID_OUTCOME_SOURCE" | "INVALID_PRICE_PENCE" | "ZDR_SIMULATION_UNAVAILABLE" | "EMPTY_QUESTION" | "INVALID_MONITORING_RANGE" | "SPEND_LIMITS_REJECTED" | "INVALID_FAILURES" | "INVALID_REQUEST_FILTERS" | "INVALID_REQUEST_ID" | "LOG_EXPORT_TOO_LARGE" | "ASK_QUESTION_MISSING" | "ASK_QUESTION_INVALID" | "ASK_QUESTION_TOO_LONG" | "ASK_ACCOUNT_ID_INVALID" | "ASK_PRICE_INVALID" | "ASK_QUOTES_INVALID" | "MODEL_TIER_INVALID" | "INVALID_ITEM" | "ASK_ITEM_ID_NOT_ALLOWED" | "ASK_CHATS_OFF" | "ASK_ITEM_LOOKUP_NOT_CONFIGURED" | "INVALID_ITEM_SOURCE" | "INVALID_LIMIT" | "INVALID_DOCUMENT_TAGS" | "DOCUMENT_TITLE_MISSING" | "DOCUMENT_CONTENT_MISSING" | "DOCUMENT_FILE_MISSING" | "INVALID_UPLOAD" | "DOCUMENT_TITLE_TOO_LONG" | "DOCUMENT_ADDRESS_NOT_ALLOWED" | "DOCUMENT_EMPTY" | "DOCUMENT_NOT_HTML" | "DECISION_MISSING" | "NOT_A_FORM" | "NO_PHOTOS" | "NOTHING_TO_LIST" | "NOTES_TOO_SHORT" | "NOTES_TOO_LONG" | "LISTING_REQUIRED" | "CATEGORY_REQUIRED" | "INVALID_LISTING" | "NOTHING_TO_DO" | "QUERY_PARAMETER_UNKNOWN" | "PIXEL_TRACE_LISTING_ID_INVALID" | "MODEL_TIER_NOT_SUPPORTED" | "PIXEL_TRACE_NO_PHOTO" | "PIXEL_TRACE_CONFIRM_INVALID" | "PIXEL_TRACE_LISTING_URL_INVALID" | "PIXEL_TRACE_DEVICE_KEY_INVALID" | "PIXEL_TRACE_SHOT_INVALID" | "PIXEL_TRACE_UPLOAD_CUT_SHORT" | "PIXEL_TRACE_UPLOAD_INCOMPLETE" | "PIXEL_TRACE_EVIDENCE_INVALID" | "MISSING_API_KEY" | "UNAUTHORIZED" | "KEY_REVOKED" | "KEY_EXPIRED" | "SIGNATURE_REQUIRED" | "SIGNATURE_INVALID" | "SIGNATURE_EXPIRED" | "OUT_OF_CREDITS" | "BUSINESS_SUSPENDED" | "LIVE_KEYS_OFF" | "KEY_NOT_ALLOWED" | "WEBHOOK_TEST_ONLY" | "WEBHOOK_STREAM_TEST_ONLY" | "EMBED_SESSION_ZDR_MESSAGE_CHECK_ONLY" | "ASK_TURNED_OFF" | "REVIEW_MODE_NEEDS_DASHBOARD" | "DOCUMENT_DECISION_NEEDS_DASHBOARD" | "ORBIT_TURNED_OFF" | "SAFEGUARD_TURNED_OFF" | "DISPUTE_PACK_OFF_DASHBOARD_ONLY" | "EMAIL_SETTINGS_DASHBOARD_ONLY" | "PIXEL_TRACE_TURNED_OFF" | "PIXEL_TRACE_TEST_KEY_ONLY" | "PIXEL_TRACE_PHONE_ONLY" | "PIXEL_TRACE_MOVE_CODE_WRONG" | "PIXEL_TRACE_MOVE_LOCKED" | "PIXEL_TRACE_SIGNATURE_INVALID" | "KEY_LINK_NOT_FOR_BROWSERS" | "MARKETPLACE_NOT_FOUND" | "WRONG_SHOP" | "NOT_FOUND" | "REQUEST_NOT_FOUND" | "ASK_CONVERSATION_NOT_FOUND" | "ASK_ITEM_NOT_FOUND" | "ORBIT_LISTING_NOT_FOUND" | "DISPUTE_PACK_NO_EVIDENCE" | "UNSUBSCRIBE_LINK_INVALID" | "TEAM_ADDRESS_LINK_INVALID" | "METHOD_NOT_ALLOWED" | "SIGNATURE_REPLAYED" | "WEBHOOK_LIMIT" | "IDEMPOTENCY_KEY_IN_USE" | "WEBHOOK_UPDATE_INVALID" | "PROFILE_EXISTS" | "PROMPT_SLOT_LOCKED" | "PROMPT_HARNESS_FROZEN" | "INTEGRATION_WATCHDOG_ACTIVE" | "SLOT_IN_COOLDOWN" | "REVISION_ALREADY_DECIDED" | "DISPUTE_EVIDENCE_HELD" | "LAST_MARKETPLACE" | "SETTINGS_CONFLICT" | "ASK_NO_DOCUMENTS" | "ASK_NO_ITEM_SOURCE" | "DOCUMENT_LIMIT_REACHED" | "DOCUMENT_NOT_A_WEB_PAGE" | "VERSION_NOT_WAITING" | "ORBIT_NO_SCHEMA" | "PRICING_OFF" | "SAFEGUARD_OFF" | "LISTING_NOT_READY" | "ORBIT_PROCESSING_EXPIRED" | "OUTCOME_ALREADY_REPORTED" | "MONITORING_OFF" | "REQUEST_REFUSED" | "NO_CHANGES" | "EDIT_CHAT_OFF" | "NO_PROPOSED_CHANGE" | "CHANGE_NOT_APPLIED" | "SAFEGUARD_NO_SCHEMA" | "ORBIT_LISTING_NOT_READY" | "REVIEW_NOT_READY" | "NO_OPEN_QUESTIONS" | "TOO_MANY_ANSWER_ROUNDS" | "DISPUTE_PACK_OFF" | "BATCH_ALREADY_STORING" | "ORDER_EXISTS" | "MESSAGE_EXISTS" | "ORDER_OTHER_LISTING" | "DISPUTE_EXISTS" | "EVIDENCE_CHANGED" | "REPORT_NOT_READY" | "DISPUTE_CLOSED" | "REPORT_ALREADY_WRITING" | "EMAIL_SENDING_OFF" | "PIXEL_TRACE_TEST_GROUPS_FULL" | "PIXEL_TRACE_GROUP_FULL" | "PIXEL_TRACE_TEST_PHOTOS_FULL" | "PIXEL_TRACE_PHOTOS_CHANGED" | "PIXEL_TRACE_TOO_FEW_PHOTOS" | "PIXEL_TRACE_NOT_CONFIRMED" | "PIXEL_TRACE_RETRACTED" | "PIXEL_TRACE_PREFIX_RESERVED" | "PIXEL_TRACE_PREFIX_TAKEN" | "PIXEL_TRACE_LINK_ALREADY_OPENED" | "PIXEL_TRACE_CAMERA_NOT_OPENED" | "PIXEL_TRACE_STILL_SENDING" | "PIXEL_TRACE_SHOT_USED" | "KEY_LINK_NOT_READY" | "KEY_LINK_ALREADY_CONNECTED" | "BODY_TOO_LARGE" | "LOGO_TOO_LARGE" | "CSS_TOO_LARGE" | "SCHEMA_TOO_LARGE" | "SCHEMA_EXPORT_TOO_LARGE" | "DOCUMENT_FILE_TOO_LARGE" | "DOCUMENT_TOO_LARGE" | "DOCUMENTS_FULL" | "PHOTOS_TOO_LARGE" | "PIXEL_TRACE_TOO_LARGE" | "RATE_LIMITED" | "TEST_DAILY_CAP_REACHED" | "SPEND_LIMIT_REACHED" | "WEBHOOK_STREAM_LIMIT" | "WEBHOOK_TEST_QUEUE_FULL" | "MONTHLY_EDIT_CAP_REACHED" | "ASK_CHAT_TOO_FAST" | "DOCUMENT_UPLOAD_LIMIT" | "DOCUMENT_REFRESH_TOO_SOON" | "PHOTO_UPLOAD_BUSINESS_BUSY" | "TOO_MANY_ATTEMPTS" | "PIXEL_TRACE_TOO_MANY_REQUESTS" | "INTERNAL" | "SCHEMA_INTEGRITY" | "ORBIT_LISTING_UNREADABLE" | "PIXEL_TRACE_PHOTO_FAILED" | "KEY_LINK_UNREADABLE_KEY" | "BACKEND_UNAVAILABLE" | "ASK_ITEM_LOOKUP_FAILED" | "ASK_MODEL_FAILED" | "ASK_EMPTY_ANSWER" | "DOCUMENT_FETCH_FAILED" | "PHOTO_STORAGE_FAILED" | "EDIT_CHAT_FAILED" | "PIXEL_TRACE_STORAGE_FAILED" | "KEY_CHECK_UNAVAILABLE" | "SPEND_LIMIT_CHECK_FAILED" | "CREDIT_CHECK_FAILED" | "WEBHOOK_LOOKUP_FAILED" | "REQUEST_CONTENTS_UNAVAILABLE" | "DOCUMENT_UPLOAD_BUSY" | "PHOTO_UPLOAD_BUSY" | "DISPUTE_PACK_STORAGE_FAILED" | "DISPUTE_PACK_IMPORT_BUSY" | "PIXEL_TRACE_SIGNING_KEY_UNAVAILABLE" | "ASK_TIMEOUT" | "WEBHOOK_URL_INVALID" | "WEBHOOK_EVENTS_INVALID" | "IDEMPOTENCY_KEY_REUSED" | "LOGO_NOT_PNG" | "LOGO_DAMAGED" | "LOGO_SIZE" | "LOGO_NOT_TRANSPARENT" | "SCAN_NOT_ALLOWED" | "SCAN_UNREACHABLE" | "SCAN_TIMED_OUT" | "SCAN_TOO_LARGE" | "SCHEMA_STORAGE_FULL" | "SCHEMA_INVALID" | "CATEGORY_INVALID" | "TOO_MANY_CATEGORIES" | "NOTHING_TO_PUBLISH" | "PUBLISH_INVALID" | "DOCUMENT_UNREADABLE" | "TOO_MANY_PHOTOS" | "PHOTOS_REFUSED" | "PHOTOS_NOT_FOUND" | "CATEGORY_NOT_FOUND" | "UNKNOWN_QUESTION" | "PHOTOS_REQUIRED" | "REWRITE_NO_FIELDS" | "UNKNOWN_FIELD" | "RULE_CANNOT_DELIVER" | "PHOTO_URL_REFUSED" | "CAPTURE_URL_NOT_ALLOWED" | "CAPTURE_NOT_A_LISTING" | "CAPTURE_FETCH_FAILED" | "DISPUTE_PACK_TOO_LARGE" | "PIXEL_TRACE_PHOTO_REFUSED" | "PIXEL_TRACE_NOT_JPEG" | "DOCUMENT_UPLOAD_TIMEOUT" | "PHOTO_UPLOAD_TIMEOUT" | "DOCUMENT_TYPE_NOT_SUPPORTED" | "PIXEL_TRACE_CONTENT_TYPE" | "RELEASE_REVOKED" | "RELEASE_EXPIRED" | "SELLER_LINK_EXPIRED" | "SELLER_LINK_REVOKED" | "PIXEL_TRACE_CAPTURE_CLOSED" | "PIXEL_TRACE_SHOT_EXPIRED";
  tryThis: string;
  where: string;
  requestId: string;
  why?: string;
  existingId?: string;
  retryable: boolean;
  docs?: string;
  problems?: Array<{
    path: string;
    problem: string;
    tryThis: string;
  }>;
};

export interface PcificPaths {
  "/api/v1/analytics": {
    get: {
      query?: {
        keyKind?: string;
        from?: string;
        to?: string;
        failures?: number;
        marketplaceId?: string;
      };
      response: {
        marketplaceId: string | null;
        marketplaces: Array<{
          marketplaceId: string | null;
          name: string | null;
          monthToDate: {
            mills: number;
            credits: number;
          };
          requests: number;
        }>;
        monthStart: string;
        millsPerCredit: number;
        warningShare: number;
        balance: {
          mills: number;
          credits: number;
          reservedCredits: number;
          monthlyAllowanceCredits: number;
          overdraftCredits: number;
          unlimited: boolean;
        };
        prices: Array<{
          tool: string;
          use: string;
          mills: number;
          credits: number;
          ultraFastCredits: number | null;
          pcificCredits?: number;
        }>;
        limits: Array<{
          window: string;
          limitCredits: number | null;
          limitMills: number | null;
          reservedCredits: number;
          reservedMills: number;
          usedCredits: number;
          usedMills: number;
          remainingCredits: number | null;
          share: number | null;
          exceeded: boolean;
          periodStart: string;
        }>;
        charts: {
          weekly: Array<{
            start: string;
            mills: number;
            credits: number;
          }>;
          monthly: Array<{
            start: string;
            mills: number;
            credits: number;
          }>;
        };
        monthToDate: {
          mills: number;
          credits: number;
          wouldCostCredits: number;
        };
        tools: Array<{
          tool: string;
          uses: number;
          requests: number;
          succeeded: number;
          failed: number;
          credits: number;
        }>;
        outcomes: {
          total: number;
          ok: number;
          failed: number;
          successRate: number | null;
        };
        failures: Array<{
          id: number;
          requestId: string;
          testAiStub: boolean;
          tool: string | null;
          keyKind: string;
          keyName: string | null;
          method: string;
          route: string;
          status: number;
          failed: boolean;
          errorCode: string | null;
          durationMs: number;
          replayed: boolean | null;
          createdAt: string;
          marketplaceId: string | null;
          marketplaceName: string | null;
        }>;
        ledger: Array<{
          id: number;
          kind: string;
          mills: number;
          credits: number;
          count: number;
          tool: string | null;
          note: string;
          createdAt: string;
          marketplaceId: string | null;
          marketplaceName: string | null;
        }>;
      };
    };
  };
  "/api/v1/ask-pcific": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        question: string;
        quotes?: boolean;
        modelTier?: string | null;
        conversationId?: string | null;
        listingRef?: string | null;
        buyer?: {
          accountId?: string | null;
        } | null;
        item?: {
          id?: string | number | null;
          type?: string | null;
          title?: string | null;
          url?: string | null;
          reservedForAccountId?: string | null;
          price?: {
            amount: number;
            currency: string;
          };
          details?: Record<string, string | number | boolean | null> | null;
        } | null;
      };
      response: {
        conversationId: string | null;
        status: "answered" | "not_covered";
        answer: string;
        blocks: Array<{
          type: "text";
          text: string;
          sources: Array<{
            number?: number;
            tag?: string;
            type?: "document" | "item" | "web";
            documentId?: string;
            document?: string;
            section?: number;
            heading?: string;
            itemId?: string;
            title?: string;
            url?: string;
          }>;
          testAiStub?: boolean;
        } | {
          type: "quote";
          text: string;
          sourceNumber: number;
          documentId?: string;
          document?: string;
          section?: number;
          heading?: string;
        } | {
          type: "page";
          tag?: string;
          documentId?: string;
          title: string;
          url: string;
        }>;
        sources: Array<{
          number?: number;
          tag?: string;
          type?: "document" | "item" | "web";
          documentId?: string;
          document?: string;
          section?: number;
          heading?: string;
          itemId?: string;
          title?: string;
          url?: string;
        }>;
        quoteAvailable: boolean;
        supportLink: string | null;
        aiNotice: string | null;
        modelTier: {
          requested: string;
          handledBy: string;
          message: string | null;
        };
        release: string;
        warnings: Array<string>;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/ask-pcific/item-source": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        url: string | null;
        headerName: string | null;
        testAiStub?: boolean;
      };
    };
    put: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        url: string;
        headerName?: string;
        headerValue?: string;
      };
      response: {
        url: string;
        headerName: string | null;
        testAiStub?: boolean;
      };
    };
    delete: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        url: string | null;
        headerName: string | null;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/ask-pcific/item-source/test": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        id: string | number;
        buyer?: {
          accountId?: string | null;
        } | null;
      };
      response: {
        id: string;
        item: {
          reservation: string;
          price?: string;
        } & JsonObject;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/ask-pcific/settings": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        enabled?: boolean;
        webSearch?: boolean;
        reviewMode?: string;
        fallbackMessage?: string | null;
        supportLink?: string | null;
        voice?: string | null;
        keepChats?: boolean;
        testAiStub?: boolean;
      };
    };
    put: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        enabled?: boolean;
        webSearch?: boolean;
        reviewMode?: string;
        fallbackMessage?: string | null;
        supportLink?: string | null;
        voice?: string | null;
        keepChats?: boolean;
      };
      response: {
        enabled?: boolean;
        webSearch?: boolean;
        reviewMode?: string;
        fallbackMessage?: string | null;
        supportLink?: string | null;
        voice?: string | null;
        keepChats?: boolean;
        warnings: Array<string>;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/ask-pcific/unanswered": {
    get: {
      query?: {
        limit?: number;
        marketplaceId?: string;
      };
      response: {
        questions: Array<{
          question: string;
          reason: string;
          askedAt: string;
        }>;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/catalogue/status": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        catalogue: {
          enabled: boolean;
          status: string;
          version: number | null;
          entryCount: number;
          lastUpdatedAt: string | null;
        };
        message: string;
      };
    };
  };
  "/api/v1/dispute-pack/disputes": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        listingRef: string;
        buyerId: string;
        orderId: string;
        disputeId: string;
        reason: string;
        note?: string;
        sellerEmail?: string;
      };
      response: {
        id: string;
        dispute: {
          id: string;
          marketplaceId: string;
          test: boolean;
          listingCode: string;
          listingRef: string;
          disputeId: string;
          orderId: string | null;
          buyerId: string;
          reason: string;
          note: string | null;
          status: string;
          outcome: string | null;
          createdAt: string;
          closedAt: string | null;
          startedBy: string;
          sellerEmail: string | null;
        };
        report: {
          version: number;
          status: "writing";
        };
        message?: string;
        warning: {
          error?: string;
          where?: string;
          tryThis?: string;
          soldOn?: string;
        } | null;
      };
    };
    get: {
      query?: {
        status?: string;
        limit?: number;
        cursor?: string;
        marketplaceId?: string;
      };
      response: {
        disputes: Array<{
          id: string;
          marketplaceId: string;
          test: boolean;
          listingCode: string;
          listingRef: string;
          disputeId: string;
          orderId: string | null;
          buyerId: string;
          reason: string;
          note: string | null;
          status: string;
          outcome: string | null;
          createdAt: string;
          closedAt: string | null;
          startedBy: string;
          sellerEmail: string | null;
          reportStatus: string;
          latestVersion: number;
        }>;
        nextCursor: string | null;
      };
    };
  };
  "/api/v1/dispute-pack/disputes/{id}": {
    get: {
      pathParams: {
        id: string;
      };
      query?: {
        version?: number;
        marketplaceId?: string;
      };
      response: {
        id: string;
        dispute: {
          id: string;
          marketplaceId: string;
          test: boolean;
          listingCode: string;
          listingRef: string;
          disputeId: string;
          orderId: string | null;
          buyerId: string;
          reason: string;
          note: string | null;
          status: string;
          outcome: string | null;
          createdAt: string;
          closedAt: string | null;
          startedBy: string;
          sellerEmail: string | null;
        };
        warning: {
          error?: string;
          where?: string;
          tryThis?: string;
          soldOn?: string;
        } | null;
        report: {
          version: number;
          status: "writing" | "ready" | "failed";
          createdAt: string;
          model: string | null;
          error: {
            error: string;
            code: string;
            where?: string;
            tryThis: string;
          } | null;
          caseFile?: {
            dispute: {
              claim: string;
              reason: string;
              orderId: string;
              amount: string | null;
              soldAt: string | null;
              openedAt: string;
              when: string;
            };
            items: Array<{
              ref: string;
              evidenceId: string;
              kind: string;
              section: string;
              title: string;
              when: string;
              timingNote?: string | null;
              changes?: Array<string>;
              onListingAtSale?: boolean;
              file?: string;
              attachments?: number;
              scans?: Array<string>;
              delivered?: string;
              content?: JsonValue;
            }>;
            numbering?: string;
            gaps: Array<string>;
          };
          sections: {
            summary: {
              openingReason?: string;
              text: string;
              evidence: Array<string>;
              refs?: Array<string>;
              whatYouNeedToKnow: Array<{
                text: string;
                evidence: Array<string>;
                refs?: Array<string>;
              }>;
            } | null;
            listing: {
              atSale: JsonObject | null;
              latest: JsonObject | null;
              changes: Array<{
                evidenceId: string;
                occurredAt: string;
                imported?: boolean;
                importedNote?: string | null;
                timingNote?: string | null;
                receivedAt?: string;
                receivedAfterDispute?: boolean;
                receivedAfterSale?: boolean;
                capturedFrom?: string | null;
                changes: Array<{
                  path: string;
                  before: JsonValue;
                  after: JsonValue;
                }>;
              }>;
            };
            photos: {
              photos: Array<{
                evidenceId: string;
                occurredAt: string;
                imported?: boolean;
                importedNote?: string | null;
                timingNote?: string | null;
                receivedAt?: string;
                receivedAfterDispute?: boolean;
                receivedAfterSale?: boolean;
                currentAtSale?: boolean;
                capturedFrom?: string | null;
                name: string;
                contentType: string;
                sha256: string;
                sameAs: string | null;
              }>;
            };
            chat: {
              conversationId: string | null;
              buyerId: string;
              messages: Array<{
                evidenceId: string;
                messageId: string;
                role: string;
                sentAt: string;
                imported?: boolean;
                importedNote?: string | null;
                timingNote?: string | null;
                receivedAt?: string;
                receivedAfterDispute?: boolean;
                text: string;
                attachments: JsonValue;
              }>;
            };
            delivery: {
              sale: {
                evidenceId: string;
                orderId: string;
                soldAt: string;
                amount: number;
                currency: string;
                imported?: boolean;
                importedNote?: string | null;
                timingNote?: string | null;
                receivedAt?: string;
                receivedAfterDispute?: boolean;
              } | null;
              saleNote?: string | null;
              tracking: Array<{
                evidenceId: string;
                receivedAt: string;
                timingNote?: string | null;
                receivedAfterDispute?: boolean;
                carrier: string;
                trackingNumber: string;
                events: JsonValue;
                deliveredAt: string | null;
                imported?: boolean;
                importedNote?: string | null;
              }>;
            };
            checks: {
              results: Array<{
                evidenceId: string;
                kind: string;
                occurredAt: string;
                imported?: boolean;
                importedNote?: string | null;
                timingNote?: string | null;
                receivedAt?: string;
                receivedAfterDispute?: boolean;
                result: JsonObject;
              }>;
            };
            timeline: {
              events: Array<{
                at: string;
                evidenceId: string;
                kind: string;
                label: string;
                imported?: boolean;
                importedNote?: string | null;
                timingNote?: string | null;
                receivedAt?: string;
                receivedAfterDispute?: boolean;
                receivedAfterSale?: boolean;
              }>;
            };
            sources: {
              records: Array<{
                evidenceId: string;
                kind: string;
                source: {
                  type: string;
                  name: string;
                  id: string;
                };
                occurredAt: string;
                receivedAt: string;
                receivedAfterDispute?: boolean;
                bodySha256: string;
                signature: string;
                imported?: boolean;
                importedNote?: string | null;
              }>;
            };
          };
          unverified: Array<{
            evidenceId: string;
            kind: string;
            reason: string;
          }>;
        };
        versions: Array<{
          version: number;
          status: string;
          createdAt: string;
          model: string | null;
          error: {
            error: string;
            code: string;
            tryThis: string;
          } | null;
        }>;
        releases: Array<{
          id: string;
          version: number;
          sections: Array<string>;
          delivery: string;
          link: string | null;
          linkShown?: boolean;
          expiresAt: string | null;
          pdfUrl: string | null;
          releasedBy: {
            type: string;
            name: string;
          };
          createdAt: string;
          revokedAt: string | null;
          suggestedEmail: {
            to: string | null;
            subject: string;
            body: string;
            sellerLink: string | null;
            pdfUrl: string;
            pdfFileName: string;
            note: string;
          } | null;
        }>;
        emails: Array<{
          id: string;
          email: string;
          to: string;
          status: string;
          problem: string | null;
          message: string;
          releaseId: string | null;
          version: number;
          charged: boolean;
          createdAt: string;
          updatedAt: string;
        }>;
      };
    };
  };
  "/api/v1/dispute-pack/disputes/{id}/close": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body: {
        outcome?: string;
      };
      response: {
        dispute: {
          id: string;
          marketplaceId: string;
          test: boolean;
          listingCode: string;
          listingRef: string;
          disputeId: string;
          orderId: string | null;
          buyerId: string;
          reason: string;
          note: string | null;
          status: string;
          outcome: string | null;
          createdAt: string;
          closedAt: string | null;
          startedBy: string;
          sellerEmail: string | null;
        };
      };
    };
  };
  "/api/v1/dispute-pack/disputes/{id}/pdf": {
    get: {
      pathParams: {
        id: string;
      };
      query?: {
        version?: number;
        marketplaceId?: string;
      };
      response: Uint8Array;
    };
  };
  "/api/v1/dispute-pack/disputes/{id}/regenerate": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        report: {
          version: number;
          status: "writing";
        };
      };
    };
  };
  "/api/v1/dispute-pack/disputes/{id}/release": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body: {
        sections: string | Array<string>;
        delivery: "link" | "pdf";
        version?: number;
        sellerEmail?: string;
        sendEmail?: boolean;
      };
      response: {
        release: {
          id: string;
          version: number;
          sections: Array<string>;
          delivery: string;
          link: string | null;
          linkShown?: boolean;
          expiresAt: string | null;
          pdfUrl: string | null;
          releasedBy: {
            type: string;
            name: string;
          };
          createdAt: string;
          revokedAt: string | null;
          suggestedEmail: {
            to: string | null;
            subject: string;
            body: string;
            sellerLink: string | null;
            pdfUrl: string;
            pdfFileName: string;
            note: string;
          } | null;
          tryThis?: string;
          email: {
            id: string;
            email: string;
            to: string;
            status: string;
            problem: string | null;
            message: string;
            releaseId: string | null;
            version: number;
            charged: boolean;
            createdAt: string;
            updatedAt: string;
          } | null;
        };
      };
    };
  };
  "/api/v1/dispute-pack/emails": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        pcificSends: boolean;
        teamReady: boolean;
        teamAddresses: Array<string>;
        sellerRelease: boolean;
        brand: {
          senderName: string;
          replyTo: string | null;
          logoUrl: string | null;
          colour: string;
          footer: string;
          poweredBy: boolean;
        };
        templates?: {
          teamReady?: {
            default: {
              subject: string;
              body: string;
            };
            byReason: JsonObject;
          };
          sellerRelease?: {
            default: {
              subject: string;
              body: string;
            };
            byReason: JsonObject;
          };
        };
        pendingTeamAddresses: Array<{
          address: string;
          emailedAt: string | null;
        }>;
        from: string;
        domain: {
          name: string;
          sender: string;
          status: string;
          records: Array<{
            type: string;
            name: string;
            value: string;
            priority: number | null;
            status: string;
          }>;
          checkedAt: string | null;
        } | null;
        placeholders: JsonObject;
        defaults: JsonObject;
        customised: {
          teamReady: boolean;
          sellerRelease: boolean;
        };
        warnings: Array<string>;
        price: {
          credits: number;
          final: boolean;
        };
      };
    };
    put: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        pcificSends: boolean;
        teamReady: boolean;
        teamAddresses: Array<string>;
        sellerRelease: boolean;
        brand: {
          senderName: string;
          replyTo: string | null;
          logoUrl: string | null;
          colour: string;
          footer: string;
          poweredBy: boolean;
        };
        templates?: {
          teamReady?: {
            default: {
              subject: string;
              body: string;
            };
            byReason: JsonObject;
          };
          sellerRelease?: {
            default: {
              subject: string;
              body: string;
            };
            byReason: JsonObject;
          };
        };
        pendingTeamAddresses?: JsonValue;
        customised?: JsonValue;
        warnings?: JsonValue;
        from?: JsonValue;
        domain?: JsonValue;
        placeholders?: JsonValue;
        defaults?: JsonValue;
        price?: JsonValue;
      };
      response: {
        pcificSends: boolean;
        teamReady: boolean;
        teamAddresses: Array<string>;
        sellerRelease: boolean;
        brand: {
          senderName: string;
          replyTo: string | null;
          logoUrl: string | null;
          colour: string;
          footer: string;
          poweredBy: boolean;
        };
        templates?: {
          teamReady?: {
            default: {
              subject: string;
              body: string;
            };
            byReason: JsonObject;
          };
          sellerRelease?: {
            default: {
              subject: string;
              body: string;
            };
            byReason: JsonObject;
          };
        };
        pendingTeamAddresses: Array<{
          address: string;
          emailedAt: string | null;
        }>;
        from: string;
        domain: {
          name: string;
          sender: string;
          status: string;
          records: Array<{
            type: string;
            name: string;
            value: string;
            priority: number | null;
            status: string;
          }>;
          checkedAt: string | null;
        } | null;
        placeholders: JsonObject;
        defaults: JsonObject;
        customised: {
          teamReady: boolean;
          sellerRelease: boolean;
        };
        warnings: Array<string>;
        price: {
          credits: number;
          final: boolean;
        };
      };
    };
  };
  "/api/v1/dispute-pack/emails/preview": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        email: string;
        reason?: string;
        delivery?: "link" | "pdf";
        settings?: {
          pcificSends: boolean;
          teamReady: boolean;
          teamAddresses: Array<string>;
          sellerRelease: boolean;
          brand: {
            senderName: string;
            replyTo: string | null;
            logoUrl: string | null;
            colour: string;
            footer: string;
            poweredBy: boolean;
          };
          templates?: {
            teamReady?: {
              default: {
                subject: string;
                body: string;
              };
              byReason: JsonObject;
            };
            sellerRelease?: {
              default: {
                subject: string;
                body: string;
              };
              byReason: JsonObject;
            };
          };
          pendingTeamAddresses?: JsonValue;
          customised?: JsonValue;
          warnings?: JsonValue;
          from?: JsonValue;
          domain?: JsonValue;
          placeholders?: JsonValue;
          defaults?: JsonValue;
          price?: JsonValue;
        };
      };
      response: {
        subject: string;
        html: string;
        text: string;
        from: string;
        replyTo: string | null;
        warnings: Array<string>;
      };
    };
  };
  "/api/v1/dispute-pack/import": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        lookbackMonths: 3 | 6 | 12 | 18;
        listings: Array<{
          listingRef: string;
          versions?: Array<{
            occurredAt: string;
            listing: JsonObject;
          }>;
          sales?: Array<{
            orderId: string;
            buyerId: string;
            soldAt: string;
            price?: {
              amount: number;
              currency: string;
            };
            amount?: number;
            currency?: string;
            listingRef?: string;
          }>;
          messages?: Array<{
            buyerId: string;
            role: string;
            messageId: string;
            sentAt: string;
            text?: string;
            message?: string;
            attachments?: Array<{
              name?: string;
              contentType?: string;
            }>;
            listingRef?: string;
          }>;
          tracking?: Array<{
            orderId: string;
            carrier: string;
            trackingNumber: string;
            events?: Array<{
              at?: string;
              status?: string;
              location?: string;
            }>;
            deliveredAt?: string;
            listingRef?: string;
          }>;
        }>;
      };
      response: {
        lookbackMonths: number;
        earliestAllowed: string;
        receivedAt: string;
        stored: number;
        unchanged: number;
        listings: Array<{
          listing: {
            code: string;
            listingRef: string;
            new: boolean;
          };
          versions: Array<{
            status: string;
            id: string;
            bodySha256?: string;
          }>;
          sales: Array<{
            status: string;
            id: string;
            bodySha256?: string;
            snapshot?: {
              id: string;
              bodySha256: string;
            } | null;
          }>;
          messages: Array<{
            status: string;
            id: string;
            bodySha256?: string;
            kept: boolean;
          }>;
          tracking: Array<{
            status: string;
            id: string;
            bodySha256?: string;
          }>;
        }>;
      };
    };
  };
  "/api/v1/dispute-pack/listings": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: FormData;
      response: {
        status: string;
        listing: {
          code: string;
          listingRef: string;
          new: boolean;
        };
        snapshot: {
          id: string;
          bodySha256: string;
          changes: Array<{
            path: string;
            before: JsonValue;
            after: JsonValue;
          }> | null;
        };
        photos: Array<{
          id: string;
          name: string;
          sha256: string;
          sameAs: string | null;
        }>;
      };
    };
    get: {
      query: {
        listingRef: string;
        marketplaceId?: string;
      };
      response: {
        listing: {
          code: string;
          listingRef: string;
          marketplaceId: string;
          test: boolean;
          createdAt: string;
          expiresAt: string | null;
          held: boolean;
        };
        evidence: Array<{
          id: string;
          ref?: string;
          kind: string;
          source: {
            type: string;
            name: string;
            id: string;
          };
          occurredAt: string;
          receivedAt: string;
          buyerId: string | null;
          conversationId: string | null;
          bodySha256: string;
          signature: string;
          sizeBytes: number;
          expiresAt: string | null;
          held: boolean;
          body: JsonValue;
          timingNote?: string | null;
          detail: JsonObject;
          imported?: boolean;
          importedNote?: string | null;
        }>;
        disputes: Array<{
          id: string;
          disputeId: string;
          status: string;
          createdAt: string;
        }>;
      };
    };
  };
  "/api/v1/dispute-pack/listings/batch": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        listings: Array<{
          listingRef: string;
          listing: JsonObject;
          occurredAt?: string;
        }>;
      };
      response: {
        stored: number;
        unchanged: number;
        listings: Array<{
          listing: {
            code: string;
            listingRef: string;
            new: boolean;
          };
          status: string;
          snapshot: {
            id: string;
            bodySha256?: string;
          };
        }>;
      };
    };
  };
  "/api/v1/dispute-pack/listings/capture": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        listingRef: string;
        url: string;
        occurredAt?: string;
      };
      response: {
        status: string;
        listing: {
          code: string;
          listingRef: string;
          new: boolean;
        };
        snapshot: {
          id: string;
          bodySha256: string;
          changes?: Array<{
            path: string;
            before: JsonValue;
            after: JsonValue;
          }> | null;
          capturedFrom: string;
        };
        photos: Array<{
          id: string;
          name: string;
          sha256: string;
          sameAs: string | null;
        }>;
        photosSkipped: Array<{
          url: string;
          reason: string;
        }>;
      };
    };
  };
  "/api/v1/dispute-pack/listings/{listingCode}": {
    get: {
      pathParams: {
        listingCode: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        listing: {
          code: string;
          listingRef: string;
          marketplaceId: string;
          test: boolean;
          createdAt: string;
          expiresAt: string | null;
          held: boolean;
        };
        evidence: Array<{
          id: string;
          ref?: string;
          kind: string;
          source: {
            type: string;
            name: string;
            id: string;
          };
          occurredAt: string;
          receivedAt: string;
          buyerId: string | null;
          conversationId: string | null;
          bodySha256: string;
          signature: string;
          sizeBytes: number;
          expiresAt: string | null;
          held: boolean;
          body: JsonValue;
          timingNote?: string | null;
          detail: JsonObject;
          imported?: boolean;
          importedNote?: string | null;
        }>;
        disputes: Array<{
          id: string;
          disputeId: string;
          status: string;
          createdAt: string;
        }>;
      };
    };
  };
  "/api/v1/dispute-pack/messages": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        listingRef: string;
        buyerId: string;
        role: "buyer" | "seller";
        messageId: string;
        sentAt: string;
        text?: string;
        message?: string;
        attachments?: Array<{
          name?: string;
          contentType?: string;
        }>;
      };
      response: {
        listing: {
          code: string;
          listingRef: string;
          new: boolean;
        };
        message: {
          id: string;
          conversationId: string;
          kept: boolean;
        };
      };
    };
  };
  "/api/v1/dispute-pack/releases/{releaseId}/pdf": {
    get: {
      pathParams: {
        releaseId: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: Uint8Array;
    };
  };
  "/api/v1/dispute-pack/releases/{releaseId}/revoke": {
    post: {
      pathParams: {
        releaseId: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        release: {
          id: string;
          version: number;
          sections: Array<string>;
          delivery: string;
          link: string | null;
          linkShown?: boolean;
          expiresAt: string | null;
          pdfUrl: string | null;
          releasedBy: {
            type: string;
            name: string;
          };
          createdAt: string;
          revokedAt: string | null;
          suggestedEmail: {
            to: string | null;
            subject: string;
            body: string;
            sellerLink: string | null;
            pdfUrl: string;
            pdfFileName: string;
            note: string;
          } | null;
        };
      };
    };
  };
  "/api/v1/dispute-pack/sales": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        listingRef: string;
        buyerId: string;
        orderId: string;
        soldAt: string;
        price?: {
          amount: number;
          currency: string;
        };
        amount?: number;
        currency?: string;
      };
      response: {
        listing: {
          code: string;
          listingRef: string;
          new: boolean;
        };
        sale: {
          id: string;
        };
        snapshot: {
          id: string;
          bodySha256: string;
        } | null;
        warning: {
          error: string;
          tryThis: string;
        } | null;
      };
    };
  };
  "/api/v1/dispute-pack/seller/{token}": {
    get: {
      pathParams: {
        token: string;
      };
      response: {
        businessName: string;
        dispute: {
          reason: string;
          orderId: string;
          createdAt: string;
        };
        release: {
          sections: Array<string>;
          createdAt: string;
          expiresAt: string;
        };
        sections: {
          summary?: {
            openingReason?: string;
            text: string;
            sources: Array<number>;
            citesGaps?: boolean;
            gaps?: Array<string>;
            whatYouNeedToKnow: Array<{
              text: string;
              sources: Array<number>;
              citesGaps?: boolean;
            }>;
          } | null;
          listing?: {
            atSale: JsonObject | null;
            latest: JsonObject | null;
            changes: Array<{
              source: number;
              occurredAt: string;
              imported?: boolean;
              importedNote?: string | null;
              timingNote?: string | null;
              receivedAt?: string;
              receivedAfterDispute?: boolean;
              receivedAfterSale?: boolean;
              capturedFrom?: string | null;
              changes: Array<{
                path: string;
                before: JsonValue;
                after: JsonValue;
              }>;
            }>;
            versions?: Array<{
              ref: string;
              source: number;
              title: string;
              when: string;
              changes?: Array<string>;
            }>;
            numbering?: string;
            sale?: {
              soldAt: string;
              orderId: string;
              amount: string | null;
            } | null;
          };
          photos?: {
            photos: Array<{
              source: number;
              occurredAt: string;
              imported?: boolean;
              importedNote?: string | null;
              timingNote?: string | null;
              receivedAt?: string;
              receivedAfterDispute?: boolean;
              receivedAfterSale?: boolean;
              currentAtSale?: boolean;
              capturedFrom?: string | null;
              name: string;
              contentType: string;
              sha256: string;
              sameAsSource: number | null;
              inPdf: boolean;
            }>;
          };
          chat?: {
            messages: Array<{
              source: number;
              role: string;
              sentAt: string;
              imported?: boolean;
              importedNote?: string | null;
              timingNote?: string | null;
              receivedAt?: string;
              receivedAfterDispute?: boolean;
              text: string;
              attachments: JsonValue;
            }>;
          };
          delivery?: {
            sale: {
              source: number;
              orderId: string;
              soldAt: string;
              amount: number;
              currency: string;
              imported?: boolean;
              importedNote?: string | null;
              timingNote?: string | null;
              receivedAt?: string;
              receivedAfterDispute?: boolean;
            } | null;
            saleNote?: string | null;
            tracking: Array<{
              source: number;
              receivedAt: string;
              timingNote?: string | null;
              receivedAfterDispute?: boolean;
              carrier: string;
              trackingNumber: string;
              events: JsonValue;
              deliveredAt: string | null;
              imported?: boolean;
              importedNote?: string | null;
            }>;
          };
          checks?: {
            results: Array<{
              source: number;
              kind: string;
              occurredAt: string;
              imported?: boolean;
              importedNote?: string | null;
              timingNote?: string | null;
              receivedAt?: string;
              receivedAfterDispute?: boolean;
            }>;
          };
          timeline?: {
            events: Array<{
              at: string;
              source: number;
              kind: string;
              label: string;
              imported?: boolean;
              importedNote?: string | null;
              timingNote?: string | null;
              receivedAt?: string;
              receivedAfterDispute?: boolean;
              receivedAfterSale?: boolean;
            }>;
          };
          sources?: {
            records: Array<{
              number: number;
              description: string;
              ref?: string;
              kind: string;
              source: {
                type: string;
                name: string;
              };
              occurredAt: string;
              receivedAt: string;
              receivedAfterDispute?: boolean;
              bodySha256: string;
              signature: string;
              imported?: boolean;
              importedNote?: string | null;
            }>;
          };
        };
      };
    };
  };
  "/api/v1/dispute-pack/seller/{token}/pdf": {
    get: {
      pathParams: {
        token: string;
      };
      response: Uint8Array;
    };
  };
  "/api/v1/dispute-pack/seller/{token}/photos/{number}": {
    get: {
      pathParams: {
        token: string;
        number: number;
      };
      response: JsonObject;
    };
  };
  "/api/v1/dispute-pack/seller/{token}/photos/{number}/original": {
    get: {
      pathParams: {
        token: string;
        number: number;
      };
      response: JsonObject;
    };
  };
  "/api/v1/dispute-pack/settings": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        on: boolean;
        messageMode: "all" | "snapshot_only";
        defaultSections: Array<"summary" | "listing" | "photos" | "chat" | "delivery" | "checks" | "timeline">;
        defaultDelivery: "link" | "pdf";
        rules: Array<{
          reasons: Array<string>;
          sections: string | Array<string>;
          delivery: "link" | "pdf";
        }>;
        retention: {
          days: number;
          longerDays: number;
          longer: boolean;
          grace: boolean;
          graceDays: number;
        };
        sections: Array<string>;
      };
    };
    put: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        on: boolean;
        messageMode: "all" | "snapshot_only";
        defaultSections: Array<"summary" | "listing" | "photos" | "chat" | "delivery" | "checks" | "timeline">;
        defaultDelivery: "link" | "pdf";
        rules: Array<{
          reasons: Array<string>;
          sections: string | Array<string>;
          delivery: "link" | "pdf";
        }>;
        retention?: JsonObject;
        sections?: Array<string>;
      };
      response: {
        on: boolean;
        messageMode: "all" | "snapshot_only";
        defaultSections: Array<"summary" | "listing" | "photos" | "chat" | "delivery" | "checks" | "timeline">;
        defaultDelivery: "link" | "pdf";
        rules: Array<{
          reasons: Array<string>;
          sections: string | Array<string>;
          delivery: "link" | "pdf";
        }>;
        retention: {
          days: number;
          longerDays: number;
          longer: boolean;
          grace: boolean;
          graceDays: number;
        };
        sections: Array<string>;
      };
    };
  };
  "/api/v1/dispute-pack/team-addresses/{token}": {
    get: {
      pathParams: {
        token: string;
      };
      response: {
        businessName: string;
        address: string;
        confirmed: boolean;
      };
    };
    post: {
      pathParams: {
        token: string;
      };
      response: {
        businessName: string;
        address: string;
        confirmed: boolean;
      };
    };
  };
  "/api/v1/dispute-pack/tracking": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        listingRef?: string;
        orderId: string;
        carrier: string;
        trackingNumber: string;
        events?: Array<{
          at?: string;
          status?: string;
          location?: string;
        }>;
        deliveredAt?: string | null;
      };
      response: {
        listing: {
          code: string;
          listingRef: string;
          new: boolean;
        };
        tracking: {
          id: string;
        };
      };
    };
  };
  "/api/v1/dispute-pack/unsubscribe/{token}": {
    get: {
      pathParams: {
        token: string;
      };
      response: {
        businessName: string;
        optedOut: boolean;
      };
    };
    post: {
      pathParams: {
        token: string;
      };
      response: {
        businessName: string;
        optedOut: boolean;
      };
    };
  };
  "/api/v1/documents": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        documents: Array<{
          id: string;
          title: string;
          tags: Array<string>;
          source: string;
          url: string | null;
          fileName: string | null;
          status: string;
          published: boolean;
          liveVersion: {
            id: string;
            createdAt: string;
            characters: number;
            approvedAt: string | null;
            approvedBy: {
              name: string;
              role: string | null;
            } | null;
          } | null;
          waitingVersion: {
            id: string;
            createdAt: string;
            characters: number;
            approvedAt: string | null;
            approvedBy: {
              name: string;
              role: string | null;
            } | null;
          } | null;
          lastCheck: {
            at: string | null;
            ok: boolean;
            error: string | null;
            tryThis: string | null;
          } | null;
          lastChangedAt: string | null;
          createdAt: string;
          updatedAt: string;
        }>;
        limits: {
          documents: {
            used: number;
            max: number;
          };
          characters: {
            used: number;
            max: number;
          };
        };
      };
    };
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        title?: string;
        text?: string;
        tags?: Array<string>;
        url?: string;
      };
      response: {
        id: string;
        title: string;
        tags: Array<string>;
        source: string;
        url: string | null;
        fileName: string | null;
        status: string;
        published: boolean;
        liveVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        waitingVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        lastCheck: {
          at: string | null;
          ok: boolean;
          error: string | null;
          tryThis: string | null;
        } | null;
        lastChangedAt: string | null;
        createdAt: string;
        updatedAt: string;
        warnings: Array<string>;
      };
    };
  };
  "/api/v1/documents/{id}": {
    get: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        title: string;
        tags: Array<string>;
        source: string;
        url: string | null;
        fileName: string | null;
        status: string;
        published: boolean;
        liveVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        waitingVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        lastCheck: {
          at: string | null;
          ok: boolean;
          error: string | null;
          tryThis: string | null;
        } | null;
        lastChangedAt: string | null;
        createdAt: string;
        updatedAt: string;
        sections: Array<{
          number: number;
          heading: string;
          level: number;
          part: number;
          text: string;
        }>;
        versions: Array<{
          id: string;
          status: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        }>;
      };
    };
    delete: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        deleted: boolean;
      };
    };
  };
  "/api/v1/documents/{id}/content": {
    put: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body: {
        title?: string;
        text?: string;
        tags?: Array<string>;
        url?: string;
      };
      response: {
        id: string;
        title: string;
        tags: Array<string>;
        source: string;
        url: string | null;
        fileName: string | null;
        status: string;
        published: boolean;
        liveVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        waitingVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        lastCheck: {
          at: string | null;
          ok: boolean;
          error: string | null;
          tryThis: string | null;
        } | null;
        lastChangedAt: string | null;
        createdAt: string;
        updatedAt: string;
        changed: boolean;
        warnings: Array<string>;
      };
    };
  };
  "/api/v1/documents/{id}/publish": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        title: string;
        tags: Array<string>;
        source: string;
        url: string | null;
        fileName: string | null;
        status: string;
        published: boolean;
        liveVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        waitingVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        lastCheck: {
          at: string | null;
          ok: boolean;
          error: string | null;
          tryThis: string | null;
        } | null;
        lastChangedAt: string | null;
        createdAt: string;
        updatedAt: string;
      };
    };
  };
  "/api/v1/documents/{id}/refresh": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        title: string;
        tags: Array<string>;
        source: string;
        url: string | null;
        fileName: string | null;
        status: string;
        published: boolean;
        liveVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        waitingVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        lastCheck: {
          at: string | null;
          ok: boolean;
          error: string | null;
          tryThis: string | null;
        } | null;
        lastChangedAt: string | null;
        createdAt: string;
        updatedAt: string;
        changed: boolean;
      };
    };
  };
  "/api/v1/documents/{id}/tags": {
    put: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body: {
        tags: Array<string>;
      };
      response: {
        id: string;
        title: string;
        tags: Array<string>;
        source: string;
        url: string | null;
        fileName: string | null;
        status: string;
        published: boolean;
        liveVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        waitingVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        lastCheck: {
          at: string | null;
          ok: boolean;
          error: string | null;
          tryThis: string | null;
        } | null;
        lastChangedAt: string | null;
        createdAt: string;
        updatedAt: string;
      };
    };
  };
  "/api/v1/documents/{id}/unpublish": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        title: string;
        tags: Array<string>;
        source: string;
        url: string | null;
        fileName: string | null;
        status: string;
        published: boolean;
        liveVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        waitingVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        lastCheck: {
          at: string | null;
          ok: boolean;
          error: string | null;
          tryThis: string | null;
        } | null;
        lastChangedAt: string | null;
        createdAt: string;
        updatedAt: string;
      };
    };
  };
  "/api/v1/documents/{id}/versions/{versionId}": {
    get: {
      pathParams: {
        id: string;
        versionId: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        status: string;
        createdAt: string;
        approvedAt: string | null;
        approvedBy: {
          name: string;
          role: string | null;
        } | null;
        markdown: string;
        sections: Array<{
          number: number;
          heading: string;
          level: number;
          part: number;
          text: string;
        }>;
      };
    };
    post: {
      pathParams: {
        id: string;
        versionId: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body: {
        decision: string;
      };
      response: {
        id: string;
        title: string;
        tags: Array<string>;
        source: string;
        url: string | null;
        fileName: string | null;
        status: string;
        published: boolean;
        liveVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        waitingVersion: {
          id: string;
          createdAt: string;
          characters: number;
          approvedAt: string | null;
          approvedBy: {
            name: string;
            role: string | null;
          } | null;
        } | null;
        lastCheck: {
          at: string | null;
          ok: boolean;
          error: string | null;
          tryThis: string | null;
        } | null;
        lastChangedAt: string | null;
        createdAt: string;
        updatedAt: string;
      };
    };
  };
  "/api/v1/embed-sessions": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        origin: string;
        tools: Array<string>;
        minutes?: number;
        chat?: {
          conversationId?: string;
          sender?: {
            id?: string;
            accountCreatedAt?: string;
            accountAgeDays?: number;
            completedOrders?: number;
          };
          orderPlaced?: boolean;
        };
      };
      response: {
        session: string;
        origin: string;
        tools: Array<string>;
        test: boolean;
        marketplaceId: string;
        expiresAt: string;
        chat?: {
          conversationId?: string | null;
          senderId?: string;
          orderPlaced?: boolean;
        };
        warnings: Array<string>;
      };
    };
  };
  "/api/v1/embed/branding": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        theme: {
          mode?: string;
          accent?: string;
          background?: string;
          surface?: string;
          text?: string;
          mutedText?: string;
          border?: string;
          radius?: number;
          font?: string;
          density?: string;
          launcher?: {
            corner?: string;
            offset?: number;
            label?: string;
          };
        };
        logo: string | null;
        logoTransparencyConfirmed: boolean;
        updatedAt: string | null;
      };
    };
    put: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        theme?: {
          mode?: string;
          accent?: string;
          background?: string;
          surface?: string;
          text?: string;
          mutedText?: string;
          border?: string;
          radius?: number;
          font?: string;
          density?: string;
          launcher?: {
            corner?: string;
            offset?: number;
            label?: string;
          };
        };
        logo?: string | null;
        logoTransparencyConfirmed?: boolean;
      };
      response: {
        theme: {
          mode?: string;
          accent?: string;
          background?: string;
          surface?: string;
          text?: string;
          mutedText?: string;
          border?: string;
          radius?: number;
          font?: string;
          density?: string;
          launcher?: {
            corner?: string;
            offset?: number;
            label?: string;
          };
        };
        logo: string | null;
        logoTransparencyConfirmed: boolean;
        updatedAt: string | null;
        warnings: Array<string>;
      };
    };
  };
  "/api/v1/embed/branding/scan": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        url?: string;
        css?: string;
      };
      response: {
        found: {
          accent?: {
            value: string;
            from: string;
          };
          background?: {
            value: string;
            from: string;
          };
          text?: {
            value: string;
            from: string;
          };
          font?: {
            value: string;
            from: string;
          };
          radius?: {
            value: number;
            from: string;
          };
        };
        message: string;
        tryThis: string;
      };
    };
  };
  "/api/v1/images": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: FormData;
      response: {
        images: Array<{
          id: string;
          width: number;
          height: number;
          preview: string;
          listing: {
            url: string;
            format: string;
          };
          expiresAt: string;
          fileName: string;
        }>;
        problems?: Array<{
          path: string;
          problem: string;
          tryThis: string;
        }>;
      };
    };
  };
  "/api/v1/images/{id}": {
    get: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        width: number;
        height: number;
        preview: string;
        listing: {
          url: string;
          format: string;
        };
        expiresAt: string;
      };
    };
    delete: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: void;
    };
  };
  "/api/v1/key": {
    get: {
      response: {
        id: string;
        name: string;
        kind: string;
        prefix: string;
        can: Array<string>;
        marketplace: {
          id: string;
          name: string;
        } | null;
        expiresAt: string | null;
        dailyCap: {
          limit: number;
          usedToday: number;
        } | null;
      };
    };
  };
  "/api/v1/listings": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        notes?: string | null;
        details?: JsonObject | null;
        images?: Array<string> | null;
        category?: string | null;
        price?: boolean | null;
        safeguard?: boolean | null;
        faq?: boolean | null;
        modelTier?: string | null;
        listingRef?: string | null;
        editChat?: boolean | null;
      };
      response: {
        id: string;
        status: string;
        runId: string;
        processing: boolean;
        deadlineAt: string | null;
        parts: {
          listing: string;
          price: string;
          safeguard: string;
          faq: string;
        };
        publishReady: boolean;
        item?: JsonObject;
        pcific?: {
          release: string;
          category: string | null;
          schemaVersion: number;
          complete: boolean;
          unfilled: Array<{
            field?: string;
            reason?: string;
          }>;
          sources: Record<string, {
            from?: "seller" | "photo" | "web" | "ai";
            quote?: string;
            link?: string;
          }>;
          prices: Record<string, {
            amount?: number;
            currency?: string;
            display?: string;
          }>;
          price?: {
            status: "pending" | "priced" | "no_price" | "not_available";
            currency?: string;
            quickSale?: number;
            recommended?: number;
            patient?: number;
            sources?: Array<{
              link?: string;
              price?: number;
              brand?: string;
              model?: string;
              reference?: string;
              variant?: string;
            }>;
            reason?: string;
          };
          images: Array<{
            id?: string;
            width?: number;
            height?: number;
            preview?: string;
            expiresAt?: string;
            listing?: {
              url?: string;
              format?: "webp" | "avif" | "jpeg";
            };
          }>;
          warnings: Array<string>;
          safeguard?: {
            status: "pending";
          } | SafeguardWorking | SafeguardDone | SafeguardFailed | {
            status: "failed";
            error: ToolError;
          };
          modelTier?: {
            requested: string;
            handledBy: string;
            message: string | null;
          };
          testAiStub?: boolean;
        };
        tryThis: string;
        warnings: Array<string>;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/listings/{id}": {
    get: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: OrbitWorking | OrbitQuestions | OrbitListing | OrbitFailed | OrbitCancelled;
    };
  };
  "/api/v1/listings/{id}/answers": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body: {
        answers: Array<{
          id: string;
          answer: string;
        }>;
      };
      response: {
        id: string;
        status: string;
        runId: string;
        processing: boolean;
        deadlineAt: string | null;
        parts: {
          listing: string;
          price: string;
          safeguard: string;
          faq: string;
        };
        publishReady: boolean;
        item?: JsonObject;
        pcific?: {
          release: string;
          category: string | null;
          schemaVersion: number;
          complete: boolean;
          unfilled: Array<{
            field?: string;
            reason?: string;
          }>;
          sources: Record<string, {
            from?: "seller" | "photo" | "web" | "ai";
            quote?: string;
            link?: string;
          }>;
          prices: Record<string, {
            amount?: number;
            currency?: string;
            display?: string;
          }>;
          price?: {
            status: "pending" | "priced" | "no_price" | "not_available";
            currency?: string;
            quickSale?: number;
            recommended?: number;
            patient?: number;
            sources?: Array<{
              link?: string;
              price?: number;
              brand?: string;
              model?: string;
              reference?: string;
              variant?: string;
            }>;
            reason?: string;
          };
          images: Array<{
            id?: string;
            width?: number;
            height?: number;
            preview?: string;
            expiresAt?: string;
            listing?: {
              url?: string;
              format?: "webp" | "avif" | "jpeg";
            };
          }>;
          warnings: Array<string>;
          safeguard?: {
            status: "pending";
          } | SafeguardWorking | SafeguardDone | SafeguardFailed | {
            status: "failed";
            error: ToolError;
          };
          modelTier?: {
            requested: string;
            handledBy: string;
            message: string | null;
          };
          testAiStub?: boolean;
        };
        tryThis: string;
        warnings: Array<string>;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/listings/{id}/cancel": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        status: string;
        runId: string;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/listings/{id}/chat": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body: {
        message?: string;
        accept?: boolean;
      };
      response: {
        id: string;
        runId: string;
        reply?: string;
        changes?: JsonObject;
        version?: JsonObject;
        tryThis: string;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/listings/{id}/check": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        runId: string;
        published: boolean;
        liveVersion: number | null;
        version: JsonObject;
        tryThis: string;
        rechecks: {
          included: number;
          used: number;
          left: number;
          charged: boolean;
        };
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/listings/{id}/edits": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body: {
        item: JsonObject;
      };
      response: {
        id: string;
        runId: string;
        published: boolean;
        liveVersion: number | null;
        version: JsonObject;
        tryThis: string;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/listings/{id}/outcome": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body: {
        event: string;
        changes?: Array<{
          field: string;
          percentChanged: number;
        }>;
        finalListing?: JsonObject | null;
      };
      response: {
        recorded: boolean;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/listings/{id}/publish": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        runId: string;
        published: boolean;
        liveVersion: number | null;
        version: JsonObject;
        tryThis: string;
        rechecks: {
          included: number;
          used: number;
          left: number;
          charged: boolean;
        };
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/listings/{id}/retry": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        status: string;
        runId: string;
        processing: boolean;
        deadlineAt: string | null;
        parts: {
          listing: string;
          price: string;
          safeguard: string;
          faq: string;
        };
        publishReady: boolean;
        item?: JsonObject;
        pcific?: {
          release: string;
          category: string | null;
          schemaVersion: number;
          complete: boolean;
          unfilled: Array<{
            field?: string;
            reason?: string;
          }>;
          sources: Record<string, {
            from?: "seller" | "photo" | "web" | "ai";
            quote?: string;
            link?: string;
          }>;
          prices: Record<string, {
            amount?: number;
            currency?: string;
            display?: string;
          }>;
          price?: {
            status: "pending" | "priced" | "no_price" | "not_available";
            currency?: string;
            quickSale?: number;
            recommended?: number;
            patient?: number;
            sources?: Array<{
              link?: string;
              price?: number;
              brand?: string;
              model?: string;
              reference?: string;
              variant?: string;
            }>;
            reason?: string;
          };
          images: Array<{
            id?: string;
            width?: number;
            height?: number;
            preview?: string;
            expiresAt?: string;
            listing?: {
              url?: string;
              format?: "webp" | "avif" | "jpeg";
            };
          }>;
          warnings: Array<string>;
          safeguard?: {
            status: "pending";
          } | SafeguardWorking | SafeguardDone | SafeguardFailed | {
            status: "failed";
            error: ToolError;
          };
          modelTier?: {
            requested: string;
            handledBy: string;
            message: string | null;
          };
          testAiStub?: boolean;
        };
        tryThis: string;
        warnings: Array<string>;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/logs": {
    get: {
      query?: {
        keyKind?: string;
        status?: string;
        tool?: string;
        requestId?: string;
        from?: string;
        to?: string;
        limit?: number;
        offset?: number;
        marketplaceId?: string;
      };
      response: {
        requests: Array<{
          id: number;
          requestId: string;
          createdAt: string;
          marketplaceId: string | null;
          marketplaceName: string | null;
          tool: string | null;
          keyKind: string;
          keyName: string | null;
          method: string;
          route: string;
          status: number;
          errorCode: string | null;
          durationMs: number;
          replayed: boolean | null;
          testAiStub: boolean;
          failed: boolean;
        }>;
        outcomes: {
          total: number;
          ok: number;
          failed: number;
        };
        total: number;
        hasRequests: boolean;
      };
    };
  };
  "/api/v1/logs/export": {
    get: {
      query?: {
        keyKind?: string;
        status?: string;
        tool?: string;
        requestId?: string;
        from?: string;
        to?: string;
        marketplaceId?: string;
      };
      response: string;
    };
  };
  "/api/v1/logs/{requestId}": {
    get: {
      pathParams: {
        requestId: string;
      };
      response: {
        state: string;
        contents: {
          sent: {
            body: JsonValue;
            bytes: number;
            cut: boolean;
            note?: string;
          };
          returned: {
            body: JsonValue;
            bytes: number;
            cut: boolean;
            note?: string;
          };
        } | null;
        formatted?: {
          sent: string;
          returned: string;
        };
        expiresAt?: string;
      };
    };
  };
  "/api/v1/marketplace/settings": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        name: string;
        language: string | null;
        voice: string;
        aiNotice: string | null;
        aiNoticeIsStandard: boolean;
      };
    };
    put: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        expected?: {
          name?: string;
          language?: string | null;
          voice?: string;
          aiNotice?: string | null;
          aiNoticeIsStandard?: boolean;
        };
        name?: string | null;
        language?: string | null;
        voice?: string | null;
        aiNotice?: string | null;
      };
      response: {
        name: string;
        language: string | null;
        voice: string;
        aiNotice: string | null;
        aiNoticeIsStandard: boolean;
        warnings: Array<string>;
      };
    };
  };
  "/api/v1/marketplaces": {
    get: {
      response: {
        marketplaces: Array<{
          id: string;
          name: string;
          createdAt: string;
        }>;
        shopLimit: number;
      };
    };
    post: {
      body: {
        name: string;
        copyFrom?: string;
        copy?: Array<string>;
      };
      response: {
        id: string;
        name: string;
        createdAt: string;
        copiedFrom: string | null;
        copied: Array<string>;
        warnings: Array<string>;
      };
    };
  };
  "/api/v1/marketplaces/{id}": {
    get: {
      pathParams: {
        id: string;
      };
      response: {
        id: string;
        name: string;
        createdAt: string;
      };
    };
    put: {
      pathParams: {
        id: string;
      };
      body: {
        name: string;
      };
      response: {
        id: string;
        name: string;
        createdAt: string;
      };
    };
    delete: {
      pathParams: {
        id: string;
      };
      response: {
        deleted: boolean;
        id: string;
        name: string;
        cancelledKeys: number;
      };
    };
  };
  "/api/v1/me": {
    get: {
      response: {
        id: string;
        name: string;
        kind: string;
        prefix: string;
        marketplace: {
          id: string;
          name: string;
        } | null;
        expiresAt: string | null;
        dailyCap: {
          limit: number;
          usedToday: number;
        } | null;
        business: {
          id: string;
          name: string;
        };
        scopes: Array<string>;
      };
    };
  };
  "/api/v1/message-check": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        text?: string;
        message?: string;
        conversationId?: string;
        sender?: {
          id?: string;
          accountCreatedAt?: string;
          accountAgeDays?: number;
          completedOrders?: number;
        };
        context?: {
          orderPlaced?: boolean;
          recentMessages?: Array<{
            text: string;
            fromSender: boolean;
          }>;
        };
        confirmToken?: string;
        metadata?: JsonObject;
      };
      response: {
        id: string | null;
        checkId: string;
        verdict: string;
        shadow: boolean;
        enforce: boolean;
        categories: Array<{
          category: string;
          label: string;
          probability: number;
          source: string;
          action: string;
        }>;
        maskSpans: Array<{
          start: number;
          end: number;
          type: string;
        }>;
        maskedText: string;
        readerWarning: {
          title: string;
          body: string;
          label: string;
        } | null;
        senderWarning: {
          title: string;
          body: string;
        } | null;
        reason: string;
        decidedBy: string;
        sentAnyway: boolean;
        newAccount: boolean | null;
        model: JsonObject | null;
        confirmToken?: string;
        confirmExpiresAt?: string;
        receipt?: string;
        receiptExpiresAt?: string;
        metadata?: JsonObject;
        warnings: Array<string>;
      };
    };
  };
  "/api/v1/message-check/flags": {
    get: {
      query?: {
        verdict?: string;
        review?: string;
        limit?: number;
        before?: string;
      };
      response: {
        flags: Array<{
          id: string;
          createdAt: string;
          verdict: string;
          outcome: string;
          shadow: boolean;
          snippet: string;
          categories: Array<{
            category: string;
            label: string;
            source: string;
            action: string;
            probability: number;
          }>;
          decidedBy: string;
          review: string | null;
          model: JsonObject;
        }>;
        next: string | null;
        retentionDays: number;
      };
    };
  };
  "/api/v1/message-check/flags/{id}/review": {
    put: {
      pathParams: {
        id: string;
      };
      body: {
        review: string | null;
      };
      response: {
        id: string;
        review: string | null;
      };
    };
  };
  "/api/v1/message-check/policy": {
    get: {
      response: {
        policy: JsonObject;
        defaults: JsonObject;
        presets: JsonObject;
        updatedAt: string | null;
      };
    };
    put: {
      body: {
        shadowMode?: boolean;
        checkoutPaymentMethods?: Array<string>;
        rules?: {
          phone?: string;
          email?: string;
          links?: string;
          socialHandles?: string;
          cardBank?: string;
          addresses?: string;
          paymentElsewhere?: string;
          abuse?: string;
        };
        conditions?: JsonObject;
        warnings?: JsonObject;
        exceptions?: JsonObject;
        customRules?: Array<{
          id: string;
          question: string;
          action: string;
        }>;
        strictness?: string;
        thresholds?: {
          contact?: number;
          payElsewhere?: number;
          labelConfidence?: number;
          customRule?: number;
        };
        alerts?: {
          email?: string | null;
          webhook?: boolean;
          on?: string;
        };
        shopName?: string;
      };
      response: {
        policy: JsonObject;
        defaults: JsonObject;
        presets: JsonObject;
        updatedAt: string | null;
      };
    };
  };
  "/api/v1/message-check/present": {
    post: {
      body: {
        conversationId?: string;
        messages: Array<{
          id: string;
          text?: string;
          message?: string;
          sender?: {
            id?: string;
            accountCreatedAt?: string;
            accountAgeDays?: number;
            completedOrders?: number;
          };
          context?: {
            orderPlaced?: boolean;
          };
        }>;
      };
      response: {
        shadow: boolean;
        enforce: boolean;
        readerWarning: {
          title: string;
          body: string;
          label: string;
        } | null;
        messages: Array<{
          id: string;
          verdict: string;
          flagId: string | null;
          maskSpans: Array<{
            start: number;
            end: number;
            type: string;
          }>;
          maskedText: string;
          warn: boolean;
          label: string | null;
        }>;
      };
    };
  };
  "/api/v1/message-check/receipts/verify": {
    post: {
      body: {
        receipt: string;
        text?: string;
        message?: string;
        conversationId?: string;
        senderId?: string;
        maskedText?: string;
      };
      response: {
        valid: boolean;
        verdict: string;
        enforce: boolean;
        shadow: boolean;
        expiresAt: string;
        maskedTextChecked: boolean;
        checkId: string;
      };
    };
  };
  "/api/v1/monitoring/summary": {
    get: {
      query?: {
        keyKind?: string;
        from?: string;
        to?: string;
        marketplaceId?: string;
      };
      response: {
        marketplaceId: string | null;
        since: string;
        requests: {
          total: number;
          succeeded: number;
          failed: number;
          successRate: number | null;
        };
        tools: Array<{
          tool: string;
          total: number;
          succeeded: number;
          failed: number;
        }>;
        httpErrors: Array<{
          status: number;
          count: number;
        }>;
        fullMonitoring: Array<string>;
        aiRuns: Array<{
          tool: string;
          runs: number;
          failed: number;
          validationRetries: number;
        }>;
        listings: {
          published: number;
          abandoned: number;
          notReported: number;
          noEditRate: number | null;
        };
      };
    };
  };
  "/api/v1/orbit/settings": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        enabled?: boolean;
        about?: string | null;
        listingStyle?: string | null;
        voice?: string | null;
        imageFormat?: string;
        imageSize?: number;
        previewSize?: number;
        pricing?: boolean;
        currency?: string;
        notesMinLength?: number | null;
        notesMaxLength?: number | null;
      };
    };
    put: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        enabled?: boolean;
        about?: string | null;
        listingStyle?: string | null;
        voice?: string | null;
        imageFormat?: string;
        imageSize?: number;
        previewSize?: number;
        pricing?: boolean;
        currency?: string;
        notesMinLength?: number | null;
        notesMaxLength?: number | null;
      };
      response: {
        enabled?: boolean;
        about?: string | null;
        listingStyle?: string | null;
        voice?: string | null;
        imageFormat?: string;
        imageSize?: number;
        previewSize?: number;
        pricing?: boolean;
        currency?: string;
        notesMinLength?: number | null;
        notesMaxLength?: number | null;
        warnings: Array<string>;
      };
    };
  };
  "/api/v1/outcomes": {
    post: {
      body: {
        listingRef: string;
        outcome: string;
        reason?: string;
        pricePence?: number;
        currency?: string;
        source?: string;
        tool?: string;
        profileKey?: string;
      };
      response: {
        outcome: {
          id: string;
          listingRef: string;
          tool: string;
          profileKey: string;
          outcome: string;
          source: string;
          reason: string | null;
          pricePence: number | null;
          currency: string;
          telemetryEventId: string | null;
          createdAt: string;
        };
        tool: string;
        profileKey: string;
        telemetryEventId: string;
        vaccine: JsonObject | null;
      };
    };
  };
  "/api/v1/pixel-trace/camera/{captureId}": {
    get: {
      pathParams: {
        captureId: string;
      };
      response: {
        id: string;
        status: string;
        code: string;
        marketplace: string;
        listingTitle: string | null;
        demo: boolean;
        minPhotos: number;
        maxPhotos: number;
        photoSize: number;
        expiresAt: string | null;
        moveCode: string | null;
        photos: Array<{
          id: string;
          shotId: string;
          position: number;
          trust: string;
          checks: Array<{
            check: string;
            outcome: string;
            detail: string;
          }>;
          preview: string | null;
        }>;
      };
    };
  };
  "/api/v1/pixel-trace/camera/{captureId}/cancel": {
    post: {
      pathParams: {
        captureId: string;
      };
      response: {
        status: string;
        refunded: boolean;
        refundReason: string;
      };
    };
  };
  "/api/v1/pixel-trace/camera/{captureId}/confirm": {
    post: {
      pathParams: {
        captureId: string;
      };
      body: {
        photoIds: Array<string>;
        signature: string;
      };
      response: {
        id: string;
        status: string;
        code: string;
        photoCount: number;
      };
    };
  };
  "/api/v1/pixel-trace/camera/{captureId}/link": {
    post: {
      pathParams: {
        captureId: string;
      };
      body: {
        ticket: string;
      };
      response: {
        valid: boolean;
        message?: string;
        tryThis?: string;
      };
    };
  };
  "/api/v1/pixel-trace/camera/{captureId}/move": {
    post: {
      pathParams: {
        captureId: string;
      };
      body: {
        ticket: string;
        moveCode: string;
        deviceKey: {
          kty?: string;
          crv?: string;
          x: string;
          y: string;
        };
        device?: {
          touchPoints?: number;
          coarsePointer?: boolean;
          screen?: Array<number>;
          motion?: string;
        };
      };
      response: {
        id: string;
        status: string;
        code: string;
        marketplace: string;
        listingTitle: string | null;
        demo: boolean;
        minPhotos: number;
        maxPhotos: number;
        photoSize: number;
        expiresAt: string | null;
        moveCode: string | null;
        photos: Array<{
          id: string;
          shotId: string;
          position: number;
          trust: string;
          checks: Array<{
            check: string;
            outcome: string;
            detail: string;
          }>;
          preview: string | null;
        }>;
      };
    };
  };
  "/api/v1/pixel-trace/camera/{captureId}/open": {
    post: {
      pathParams: {
        captureId: string;
      };
      body: {
        ticket: string;
        deviceKey: {
          kty?: string;
          crv?: string;
          x: string;
          y: string;
        };
        device?: {
          touchPoints?: number;
          coarsePointer?: boolean;
          screen?: Array<number>;
          motion?: string;
        };
      };
      response: {
        id: string;
        status: string;
        code: string;
        marketplace: string;
        listingTitle: string | null;
        demo: boolean;
        minPhotos: number;
        maxPhotos: number;
        photoSize: number;
        expiresAt: string | null;
        moveCode: string | null;
        photos: Array<{
          id: string;
          shotId: string;
          position: number;
          trust: string;
          checks: Array<{
            check: string;
            outcome: string;
            detail: string;
          }>;
          preview: string | null;
        }>;
      };
    };
  };
  "/api/v1/pixel-trace/camera/{captureId}/photos": {
    post: {
      pathParams: {
        captureId: string;
      };
      body: FormData;
      response: {
        id: string;
        shotId: string;
        position: number;
        trust: string;
        checks: Array<{
          check: string;
          outcome: string;
          detail: string;
        }>;
        preview: string | null;
      };
    };
  };
  "/api/v1/pixel-trace/camera/{captureId}/photos/{photoId}": {
    delete: {
      pathParams: {
        captureId: string;
        photoId: string;
      };
      response: {
        id: string;
        status: string;
        code: string;
        marketplace: string;
        listingTitle: string | null;
        demo: boolean;
        minPhotos: number;
        maxPhotos: number;
        photoSize: number;
        expiresAt: string | null;
        moveCode: string | null;
        photos: Array<{
          id: string;
          shotId: string;
          position: number;
          trust: string;
          checks: Array<{
            check: string;
            outcome: string;
            detail: string;
          }>;
          preview: string | null;
        }>;
      };
    };
  };
  "/api/v1/pixel-trace/camera/{captureId}/shots": {
    post: {
      pathParams: {
        captureId: string;
      };
      body: {
        shotId: string;
        signature: string;
      };
      response: {
        shotCode: string;
        expiresInSeconds: number;
      };
    };
  };
  "/api/v1/pixel-trace/captures": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        listingId: string;
        listingTitle?: string;
        listingRef?: string | null;
      };
      response: {
        id: string;
        status: string;
        code: string;
        cameraUrl: string;
        expiresAt: string;
        captureMinutes: number;
        minPhotos: number;
        maxPhotos: number;
      };
    };
  };
  "/api/v1/pixel-trace/captures/{captureId}": {
    get: {
      pathParams: {
        captureId: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        status: "capturing" | "ready" | "completed" | "retracted";
        code: string;
        listingId: string;
        listingTitle: string | null;
        test: boolean;
        demo: boolean;
        createdAt: string;
        expiresAt: string | null;
        sealedAt: string | null;
        publishedAt: string | null;
        certificateUrl: string | null;
        badgeUrl: string | null;
        manifest: string | null;
        signature: string | null;
        keyId: string | null;
        camera: {
          opened: boolean;
          openedAt: string | null;
          device: {
            userAgent: string;
            touchPoints: number;
            coarsePointer: boolean;
            screen: Array<number> | null;
            motion: string | null;
          } | null;
          refusedOpens: number;
        };
        trust: {
          strong: number;
          normal: number;
          weak: number;
        };
        photos: Array<{
          id: string;
          position: number;
          trust: string;
          checks: Array<{
            check: string;
            outcome: string;
            detail: string;
          }>;
          width: number;
          height: number;
          bytes: number;
          sha256: string;
          files: {
            preview: string | null;
            photo: string | null;
          };
          matches: {
            level: string;
            message: string;
            found: Array<{
              level: string;
              distance: number;
              code: string;
              photoId: string;
              marketplaceName: string | null;
              listingUrl: string | null;
              preview?: string;
            }>;
          } | null;
        }>;
      };
    };
  };
  "/api/v1/pixel-trace/captures/{captureId}/complete": {
    post: {
      pathParams: {
        captureId: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body: {
        marketplaceName?: string;
        listingUrl?: string;
      };
      response: {
        id: string;
        status: string;
        code: string;
        listingId: string;
        listingTitle: string | null;
        test: boolean;
        demo: boolean;
        createdAt: string;
        expiresAt: string | null;
        sealedAt: string | null;
        publishedAt: string | null;
        certificateUrl: string | null;
        badgeUrl: string | null;
        manifest: string | null;
        signature: string | null;
        keyId: string | null;
        camera: {
          opened: boolean;
          openedAt: string | null;
          device: {
            userAgent: string;
            touchPoints: number;
            coarsePointer: boolean;
            screen: Array<number> | null;
            motion: string | null;
          } | null;
          refusedOpens: number;
        };
        trust: {
          strong: number;
          normal: number;
          weak: number;
        };
        photos: Array<{
          id: string;
          position: number;
          trust: string;
          checks: Array<{
            check: string;
            outcome: string;
            detail: string;
          }>;
          width: number;
          height: number;
          bytes: number;
          sha256: string;
          files: {
            preview: string | null;
            photo: string | null;
          };
          matches: {
            level: string;
            message: string;
            found: Array<{
              level: string;
              distance: number;
              code: string;
              photoId: string;
              marketplaceName: string | null;
              listingUrl: string | null;
              preview?: string;
            }>;
          } | null;
        }>;
      };
    };
  };
  "/api/v1/pixel-trace/captures/{captureId}/retract": {
    post: {
      pathParams: {
        captureId: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        status: string;
        code: string;
        listingId: string;
        listingTitle: string | null;
        test: boolean;
        demo: boolean;
        createdAt: string;
        expiresAt: string | null;
        sealedAt: string | null;
        publishedAt: string | null;
        certificateUrl: string | null;
        badgeUrl: string | null;
        manifest: string | null;
        signature: string | null;
        keyId: string | null;
        camera: {
          opened: boolean;
          openedAt: string | null;
          device: {
            userAgent: string;
            touchPoints: number;
            coarsePointer: boolean;
            screen: Array<number> | null;
            motion: string | null;
          } | null;
          refusedOpens: number;
        };
        trust: {
          strong: number;
          normal: number;
          weak: number;
        };
        photos: Array<{
          id: string;
          position: number;
          trust: string;
          checks: Array<{
            check: string;
            outcome: string;
            detail: string;
          }>;
          width: number;
          height: number;
          bytes: number;
          sha256: string;
          files: {
            preview: string | null;
            photo: string | null;
          };
          matches: {
            level: string;
            message: string;
            found: Array<{
              level: string;
              distance: number;
              code: string;
              photoId: string;
              marketplaceName: string | null;
              listingUrl: string | null;
              preview?: string;
            }>;
          } | null;
        }>;
        refunded: boolean;
        refundReason: string;
      };
    };
  };
  "/api/v1/pixel-trace/captures/{captureId}/test-confirm": {
    post: {
      pathParams: {
        captureId: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body?: {
        photoIds?: Array<string>;
      };
      response: {
        id: string;
        status: string;
        code: string;
        listingId: string;
        listingTitle: string | null;
        test: boolean;
        demo: boolean;
        createdAt: string;
        expiresAt: string | null;
        sealedAt: string | null;
        publishedAt: string | null;
        certificateUrl: string | null;
        badgeUrl: string | null;
        manifest: string | null;
        signature: string | null;
        keyId: string | null;
        camera: {
          opened: boolean;
          openedAt: string | null;
          device: {
            userAgent: string;
            touchPoints: number;
            coarsePointer: boolean;
            screen: Array<number> | null;
            motion: string | null;
          } | null;
          refusedOpens: number;
        };
        trust: {
          strong: number;
          normal: number;
          weak: number;
        };
        photos: Array<{
          id: string;
          position: number;
          trust: string;
          checks: Array<{
            check: string;
            outcome: string;
            detail: string;
          }>;
          width: number;
          height: number;
          bytes: number;
          sha256: string;
          files: {
            preview: string | null;
            photo: string | null;
          };
          matches: {
            level: string;
            message: string;
            found: Array<{
              level: string;
              distance: number;
              code: string;
              photoId: string;
              marketplaceName: string | null;
              listingUrl: string | null;
              preview?: string;
            }>;
          } | null;
        }>;
      };
    };
  };
  "/api/v1/pixel-trace/captures/{captureId}/test-photos": {
    post: {
      pathParams: {
        captureId: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body: Uint8Array | ArrayBuffer | Blob;
      response: {
        id: string;
        shotId: string;
        position: number;
        trust: string;
        checks: Array<{
          check: string;
          outcome: string;
          detail: string;
        }>;
        preview: string | null;
      };
    };
  };
  "/api/v1/pixel-trace/certificates/{code}": {
    get: {
      pathParams: {
        code: string;
      };
      response: {
        code: string;
        status: string;
        test: boolean;
        message?: string;
        demo?: boolean;
        marketplace?: string | null;
        listingUrl?: string | null;
        listingTitle?: string | null;
        sealedAt?: string;
        publishedAt?: string;
        manifest?: string;
        signature?: string;
        keyId?: string;
        about?: string;
        photos?: Array<{
          id: string;
          position: number;
          trust: string;
          checks: Array<{
            check: string;
            outcome: string;
            detail: string;
          }>;
          preview: string | null;
          sha256: string;
          match: string | null;
        }>;
      };
    };
  };
  "/api/v1/pixel-trace/certificates/{code}/badge.svg": {
    get: {
      pathParams: {
        code: string;
      };
      response: string;
    };
  };
  "/api/v1/pixel-trace/check": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: Uint8Array | ArrayBuffer | Blob;
      response: {
        level: string;
        message: string;
        matches: Array<{
          level: string;
          distance: number;
          code: string;
          photoId: string;
          marketplaceName: string | null;
          listingUrl: string | null;
          preview?: string;
        }>;
        searched: string;
      };
    };
  };
  "/api/v1/pixel-trace/jwks.json": {
    get: {
      response: {
        keys: Array<{
          kty: string;
          crv: string;
          x: string;
          kid: string;
          use: string;
          alg: string;
        }>;
      };
    };
  };
  "/api/v1/pixel-trace/settings": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        enabled: boolean;
        keepPhotos: boolean;
        previewFormat: string;
        previewSize: number;
        minPhotos: number;
        publicLevels: Array<string>;
        codePrefix: string;
        photoSize: number;
        openWithinMinutes: number;
        captureMinutes: number;
      };
    };
    put: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        enabled?: boolean;
        keepPhotos?: boolean;
        previewFormat?: string;
        previewSize?: number;
        minPhotos?: number;
        publicLevels?: Array<string>;
        codePrefix?: string;
        photoSize?: number;
        openWithinMinutes?: number;
        captureMinutes?: number;
      };
      response: {
        enabled: boolean;
        keepPhotos: boolean;
        previewFormat: string;
        previewSize: number;
        minPhotos: number;
        publicLevels: Array<string>;
        codePrefix: string;
        photoSize: number;
        openWithinMinutes: number;
        captureMinutes: number;
        warnings: Array<string>;
      };
    };
  };
  "/api/v1/prompt-harness/anchors": {
    get: {
      response: {
        anchors: Array<{
          id: string;
          tool: string;
          profileKey: string;
          ring: string;
          pinned: boolean;
          label: string;
          inputPayload: JsonValue;
          cachedBaselineOutput: string;
          createdAt?: string;
        }>;
      };
    };
    post: {
      body: {
        tool: string;
        profileKey: string;
        ring: string;
        pinned: boolean;
        label: string;
        inputPayload: JsonValue;
        cachedBaselineOutput: string;
      };
      response: {
        anchor: {
          id: string;
          tool: string;
          profileKey: string;
          ring: string;
          pinned: boolean;
          label: string;
          inputPayload: JsonValue;
          cachedBaselineOutput: string;
          createdAt?: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/anchors/{id}": {
    delete: {
      pathParams: {
        id: string;
      };
      response: {
        deleted: boolean;
      };
    };
  };
  "/api/v1/prompt-harness/ask-shop": {
    post: {
      body: {
        question: string;
        days?: number;
      };
      response: {
        question: string;
        answer: string;
        metrics: JsonObject;
        citations: Array<{
          kind: string;
          listingRef?: string | null;
          tool?: string;
          question?: string;
        }>;
        actions: Array<{
          type: string;
          label: string;
          listingRef?: string;
          endpoint?: string;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/coaching": {
    get: {
      query?: {
        category?: string;
        tool?: string;
        days?: number;
      };
      response: {
        days: number;
        totalMissingInfoEvents: number;
        falsePromptEditsTriggered: number;
        tips: Array<{
          category: string;
          categoryLabel: string;
          missingDetail: string;
          tip: string;
          occurrences: number;
          sharePercent: number;
          sampleListingRefs: Array<string>;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/context/{listingRef}": {
    get: {
      pathParams: {
        listingRef: string;
      };
      response: {
        listingRef: string;
        category: string;
        facts: {
          pixelTrace: Array<{
            captureId: string;
            code: string;
            status: string;
            listingTitle: string | null;
            photoCount: number;
            copiedPhotoMatches: number;
            dropoffStep: string | null;
            createdAt: string;
          }>;
          disputePack: Array<{
            id: string;
            disputeRef: string;
            reason: string;
            status: string;
            outcome: string | null;
            createdAt: string;
            closedAt: string | null;
          }>;
          sharedPolicies: Array<{
            id: string;
            category: string;
            title: string;
            policyText: string;
            sourceTool: string;
            sourceRevisionId: string | null;
            appliedTools: Array<string>;
            active: boolean;
            createdAt: string;
            updatedAt: string;
          }>;
        };
        outcomes: Array<{
          id: string;
          listingRef: string;
          tool: string;
          profileKey: string;
          outcome: string;
          source: string;
          reason: string | null;
          pricePence: number | null;
          currency: string;
          telemetryEventId: string | null;
          createdAt: string;
        }>;
        timeline: Array<{
          kind: string;
          tool: string;
          createdAt: string;
          detail?: JsonObject | null;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/decisions/email-reply": {
    post: {
      body: {
        replyToken?: string;
        to?: string;
        body?: string;
        text?: string;
      };
      response: {
        revision: {
          id: string;
          slotId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          version: number;
          status: string;
          fixability: string;
          previousText: string;
          proposedText: string;
          diffLines: Array<{
            kind: string;
            text: string;
          }>;
          rationale: string;
          incidentSummary: string;
          ownerOptions: Array<{
            id: string;
            title: string;
            summary: string;
            recommended: boolean;
          }> | null;
          ownerRecommendation: string | null;
          ownerSelectedOption: string | null;
          ownerCustomInput: string | null;
          ownerDecidedAt: string | null;
          ownerDecidedVia: string | null;
          verificationReport: JsonObject | null;
          shadowStats: JsonObject | null;
          canaryStats: JsonObject | null;
          impactReceipt: JsonObject | null;
          createdAt: string;
          updatedAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/doc-suggestions": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        suggestions: Array<{
          id: string;
          topicKey: string;
          title: string;
          bodyMarkdown: string;
          sampleQuestions: Array<string>;
          occurrenceCount: number;
          status: string;
          publishedDocumentId: string | null;
          createdAt: string;
          updatedAt: string;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/doc-suggestions/{id}/dismiss": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        suggestion: {
          id: string;
          topicKey: string;
          title: string;
          bodyMarkdown: string;
          sampleQuestions: Array<string>;
          occurrenceCount: number;
          status: string;
          publishedDocumentId: string | null;
          createdAt: string;
          updatedAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/doc-suggestions/{id}/publish": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        suggestion: {
          id: string;
          topicKey: string;
          title: string;
          bodyMarkdown: string;
          sampleQuestions: Array<string>;
          occurrenceCount: number;
          status: string;
          publishedDocumentId: string | null;
          createdAt: string;
          updatedAt: string;
        };
        documentId: string;
      };
    };
  };
  "/api/v1/prompt-harness/evaluate": {
    post: {
      body: {
        tool: string;
        profileKey?: string;
        listingRef?: string;
        conversationRef?: string;
        inputText: string;
        outputText: string;
        customerReaction?: string;
        eventSource?: string;
        images?: Array<string>;
        forceCheck?: boolean;
      };
      response: {
        event: {
          id: string;
          tool: string;
          profileKey: string;
          slotCode: string | null;
          slotVersion: number | null;
          variant: string;
          listingRef: string | null;
          conversationRef: string | null;
          eventSource: string;
          isError: number;
          severity: number;
          urgencyPoints: number;
          customerFrustration: number;
          attribution: string;
          customerIntent: string;
          redactedInput: string | null;
          redactedOutput: string | null;
          customerReaction: string | null;
          dismissedAsNotAnIssue: boolean;
          createdAt: string;
        };
        triggeredRevision: {
          id: string;
          slotId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          version: number;
          status: string;
          fixability: string;
          previousText: string;
          proposedText: string;
          diffLines: Array<{
            kind: string;
            text: string;
          }>;
          rationale: string;
          incidentSummary: string;
          ownerOptions: Array<{
            id: string;
            title: string;
            summary: string;
            recommended: boolean;
          }> | null;
          ownerRecommendation: string | null;
          ownerSelectedOption: string | null;
          ownerCustomInput: string | null;
          ownerDecidedAt: string | null;
          ownerDecidedVia: string | null;
          verificationReport: JsonObject | null;
          shadowStats: JsonObject | null;
          canaryStats: JsonObject | null;
          impactReceipt: JsonObject | null;
          createdAt: string;
          updatedAt: string;
        } | null;
      };
    };
  };
  "/api/v1/prompt-harness/events/{id}/dismiss": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        event: {
          id: string;
          tool: string;
          profileKey: string;
          slotCode: string | null;
          slotVersion: number | null;
          variant: string;
          listingRef: string | null;
          conversationRef: string | null;
          eventSource: string;
          isError: number;
          severity: number;
          urgencyPoints: number;
          customerFrustration: number;
          attribution: string;
          customerIntent: string;
          redactedInput: string | null;
          redactedOutput: string | null;
          customerReaction: string | null;
          dismissedAsNotAnIssue: boolean;
          createdAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/events/{id}/undismiss": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        event: {
          id: string;
          tool: string;
          profileKey: string;
          slotCode: string | null;
          slotVersion: number | null;
          variant: string;
          listingRef: string | null;
          conversationRef: string | null;
          eventSource: string;
          isError: number;
          severity: number;
          urgencyPoints: number;
          customerFrustration: number;
          attribution: string;
          customerIntent: string;
          redactedInput: string | null;
          redactedOutput: string | null;
          customerReaction: string | null;
          dismissedAsNotAnIssue: boolean;
          createdAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/import/preview": {
    post: {
      body: {
        tool: string;
        sourceKind: string;
        pastedPrompt?: string;
      };
      response: {
        importRun: {
          id: string;
          tool: string;
          sourceKind: string;
          mappedChanges: Array<{
            profileKey: string;
            slotCode: string;
            previousText: string;
            importedText: string;
            wordCount: number;
          }>;
          warnings: Array<string>;
          status: string;
          createdAt: string;
          appliedAt: string | null;
          undoneAt: string | null;
        };
      };
    };
  };
  "/api/v1/prompt-harness/import/{id}/apply": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        importRun: {
          id: string;
          tool: string;
          sourceKind: string;
          mappedChanges: Array<{
            profileKey: string;
            slotCode: string;
            previousText: string;
            importedText: string;
            wordCount: number;
          }>;
          warnings: Array<string>;
          status: string;
          createdAt: string;
          appliedAt: string | null;
          undoneAt: string | null;
        };
      };
    };
  };
  "/api/v1/prompt-harness/import/{id}/undo": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        importRun: {
          id: string;
          tool: string;
          sourceKind: string;
          mappedChanges: Array<{
            profileKey: string;
            slotCode: string;
            previousText: string;
            importedText: string;
            wordCount: number;
          }>;
          warnings: Array<string>;
          status: string;
          createdAt: string;
          appliedAt: string | null;
          undoneAt: string | null;
        };
      };
    };
  };
  "/api/v1/prompt-harness/imports": {
    get: {
      query?: {
        tool?: string;
      };
      response: {
        imports: Array<{
          id: string;
          tool: string;
          sourceKind: string;
          mappedChanges: Array<{
            profileKey: string;
            slotCode: string;
            previousText: string;
            importedText: string;
            wordCount: number;
          }>;
          warnings: Array<string>;
          status: string;
          createdAt: string;
          appliedAt: string | null;
          undoneAt: string | null;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/insights": {
    get: {
      query?: {
        tool?: string;
        days?: number;
        marketplaceId?: string;
      };
      response: {
        summary: {
          totalEvents: number;
          errorRate: number;
          avgFrustration: number;
          dismissedDriftCount: number;
          aiMistakeCount: number;
          customerMissingInfoCount: number;
          shopPolicyFrictionCount: number;
          smoothCount: number;
          frustrationBuckets: Array<number>;
        };
        bySlot: Array<{
          slotId: string | null;
          tool: string;
          profileKey: string;
          slotCode: string;
          slotName: string;
          totalEvents: number;
          errorCount: number;
          errorRate: number;
          avgFrustration: number;
          urgencyPoints: number;
          aiMistakeCount: number;
        }>;
        byProfile: Array<{
          tool: string;
          profileKey: string;
          label: string;
          totalEvents: number;
          errorCount: number;
          avgFrustration: number;
        }>;
        topIntents: Array<{
          intent: string;
          count: number;
          avgFrustration: number;
        }>;
        crossToolChains: Array<{
          listingRef: string;
          tools: Array<string>;
          eventCount: number;
          maxFrustration: number;
          hasDispute: boolean;
          summary: string;
        }>;
        impactReceipts: Array<{
          revisionId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          version: number;
          rationale: string;
          beforeErrorRate: number;
          afterErrorRate: number;
          beforeFrustration: number;
          afterFrustration: number;
          promotedAt: string;
        }>;
        recentEvents: Array<{
          id: string;
          tool: string;
          profileKey: string;
          slotCode: string | null;
          slotVersion: number | null;
          variant: string;
          listingRef: string | null;
          conversationRef: string | null;
          eventSource: string;
          isError: number;
          severity: number;
          urgencyPoints: number;
          customerFrustration: number;
          attribution: string;
          customerIntent: string;
          redactedInput: string | null;
          redactedOutput: string | null;
          customerReaction: string | null;
          dismissedAsNotAnIssue: boolean;
          createdAt: string;
        }>;
        toolBreakdown?: Array<{
          tool: string;
          label: string;
          kind: string;
          totalEvents: number;
          errorCount?: number;
          smoothCount?: number;
          smoothRate?: number;
          avgFrustration?: number;
          totalCaptures?: number;
          completedCount?: number;
          copiedPhotoMatches?: number;
          dropoffCount?: number;
          openCount?: number;
          wonCount?: number;
          lostCount?: number;
        }>;
        sharedPolicies?: Array<{
          id: string;
          category: string;
          title: string;
          policyText: string;
          sourceTool: string;
          sourceRevisionId: string | null;
          appliedTools: Array<string>;
          active: boolean;
          createdAt: string;
          updatedAt: string;
        }>;
        hasApiKeys?: boolean;
        connectedTools?: Array<string>;
        zdrTools?: Array<string>;
        eventCap?: number;
        eventCapReached?: boolean;
      };
    };
  };
  "/api/v1/prompt-harness/profiles": {
    get: {
      query?: {
        tool?: string;
      };
      response: {
        profiles: Array<{
          id: string;
          tool: string;
          profileKey: string;
          label: string;
          description: string;
          marketplaceId: string | null;
          schemaCategory: string | null;
          appliesToCategories: Array<string>;
          createdAt: string;
          slots: Array<{
            id: string;
            profileId: string;
            tool: string;
            profileKey: string;
            slotCode: string;
            slotName: string;
            jobDescription: string;
            activeVersion: number;
            activeText: string;
            inheritsDefault: boolean;
            effectiveText: string;
            wordCap: number;
            wordCount: number;
            lockedByRevisionId: string | null;
            cooldownUntil: string | null;
            canaryRevisionId: string | null;
            canaryPercent: number;
            urgencyPoints: number;
            updatedAt: string;
          }>;
        }>;
      };
    };
    post: {
      body: {
        tool: string;
        profileKey: string;
        label: string;
        description: string;
        cloneFrom?: string;
        schemaCategory?: string;
        appliesToCategories?: Array<string>;
        sparse?: boolean;
      };
      response: {
        profile: {
          id: string;
          tool: string;
          profileKey: string;
          label: string;
          description: string;
          marketplaceId: string | null;
          schemaCategory: string | null;
          appliesToCategories: Array<string>;
          createdAt: string;
        };
        slots: Array<{
          id: string;
          profileId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          slotName: string;
          jobDescription: string;
          activeVersion: number;
          activeText: string;
          inheritsDefault: boolean;
          effectiveText: string;
          wordCap: number;
          wordCount: number;
          lockedByRevisionId: string | null;
          cooldownUntil: string | null;
          canaryRevisionId: string | null;
          canaryPercent: number;
          urgencyPoints: number;
          updatedAt: string;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/profiles/sync-schema": {
    post: {
      body: {
        tool?: string;
      };
      response: {
        profiles: Array<{
          id: string;
          tool: string;
          profileKey: string;
          label: string;
          description: string;
          marketplaceId: string | null;
          schemaCategory: string | null;
          appliesToCategories: Array<string>;
          createdAt: string;
          slots: Array<{
            id: string;
            profileId: string;
            tool: string;
            profileKey: string;
            slotCode: string;
            slotName: string;
            jobDescription: string;
            activeVersion: number;
            activeText: string;
            inheritsDefault: boolean;
            effectiveText: string;
            wordCap: number;
            wordCount: number;
            lockedByRevisionId: string | null;
            cooldownUntil: string | null;
            canaryRevisionId: string | null;
            canaryPercent: number;
            urgencyPoints: number;
            updatedAt: string;
          }>;
        }>;
        schemaCategoryCount?: number;
        syncedCategories?: Array<string>;
        createdCount?: number;
      };
    };
  };
  "/api/v1/prompt-harness/profiles/{id}": {
    put: {
      pathParams: {
        id: string;
      };
      body: {
        label?: string;
        description?: string;
        appliesToCategories?: Array<string>;
      };
      response: {
        profile: {
          id: string;
          tool: string;
          profileKey: string;
          label: string;
          description: string;
          marketplaceId: string | null;
          schemaCategory: string | null;
          appliesToCategories: Array<string>;
          createdAt: string;
          slots: Array<{
            id: string;
            profileId: string;
            tool: string;
            profileKey: string;
            slotCode: string;
            slotName: string;
            jobDescription: string;
            activeVersion: number;
            activeText: string;
            inheritsDefault: boolean;
            effectiveText: string;
            wordCap: number;
            wordCount: number;
            lockedByRevisionId: string | null;
            cooldownUntil: string | null;
            canaryRevisionId: string | null;
            canaryPercent: number;
            urgencyPoints: number;
            updatedAt: string;
          }>;
        };
      };
    };
    delete: {
      pathParams: {
        id: string;
      };
      response: {
        deleted: boolean;
        id: string;
      };
    };
  };
  "/api/v1/prompt-harness/revisions": {
    get: {
      query?: {
        status?: string;
        tool?: string;
      };
      response: {
        revisions: Array<{
          id: string;
          slotId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          version: number;
          status: string;
          fixability: string;
          previousText: string;
          proposedText: string;
          diffLines: Array<{
            kind: string;
            text: string;
          }>;
          rationale: string;
          incidentSummary: string;
          ownerOptions: Array<{
            id: string;
            title: string;
            summary: string;
            recommended: boolean;
          }> | null;
          ownerRecommendation: string | null;
          ownerSelectedOption: string | null;
          ownerCustomInput: string | null;
          ownerDecidedAt: string | null;
          ownerDecidedVia: string | null;
          verificationReport: JsonObject | null;
          shadowStats: JsonObject | null;
          canaryStats: JsonObject | null;
          impactReceipt: JsonObject | null;
          createdAt: string;
          updatedAt: string;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/revisions/{id}": {
    get: {
      pathParams: {
        id: string;
      };
      response: {
        revision: {
          id: string;
          slotId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          version: number;
          status: string;
          fixability: string;
          previousText: string;
          proposedText: string;
          diffLines: Array<{
            kind: string;
            text: string;
          }>;
          rationale: string;
          incidentSummary: string;
          ownerOptions: Array<{
            id: string;
            title: string;
            summary: string;
            recommended: boolean;
          }> | null;
          ownerRecommendation: string | null;
          ownerSelectedOption: string | null;
          ownerCustomInput: string | null;
          ownerDecidedAt: string | null;
          ownerDecidedVia: string | null;
          verificationReport: JsonObject | null;
          shadowStats: JsonObject | null;
          canaryStats: JsonObject | null;
          impactReceipt: JsonObject | null;
          createdAt: string;
          updatedAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/revisions/{id}/approve": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        revision: {
          id: string;
          slotId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          version: number;
          status: string;
          fixability: string;
          previousText: string;
          proposedText: string;
          diffLines: Array<{
            kind: string;
            text: string;
          }>;
          rationale: string;
          incidentSummary: string;
          ownerOptions: Array<{
            id: string;
            title: string;
            summary: string;
            recommended: boolean;
          }> | null;
          ownerRecommendation: string | null;
          ownerSelectedOption: string | null;
          ownerCustomInput: string | null;
          ownerDecidedAt: string | null;
          ownerDecidedVia: string | null;
          verificationReport: JsonObject | null;
          shadowStats: JsonObject | null;
          canaryStats: JsonObject | null;
          impactReceipt: JsonObject | null;
          createdAt: string;
          updatedAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/revisions/{id}/decide": {
    post: {
      pathParams: {
        id: string;
      };
      body: {
        selectedOption?: string;
        customInput?: string;
        propagateSharedPolicy?: boolean;
      };
      response: {
        revision: {
          id: string;
          slotId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          version: number;
          status: string;
          fixability: string;
          previousText: string;
          proposedText: string;
          diffLines: Array<{
            kind: string;
            text: string;
          }>;
          rationale: string;
          incidentSummary: string;
          ownerOptions: Array<{
            id: string;
            title: string;
            summary: string;
            recommended: boolean;
          }> | null;
          ownerRecommendation: string | null;
          ownerSelectedOption: string | null;
          ownerCustomInput: string | null;
          ownerDecidedAt: string | null;
          ownerDecidedVia: string | null;
          verificationReport: JsonObject | null;
          shadowStats: JsonObject | null;
          canaryStats: JsonObject | null;
          impactReceipt: JsonObject | null;
          createdAt: string;
          updatedAt: string;
        };
        sharedPolicies?: Array<{
          id: string;
          category: string;
          title: string;
          policyText: string;
          sourceTool: string;
          sourceRevisionId: string | null;
          appliedTools: Array<string>;
          active: boolean;
          createdAt: string;
          updatedAt: string;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/revisions/{id}/promote": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        revision: {
          id: string;
          slotId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          version: number;
          status: string;
          fixability: string;
          previousText: string;
          proposedText: string;
          diffLines: Array<{
            kind: string;
            text: string;
          }>;
          rationale: string;
          incidentSummary: string;
          ownerOptions: Array<{
            id: string;
            title: string;
            summary: string;
            recommended: boolean;
          }> | null;
          ownerRecommendation: string | null;
          ownerSelectedOption: string | null;
          ownerCustomInput: string | null;
          ownerDecidedAt: string | null;
          ownerDecidedVia: string | null;
          verificationReport: JsonObject | null;
          shadowStats: JsonObject | null;
          canaryStats: JsonObject | null;
          impactReceipt: JsonObject | null;
          createdAt: string;
          updatedAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/revisions/{id}/reject": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        revision: {
          id: string;
          slotId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          version: number;
          status: string;
          fixability: string;
          previousText: string;
          proposedText: string;
          diffLines: Array<{
            kind: string;
            text: string;
          }>;
          rationale: string;
          incidentSummary: string;
          ownerOptions: Array<{
            id: string;
            title: string;
            summary: string;
            recommended: boolean;
          }> | null;
          ownerRecommendation: string | null;
          ownerSelectedOption: string | null;
          ownerCustomInput: string | null;
          ownerDecidedAt: string | null;
          ownerDecidedVia: string | null;
          verificationReport: JsonObject | null;
          shadowStats: JsonObject | null;
          canaryStats: JsonObject | null;
          impactReceipt: JsonObject | null;
          createdAt: string;
          updatedAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/revisions/{id}/rollback": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        revision: {
          id: string;
          slotId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          version: number;
          status: string;
          fixability: string;
          previousText: string;
          proposedText: string;
          diffLines: Array<{
            kind: string;
            text: string;
          }>;
          rationale: string;
          incidentSummary: string;
          ownerOptions: Array<{
            id: string;
            title: string;
            summary: string;
            recommended: boolean;
          }> | null;
          ownerRecommendation: string | null;
          ownerSelectedOption: string | null;
          ownerCustomInput: string | null;
          ownerDecidedAt: string | null;
          ownerDecidedVia: string | null;
          verificationReport: JsonObject | null;
          shadowStats: JsonObject | null;
          canaryStats: JsonObject | null;
          impactReceipt: JsonObject | null;
          createdAt: string;
          updatedAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/revisions/{id}/simulate": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        revisionId: string;
        tool: string;
        profileKey: string;
        slotCode: string;
        totalEventsAnalyzed: number;
        totalDisputes: number;
        totalHonestListings: number;
        options: Array<{
          optionKey: string;
          label: string;
          summary: string;
          recommended: boolean;
          disputesCaught: number;
          totalDisputes: number;
          catchRatePercent: number;
          honestListingsAffected: number;
          totalHonestListings: number;
          honestAffectedPercent: number;
          protectedPence: number;
          currency: string;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/roi": {
    get: {
      query?: {
        days?: number;
        marketplaceId?: string;
      };
      response: {
        days: number;
        currency: string;
        confirmedPence: number;
        blockedRiskPence: number;
        totalsByCurrency?: JsonObject;
        unpricedBlockedCount: number;
        receipts: Array<{
          id: string;
          category: string;
          tool: string;
          listingRef: string;
          proofSummary: string;
          amountPence: number;
          currency: string;
          occurredAt: string;
        }>;
        improvements: Array<{
          revisionId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          version: number;
          rationale: string;
          beforeSampleSize: number;
          afterSampleSize: number;
          minSampleSize: number;
          beforeErrorRate: number;
          afterErrorRate: number;
          errorRateDelta: number;
          ready: boolean;
          status: string;
          promotedAt: string;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/schema-suggestions": {
    get: {
      query?: {
        tool?: string;
        status?: string;
      };
      response: {
        suggestions: Array<{
          id: string;
          tool: string;
          categoryName: string;
          fieldPath: string;
          changeKind: string;
          previousDescription: string | null;
          proposedDescription: string;
          proposedFieldSchema: JsonObject | null;
          developerSnippet: string | null;
          rationale: string;
          incidentSummary: string;
          status: string;
          publishedSchemaVersion: number | null;
          sourceEventIds: Array<string>;
          createdAt: string;
          updatedAt: string;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/schema-suggestions/analyze": {
    post: {
      body: {
        tool?: string;
        categoryName?: string;
      };
      response: {
        suggestions: Array<{
          id: string;
          tool: string;
          categoryName: string;
          fieldPath: string;
          changeKind: string;
          previousDescription: string | null;
          proposedDescription: string;
          proposedFieldSchema: JsonObject | null;
          developerSnippet: string | null;
          rationale: string;
          incidentSummary: string;
          status: string;
          publishedSchemaVersion: number | null;
          sourceEventIds: Array<string>;
          createdAt: string;
          updatedAt: string;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/schema-suggestions/{id}/apply": {
    post: {
      pathParams: {
        id: string;
      };
      body: {
        publish?: boolean;
      };
      response: {
        suggestion: {
          id: string;
          tool: string;
          categoryName: string;
          fieldPath: string;
          changeKind: string;
          previousDescription: string | null;
          proposedDescription: string;
          proposedFieldSchema: JsonObject | null;
          developerSnippet: string | null;
          rationale: string;
          incidentSummary: string;
          status: string;
          publishedSchemaVersion: number | null;
          sourceEventIds: Array<string>;
          createdAt: string;
          updatedAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/schema-suggestions/{id}/dismiss": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        suggestion: {
          id: string;
          tool: string;
          categoryName: string;
          fieldPath: string;
          changeKind: string;
          previousDescription: string | null;
          proposedDescription: string;
          proposedFieldSchema: JsonObject | null;
          developerSnippet: string | null;
          rationale: string;
          incidentSummary: string;
          status: string;
          publishedSchemaVersion: number | null;
          sourceEventIds: Array<string>;
          createdAt: string;
          updatedAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/settings": {
    get: {
      response: {
        settings: {
          autonomyLevel: number;
          frozen: boolean;
          monthlyEditCap: number;
          editsThisMonth: number;
          editsMonthKey: string;
          ownerEmail: string | null;
          shareAnonymousShields: boolean;
          updatedAt: string;
        };
      };
    };
    put: {
      body: {
        autonomyLevel?: number;
        frozen?: boolean;
        monthlyEditCap?: number;
        ownerEmail?: string | null;
        shareAnonymousShields?: boolean;
      };
      response: {
        settings: {
          autonomyLevel: number;
          frozen: boolean;
          monthlyEditCap: number;
          editsThisMonth: number;
          editsMonthKey: string;
          ownerEmail: string | null;
          shareAnonymousShields: boolean;
          updatedAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/shields": {
    get: {
      response: {
        shields: Array<{
          id: string;
          signatureKey: string;
          tool: string;
          slotCode: string;
          title: string;
          summary: string;
          proposedRule: string;
          proposedWordCount: number;
          contributorCount: number;
          observationCount: number;
          applied?: boolean;
          appliedRevisionId?: string | null;
          updatedAt: string;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/shields/{id}/apply": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        shieldId: string;
        revision: {
          id: string;
          slotId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          version: number;
          status: string;
          fixability: string;
          previousText: string;
          proposedText: string;
          diffLines: Array<{
            kind: string;
            text: string;
          }>;
          rationale: string;
          incidentSummary: string;
          ownerOptions: Array<{
            id: string;
            title: string;
            summary: string;
            recommended: boolean;
          }> | null;
          ownerRecommendation: string | null;
          ownerSelectedOption: string | null;
          ownerCustomInput: string | null;
          ownerDecidedAt: string | null;
          ownerDecidedVia: string | null;
          verificationReport: JsonObject | null;
          shadowStats: JsonObject | null;
          canaryStats: JsonObject | null;
          impactReceipt: JsonObject | null;
          createdAt: string;
          updatedAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/shields/{id}/preview": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        shieldId: string;
        signatureKey: string;
        tool: string;
        slotCode: string;
        passed: boolean;
        anchorsChecked: number;
        bleedCount: number;
        maxDrift: number;
        proposedRule: string;
        results: Array<{
          anchorId: string;
          label: string;
          baselineError: number;
          candidateError: number;
          drift: number;
          passed: boolean;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/slots": {
    get: {
      query?: {
        tool?: string;
        profileKey?: string;
      };
      response: {
        slots: Array<{
          id: string;
          profileId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          slotName: string;
          jobDescription: string;
          activeVersion: number;
          activeText: string;
          inheritsDefault: boolean;
          effectiveText: string;
          wordCap: number;
          wordCount: number;
          lockedByRevisionId: string | null;
          cooldownUntil: string | null;
          canaryRevisionId: string | null;
          canaryPercent: number;
          urgencyPoints: number;
          updatedAt: string;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/slots/{id}": {
    put: {
      pathParams: {
        id: string;
      };
      body: {
        activeText: string;
        rationale?: string;
      };
      response: {
        slot: {
          id: string;
          profileId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          slotName: string;
          jobDescription: string;
          activeVersion: number;
          activeText: string;
          inheritsDefault: boolean;
          effectiveText: string;
          wordCap: number;
          wordCount: number;
          lockedByRevisionId: string | null;
          cooldownUntil: string | null;
          canaryRevisionId: string | null;
          canaryPercent: number;
          urgencyPoints: number;
          updatedAt: string;
        };
        revisionId: string;
      };
    };
  };
  "/api/v1/prompt-harness/slots/{id}/inherit": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        slot: {
          id: string;
          profileId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          slotName: string;
          jobDescription: string;
          activeVersion: number;
          activeText: string;
          inheritsDefault: boolean;
          effectiveText: string;
          wordCap: number;
          wordCount: number;
          lockedByRevisionId: string | null;
          cooldownUntil: string | null;
          canaryRevisionId: string | null;
          canaryPercent: number;
          urgencyPoints: number;
          updatedAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/slots/{id}/trigger-fix": {
    post: {
      pathParams: {
        id: string;
      };
      body: {
        incidentSummary?: string;
      };
      response: {
        revision: {
          id: string;
          slotId: string;
          tool: string;
          profileKey: string;
          slotCode: string;
          version: number;
          status: string;
          fixability: string;
          previousText: string;
          proposedText: string;
          diffLines: Array<{
            kind: string;
            text: string;
          }>;
          rationale: string;
          incidentSummary: string;
          ownerOptions: Array<{
            id: string;
            title: string;
            summary: string;
            recommended: boolean;
          }> | null;
          ownerRecommendation: string | null;
          ownerSelectedOption: string | null;
          ownerCustomInput: string | null;
          ownerDecidedAt: string | null;
          ownerDecidedVia: string | null;
          verificationReport: JsonObject | null;
          shadowStats: JsonObject | null;
          canaryStats: JsonObject | null;
          impactReceipt: JsonObject | null;
          createdAt: string;
          updatedAt: string;
        };
      };
    };
  };
  "/api/v1/prompt-harness/vaccines": {
    get: {
      response: {
        vaccines: Array<{
          id: string;
          listingRef: string;
          disputeRef: string;
          lostAmountPence: number | null;
          currency: string;
          rootCauseTool: string;
          rootCauseSlot: string;
          profileKey: string;
          autopsySummary: string;
          revisionId: string | null;
          verificationReport: JsonObject | null;
          status: string;
          createdAt: string;
          updatedAt: string;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/watchdog": {
    get: {
      response: {
        autoEditGuardActive: boolean;
        alerts: Array<{
          id: string;
          tool: string;
          signal: string;
          missingField: string;
          summary: string;
          healthyBaselineCount: number;
          brokenStreakCount: number;
          status: string;
          detectedAt: string;
          resolvedAt: string | null;
        }>;
      };
    };
  };
  "/api/v1/prompt-harness/watchdog/{id}/resolve": {
    post: {
      pathParams: {
        id: string;
      };
      response: {
        alert: {
          id: string;
          tool: string;
          signal: string;
          missingField: string;
          summary: string;
          healthyBaselineCount: number;
          brokenStreakCount: number;
          status: string;
          detectedAt: string;
          resolvedAt: string | null;
        };
        autoEditGuardActive: boolean;
      };
    };
  };
  "/api/v1/releases": {
    get: {
      response: {
        tools: Array<{
          tool: string;
          name: string;
          policy: string;
          activeVersion: string;
          label: string;
          line: string;
          latestPatch: string | null;
          retirementEvents: Array<{
            message: string;
            at: string;
          }>;
          releases: Array<{
            version: string;
            impact: string;
            publishedOn: string;
            notes: string;
            retiresAt: string | null;
            retired: boolean;
            active: boolean;
            skipped: boolean;
            knownIssues: Array<string>;
          }>;
          notices: Array<{
            id: string;
            kind: string;
            kindLabel: string;
            impact: string;
            affectedVersions: Array<string>;
            fixedIn: string | null;
            observed: string;
            effect: string;
            createdAt: string;
            acknowledged: {
              by: string;
              at: string;
            } | null;
          }>;
          needsAcknowledgement: Array<string>;
        }>;
        changeAt: string;
      };
    };
  };
  "/api/v1/safeguard/reviews": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        category?: string | null;
        listing?: JsonObject | null;
        images?: Array<string> | null;
        requirePhotos?: boolean | null;
        sellerNotes?: string | null;
        orbitRunId?: string | null;
        review?: boolean | null;
        faq?: boolean | null;
        rewrite?: boolean | Array<string> | null;
        modelTier?: string | null;
        listingRef?: string | null;
      };
      response: {
        id: string;
        status: string;
        reviewId: string;
        tryThis: string;
        warnings: Array<string>;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/safeguard/reviews/{id}": {
    get: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: SafeguardWorking | SafeguardDone | SafeguardFailed;
    };
  };
  "/api/v1/safeguard/reviews/{id}/answers": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body: {
        answers: Array<{
          id: string;
          answer: string;
        }>;
      };
      response: {
        id: string;
        status: string;
        reviewId: string;
        tryThis: string;
        warnings: Array<string>;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/safeguard/reviews/{id}/retry": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        status: string;
        reviewId: string;
        tryThis: string;
        warnings: Array<string>;
        testAiStub?: boolean;
      };
    };
  };
  "/api/v1/safeguard/settings": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        enabled?: boolean;
        minimumScore?: number;
        webSearch?: boolean;
        bannedItems?: Array<string>;
        instructions?: string | null;
        voice?: string | null;
        orbitDefault?: boolean;
        verdicts?: Array<{
          name: string;
          from: number;
          meaning: string;
        }>;
        categoryVerdictStarts?: Record<string, Array<number>>;
        liveEdits?: string;
      };
    };
    put: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        enabled?: boolean;
        minimumScore?: number;
        webSearch?: boolean;
        bannedItems?: Array<string>;
        instructions?: string | null;
        voice?: string | null;
        orbitDefault?: boolean;
        verdicts?: Array<{
          name: string;
          from: number;
          meaning: string;
        }> | null;
        categoryVerdictStarts?: Record<string, Array<number>> | null;
        liveEdits?: string;
      };
      response: {
        enabled?: boolean;
        minimumScore?: number;
        webSearch?: boolean;
        bannedItems?: Array<string>;
        instructions?: string | null;
        voice?: string | null;
        orbitDefault?: boolean;
        verdicts?: Array<{
          name: string;
          from: number;
          meaning: string;
        }>;
        categoryVerdictStarts?: Record<string, Array<number>>;
        liveEdits?: string;
        warnings: Array<string>;
      };
    };
  };
  "/api/v1/schema-draft": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        categories: Array<{
          category: string;
          parent: string | null;
          fieldCount: number;
          updatedAt: string;
        }>;
        comparison: {
          publishedVersion: number | null;
          message: string;
          added: Array<string>;
          changed: Array<string>;
          notInDraft: Array<string>;
        };
      };
    };
  };
  "/api/v1/schema-draft/categories/{category}": {
    put: {
      pathParams: {
        category: string;
      };
      query?: {
        parent?: string;
        marketplaceId?: string;
      };
      body: JsonObject;
      response: {
        category: string;
        parent: string | null;
        fieldCount: number;
        warnings: Array<{
          category?: string;
          path: string;
          problem: string;
          tryThis: string;
        }>;
      };
    };
    get: {
      pathParams: {
        category: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: JsonObject;
    };
    delete: {
      pathParams: {
        category: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: void;
    };
  };
  "/api/v1/schema-draft/export": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        categories: Array<{
          category: string;
          parent: string | null;
          raw: string;
        }>;
      };
    };
  };
  "/api/v1/schema-versions": {
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        about?: string | null;
      };
      response: {
        version: number;
        categories: Array<{
          category: string;
          parent: string | null;
          fieldCount: number;
        }>;
        warnings: Array<{
          category?: string;
          path: string;
          problem: string;
          tryThis: string;
        }>;
        about?: string;
      };
    };
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        versions: Array<{
          version: number;
          publishedAt: string;
          categoryCount: number;
        }>;
        newestCategories: Array<{
          category: string;
          parent: string | null;
        }>;
      };
    };
  };
  "/api/v1/schema-versions/{version}": {
    get: {
      pathParams: {
        version: number;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        version: number;
        publishedAt: string;
        categories: Array<{
          category: string;
          parent: string | null;
        }>;
      };
    };
  };
  "/api/v1/schema-versions/{version}/categories/{category}": {
    get: {
      pathParams: {
        version: number;
        category: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: JsonObject;
    };
  };
  "/api/v1/schema-versions/{version}/republish": {
    post: {
      pathParams: {
        version: number;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        version: number;
        publishedAt: string;
        categories: Array<{
          category: string;
          parent: string | null;
        }>;
      };
    };
  };
  "/api/v1/spend-limits": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        limits: {
          daily: number | null;
          weekly: number | null;
          monthly: number | null;
        };
        windows: Array<{
          window: string;
          limitCredits: number | null;
          limitMills: number | null;
          reservedCredits: number;
          reservedMills: number;
          usedCredits: number;
          usedMills: number;
          remainingCredits: number | null;
          share: number | null;
          exceeded: boolean;
          periodStart: string;
        }>;
      };
    };
    put: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        daily?: string | number | null;
        weekly?: string | number | null;
        monthly?: string | number | null;
        limits?: {
          daily?: string | number | null;
          weekly?: string | number | null;
          monthly?: string | number | null;
        };
      };
      response: {
        limits: {
          daily: number | null;
          weekly: number | null;
          monthly: number | null;
        };
        windows: Array<{
          window: string;
          limitCredits: number | null;
          limitMills: number | null;
          reservedCredits: number;
          reservedMills: number;
          usedCredits: number;
          usedMills: number;
          remainingCredits: number | null;
          share: number | null;
          exceeded: boolean;
          periodStart: string;
        }>;
      };
    };
  };
  "/api/v1/usage": {
    get: {
      query?: {
        keyKind?: string;
        from?: string;
        to?: string;
        marketplaceId?: string;
      };
      response: {
        key: {
          kind: string;
        };
        marketplaceId: string | null;
        balance: {
          mills: number;
          credits: number;
          reservedCredits: number;
          monthlyAllowanceCredits: number;
          overdraftCredits: number;
          unlimited: boolean;
        };
        millsPerCredit: number;
        prices: Array<{
          tool: string;
          use: string;
          mills: number;
          credits: number;
          ultraFastCredits: number | null;
          pcificCredits?: number;
        }>;
        spendLimits: {
          limits: {
            daily: number | null;
            weekly: number | null;
            monthly: number | null;
          };
          windows: Array<{
            window: string;
            limitCredits: number | null;
            limitMills: number | null;
            reservedCredits: number;
            reservedMills: number;
            usedCredits: number;
            usedMills: number;
            remainingCredits: number | null;
            share: number | null;
            exceeded: boolean;
            periodStart: string;
          }>;
        } | null;
        thisMonth: {
          monthStart: string;
          tools: Array<{
            tool: string;
            uses: number;
            requests: number;
            succeeded: number;
            failed: number;
            credits: number;
          }>;
        };
        testDailyCap: {
          limit: number;
          usedToday: number;
          marketplaceId: string | null;
          marketplaces?: Array<{
            marketplaceId: string;
            name: string;
            usedToday: number;
          }>;
        };
      };
    };
  };
  "/api/v1/webhooks": {
    get: {
      query?: {
        marketplaceId?: string;
      };
      response: {
        endpoints: Array<{
          id: string;
          url: string;
          test: boolean;
          events: Array<"orbit.draft_ready" | "orbit.price_ready" | "orbit.safeguard_ready" | "orbit.finished" | "orbit.failed" | "safeguard.review_finished" | "pixeltrace.capture_ready" | "pixeltrace.capture_completed" | "ask.document_changed" | "message_check.flagged" | "dispute_pack.ready" | "dispute_pack.released" | "dispute_pack.email_problem">;
          createdAt: string;
        }>;
        deletedEndpoints: Array<{
          id: string;
          url: string;
          test: boolean;
          events: Array<"orbit.draft_ready" | "orbit.price_ready" | "orbit.safeguard_ready" | "orbit.finished" | "orbit.failed" | "safeguard.review_finished" | "pixeltrace.capture_ready" | "pixeltrace.capture_completed" | "ask.document_changed" | "message_check.flagged" | "dispute_pack.ready" | "dispute_pack.released" | "dispute_pack.email_problem">;
          createdAt: string;
          deletedAt: string;
        }>;
        eventTypes: Array<string>;
      };
    };
    post: {
      query?: {
        marketplaceId?: string;
      };
      body: {
        url: string;
        test: boolean;
        events: Array<"orbit.draft_ready" | "orbit.price_ready" | "orbit.safeguard_ready" | "orbit.finished" | "orbit.failed" | "safeguard.review_finished" | "pixeltrace.capture_ready" | "pixeltrace.capture_completed" | "ask.document_changed" | "message_check.flagged" | "dispute_pack.ready" | "dispute_pack.released" | "dispute_pack.email_problem">;
      };
      response: {
        endpoint: {
          id: string;
          url: string;
          test: boolean;
          events: Array<"orbit.draft_ready" | "orbit.price_ready" | "orbit.safeguard_ready" | "orbit.finished" | "orbit.failed" | "safeguard.review_finished" | "pixeltrace.capture_ready" | "pixeltrace.capture_completed" | "ask.document_changed" | "message_check.flagged" | "dispute_pack.ready" | "dispute_pack.released" | "dispute_pack.email_problem">;
          createdAt: string;
        };
        firstCreated: boolean;
        secret: string;
      };
    };
  };
  "/api/v1/webhooks/stream": {
    get: {
      query?: {
        since?: string;
        marketplaceId?: string;
      };
      response: string;
    };
  };
  "/api/v1/webhooks/{id}": {
    get: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        id: string;
        url: string;
        test: boolean;
        events: Array<"orbit.draft_ready" | "orbit.price_ready" | "orbit.safeguard_ready" | "orbit.finished" | "orbit.failed" | "safeguard.review_finished" | "pixeltrace.capture_ready" | "pixeltrace.capture_completed" | "ask.document_changed" | "message_check.flagged" | "dispute_pack.ready" | "dispute_pack.released" | "dispute_pack.email_problem">;
        createdAt: string;
        deletedAt: string | null;
      };
    };
    put: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      body: {
        url: string;
        test: boolean;
        events: Array<"orbit.draft_ready" | "orbit.price_ready" | "orbit.safeguard_ready" | "orbit.finished" | "orbit.failed" | "safeguard.review_finished" | "pixeltrace.capture_ready" | "pixeltrace.capture_completed" | "ask.document_changed" | "message_check.flagged" | "dispute_pack.ready" | "dispute_pack.released" | "dispute_pack.email_problem">;
      };
      response: {
        endpoint: {
          id: string;
          url: string;
          test: boolean;
          events: Array<"orbit.draft_ready" | "orbit.price_ready" | "orbit.safeguard_ready" | "orbit.finished" | "orbit.failed" | "safeguard.review_finished" | "pixeltrace.capture_ready" | "pixeltrace.capture_completed" | "ask.document_changed" | "message_check.flagged" | "dispute_pack.ready" | "dispute_pack.released" | "dispute_pack.email_problem">;
          createdAt: string;
        };
      };
    };
    delete: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: void;
    };
  };
  "/api/v1/webhooks/{id}/deliveries": {
    get: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        deliveries: Array<{
          deliveryId: string;
          resentFrom: string | null;
          eventId: string;
          eventType: string;
          createdAt: string;
          status: string;
          attempts: number;
          attemptedAt: string | null;
          responseCode: number | null;
          error: string | null;
          availableAt: string | null;
        }>;
      };
    };
  };
  "/api/v1/webhooks/{id}/deliveries/{deliveryId}/resend": {
    post: {
      pathParams: {
        id: string;
        deliveryId: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        deliveryId: string;
        resentFrom: string;
        eventId: string;
        message: string;
      };
    };
  };
  "/api/v1/webhooks/{id}/rotate-secret": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        secret: string;
      };
    };
  };
  "/api/v1/webhooks/{id}/test": {
    post: {
      pathParams: {
        id: string;
      };
      query?: {
        marketplaceId?: string;
      };
      response: {
        eventId: string;
        message: string;
      };
    };
  };
}

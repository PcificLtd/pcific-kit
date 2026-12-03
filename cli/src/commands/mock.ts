import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import {
  isJsonObject,
  isJsonString,
  loadOpenApiCatalog,
  type ApiJsonObject,
  type ApiJsonValue,
  type OpenApiCatalog,
  type OpenApiOperation,
} from "../api/catalog.js";
import { redactSecrets } from "../api/run.js";
import type { CliWritableStream } from "../api/search.js";

export interface MockServerOptions {
  port?: number;
  host?: string;
  openapiPath?: string;
  onRequest?: (info: { method: string; path: string; status: number }) => void;
}

export interface MockServerHandle {
  url: string;
  port: number;
  host: string;
  server: Server;
  close: () => Promise<void>;
}

export interface MockCommandOptions {
  cwd?: string;
  plain?: boolean;
  json?: boolean;
  stdout?: CliWritableStream;
  stderr?: CliWritableStream;
  stdin?: NodeJS.ReadableStream & { isTTY?: boolean; setRawMode?: (mode: boolean) => void };
}

type TestMarker =
  | "PASS"
  | "CAUTION"
  | "BLOCK"
  | "QUESTIONS"
  | "CONFIRM"
  | "NOT_COVERED"
  | "OUT_OF_CREDITS";

const MARKER_PATTERNS: ReadonlyArray<{ marker: TestMarker; token: string }> = [
  { marker: "OUT_OF_CREDITS", token: "[PCIFIC_TEST_OUT_OF_CREDITS]" },
  { marker: "BLOCK", token: "[PCIFIC_TEST_BLOCK]" },
  { marker: "CAUTION", token: "[PCIFIC_TEST_CAUTION]" },
  { marker: "QUESTIONS", token: "[PCIFIC_TEST_QUESTIONS]" },
  { marker: "CONFIRM", token: "[PCIFIC_TEST_CONFIRM]" },
  { marker: "NOT_COVERED", token: "[PCIFIC_TEST_NOT_COVERED]" },
  { marker: "PASS", token: "[PCIFIC_TEST_PASS]" },
];

const ALL_MOCK_SCOPES = [
  "orbit",
  "safeguard",
  "ask-pcific",
  "pixel-trace",
  "checkup",
  "message-check",
  "dispute-pack",
  "settings",
  "listing-fields",
  "documents",
  "webhooks",
  "read",
  "logs",
];

function isAddressInfo(address: string | AddressInfo | null): address is AddressInfo {
  return address !== null && typeof address === "object";
}

function detectMarker(rawBody: string): TestMarker | undefined {
  for (const entry of MARKER_PATTERNS) {
    if (rawBody.includes(entry.token)) {
      return entry.marker;
    }
  }

  return undefined;
}

function readRequestBody(req: IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on("data", (chunk: Buffer) => {
      total += chunk.length;

      if (total > maxBytes) {
        reject(new Error("Request body exceeds 2 MiB mock limit."));
        req.destroy();

        return;
      }

      chunks.push(chunk);
    });

    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function parseBodyJson(raw: string): ApiJsonObject {
  if (!raw.trim()) return {};

  try {
    // SAFETY: JSON.parse returns JSON values matching ApiJsonValue.
    const parsed = JSON.parse(raw) as ApiJsonValue;

    return isJsonObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function sendJson(res: ServerResponse, status: number, payload: ApiJsonValue): number {
  const text = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(text),
    "x-request-id": randomUUID(),
    "x-pcific-mock": "1",
  });
  res.end(text);

  return status;
}

function sendSse(
  res: ServerResponse,
  frames: Array<{ event: string; data: ApiJsonValue }>,
): number {
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
    "x-request-id": randomUUID(),
    "x-pcific-mock": "1",
  });

  for (const frame of frames) {
    res.write(`event: ${frame.event}\ndata: ${JSON.stringify(frame.data)}\n\n`);
  }

  res.end();

  return 200;
}

function pathTemplateToRegex(templatePath: string): RegExp {
  const escaped = templatePath
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\\\{[^/]+\\\}/g, "[^/]+");

  return new RegExp(`^${escaped}$`);
}

function matchCatalogOperation(
  catalog: OpenApiCatalog,
  method: string,
  pathname: string,
): OpenApiOperation | undefined {
  const upperMethod = method.toUpperCase();
  const exact = catalog.byMethodPath.get(`${upperMethod} ${pathname.toLowerCase()}`);

  if (exact) return exact;

  for (const op of catalog.operations) {
    if (op.method !== upperMethod) continue;

    if (op.path.includes("{") && pathTemplateToRegex(op.path).test(pathname)) {
      return op;
    }
  }

  return undefined;
}

function wantsSse(req: IncomingMessage): boolean {
  const accept = req.headers.accept;
  const header = Array.isArray(accept) ? accept.join(",") : (accept ?? "");

  return header.toLowerCase().includes("text/event-stream");
}

function buildSafeguardFixture(reviewId: string, marker: TestMarker | undefined, body: ApiJsonObject): ApiJsonObject {
  const baseListing = isJsonObject(body.listing) ? body.listing : {};

  if (marker === "QUESTIONS") {
    return {
      reviewId,
      id: reviewId,
      status: "questions",
      release: "2.0.0",
      passed: false,
      score: 5,
      verdict: { name: "Needs seller answers", meaning: "caution" },
      questions: [
        {
          id: "q_condition",
          question: "Are there any scratches or wear not visible in the photos?",
          required: true,
        },
      ],
      sellerQuestions: [
        {
          id: "q_condition",
          question: "Are there any scratches or wear not visible in the photos?",
          required: true,
        },
      ],
      review: { summary: "Additional details are needed before approving this listing.", fixes: [] },
      listing: baseListing,
    };
  }

  if (marker === "BLOCK") {
    return {
      reviewId,
      id: reviewId,
      status: "done",
      release: "2.0.0",
      passed: false,
      score: 2,
      verdict: { name: "Block", meaning: "block" },
      review: {
        summary: "Mock Safeguard review blocked this listing because [PCIFIC_TEST_BLOCK] was present.",
        fixes: [{ field: "description", message: "Remove prohibited or misleading claims." }],
      },
      questions: [],
      sellerQuestions: [],
    };
  }

  if (marker === "CAUTION") {
    return {
      reviewId,
      id: reviewId,
      status: "done",
      release: "2.0.0",
      passed: false,
      score: 6,
      verdict: { name: "Caution", meaning: "caution" },
      review: {
        summary: "Mock Safeguard review flagged minor issues because [PCIFIC_TEST_CAUTION] was present.",
        fixes: [{ field: "description", message: "Add serial number or proof of condition." }],
      },
      questions: [],
      sellerQuestions: [],
    };
  }

  return {
    reviewId,
    id: reviewId,
    status: "done",
    release: "2.0.0",
    passed: true,
    score: 9,
    verdict: { name: "Pass", meaning: "pass" },
    review: {
      summary: "Mock Safeguard review passed cleanly.",
      fixes: [],
    },
    questions: [],
    sellerQuestions: [],
  };
}

function buildOrbitFixture(runId: string, marker: TestMarker | undefined, body: ApiJsonObject): ApiJsonObject {
  const notes = isJsonString(body.notes) ? body.notes : "Mock item";

  if (marker === "QUESTIONS") {
    return {
      runId,
      id: runId,
      status: "questions",
      processing: false,
      questions: [
        {
          id: "q_box",
          question: "Does the item include its original box and accessories?",
          required: true,
        },
      ],
      item: { title: notes.slice(0, 80) },
      pcific: { release: "2.0.0", complete: false, unfilled: ["condition"], warnings: [] },
    };
  }

  return {
    runId,
    id: runId,
    status: "listing",
    processing: false,
    item: {
      title: notes.replace(/\[PCIFIC_TEST_[A-Z_]+\]/g, "").trim() || "Mock generated listing",
      description: "Generated offline by `pcific mock`.",
      condition: "Used - Very Good",
    },
    pcific: {
      release: "2.0.0",
      category: isJsonString(body.category) ? body.category : "General",
      schemaVersion: 1,
      complete: true,
      unfilled: [],
      sources: {},
      prices: { suggested: { amount: 12500, currency: "GBP" } },
      warnings: [],
    },
  };
}

function buildAskFixture(marker: TestMarker | undefined, body: ApiJsonObject): ApiJsonObject {
  const question = isJsonString(body.question) ? body.question : "";

  if (marker === "NOT_COVERED") {
    return {
      status: "not_covered",
      answer: "This topic is not covered by the shop's published policy documents.",
      text: "This topic is not covered by the shop's published policy documents.",
      sources: [],
      quoteAvailable: false,
    };
  }

  const answer = `Mock Ask PCIFIC answer for: ${question.replace(/\[PCIFIC_TEST_[A-Z_]+\]/g, "").trim() || "buyer question"}.`;

  return {
    status: "answered",
    answer,
    text: answer,
    sources: [{ title: "Returns & Shipping Policy", quote: "30-day returns are supported on eligible orders." }],
    quoteAvailable: true,
  };
}

function buildMessageCheckFixture(marker: TestMarker | undefined, body: ApiJsonObject): ApiJsonObject {
  const text = isJsonString(body.text) ? body.text : isJsonString(body.message) ? body.message : "";
  const checkId = `chk_mock_${randomUUID().slice(0, 8)}`;
  const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();

  if (marker === "BLOCK") {
    return {
      id: checkId,
      checkId,
      verdict: "block",
      shadow: false,
      enforce: true,
      categories: ["off_platform_payment"],
      maskSpans: [],
      maskedText: "[redacted]",
      readerWarning: null,
      senderWarning: {
        title: "Message blocked",
        body: "Keep payments and contact details inside this shop so your order stays protected.",
      },
      reason: "Off-platform contact or payment attempt blocked ([PCIFIC_TEST_BLOCK]).",
      decidedBy: "test_stub",
      sentAnyway: false,
      newAccount: null,
      model: null,
      warnings: [],
    };
  }

  if (marker === "CONFIRM") {
    return {
      id: checkId,
      checkId,
      verdict: "confirm",
      shadow: false,
      enforce: false,
      categories: ["off_platform_contact"],
      maskSpans: [],
      maskedText: text,
      readerWarning: null,
      senderWarning: {
        title: "Confirm before sending",
        body: "Sharing off-platform contact details removes buyer protection. Confirm if you still want to send.",
      },
      confirmToken: `cfm_mock_${randomUUID().slice(0, 12)}`,
      confirmExpiresAt: expiresAt,
      reason: "Confirmation required before sending ([PCIFIC_TEST_CONFIRM]).",
      decidedBy: "test_stub",
      sentAnyway: false,
      newAccount: null,
      model: null,
      warnings: [],
    };
  }

  if (marker === "CAUTION") {
    return {
      id: checkId,
      checkId,
      verdict: "mask_warn",
      shadow: false,
      enforce: false,
      categories: ["contact_detail"],
      maskSpans: [],
      maskedText: text,
      readerWarning: null,
      senderWarning: {
        title: "Contact detail hidden",
        body: "For your safety, direct contact details are hidden from the recipient.",
      },
      reason: "Caution warning triggered ([PCIFIC_TEST_CAUTION]).",
      decidedBy: "test_stub",
      sentAnyway: false,
      newAccount: null,
      model: null,
      receipt: `rcpt_mock_${checkId}`,
      receiptExpiresAt: expiresAt,
      warnings: [],
    };
  }

  return {
    id: checkId,
    checkId,
    verdict: "allow",
    shadow: false,
    enforce: false,
    categories: [],
    maskSpans: [],
    maskedText: text,
    readerWarning: null,
    senderWarning: null,
    reason: "Message allowed by offline mock server.",
    decidedBy: "test_stub",
    sentAnyway: false,
    newAccount: null,
    model: null,
    receipt: `rcpt_mock_${checkId}`,
    receiptExpiresAt: expiresAt,
    warnings: [],
  };
}

export async function startMockServer(options: MockServerOptions = {}): Promise<MockServerHandle> {
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 4321;
  const catalog = loadOpenApiCatalog({ openapiPath: options.openapiPath });

  const reviews = new Map<string, ApiJsonObject>();
  const listings = new Map<string, ApiJsonObject>();
  const captures = new Map<string, ApiJsonObject>();
  const disputes = new Map<string, ApiJsonObject>();

  const server = createServer(async (req, res) => {
    const method = (req.method ?? "GET").toUpperCase();
    const parsedUrl = new URL(req.url ?? "/", `http://${host}`);
    const pathname = parsedUrl.pathname;

    const finish = (status: number): void => {
      options.onRequest?.({ method, path: pathname, status });
    };

    const authHeader = Array.isArray(req.headers.authorization)
      ? req.headers.authorization[0]
      : req.headers.authorization;

    if (authHeader && authHeader.includes("pcific_live_")) {
      finish(
        sendJson(res, 403, {
          code: "LIVE_KEY_REFUSED",
          error: "pcific mock refuses live API keys (pcific_live_*).",
          tryThis: "Send a test API key (pcific_test_...) against pcific mock.",
        }),
      );

      return;
    }

    let rawBody = "";

    if (method !== "GET" && method !== "HEAD") {
      try {
        rawBody = await readRequestBody(req);
      } catch (failure) {
        finish(
          sendJson(res, 413, {
            code: "BODY_TOO_LARGE",
            error: failure instanceof Error ? failure.message : String(failure),
            tryThis: "Send a smaller JSON payload to pcific mock.",
          }),
        );

        return;
      }
    }

    const marker = detectMarker(rawBody);

    if (marker === "OUT_OF_CREDITS") {
      finish(
        sendJson(res, 402, {
          code: "OUT_OF_CREDITS",
          error: "Mock account is out of credits ([PCIFIC_TEST_OUT_OF_CREDITS]).",
          tryThis: "Top up credits in Dashboard > Billing or remove [PCIFIC_TEST_OUT_OF_CREDITS].",
        }),
      );

      return;
    }

    const body = parseBodyJson(rawBody);

    if (method === "GET" && pathname === "/health") {
      finish(sendJson(res, 200, { ok: true, mode: "mock", operations: catalog.operations.length }));

      return;
    }

    if (method === "GET" && pathname === "/changelog.txt") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end("2026-12-03: Local offline mock server ready.\n");
      finish(200);

      return;
    }

    if (method === "GET" && (pathname === "/llms.txt" || pathname.startsWith("/docs/"))) {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end(`# PCIFIC Mock Docs (${pathname})\nOffline documentation stub.\n`);
      finish(200);

      return;
    }

    if (method === "GET" && (pathname === "/api/v1/key" || pathname === "/api/v1/me")) {
      finish(
        sendJson(res, 200, {
          id: "key_mock_1",
          name: "Offline Mock Key",
          kind: "test",
          prefix: "pcific_test_mock",
          can: ALL_MOCK_SCOPES,
          scopes: ALL_MOCK_SCOPES,
          marketplace: { id: "mp_mock_1", name: "Offline Mock Shop" },
          business: { id: "biz_mock_1", name: "Offline Mock Business" },
          expiresAt: null,
          dailyCap: { limit: 200, usedToday: 0 },
        }),
      );

      return;
    }

    if (method === "GET" && pathname === "/api/v1/usage") {
      finish(sendJson(res, 200, { credits: 10000, requests: 0, period: "30d", mode: "mock" }));

      return;
    }

    if (method === "GET" && pathname === "/api/v1/catalogue/status") {
      finish(
        sendJson(res, 200, {
          catalogue: {
            enabled: true,
            status: "published",
            version: 1,
            entryCount: 3,
            lastUpdatedAt: "2026-12-03T00:00:00Z",
          },
        }),
      );

      return;
    }

    if (method === "GET" && pathname === "/api/v1/webhooks") {
      finish(
        sendJson(res, 200, {
          endpoints: [],
          deletedEndpoints: [],
          eventTypes: ["safeguard.review_finished", "orbit.finished", "message_check.flagged", "dispute_pack.ready"],
        }),
      );

      return;
    }

    if (method === "POST" && pathname === "/api/v1/embed-sessions") {
      finish(
        sendJson(res, 201, {
          token: `emb_mock_${randomUUID().slice(0, 12)}`,
          expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
          origin: isJsonString(body.origin) ? body.origin : "http://localhost:3000",
        }),
      );

      return;
    }

    if (method === "POST" && pathname === "/api/v1/safeguard/reviews") {
      const reviewId = `rev_mock_${randomUUID().slice(0, 8)}`;
      const fixture = buildSafeguardFixture(reviewId, marker, body);
      reviews.set(reviewId, fixture);

      if (wantsSse(req)) {
        finish(
          sendSse(res, [
            { event: "status", data: { reviewId, status: "running" } },
            { event: "done", data: fixture },
          ]),
        );

        return;
      }

      finish(sendJson(res, 200, fixture));

      return;
    }

    const sgMatch = /^\/api\/v1\/safeguard\/reviews\/([^/]+)$/.exec(pathname);

    if (method === "GET" && sgMatch?.[1]) {
      const id = decodeURIComponent(sgMatch[1]);
      const stored = reviews.get(id) ?? buildSafeguardFixture(id, undefined, {});
      finish(sendJson(res, 200, stored));

      return;
    }

    if (method === "POST" && pathname === "/api/v1/listings") {
      const runId = `run_mock_${randomUUID().slice(0, 8)}`;
      const fixture = buildOrbitFixture(runId, marker, body);
      listings.set(runId, fixture);

      if (wantsSse(req)) {
        finish(
          sendSse(res, [
            { event: "status", data: { runId, status: "running" } },
            { event: "done", data: fixture },
          ]),
        );

        return;
      }

      finish(sendJson(res, 200, fixture));

      return;
    }

    const orbitMatch = /^\/api\/v1\/listings\/([^/]+)$/.exec(pathname);

    if (method === "GET" && orbitMatch?.[1]) {
      const id = decodeURIComponent(orbitMatch[1]);
      const stored = listings.get(id) ?? buildOrbitFixture(id, undefined, {});
      finish(sendJson(res, 200, stored));

      return;
    }

    if (method === "POST" && pathname === "/api/v1/ask-pcific") {
      const fixture = buildAskFixture(marker, body);

      if (wantsSse(req)) {
        finish(
          sendSse(res, [
            {
              event: "block",
              data: {
                type: "text",
                text: isJsonString(fixture.text) ? fixture.text : "",
                sources: fixture.sources ?? [],
              },
            },
            { event: "done", data: fixture },
          ]),
        );

        return;
      }

      finish(sendJson(res, 200, fixture));

      return;
    }

    if (method === "POST" && pathname === "/api/v1/message-check") {
      finish(sendJson(res, 200, buildMessageCheckFixture(marker, body)));

      return;
    }

    if (method === "POST" && pathname === "/api/v1/message-check/receipts/verify") {
      finish(sendJson(res, 200, { valid: true, checkId: "chk_mock_verified" }));

      return;
    }

    if (method === "POST" && pathname === "/api/v1/pixel-trace/captures") {
      const id = `cap_mock_${randomUUID().slice(0, 8)}`;

      const capture: ApiJsonObject = {
        id,
        captureId: id,
        code: `PT-${id.slice(-4).toUpperCase()}`,
        status: "open",
        listingId: isJsonString(body.listingId) ? body.listingId : "listing_mock",
        cameraUrl: `http://${host}:${port}/camera/${id}`,
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      };

      captures.set(id, capture);
      finish(sendJson(res, 201, capture));

      return;
    }

    const ptRetractMatch = /^\/api\/v1\/pixel-trace\/captures\/([^/]+)\/retract$/.exec(pathname);

    if (method === "POST" && ptRetractMatch?.[1]) {
      const id = decodeURIComponent(ptRetractMatch[1]);
      const existing = captures.get(id) ?? { id };
      const updated: ApiJsonObject = { ...existing, id, status: "retracted" };
      captures.set(id, updated);
      finish(sendJson(res, 200, updated));

      return;
    }

    if (method === "GET" && pathname === "/api/v1/schema-versions") {
      finish(
        sendJson(res, 200, {
          versions: [{ version: 1, publishedAt: "2026-12-03T00:00:00Z", categoryCount: 1 }],
          newestCategories: [{ category: "General", parent: null }],
        }),
      );

      return;
    }

    const schemaCatMatch = /^\/api\/v1\/schema-versions\/(\d+)\/categories\/([^/]+)$/.exec(pathname);

    if (method === "GET" && schemaCatMatch?.[2]) {
      finish(
        sendJson(res, 200, {
          type: "object",
          required: ["title", "description"],
          properties: {
            title: { type: "string", description: "Listing title" },
            description: { type: "string", description: "Listing description" },
          },
        }),
      );

      return;
    }

    if (method === "POST" && pathname === "/api/v1/dispute-pack/sales") {
      finish(
        sendJson(res, 201, {
          listing: {
            code: `LST-${randomUUID().slice(0, 6).toUpperCase()}`,
            listingRef: isJsonString(body.listingRef) ? body.listingRef : "listing_mock",
          },
          sale: { id: `sale_mock_${randomUUID().slice(0, 8)}` },
        }),
      );

      return;
    }

    if (method === "POST" && pathname === "/api/v1/dispute-pack/disputes") {
      const id = `dp_mock_${randomUUID().slice(0, 8)}`;

      const dispute: ApiJsonObject = {
        id,
        status: "ready",
        listingRef: isJsonString(body.listingRef) ? body.listingRef : "listing_mock",
        disputeId: isJsonString(body.disputeId) ? body.disputeId : "disp_mock",
        reason: isJsonString(body.reason) ? body.reason : "smoke_test",
      };

      disputes.set(id, dispute);
      finish(sendJson(res, 202, dispute));

      return;
    }

    const dpGetMatch = /^\/api\/v1\/dispute-pack\/disputes\/([^/]+)$/.exec(pathname);

    if (method === "GET" && dpGetMatch?.[1]) {
      const id = decodeURIComponent(dpGetMatch[1]);
      finish(sendJson(res, 200, disputes.get(id) ?? { id, status: "ready" }));

      return;
    }

    // Fallback: match any other operation defined in the bundled OpenAPI catalog
    const matchedOp = matchCatalogOperation(catalog, method, pathname);

    if (matchedOp) {
      finish(
        sendJson(res, method === "POST" ? 201 : 200, {
          ok: true,
          mock: true,
          operationId: matchedOp.operationId,
          method: matchedOp.method,
          path: pathname,
        }),
      );

      return;
    }

    finish(
      sendJson(res, 404, {
        code: "NOT_FOUND",
        error: `No PCIFIC mock route matches ${method} ${pathname}.`,
        tryThis: "Run `npx pcific api list` to inspect valid PCIFIC API paths.",
      }),
    );
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();

  if (!isAddressInfo(addr)) {
    throw new Error("Expected TCP AddressInfo from pcific mock server.");
  }

  return {
    url: `http://${host}:${addr.port}`,
    port: addr.port,
    host,
    server,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

const MOCK_HELP = [
  "Usage: pcific mock [--port <port>] [--host <host>] [--json] [--plain]",
  "",
  "Starts a zero-dependency local HTTP mock server backed by the bundled PCIFIC OpenAPI catalog",
  "for offline development and CI tests (PCIFIC_BASE_URL=http://127.0.0.1:4321).",
  "",
  "Deterministic test markers honored in request bodies:",
  "  [PCIFIC_TEST_PASS]            Pass / allow verdict",
  "  [PCIFIC_TEST_CAUTION]         Caution / mask_warn verdict",
  "  [PCIFIC_TEST_BLOCK]           Block verdict",
  "  [PCIFIC_TEST_QUESTIONS]       Follow-up questions state (Safeguard / Orbit)",
  "  [PCIFIC_TEST_CONFIRM]         Confirm verdict with confirmToken (Message Check)",
  "  [PCIFIC_TEST_NOT_COVERED]     Not-covered response (Ask PCIFIC)",
  "  [PCIFIC_TEST_OUT_OF_CREDITS]  HTTP 402 OUT_OF_CREDITS error",
].join("\n");

function writeOut(stream: CliWritableStream, line: string): void {
  stream.write(`${redactSecrets(line)}\n`);
}

export async function runMockCommand(
  args: string[],
  options: MockCommandOptions = {},
): Promise<number> {
  const stdout: CliWritableStream = options.stdout ?? process.stdout;
  const stderr: CliWritableStream = options.stderr ?? process.stderr;

  let port = 4321;
  let host = "127.0.0.1";
  let jsonFlag = Boolean(options.json);

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;

    if (arg === "--help" || arg === "-h") {
      writeOut(stdout, MOCK_HELP);

      return 0;
    }

    if (arg === "--json") {
      jsonFlag = true;
      continue;
    }

    if (arg === "--plain") {
      continue;
    }

    if (arg === "--port" || arg.startsWith("--port=")) {
      const value = arg.startsWith("--port=") ? arg.slice("--port=".length) : args[i + 1];

      if (!value || (!arg.startsWith("--port=") && value.startsWith("-"))) {
        const err = {
          ok: false,
          code: "MISSING_FLAG_VALUE",
          error: "Missing value for --port.",
          tryThis: "Pass a port number between 0 and 65535, for example --port 4321.",
        };

        if (jsonFlag) writeOut(stdout, JSON.stringify(err));
        else writeOut(stderr, `Error [${err.code}]: ${err.error}\nNext: ${err.tryThis}`);

        return 1;
      }

      if (!arg.startsWith("--port=")) i += 1;
      const parsedPort = Number(value);

      if (!Number.isInteger(parsedPort) || parsedPort < 0 || parsedPort > 65535) {
        const err = {
          ok: false,
          code: "INVALID_PORT",
          error: `Invalid --port value "${value}".`,
          tryThis: "Pass a whole port number between 0 and 65535, for example --port 4321.",
        };

        if (jsonFlag) writeOut(stdout, JSON.stringify(err));
        else writeOut(stderr, `Error [${err.code}]: ${err.error}\nNext: ${err.tryThis}`);

        return 1;
      }

      port = parsedPort;
      continue;
    }

    if (arg === "--host" || arg.startsWith("--host=")) {
      const value = arg.startsWith("--host=") ? arg.slice("--host=".length) : args[i + 1];

      if (!value || (!arg.startsWith("--host=") && value.startsWith("-"))) {
        const err = {
          ok: false,
          code: "MISSING_FLAG_VALUE",
          error: "Missing value for --host.",
          tryThis: "Pass a bind host such as --host 127.0.0.1.",
        };

        if (jsonFlag) writeOut(stdout, JSON.stringify(err));
        else writeOut(stderr, `Error [${err.code}]: ${err.error}\nNext: ${err.tryThis}`);

        return 1;
      }

      if (!arg.startsWith("--host=")) i += 1;
      host = value;
      continue;
    }

    const err = {
      ok: false,
      code: "UNKNOWN_FLAG",
      error: `Unknown flag "${arg}" for pcific mock.`,
      tryThis: "Run pcific mock --help to see supported options.",
    };

    if (jsonFlag) writeOut(stdout, JSON.stringify(err));
    else writeOut(stderr, `Error [${err.code}]: ${err.error}\nNext: ${err.tryThis}`);

    return 1;
  }

  let handle: MockServerHandle;

  try {
    handle = await startMockServer({
      port,
      host,
      onRequest: ({ method, path: reqPath, status }) => {
        if (jsonFlag) {
          writeOut(stdout, JSON.stringify({ method, path: reqPath, status }));
        } else {
          writeOut(stdout, `[mock] ${method} ${reqPath} -> ${status}`);
        }
      },
    });
  } catch (failure) {
    const err = {
      ok: false,
      code: "MOCK_START_FAILED",
      error: failure instanceof Error ? failure.message : String(failure),
      tryThis: "Choose a free port with --port <number> (or --port 0 for an ephemeral port).",
    };

    if (jsonFlag) writeOut(stdout, JSON.stringify(err));
    else writeOut(stderr, `Error [${err.code}]: ${err.error}\nNext: ${err.tryThis}`);

    return 1;
  }

  if (jsonFlag) {
    writeOut(stdout, JSON.stringify({ listening: true, url: handle.url, port: handle.port }));
  } else {
    writeOut(stdout, `PCIFIC offline mock server listening on ${handle.url}`);
    writeOut(stdout, `Point your app or CI tests at: PCIFIC_BASE_URL=${handle.url}`);
    writeOut(stdout, "Press Ctrl+C to stop.");
  }

  const stdin = options.stdin ?? process.stdin;

  return new Promise<number>((resolve) => {
    let closed = false;
    let onStdinData: ((chunk: string | Buffer) => void) | undefined;

    const shutdown = (): void => {
      if (closed) return;
      closed = true;
      process.off("SIGINT", shutdown);
      process.off("SIGTERM", shutdown);

      if (onStdinData) {
        stdin.off("data", onStdinData);
        stdin.pause();
      }

      void handle.close().finally(() => resolve(0));
    };

    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);

    if (stdin.isTTY) {
      onStdinData = (chunk: string | Buffer) => {
        const text = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : chunk;

        if (text.trim().toLowerCase() === "q" || text.includes("\u0003")) {
          shutdown();
        }
      };

      stdin.resume();
      stdin.setEncoding("utf8");
      stdin.on("data", onStdinData);
    }
  });
}

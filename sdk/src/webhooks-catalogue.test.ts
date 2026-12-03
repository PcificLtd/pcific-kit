import { createHmac } from "node:crypto";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  createPcificClient,
  PcificWebhookError,
  type AskPcificResponse,
  type CatalogueDraftResponse,
  type CataloguePublishResponse,
  type CatalogueStatusResponse,
  type DisputePackDisputeResponse,
  type EmbedSessionResponse,
  type JsonValue,
  type MessageCheckResponse,
  type OrbitListingResponse,
  type PcificWebhookEvent,
  type PixelTraceCaptureResponse,
  type SafeguardReviewResponse,
  type WebhookEvent,
} from "./index.js";

function jsonResponse(body: JsonValue, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function signWebhook(rawBody: string, secret: string, timestamp: number): string {
  const mac = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");

  return `t=${timestamp},v1=${mac}`;
}

describe("pcific.webhooks namespace & discriminated WebhookEvent union", () => {
  const secret = "whsec_test_secret_12345";
  const nowSec = 1_750_000_000;

  const allEventPayloads: Array<{ type: PcificWebhookEvent["type"]; resource: string; extra?: Record<string, JsonValue> }> = [
    { type: "orbit.draft_ready", resource: "orbit" },
    { type: "orbit.price_ready", resource: "orbit" },
    { type: "orbit.safeguard_ready", resource: "orbit" },
    { type: "orbit.finished", resource: "orbit" },
    { type: "orbit.failed", resource: "orbit", extra: { status: "failed", error: { code: "ORBIT_MODEL_FAILED", error: "Failed", tryThis: "Retry" } } },
    { type: "safeguard.review_finished", resource: "safeguard" },
    { type: "pixeltrace.capture_ready", resource: "pixeltrace" },
    { type: "pixeltrace.capture_completed", resource: "pixeltrace" },
    { type: "ask.document_changed", resource: "document" },
    { type: "message_check.flagged", resource: "message_check_flag" },
    { type: "dispute_pack.ready", resource: "dispute_pack", extra: { version: 1, reportUrl: "https://business.pcific.ai/r", pdfUrl: "https://business.pcific.ai/p" } },
    { type: "dispute_pack.released", resource: "dispute_pack", extra: { releaseId: "rel-1", version: 1, delivery: "pdf", pdfUrl: "https://business.pcific.ai/p" } },
    { type: "dispute_pack.email_problem", resource: "dispute_pack", extra: { emailId: "em-1", problem: "bounced", to: "seller@example.com" } },
    { type: "webhook.test", resource: "test" },
  ];

  it("parseEvent verifies signature, parses JSON, and narrows every webhook event type", async () => {
    const client = createPcificClient({ apiKey: "pcific_test_123" });

    for (const sample of allEventPayloads) {
      const payload = JSON.stringify({
        id: "evt-1",
        createdAt: "2026-12-01T10:00:00Z",
        marketplaceId: "mkt-1",
        test: true,
        type: sample.type,
        data: {
          id: "res-1",
          resource: sample.resource,
          status: "done",
          ...sample.extra,
        },
      });

      const header = signWebhook(payload, secret, nowSec);
      const event = await client.webhooks.parseEvent(payload, header, secret, { now: nowSec });

      expect(event.type).toBe(sample.type);

      // Verify TypeScript discriminated union narrowing without casts
      switch (event.type) {
        case "orbit.failed":
          expect(event.data.resource).toBe("orbit");
          expect(event.data.error?.code).toBe("ORBIT_MODEL_FAILED");
          break;
        case "dispute_pack.ready":
          expect(event.data.reportUrl).toBe("https://business.pcific.ai/r");
          expect(event.data.version).toBe(1);
          break;
        case "dispute_pack.released":
          expect(event.data.releaseId).toBe("rel-1");
          break;
        case "dispute_pack.email_problem":
          expect(event.data.emailId).toBe("em-1");
          expect(event.data.problem).toBe("bounced");
          break;
        case "message_check.flagged":
          expect(event.data.resource).toBe("message_check_flag");
          break;
        case "webhook.test":
          expect(event.data.resource).toBe("test");
          break;
        default:
          expect(event.data.id).toBe("res-1");
          break;
      }
    }
  });

  it("parseEvent throws PcificWebhookError with code and tryThis on invalid signature or payload", async () => {
    const client = createPcificClient({ apiKey: "pcific_test_123" });

    const body = JSON.stringify({
      id: "evt-1",
      createdAt: "2026-12-01T10:00:00Z",
      marketplaceId: "mkt-1",
      test: true,
      type: "webhook.test",
      data: { id: "ep-1", resource: "test", status: "test" },
    });

    await expect(
      client.webhooks.parseEvent(body, "t=1,v1=deadbeef", secret, { now: nowSec }),
    ).rejects.toSatisfy((cause: unknown) => {
      return cause instanceof PcificWebhookError && cause.code.length > 0 && cause.tryThis.length > 0;
    });

    const invalidPayload = JSON.stringify({ id: "evt-1", type: "unknown.event", data: {} });
    const validSig = signWebhook(invalidPayload, secret, nowSec);

    await expect(
      client.webhooks.parseEvent(invalidPayload, validSig, secret, { now: nowSec }),
    ).rejects.toSatisfy((cause: unknown) => {
      return (
        cause instanceof PcificWebhookError &&
        cause.code === "WEBHOOK_INVALID_PAYLOAD" &&
        cause.tryThis.length > 0
      );
    });
  });

  it("supports CRUD operations on /api/v1/webhooks and verifySignature", async () => {
    const seen: string[] = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      seen.push(`${init?.method ?? "GET"} ${url.pathname}`);

      if (init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }

      if (init?.method === "POST") {
        return jsonResponse(
          {
            endpoint: { id: "wh-1", url: "https://shop.example/wh", test: true, events: ["orbit.finished"], createdAt: "2026-12-01T00:00:00Z" },
            firstCreated: true,
            secret: "whsec_new",
          },
          201,
        );
      }

      if (init?.method === "PUT") {
        return jsonResponse({
          endpoint: { id: "wh-1", url: "https://shop.example/wh2", test: true, events: ["orbit.finished"], createdAt: "2026-12-01T00:00:00Z" },
        });
      }

      if (url.pathname === "/api/v1/webhooks/wh-1") {
        return jsonResponse({
          id: "wh-1",
          url: "https://shop.example/wh",
          test: true,
          events: ["orbit.finished"],
          createdAt: "2026-12-01T00:00:00Z",
          deletedAt: null,
        });
      }

      return jsonResponse({ endpoints: [], deletedEndpoints: [], eventTypes: ["orbit.finished"] });
    });

    const client = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });

    const listed = await client.webhooks.list();
    expect(listed.eventTypes).toEqual(["orbit.finished"]);

    const created = await client.webhooks.create({
      url: "https://shop.example/wh",
      test: true,
      events: ["orbit.finished"],
    });

    expect(created.secret).toBe("whsec_new");

    const fetched = await client.webhooks.get("wh-1");
    expect(fetched.id).toBe("wh-1");

    const updated = await client.webhooks.update("wh-1", {
      url: "https://shop.example/wh2",
      test: true,
      events: ["orbit.finished"],
    });

    expect(updated.endpoint.url).toBe("https://shop.example/wh2");

    await client.webhooks.delete("wh-1");

    const raw = '{"ok":true}';

    const sigCheck = await client.webhooks.verifySignature({
      rawBody: raw,
      signatureHeader: signWebhook(raw, secret, nowSec),
      secret,
      now: nowSec,
    });

    expect(sigCheck.valid).toBe(true);

    expect(seen).toEqual([
      "GET /api/v1/webhooks",
      "POST /api/v1/webhooks",
      "GET /api/v1/webhooks/wh-1",
      "PUT /api/v1/webhooks/wh-1",
      "DELETE /api/v1/webhooks/wh-1",
    ]);
  });
});

describe("pcific.catalogue namespace", () => {
  it("calls getStatus, getDraft, putCategory, deleteCategory, and publish on exact OpenAPI paths", async () => {
    const seen: string[] = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      seen.push(`${init?.method ?? "GET"} ${url.pathname}${url.search}`);

      if (init?.method === "DELETE") return new Response(null, { status: 204 });

      if (url.pathname === "/api/v1/catalogue/status") {
        return jsonResponse({
          catalogue: { enabled: true, status: "ready", version: 2, entryCount: 150, lastUpdatedAt: "2026-12-01T00:00:00Z" },
          message: "Ready",
        });
      }

      if (url.pathname === "/api/v1/schema-draft") {
        return jsonResponse({
          categories: [{ category: "Phones", parent: null, fieldCount: 5, updatedAt: "2026-12-01T00:00:00Z" }],
          comparison: { publishedVersion: 1, message: "Up to date", added: [], changed: [], notInDraft: [] },
        });
      }

      if (url.pathname.startsWith("/api/v1/schema-draft/categories/")) {
        return jsonResponse({ category: "Phones", parent: "Electronics", fieldCount: 5, warnings: [] });
      }

      return jsonResponse(
        { version: 2, categories: [{ category: "Phones", parent: "Electronics", fieldCount: 5 }], warnings: [], about: "Used phones" },
        201,
      );
    });

    const client = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });

    const status = await client.catalogue.getStatus();
    expect(status.catalogue.entryCount).toBe(150);

    const draft = await client.catalogue.getDraft();
    expect(draft.categories[0]?.category).toBe("Phones");

    const putRes = await client.catalogue.putCategory(
      "Phones",
      { type: "object", properties: { title: { type: "string", description: "Listing title" } } },
      { parent: "Electronics" },
    );

    expect(putRes.fieldCount).toBe(5);

    await client.catalogue.deleteCategory("Phones");

    const published = await client.catalogue.publish({ about: "Used phones" });
    expect(published.version).toBe(2);

    expect(seen).toEqual([
      "GET /api/v1/catalogue/status",
      "GET /api/v1/schema-draft",
      "PUT /api/v1/schema-draft/categories/Phones?parent=Electronics",
      "DELETE /api/v1/schema-draft/categories/Phones",
      "POST /api/v1/schema-versions",
    ]);
  });
});

describe("Compile-time response types across PcificClient", () => {
  it("provides full typed responses with zero casting on every namespace", () => {
    const client = createPcificClient({ apiKey: "pcific_test_123" });

    expectTypeOf(() => client.orbit.waitForListing("run-1")).returns.resolves.toEqualTypeOf<OrbitListingResponse>();
    expectTypeOf(() => client.safeguard.waitForReview("rev-1")).returns.resolves.toEqualTypeOf<SafeguardReviewResponse>();
    expectTypeOf(() => client.askPcific.ask({ question: "Hi" })).returns.resolves.toEqualTypeOf<AskPcificResponse>();
    expectTypeOf(() => client.messageCheck.check({ text: "Hi" })).returns.resolves.toEqualTypeOf<MessageCheckResponse>();
    expectTypeOf(() => client.pixelTrace.getCapture("cap-1")).returns.resolves.toEqualTypeOf<PixelTraceCaptureResponse>();
    expectTypeOf(() => client.disputePack.getDispute("dp-1")).returns.resolves.toEqualTypeOf<DisputePackDisputeResponse>();
    expectTypeOf(() => client.disputePack.getDisputePdf("dp-1")).returns.resolves.toEqualTypeOf<Uint8Array>();
    expectTypeOf(() => client.embed.createSession({ origin: "https://shop.example", tools: ["orbit"] })).returns.resolves.toEqualTypeOf<EmbedSessionResponse>();
    expectTypeOf(() => client.catalogue.getStatus()).returns.resolves.toEqualTypeOf<CatalogueStatusResponse>();
    expectTypeOf(() => client.catalogue.getDraft()).returns.resolves.toEqualTypeOf<CatalogueDraftResponse>();
    expectTypeOf(() => client.catalogue.publish()).returns.resolves.toEqualTypeOf<CataloguePublishResponse>();
    expectTypeOf(() => client.messageCheck.check({ text: "Hi" }, { failOpen: true })).returns.resolves.toEqualTypeOf<MessageCheckResponse | null>();
    expectTypeOf(() => client.disputePack.getDisputePdf("dp-1", undefined, { failOpen: true })).returns.resolves.toEqualTypeOf<Uint8Array | null>();
    expectTypeOf<WebhookEvent>().toEqualTypeOf<PcificWebhookEvent>();

    // Ensure SafeguardReviewResponse exposes typed fields directly without casting
    type CheckSafeguardFields = SafeguardReviewResponse extends {
      status: "working" | "done" | "failed";
      score?: number;
      verdict?: { name?: string; meaning?: string };
      review?: { summary?: string };
      rewrite?: Array<{ field: string; before: JsonValue; after: JsonValue }>;
    }
      ? true
      : never;

    const safeguardTyped: CheckSafeguardFields = true;
    expect(safeguardTyped).toBe(true);
  });
});

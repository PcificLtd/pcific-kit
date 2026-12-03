import { describe, expect, it, vi } from "vitest";
import {
  createPcificClient,
  parseSseStream,
  PcificApiError,
  PcificConfigError,
  resolvePcificAuth,
  type JsonObject,
  type JsonValue,
} from "./index.js";

function isStringBody(value: BodyInit | null | undefined): value is string {
  return typeof value === "string";
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  return copy.buffer;
}

function jsonResponse(body: JsonValue, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function sseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }

      controller.close();
    },
  });

  return new Response(stream, {
    status,
    headers: { "content-type": "text/event-stream" },
  });
}

async function verifySignatureHeader(
  header: string,
  secret: string,
  method: string,
  url: string,
  bodyBytes: Uint8Array,
): Promise<{ timestamp: number; valid: boolean }> {
  const match = /^t=(\d+),v1=([0-9a-f]{64})$/u.exec(header);

  if (!match) return { timestamp: 0, valid: false };
  const timestamp = Number(match[1]);
  const parsed = new URL(url);
  const prefix = new TextEncoder().encode(`${timestamp}.${method.toUpperCase()}.${parsed.pathname}${parsed.search}.`);
  const payload = new Uint8Array(prefix.length + bodyBytes.length);
  payload.set(prefix, 0);
  payload.set(bodyBytes, prefix.length);

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const sig = Buffer.from(await crypto.subtle.sign("HMAC", key, toArrayBuffer(payload))).toString("hex");

  return { timestamp, valid: sig === match[2] };
}

describe("resolvePcificAuth", () => {
  it("defaults to test outside production and treats empty PCIFIC_MODE as unset", () => {
    const warn = vi.fn();

    const resolved = resolvePcificAuth({
      env: {
        NODE_ENV: "development",
        PCIFIC_MODE: "",
        PCIFIC_TEST_KEY: "pcific_test_abc",
        PCIFIC_LIVE_KEY: "pcific_live_xyz",
      },
      warn,
    });

    expect(resolved).toEqual({
      apiKey: "pcific_test_abc",
      mode: "test",
      source: "PCIFIC_TEST_KEY",
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it("defaults to live in production without warning", () => {
    const warn = vi.fn();

    const resolved = resolvePcificAuth({
      env: {
        NODE_ENV: "production",
        PCIFIC_LIVE_KEY: "pcific_live_prod",
      },
      warn,
    });

    expect(resolved).toEqual({
      apiKey: "pcific_live_prod",
      mode: "live",
      source: "PCIFIC_LIVE_KEY",
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns when live mode is active outside production", () => {
    const warn = vi.fn();

    const resolved = resolvePcificAuth({
      env: {
        NODE_ENV: "development",
        PCIFIC_MODE: "live",
        PCIFIC_LIVE_KEY: "pcific_live_dev",
      },
      warn,
    });

    expect(resolved.apiKey).toBe("pcific_live_dev");
    expect(resolved.mode).toBe("live");
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toContain("PCIFIC_LIVE_KEY");
  });

  it("throws PcificConfigError naming the exact missing env var", () => {
    expect(() =>
      resolvePcificAuth({
        env: { NODE_ENV: "development" },
      }),
    ).toThrow(PcificConfigError);

    expect(() =>
      resolvePcificAuth({
        env: { NODE_ENV: "development" },
      }),
    ).toThrow(/PCIFIC_TEST_KEY/u);

    expect(() =>
      resolvePcificAuth({
        mode: "live",
        env: { NODE_ENV: "production" },
      }),
    ).toThrow(/PCIFIC_LIVE_KEY/u);
  });
});

describe("HTTP core: retries, Idempotency-Key, signing, and errors", () => {
  it("retries 429 (honouring Retry-After) and 503 with same Idempotency-Key and fresh PCIFIC-Signature", async () => {
    const sleeps: number[] = [];
    let currentNow = 1700000000;
    const seenHeaders: Array<{ idempotency: string | null; signature: string | null; body: Uint8Array }> = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);

      const rawBody =
        init?.body instanceof Uint8Array
          ? init.body
          : isStringBody(init?.body)
            ? new TextEncoder().encode(init.body)
            : new Uint8Array();

      seenHeaders.push({
        idempotency: headers.get("idempotency-key"),
        signature: headers.get("pcific-signature"),
        body: rawBody,
      });

      const attempt = seenHeaders.length;

      if (attempt === 1) {
        return jsonResponse(
          { error: "Rate limited", code: "RATE_LIMITED", tryThis: "Wait", where: "/api/v1/listings", retryable: true, requestId: "req-1" },
          429,
          { "Retry-After": "2" },
        );
      }

      if (attempt === 2) {
        return jsonResponse(
          { error: "Unavailable", code: "BACKEND_UNAVAILABLE", tryThis: "Retry", where: "/api/v1/listings", retryable: true, requestId: "req-2" },
          503,
        );
      }

      return jsonResponse({ id: "run-1", runId: "run-1", status: "working", processing: true }, 202);
    });

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      signingSecret: "sign_secret_abc",
      fetch: mockFetch,
      sleep: async (ms) => {
        sleeps.push(ms);
        currentNow += Math.max(1, Math.ceil(ms / 1000));
      },
      now: () => currentNow * 1000,
      random: () => 0.5,
      baseDelayMs: 100,
    });

    const res = await client.orbit.createListing({ notes: "iPhone 13 128GB" });
    expect(res.runId).toBe("run-1");
    expect(seenHeaders).toHaveLength(3);
    expect(sleeps[0]).toBe(2000); // Retry-After: 2 seconds

    // Idempotency-Key generated once and reused identically on all 3 attempts
    expect(seenHeaders[0].idempotency).toBeTruthy();
    expect(seenHeaders[1].idempotency).toBe(seenHeaders[0].idempotency);
    expect(seenHeaders[2].idempotency).toBe(seenHeaders[0].idempotency);

    // PCIFIC-Signature is valid on every attempt and uses a fresh timestamp each time
    const url = "https://business.pcific.ai/api/v1/listings";
    const s1 = await verifySignatureHeader(seenHeaders[0].signature!, "sign_secret_abc", "POST", url, seenHeaders[0].body);
    const s2 = await verifySignatureHeader(seenHeaders[1].signature!, "sign_secret_abc", "POST", url, seenHeaders[1].body);
    const s3 = await verifySignatureHeader(seenHeaders[2].signature!, "sign_secret_abc", "POST", url, seenHeaders[2].body);
    expect(s1.valid).toBe(true);
    expect(s2.valid).toBe(true);
    expect(s3.valid).toBe(true);
    expect(s2.timestamp).toBeGreaterThan(s1.timestamp);
    expect(s3.timestamp).toBeGreaterThan(s2.timestamp);
  });

  it("signs exact multipart FormData bytes and preserves boundary Content-Type header", async () => {
    let capturedUrl = "";
    let capturedHeaders = new Headers();
    let capturedBody: Uint8Array = new Uint8Array();

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedHeaders = new Headers(init?.headers);

      if (init?.body instanceof Uint8Array) {
        capturedBody = new Uint8Array(init.body);
      } else if (init?.body instanceof ArrayBuffer) {
        capturedBody = new Uint8Array(init.body);
      }

      return jsonResponse({ images: [{ id: "img-1", width: 800, height: 600 }] }, 200);
    });

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      signingSecret: "mp_secret_999",
      fetch: mockFetch,
      now: () => 1700001000 * 1000,
    });

    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const uploaded = await client.images.upload([{ data: bytes, filename: "front.jpg", contentType: "image/jpeg" }]);
    expect(uploaded.images[0].id).toBe("img-1");

    const contentType = capturedHeaders.get("content-type") ?? "";
    expect(contentType).toMatch(/^multipart\/form-data;\s*boundary=/u);

    const verified = await verifySignatureHeader(
      capturedHeaders.get("pcific-signature")!,
      "mp_secret_999",
      "POST",
      capturedUrl,
      capturedBody,
    );

    expect(verified.valid).toBe(true);
    expect(new TextDecoder().decode(capturedBody)).toContain('filename="front.jpg"');
  });

  it("throws typed PcificApiError on 4xx without retrying", async () => {
    const mockFetch = vi.fn(async () =>
      jsonResponse(
        {
          error: "category is missing.",
          code: "CATEGORY_REQUIRED",
          where: "/category",
          tryThis: "Send category.",
          retryable: false,
          requestId: "req-400",
          problems: [{ path: "/category", problem: "missing", tryThis: "Add category" }],
        },
        400,
      ),
    );

    const client = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });
    let thrown: unknown;

    try {
      await client.safeguard.createReview({ listing: { title: "Phone" } });
    } catch (error) {
      thrown = error;
    }

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(thrown).toBeInstanceOf(PcificApiError);

    if (!(thrown instanceof PcificApiError)) {
      throw new Error("Expected PcificApiError");
    }

    expect(thrown.status).toBe(400);
    expect(thrown.code).toBe("CATEGORY_REQUIRED");
    expect(thrown.error).toBe("category is missing.");
    expect(thrown.tryThis).toBe("Send category.");
    expect(thrown.requestId).toBe("req-400");
    expect(thrown.problems).toHaveLength(1);
  });
});

describe("aiNotice caching", () => {
  it("explicitly caches empty string '' without treating it as a cache miss", async () => {
    const mockFetch = vi.fn(async () =>
      jsonResponse({
        name: "Bramble Phones",
        language: null,
        voice: "standard",
        aiNotice: "",
        aiNoticeIsStandard: false,
      }),
    );

    const client = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });
    const first = await client.getAiNotice();
    const second = await client.getAiNotice();

    expect(first).toBe("");
    expect(second).toBe("");
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // forceRefresh fetches again
    await client.getAiNotice({ forceRefresh: true });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});

describe("parseSseStream & native SSE + polling helpers", () => {
  it("parses SSE frames split across chunk boundaries and multi-byte UTF-8", async () => {
    const encoder = new TextEncoder();
    const full = encoder.encode('event: status\ndata: {"status":"working","price":"£315"}\n\n: keepalive\n\nevent: done\ndata: {"status":"listing"}\n\n');
    // Slice right through the middle of the 2-byte £ character!
    const poundIdx = full.indexOf(0xc2);

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(full.slice(0, poundIdx + 1));
        controller.enqueue(full.slice(poundIdx + 1, poundIdx + 15));
        controller.enqueue(full.slice(poundIdx + 15));
        controller.close();
      },
    });

    const frames = [];

    for await (const frame of parseSseStream<JsonObject>(stream)) {
      frames.push(frame);
    }

    expect(frames).toHaveLength(2);
    expect(frames[0].event).toBe("status");
    expect(frames[0].data).toEqual({ status: "working", price: "£315" });
    expect(frames[1].event).toBe("done");
    expect(frames[1].data).toEqual({ status: "listing" });
  });

  it("streams Orbit listing via Accept: text/event-stream and resolves waitForListing", async () => {
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("accept")).toBe("text/event-stream");

      return sseResponse([
        'event: status\ndata: {"id":"run-9","runId":"run-9","status":"working","processing":true}\n\n',
        'event: done\ndata: {"id":"run-9","runId":"run-9","status":"listing","processing":false,"item":{"title":"iPhone 13"}}\n\n',
      ]);
    });

    const client = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });
    const final = await client.orbit.waitForListing("run-9");
    expect(final.status).toBe("listing");
    expect(final.runId).toBe("run-9");
  });

  it("streams Ask PCIFIC answer chunks via askStream", async () => {
    const mockFetch = vi.fn(async () =>
      sseResponse([
        'event: text\ndata: {"type":"text","text":"Yes, within 30 days."}\n\n',
        'event: done\ndata: {"status":"answered","answer":"Yes, within 30 days."}\n\n',
      ]),
    );

    const client = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });
    const events = [];

    for await (const ev of client.askPcific.askStream({ question: "Can I return this?" })) {
      events.push(ev);
    }

    expect(events.map((e) => e.event)).toEqual(["text", "done"]);
  });
});

describe("Canonical contract payloads across tools", () => {
  it("sends canonical text for Message Check and Dispute Pack messages, and minor-unit price for Dispute Pack sales", async () => {
    const calls: Array<{ method: string; url: string; body: JsonValue | BodyInit | null | undefined; contentType: string | null }> = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const url = String(input);
      const contentType = headers.get("content-type");
      let parsedBody: JsonValue | BodyInit | null | undefined = null;

      if (isStringBody(init?.body)) {
        // SAFETY: Test mock only parses JSON bodies sent by the SDK.
        parsedBody = JSON.parse(init.body) as JsonValue;
      } else if (init?.body instanceof Uint8Array && contentType?.includes("application/json")) {
        // SAFETY: Test mock only parses JSON bodies sent by the SDK.
        parsedBody = JSON.parse(new TextDecoder().decode(init.body)) as JsonValue;
      } else {
        parsedBody = init?.body;
      }

      calls.push({ method: init?.method ?? "GET", url, body: parsedBody, contentType });

      if (url.endsWith("/pdf")) {
        return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
          status: 200,
          headers: { "content-type": "application/pdf" },
        });
      }

      return jsonResponse({ ok: true });
    });

    const client = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });

    await client.messageCheck.check({ text: "Hi there", conversationId: "c1" });
    await client.disputePack.recordSale({
      listingRef: "sku-1",
      buyerId: "buyer-1",
      orderId: "ord-1",
      soldAt: "2026-11-10T09:30:00Z",
      price: { amount: 64900, currency: "GBP" },
    });
    await client.disputePack.recordMessage({
      listingRef: "sku-1",
      buyerId: "buyer-1",
      role: "buyer",
      messageId: "m-1",
      sentAt: "2026-11-10T09:35:00Z",
      text: "Is the charger included?",
    });
    const pdf = await client.disputePack.getDisputePdf("disp-1");
    await client.pixelTrace.checkPhoto({
      data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
      contentType: "image/png",
    });

    expect(calls[0].url).toBe("https://business.pcific.ai/api/v1/message-check");
    expect(calls[0].body).toEqual({ text: "Hi there", conversationId: "c1" });

    expect(calls[1].url).toBe("https://business.pcific.ai/api/v1/dispute-pack/sales");
    expect(calls[1].body).toMatchObject({ price: { amount: 64900, currency: "GBP" } });

    expect(calls[2].url).toBe("https://business.pcific.ai/api/v1/dispute-pack/messages");
    expect(calls[2].body).toMatchObject({ text: "Is the charger included?" });

    expect(pdf).toBeInstanceOf(Uint8Array);
    expect(Array.from(pdf)).toEqual([0x25, 0x50, 0x44, 0x46]);

    expect(calls[4].url).toBe("https://business.pcific.ai/api/v1/pixel-trace/check");
    expect(calls[4].contentType).toBe("image/png");
  });

  it("exercises remaining orbit, safeguard, pixelTrace, messageCheck, disputePack, embed, and account methods", async () => {
    const seen: Array<{ method: string; path: string; accept: string | null }> = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      seen.push({ method: init?.method ?? "GET", path: `${url.pathname}${url.search}`, accept: headers.get("accept") });

      if (headers.get("accept") === "text/event-stream") {
        return sseResponse([
          'event: status\ndata: {"id":"rev-1","reviewId":"rev-1","status":"working"}\n\n',
          'event: done\ndata: {"id":"rev-1","reviewId":"rev-1","status":"done","score":9}\n\n',
        ]);
      }

      if (url.pathname === "/api/v1/listings/run-poll") {
        const pollCalls = seen.filter((entry) => entry.path === "/api/v1/listings/run-poll").length;

        return jsonResponse(
          pollCalls === 1
            ? { id: "run-poll", runId: "run-poll", status: "working", processing: true }
            : { id: "run-poll", runId: "run-poll", status: "listing", processing: false },
        );
      }

      return jsonResponse({ ok: true, id: "id-1", status: "done" });
    });

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: mockFetch,
      sleep: async () => {},
    });

    // Orbit follow-up + poll mode
    const polled = await client.orbit.waitForListing("run-poll", { mode: "poll", pollIntervalMs: 10 });
    expect(polled.status).toBe("listing");
    await client.orbit.answerQuestions("run-1", [{ id: "q1", answer: "128GB" }]);
    await client.orbit.retry("run-1");
    await client.orbit.cancel("run-1");
    await client.orbit.publish("run-1");
    await client.orbit.check("run-1");
    await client.orbit.submitEdits("run-1", { title: "Updated" });
    await client.orbit.chat("run-1", { message: "Make it shorter" });

    // Safeguard SSE + follow-up
    const review = await client.safeguard.waitForReview({ category: "Phones", listing: { title: "Phone" } });
    expect(review.status).toBe("done");
    await client.safeguard.getReview("rev-1");
    await client.safeguard.answerQuestions("rev-1", [{ id: "q1", answer: "92%" }]);
    await client.safeguard.retry("rev-1");

    // Ask PCIFIC JSON
    await client.askPcific.ask({ question: "Warranty?" });

    // PixelTrace full lifecycle
    await client.pixelTrace.createCapture({ listingId: "l-1" });
    await client.pixelTrace.getCapture("cap-1");
    await client.pixelTrace.completeCapture("cap-1", { listingUrl: "https://shop.example/1" });
    await client.pixelTrace.publishCapture("cap-1");
    await client.pixelTrace.retractCapture("cap-1");
    await client.pixelTrace.getCertificate("PCF-IMG-AAA-BBB");

    // Message Check
    await client.messageCheck.present({ conversationId: "c1", messages: [{ id: "m1", text: "Hi" }] });
    await client.messageCheck.verifyReceiptOnline({ receipt: "mcr1.x", text: "Hi", conversationId: "c1", senderId: "u1" });
    await client.messageCheck.getPolicy();
    await client.messageCheck.updatePolicy({ shadowMode: true });
    await client.messageCheck.listFlags({ verdict: "block", limit: 10 });
    await client.messageCheck.reviewFlag("flag-1", "correct");

    // Dispute Pack multipart + JSON
    await client.disputePack.pushListing({
      listingRef: "sku-1",
      listing: { title: "Phone" },
      occurredAt: "2026-11-01T09:00:00Z",
      photos: [new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }), new ArrayBuffer(4)],
    });
    await client.disputePack.captureListing({ listingRef: "sku-1", url: "https://shop.example/1" });
    await client.disputePack.recordTracking({ orderId: "ord-1", carrier: "DPD", trackingNumber: "TRK-1" });
    await client.disputePack.createDispute({
      listingRef: "sku-1",
      buyerId: "b-1",
      orderId: "ord-1",
      disputeId: "d-1",
      reason: "item_not_as_described",
    });
    await client.disputePack.getDispute("dp-1", { version: 1 });
    await client.disputePack.releaseDispute("dp-1", { format: "pdf", sections: ["summary"] });

    // Embed + Account
    await client.embed.createSession({ origin: "https://shop.example", tools: ["orbit"] });
    await client.account.getKey();
    await client.account.getMe();
    await client.account.getUsage({ keyKind: "test" });
    await client.account.listMarketplaces();
    await client.account.getSettings();
    await client.account.updateSettings({ aiNotice: "" });

    expect(seen.map((s) => `${s.method} ${s.path}`)).toContain("POST /api/v1/listings/run-1/answers");
    expect(seen.map((s) => `${s.method} ${s.path}`)).toContain("POST /api/v1/listings/run-1/edits");
    expect(seen.map((s) => `${s.method} ${s.path}`)).toContain("POST /api/v1/safeguard/reviews");
    expect(seen.map((s) => `${s.method} ${s.path}`)).toContain("POST /api/v1/pixel-trace/captures/cap-1/complete");
    expect(seen.map((s) => `${s.method} ${s.path}`)).toContain("GET /api/v1/message-check/flags?verdict=block&limit=10");
    expect(seen.map((s) => `${s.method} ${s.path}`)).toContain("POST /api/v1/dispute-pack/listings");
    expect(seen.map((s) => `${s.method} ${s.path}`)).toContain("POST /api/v1/embed-sessions");
    expect(seen.map((s) => `${s.method} ${s.path}`)).toContain("GET /api/v1/me");
  });

  it("retries network failures and honours HTTP-date Retry-After headers", async () => {
    const sleeps: number[] = [];
    const nowMs = Date.parse("2026-12-01T12:00:00Z");
    let attempt = 0;

    const mockFetch = vi.fn(async () => {
      attempt += 1;

      if (attempt === 1) throw new TypeError("fetch failed");

      if (attempt === 2) {
        return jsonResponse({ error: "Slow down", code: "RATE_LIMITED", tryThis: "Wait" }, 429, {
          "Retry-After": "Tue, 01 Dec 2026 12:00:05 GMT",
        });
      }

      return jsonResponse({ id: "key-1", kind: "test" });
    });

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: mockFetch,
      now: () => nowMs,
      random: () => 0,
      baseDelayMs: 50,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    const key = await client.account.getKey();
    expect(key.id).toBe("key-1");
    expect(sleeps).toEqual([50, 5000]);
  });
});

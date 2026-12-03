import { describe, expect, it, vi } from "vitest";
import {
  createAskPcificHandler,
  createEmbedSessionHandler,
  createOrbitHandler,
  createSafeguardHandler,
} from "./handlers.js";
import { createPcificClient, type JsonValue } from "./index.js";
import { isJsonObject, isString, parseJsonValue } from "./json.js";

function jsonResponse(body: JsonValue, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function sseResponse(chunks: string[]): Response {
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
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

describe("@pcific/sdk/handlers - createEmbedSessionHandler", () => {
  it("requires getUser at the TypeScript type level", () => {
    const pcific = createPcificClient({ apiKey: "pcific_test_123" });

    // @ts-expect-error getUser is a required property on EmbedSessionHandlerOptions
    const createWithoutAuth = () => createEmbedSessionHandler({ pcific });
    expect(createWithoutAuth).toBeInstanceOf(Function);
  });

  it("returns 401 when getUser returns null", async () => {
    const pcific = createPcificClient({ apiKey: "pcific_test_123", fetch: vi.fn() });

    const handler = createEmbedSessionHandler({
      pcific,
      getUser: () => null,
      appOrigin: "https://shop.example",
    });

    const res = await handler(
      new Request("https://shop.example/api/pcific/session", {
        method: "POST",
        headers: { origin: "https://shop.example", "content-type": "application/json" },
        body: JSON.stringify({ tools: ["orbit"] }),
      }),
    );

    expect(res.status).toBe(401);
  });

  it("enforces appOrigin / same-origin check and rejects disallowed tools", async () => {
    const pcific = createPcificClient({ apiKey: "pcific_test_123", fetch: vi.fn() });

    const handler = createEmbedSessionHandler({
      pcific,
      getUser: () => ({ id: "user_42" }),
      appOrigin: "https://shop.example",
      allowedTools: ["orbit", "safeguard"],
    });

    const badOrigin = await handler(
      new Request("https://shop.example/api/pcific/session", {
        method: "POST",
        headers: { origin: "https://evil.example", "content-type": "application/json" },
        body: JSON.stringify({ tools: ["orbit"] }),
      }),
    );

    expect(badOrigin.status).toBe(403);

    const badTool = await handler(
      new Request("https://shop.example/api/pcific/session", {
        method: "POST",
        headers: { origin: "https://shop.example", "content-type": "application/json" },
        body: JSON.stringify({ tools: ["message-check"] }),
      }),
    );

    expect(badTool.status).toBe(400);
  });

  it("mints an embed session using server-verified user identity and hides upstream errors", async () => {
    let sentBody: unknown;

    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyBytes = init?.body instanceof Uint8Array ? init.body : new Uint8Array();
      sentBody = JSON.parse(new TextDecoder().decode(bodyBytes));

      return jsonResponse(
        {
          session: "emb_tok_123",
          origin: "https://shop.example",
          tools: ["message-check"],
          test: true,
          marketplaceId: "mkt-1",
          expiresAt: "2026-12-01T11:00:00Z",
          warnings: [],
        },
        201,
      );
    });

    const pcific = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });

    const handler = createEmbedSessionHandler({
      pcific,
      getUser: () => ({ id: "real_user_99", completedOrders: 5 }),
      getChatContext: (_req, { conversationId }) => ({
        conversationId: conversationId ?? "conv_1",
        orderPlaced: false,
      }),
      appOrigin: "https://shop.example",
      allowedTools: ["message-check"],
    });

    const res = await handler(
      new Request("https://shop.example/api/pcific/session", {
        method: "POST",
        headers: { origin: "https://shop.example", "content-type": "application/json" },
        body: JSON.stringify({
          tools: ["message-check"],
          chat: { conversationId: "conv_1", orderPlaced: true, sender: { id: "spoofed_id" } },
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ session: "emb_tok_123" });
    expect(sentBody).toMatchObject({
      origin: "https://shop.example",
      tools: ["message-check"],
      chat: {
        conversationId: "conv_1",
        orderPlaced: false,
        sender: { id: "real_user_99", completedOrders: 5 },
      },
    });

    // Upstream failure returns safe translated copy without leaking upstream host/JSON
    const failingClient = createPcificClient({
      apiKey: "pcific_test_123",
      maxRetries: 0,
      fetch: vi.fn(async () =>
        jsonResponse(
          {
            error: "Out of credits at https://business.pcific.ai",
            code: "OUT_OF_CREDITS",
            tryThis: "Top up",
            retryable: false,
          },
          402,
        ),
      ),
    });

    const failHandler = createEmbedSessionHandler({
      pcific: failingClient,
      getUser: () => ({ id: "user_1" }),
      appOrigin: "https://shop.example",
    });

    const errRes = await failHandler(
      new Request("https://shop.example/api/pcific/session", {
        method: "POST",
        headers: { origin: "https://shop.example", "content-type": "application/json" },
        body: JSON.stringify({ tools: ["orbit"] }),
      }),
    );

    expect(errRes.status).toBeGreaterThanOrEqual(400);
    const errText = await errRes.text();
    expect(errText).not.toContain("business.pcific.ai");
    expect(errText).not.toContain("OUT_OF_CREDITS");
  });

  it("never trusts browser-supplied chat.orderPlaced and enforces conversation access via getChatContext", async () => {
    const mockFetch = vi.fn(async () =>
      jsonResponse(
        {
          session: "emb_tok_chat",
          origin: "https://shop.example",
          tools: ["message-check"],
          test: true,
          marketplaceId: "mkt-1",
          expiresAt: "2026-12-01T11:00:00Z",
          warnings: [],
        },
        201,
      ),
    );

    const pcific = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });

    // Denies access when getChatContext returns null (user does not belong to conversation)
    const deniedHandler = createEmbedSessionHandler({
      pcific,
      getUser: () => ({ id: "user_1" }),
      getChatContext: () => null,
      appOrigin: "https://shop.example",
      allowedTools: ["message-check"],
    });

    const deniedRes = await deniedHandler(
      new Request("https://shop.example/api/pcific/session", {
        method: "POST",
        headers: { origin: "https://shop.example", "content-type": "application/json" },
        body: JSON.stringify({
          tools: ["message-check"],
          chat: { conversationId: "other_users_conv", orderPlaced: true },
        }),
      }),
    );

    expect(deniedRes.status).toBe(403);
    const deniedBody = await deniedRes.json();
    expect(deniedBody).toMatchObject({ error: expect.any(String), tryThis: expect.any(String) });
    expect(deniedBody.tryThis.length).toBeGreaterThan(10);
    expect(mockFetch).not.toHaveBeenCalled();

    // Rejects message-check session if getChatContext was not configured
    const unconfiguredHandler = createEmbedSessionHandler({
      pcific,
      getUser: () => ({ id: "user_1" }),
      appOrigin: "https://shop.example",
      allowedTools: ["message-check"],
    });

    const unconfiguredRes = await unconfiguredHandler(
      new Request("https://shop.example/api/pcific/session", {
        method: "POST",
        headers: { origin: "https://shop.example", "content-type": "application/json" },
        body: JSON.stringify({
          tools: ["message-check"],
          chat: { conversationId: "conv_1", orderPlaced: true },
        }),
      }),
    );

    expect(unconfiguredRes.status).toBe(500);
    const unconfiguredBody = await unconfiguredRes.json();
    expect(unconfiguredBody.tryThis).toContain("getChatContext");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("does not combine message-check with other tools by default (True ZDR compatibility)", async () => {
    const sentBodies: unknown[] = [];

    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyBytes = init?.body instanceof Uint8Array ? init.body : new Uint8Array();
      sentBodies.push(JSON.parse(new TextDecoder().decode(bodyBytes)));

      return jsonResponse(
        {
          session: "emb_tok_zdr",
          origin: "https://shop.example",
          tools: ["orbit", "safeguard", "ask-pcific", "pixel-trace"],
          test: true,
          marketplaceId: "mkt-1",
          expiresAt: "2026-12-01T11:00:00Z",
          warnings: [],
        },
        201,
      );
    });

    const pcific = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });

    // Default config without getChatContext: omits message-check when body.tools is omitted
    const defaultHandler = createEmbedSessionHandler({
      pcific,
      getUser: () => ({ id: "user_1" }),
      appOrigin: "https://shop.example",
    });

    const defaultRes = await defaultHandler(
      new Request("https://shop.example/api/pcific/session", {
        method: "POST",
        headers: { origin: "https://shop.example", "content-type": "application/json" },
        body: JSON.stringify({ chat: { conversationId: "ignored", orderPlaced: true } }),
      }),
    );

    expect(defaultRes.status).toBe(200);
    expect(sentBodies[0]).toEqual({
      origin: "https://shop.example",
      tools: ["orbit", "safeguard", "ask-pcific", "pixel-trace"],
    });

    // Mixed allowedTools (message-check + other tools): omitting body.tools returns 400 with next step
    const mixedHandler = createEmbedSessionHandler({
      pcific,
      getUser: () => ({ id: "user_1" }),
      getChatContext: () => ({ conversationId: "conv_1", orderPlaced: false }),
      appOrigin: "https://shop.example",
      allowedTools: ["orbit", "message-check"],
    });

    const mixedRes = await mixedHandler(
      new Request("https://shop.example/api/pcific/session", {
        method: "POST",
        headers: { origin: "https://shop.example", "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );

    expect(mixedRes.status).toBe(400);
    const mixedBody = await mixedRes.json();
    expect(mixedBody.error).toContain("message-check");
    expect(mixedBody.tryThis).toContain("tools");
  });

  it("rejects Origin: null and malformed Origin/Referer headers with 403 and tryThis", async () => {
    const pcific = createPcificClient({ apiKey: "pcific_test_123", fetch: vi.fn() });

    const handler = createEmbedSessionHandler({
      pcific,
      getUser: () => ({ id: "user_1" }),
      appOrigin: "https://shop.example",
    });

    const invalidOriginHeaders: Array<Record<string, string>> = [
      { origin: "null" },
      { origin: "not-a-valid-origin" },
      { origin: "file:///etc/passwd" },
      { referer: "not-a-valid-referer" },
    ];

    for (const headers of invalidOriginHeaders) {
      const res = await handler(
        new Request("https://shop.example/api/pcific/session", {
          method: "POST",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify({ tools: ["orbit"] }),
        }),
      );

      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.error.length).toBeGreaterThan(5);
      expect(body.tryThis.length).toBeGreaterThan(10);
    }
  });

  it("includes an actionable tryThis next step on every validation, auth, method, and missing-id error across all handlers", async () => {
    const pcific = createPcificClient({ apiKey: "pcific_test_123", fetch: vi.fn() });

    const embed = createEmbedSessionHandler({
      pcific,
      getUser: () => null,
      appOrigin: "https://shop.example",
      allowedTools: ["orbit"],
    });

    const authedEmbed = createEmbedSessionHandler({
      pcific,
      getUser: () => ({ id: "user_1" }),
      appOrigin: "https://shop.example",
      allowedTools: ["orbit"],
    });

    const orbit = createOrbitHandler({ pcific, getUser: () => ({ id: "user_1" }) });
    const unauthOrbit = createOrbitHandler({ pcific, getUser: () => null });
    const safeguard = createSafeguardHandler({ pcific, getUser: () => ({ id: "user_1" }) });
    const unauthSafeguard = createSafeguardHandler({ pcific, getUser: () => null });
    const ask = createAskPcificHandler({ pcific });

    const invalidDetailsForm = new FormData();
    invalidDetailsForm.append("details", "{bad json");

    const errorResponses = await Promise.all([
      embed(new Request("https://shop.example/api/pcific/session", { method: "GET" })),
      embed(
        new Request("https://shop.example/api/pcific/session", {
          method: "POST",
          headers: { origin: "https://evil.example" },
        }),
      ),
      embed(
        new Request("https://shop.example/api/pcific/session", {
          method: "POST",
          headers: { origin: "https://shop.example" },
        }),
      ),
      authedEmbed(
        new Request("https://shop.example/api/pcific/session", {
          method: "POST",
          headers: { origin: "https://shop.example", "content-type": "application/json" },
          body: "{not-json",
        }),
      ),
      authedEmbed(
        new Request("https://shop.example/api/pcific/session", {
          method: "POST",
          headers: { origin: "https://shop.example", "content-type": "application/json" },
          body: JSON.stringify({ tools: ["safeguard"] }),
        }),
      ),
      authedEmbed(
        new Request("https://shop.example/api/pcific/session", {
          method: "POST",
          headers: { origin: "https://shop.example", "content-type": "application/json" },
          body: JSON.stringify({ tools: [] }),
        }),
      ),
      unauthOrbit(new Request("https://shop.example/api/orbit", { method: "POST" })),
      orbit(new Request("https://shop.example/api/orbit", { method: "GET" })),
      orbit(new Request("https://shop.example/api/orbit", { method: "DELETE" })),
      orbit(
        new Request("https://shop.example/api/orbit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{bad",
        }),
      ),
      orbit(
        new Request("https://shop.example/api/orbit", {
          method: "POST",
          body: invalidDetailsForm,
        }),
      ),
      unauthSafeguard(new Request("https://shop.example/api/safeguard", { method: "POST" })),
      safeguard(new Request("https://shop.example/api/safeguard", { method: "GET" })),
      safeguard(new Request("https://shop.example/api/safeguard", { method: "DELETE" })),
      safeguard(
        new Request("https://shop.example/api/safeguard", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{bad",
        }),
      ),
      ask(new Request("https://shop.example/api/ask", { method: "GET" })),
      ask(
        new Request("https://shop.example/api/ask", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{bad",
        }),
      ),
      ask(
        new Request("https://shop.example/api/ask", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ question: "   " }),
        }),
      ),
    ]);

    for (const res of errorResponses) {
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
      const parsed = parseJsonValue(await res.text());
      expect(isJsonObject(parsed)).toBe(true);

      if (!isJsonObject(parsed)) {
        throw new Error("Expected JSON object error payload");
      }

      expect(isString(parsed.error)).toBe(true);
      expect(isString(parsed.tryThis)).toBe(true);
      expect(String(parsed.error).length).toBeGreaterThan(5);
      expect(String(parsed.tryThis).length).toBeGreaterThan(10);
    }
  });

  it("handles unexpected getUser errors via onError without leaking details", async () => {
    const onError = vi.fn();
    const pcific = createPcificClient({ apiKey: "pcific_test_123", fetch: vi.fn() });

    const handler = createEmbedSessionHandler({
      pcific,
      getUser: () => {
        throw new Error("DB secret leak at https://business.pcific.ai");
      },
      appOrigin: "https://shop.example",
      onError,
    });

    const res = await handler(
      new Request("https://shop.example/api/pcific/session", {
        method: "POST",
        headers: { origin: "https://shop.example", "content-type": "application/json" },
        body: JSON.stringify({ tools: ["orbit"] }),
      }),
    );

    expect(res.status).toBe(500);
    expect(onError).toHaveBeenCalledOnce();
    const text = await res.text();
    expect(text).not.toContain("DB secret leak");
    expect(text).not.toContain("business.pcific.ai");
    expect(JSON.parse(text).tryThis).toBeTruthy();
  });
});

describe("@pcific/sdk/handlers - Orbit, Safeguard, and Ask PCIFIC handlers", () => {
  it("createOrbitHandler handles multipart upload + listing creation and SSE relay", async () => {
    const calls: string[] = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const accept = new Headers(init?.headers).get("accept");
      calls.push(`${init?.method ?? "GET"} ${url.pathname} accept=${accept}`);

      if (url.pathname === "/api/v1/images") {
        return jsonResponse({
          images: [{ id: "img-42", width: 800, height: 600, preview: "p", listing: { url: "u", format: "webp" }, expiresAt: "2026-12-02T00:00:00Z", fileName: "a.jpg" }],
        });
      }

      if (accept === "text/event-stream") {
        return sseResponse(['event: done\ndata: {"id":"run-1","runId":"run-1","status":"listing","processing":false}\n\n']);
      }

      return jsonResponse({ id: "run-1", runId: "run-1", status: "working", processing: true, deadlineAt: null, parts: { listing: "pending", price: "off", safeguard: "off", faq: "off" }, publishReady: false, tryThis: "Poll", warnings: [] }, 202);
    });

    const pcific = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });
    const handler = createOrbitHandler({ pcific });

    const form = new FormData();
    form.append("photos", new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" }), "front.jpg");
    form.append("notes", "iPhone 13 128GB");

    const uploadRes = await handler(
      new Request("https://shop.example/api/orbit", {
        method: "POST",
        body: form,
      }),
    );

    expect(uploadRes.status).toBe(202);
    expect(calls[0]).toContain("POST /api/v1/images");
    expect(calls[1]).toContain("POST /api/v1/listings");

    // SSE relay
    const sseRes = await handler(
      new Request("https://shop.example/api/orbit", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({ notes: "iPhone 13 128GB" }),
      }),
    );

    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
    expect(await sseRes.text()).toContain("event: done");
  });

  it("createSafeguardHandler handles creation, GET polling, and SSE relay", async () => {
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const accept = new Headers(init?.headers).get("accept");

      if (accept === "text/event-stream") {
        return sseResponse(['event: done\ndata: {"id":"rev-1","reviewId":"rev-1","status":"done","score":9}\n\n']);
      }

      if (init?.method === "GET") {
        return jsonResponse({ id: "rev-1", reviewId: "rev-1", status: "done", score: 9 });
      }

      return jsonResponse({ id: "rev-1", reviewId: "rev-1", status: "working", tryThis: "Poll", warnings: [] }, 202);
    });

    const pcific = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });
    const handler = createSafeguardHandler({ pcific });

    const postRes = await handler(
      new Request("https://shop.example/api/safeguard", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ category: "Phones", listing: { title: "iPhone 13" } }),
      }),
    );

    expect(postRes.status).toBe(202);

    const getRes = await handler(
      new Request("https://shop.example/api/safeguard?id=rev-1", { method: "GET" }),
    );

    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toMatchObject({ reviewId: "rev-1", score: 9 });

    const sseRes = await handler(
      new Request("https://shop.example/api/safeguard", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({ category: "Phones", listing: { title: "iPhone 13" } }),
      }),
    );

    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
    expect(await sseRes.text()).toContain('"score":9');
  });

  it("createAskPcificHandler handles JSON and SSE proxy with server-supplied buyer/item context", async () => {
    let lastBody: unknown;

    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const accept = new Headers(init?.headers).get("accept");
      const bodyBytes = init?.body instanceof Uint8Array ? init.body : new Uint8Array();
      lastBody = JSON.parse(new TextDecoder().decode(bodyBytes));

      if (accept === "text/event-stream") {
        return sseResponse(['event: text\ndata: {"type":"text","text":"30 day returns"}\n\n']);
      }

      return jsonResponse({
        conversationId: "c1",
        status: "answered",
        answer: "30 day returns.",
        blocks: [],
        sources: [],
        quoteAvailable: false,
        supportLink: null,
        aiNotice: null,
        modelTier: { requested: "standard", handledBy: "standard", message: null },
        release: "2.0.0",
        warnings: [],
      });
    });

    const pcific = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });

    const handler = createAskPcificHandler({
      pcific,
      getBuyer: () => ({ accountId: "buyer_server_1" }),
      getItem: () => ({ id: "item_99", title: "iPhone 13" }),
    });

    const jsonRes = await handler(
      new Request("https://shop.example/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: "What is the return policy?" }),
      }),
    );

    expect(jsonRes.status).toBe(200);
    expect(lastBody).toMatchObject({
      question: "What is the return policy?",
      buyer: { accountId: "buyer_server_1" },
      item: { id: "item_99", title: "iPhone 13" },
    });

    const sseRes = await handler(
      new Request("https://shop.example/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({ question: "Return policy?" }),
      }),
    );

    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
    expect(await sseRes.text()).toContain("30 day returns");
  });

  it("createAskPcificHandler ignores browser-supplied buyer.accountId when getBuyer is omitted", async () => {
    let sentBody: unknown;

    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyBytes = init?.body instanceof Uint8Array ? init.body : new Uint8Array();
      sentBody = JSON.parse(new TextDecoder().decode(bodyBytes));

      return jsonResponse({
        conversationId: "c1",
        status: "answered",
        answer: "Reserved.",
        blocks: [],
        sources: [],
        quoteAvailable: false,
        supportLink: null,
        aiNotice: null,
        modelTier: { requested: "standard", handledBy: "standard", message: null },
        release: "2.0.0",
        warnings: [],
      });
    });

    const pcific = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });
    const handler = createAskPcificHandler({ pcific });

    const res = await handler(
      new Request("https://shop.example/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          question: "Is this reserved for me?",
          buyer: { accountId: "spoofed_buyer_id" },
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(sentBody).not.toHaveProperty("buyer");
  });

  it("cancels upstream SSE stream cleanly when client aborts request.signal", async () => {
    let upstreamCancelled = false;

    const mockFetch = vi.fn(async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('event: status\ndata: {"status":"working"}\n\n'));
        },
        cancel() {
          upstreamCancelled = true;
        },
      });

      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    });

    const pcific = createPcificClient({ apiKey: "pcific_test_123", fetch: mockFetch });
    const handler = createOrbitHandler({ pcific });
    const controller = new AbortController();

    const res = await handler(
      new Request("https://shop.example/api/orbit?id=run-1", {
        method: "GET",
        headers: { accept: "text/event-stream" },
        signal: controller.signal,
      }),
    );

    expect(res.status).toBe(200);
    const reader = res.body!.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);

    controller.abort(new DOMException("Client disconnected", "AbortError"));
    await expect(reader.read()).rejects.toThrow();
    expect(upstreamCancelled).toBe(true);
  });
});

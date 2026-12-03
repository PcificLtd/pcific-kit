import { describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  createPcificClient,
  PcificApiError,
  type JsonValue,
  type MessageCheckResponse,
  type OrbitListingResponse,
  type RequestOptions,
} from "./index.js";

function jsonResponse(body: JsonValue, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("HTTP 429, Retry-After cap, and idempotencyKey: false", () => {
  it("does not retry 429 when retryable is false", async () => {
    const sleeps: number[] = [];

    const mockFetch = vi.fn(async () =>
      jsonResponse(
        {
          error: "Too many requests today.",
          code: "RATE_LIMITED",
          tryThis: "Wait until tomorrow.",
          retryable: false,
          requestId: "req-nr-1",
        },
        429,
        { "Retry-After": "1" },
      ),
    );

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: mockFetch,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    await expect(client.account.getMe()).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
      retryable: false,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
  });

  it.each(["TEST_DAILY_CAP_REACHED", "SPEND_LIMIT_REACHED", "OUT_OF_CREDITS"])(
    "does not retry 429 for non-retryable quota code %s even if retryable flag is omitted",
    async (code) => {
      const sleeps: number[] = [];

      const mockFetch = vi.fn(async () =>
        jsonResponse(
          {
            error: `Blocked by ${code}`,
            code,
            tryThis: "Check billing or daily allowance.",
            requestId: "req-quota-1",
          },
          429,
          { "Retry-After": "1" },
        ),
      );

      const client = createPcificClient({
        apiKey: "pcific_test_123",
        fetch: mockFetch,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      });

      await expect(client.orbit.createListing({ notes: "Test item" })).rejects.toMatchObject({
        status: 429,
        code,
        retryable: false,
      });
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(sleeps).toEqual([]);
    },
  );

  it("fails fast instead of hanging when Retry-After exceeds maxDelayMs", async () => {
    const sleeps: number[] = [];

    const mockFetch = vi.fn(async () =>
      jsonResponse(
        {
          error: "Rate limited for an hour.",
          code: "RATE_LIMITED",
          tryThis: "Wait before retrying.",
          retryable: true,
          requestId: "req-long-wait",
        },
        429,
        { "Retry-After": "3600" },
      ),
    );

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: mockFetch,
      maxDelayMs: 5_000,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    await expect(client.account.getMe()).rejects.toBeInstanceOf(PcificApiError);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
  });

  it("respects Retry-After when within maxDelayMs", async () => {
    const sleeps: number[] = [];
    let attempt = 0;

    const mockFetch = vi.fn(async () => {
      attempt += 1;

      if (attempt === 1) {
        return jsonResponse(
          {
            error: "Slow down.",
            code: "RATE_LIMITED",
            tryThis: "Retry in 3 seconds.",
            retryable: true,
          },
          429,
          { "Retry-After": "3" },
        );
      }

      return jsonResponse({ id: "key-ok", kind: "test" });
    });

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: mockFetch,
      maxDelayMs: 5_000,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    await client.account.getKey();
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([3_000]);
  });

  it("does not auto-retry mutating requests when idempotencyKey is false", async () => {
    const sleeps: number[] = [];

    const mockFetch = vi.fn(async () =>
      jsonResponse(
        {
          error: "Temporarily unavailable.",
          code: "BACKEND_UNAVAILABLE",
          tryThis: "Retry shortly.",
          retryable: true,
        },
        503,
      ),
    );

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: mockFetch,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    await expect(
      client.orbit.createListing({ notes: "Vintage camera" }, { idempotencyKey: false }),
    ).rejects.toMatchObject({ status: 503, code: "BACKEND_UNAVAILABLE" });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
  });
});

describe("Per-request timeoutMs, SSE timeouts, and fast Message Check defaults", () => {
  it("aborts slow JSON requests when timeoutMs elapses", async () => {
    const mockFetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason ?? new DOMException("Timed out", "TimeoutError"));
          });
        }),
    );

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: mockFetch,
      maxRetries: 0,
    });

    await expect(client.account.getMe({ timeoutMs: 40 })).rejects.toThrow();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("combines timeoutMs with caller AbortSignal", async () => {
    const caller = new AbortController();

    const mockFetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason ?? new DOMException("Aborted", "AbortError"));
          });
        }),
    );

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: mockFetch,
      maxRetries: 0,
    });

    const promise = client.account.getMe({ timeoutMs: 5_000, signal: caller.signal });
    setTimeout(() => {
      caller.abort(new DOMException("Cancelled by user", "AbortError"));
    }, 15);

    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  });

  it("enforces timeoutMs on SSE streams in orbit.waitForListing and safeguard.waitForReview", async () => {
    const encoder = new TextEncoder();

    const makeStallingSseFetch = () =>
      vi.fn(async () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode('event: status\ndata: {"id":"run-1","runId":"run-1","reviewId":"rev-1","status":"working","processing":true}\n\n'),
            );
            // Intentionally never closes to simulate a stalled stream.
          },
        });

        return new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      });

    const orbitClient = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: makeStallingSseFetch(),
    });

    await expect(
      orbitClient.orbit.waitForListing("run-1", { timeoutMs: 50 }),
    ).rejects.toThrow();

    const safeguardClient = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: makeStallingSseFetch(),
    });

    await expect(
      safeguardClient.safeguard.waitForReview("rev-1", { timeoutMs: 50 }),
    ).rejects.toThrow();
  });

  it("defaults messageCheck.check and messageCheck.present to maxRetries: 0 and timeoutMs: 1500 (overridable)", async () => {
    const sleeps: number[] = [];
    let observedSignal: AbortSignal | null | undefined;

    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      observedSignal = init?.signal;

      return jsonResponse(
        { error: "Unavailable", code: "BACKEND_UNAVAILABLE", tryThis: "Retry", retryable: true },
        503,
      );
    });

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: mockFetch,
      maxRetries: 3,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    // Default: maxRetries: 0 -> single attempt, signal attached (for 1500ms timeout)
    await expect(client.messageCheck.check({ text: "Hello" })).rejects.toMatchObject({ status: 503 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(observedSignal).toBeDefined();
    expect(sleeps).toEqual([]);

    mockFetch.mockClear();
    observedSignal = undefined;

    await expect(
      client.messageCheck.present({ messages: [{ id: "m1", text: "Hello" }] }),
    ).rejects.toMatchObject({ status: 503 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(observedSignal).toBeDefined();

    // Caller override: maxRetries: 1 -> 2 attempts
    mockFetch.mockClear();
    await expect(
      client.messageCheck.check({ text: "Hello" }, { maxRetries: 1, timeoutMs: 5_000 }),
    ).rejects.toMatchObject({ status: 503 });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});

describe("failOpen and disputePack.safe", () => {
  it("disputePack.safe catches errors, invokes onError, and returns null across all safe helpers", async () => {
    const errors: unknown[] = [];

    const mockFetch = vi.fn(async () =>
      jsonResponse(
        { error: "Down", code: "BACKEND_UNAVAILABLE", tryThis: "Retry later", retryable: false },
        503,
      ),
    );

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: mockFetch,
      maxRetries: 0,
      onError: (err) => {
        errors.push(err);
      },
    });

    expect(
      await client.disputePack.safe.pushListing({ listingRef: "sku-1", listing: { title: "Phone" } }),
    ).toBeNull();
    expect(
      await client.disputePack.safe.captureListing({ listingRef: "sku-1", url: "https://shop.example/1" }),
    ).toBeNull();
    expect(
      await client.disputePack.safe.recordSale({
        listingRef: "sku-1",
        buyerId: "b1",
        orderId: "o1",
        soldAt: "2026-12-01T10:00:00Z",
        price: { amount: 5000, currency: "GBP" },
      }),
    ).toBeNull();
    expect(
      await client.disputePack.safe.recordMessage({
        listingRef: "sku-1",
        buyerId: "b1",
        role: "buyer",
        messageId: "m1",
        sentAt: "2026-12-01T10:05:00Z",
        text: "Still available?",
      }),
    ).toBeNull();
    expect(
      await client.disputePack.safe.recordTracking({
        orderId: "o1",
        carrier: "DPD",
        trackingNumber: "TRK-123",
      }),
    ).toBeNull();
    expect(
      await client.disputePack.safe.createDispute({
        listingRef: "sku-1",
        buyerId: "b1",
        orderId: "o1",
        disputeId: "d1",
        reason: "item_not_as_described",
      }),
    ).toBeNull();
    expect(await client.disputePack.safe.releaseDispute("dp-1", { format: "pdf" })).toBeNull();

    expect(errors).toHaveLength(7);
    expect(errors.every((e) => e instanceof PcificApiError)).toBe(true);
  });

  it("supports failOpen: true in RequestOptions without throwing", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const mockFetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: mockFetch,
      maxRetries: 0,
    });

    const result = await client.disputePack.recordTracking(
      { orderId: "o1", carrier: "DPD", trackingNumber: "TRK-9" },
      { failOpen: true },
    );

    expect(result).toBeNull();
    expect(warnSpy).toHaveBeenCalledOnce();
    warnSpy.mockRestore();
  });

  it("propagates null in return types when failOpen is true or boolean, including binary responses", async () => {
    const mockFetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: mockFetch,
      maxRetries: 0,
      onError: () => {},
    });

    // Strict non-null when failOpen is omitted or false
    const checkStrictPromise = client.messageCheck.check({ text: "Hi" });
    expectTypeOf(checkStrictPromise).resolves.toEqualTypeOf<MessageCheckResponse>();
    await expect(checkStrictPromise).rejects.toThrow();

    const pdfStrictPromise = client.disputePack.getDisputePdf("dp-1");
    expectTypeOf(pdfStrictPromise).resolves.toEqualTypeOf<Uint8Array>();
    await expect(pdfStrictPromise).rejects.toThrow();

    // Nullable when failOpen: true
    const checkFailOpen = await client.messageCheck.check({ text: "Hi" }, { failOpen: true });
    expectTypeOf(checkFailOpen).toEqualTypeOf<MessageCheckResponse | null>();
    expect(checkFailOpen).toBeNull();

    const pdfFailOpen = await client.disputePack.getDisputePdf("dp-1", undefined, { failOpen: true });
    expectTypeOf(pdfFailOpen).toEqualTypeOf<Uint8Array | null>();
    expect(pdfFailOpen).toBeNull();

    // Nullable when failOpen is dynamic boolean or RequestOptions
    const dynamicFlag: boolean = true;
    const dynamicCheck = await client.messageCheck.check({ text: "Hi" }, { failOpen: dynamicFlag });
    expectTypeOf(dynamicCheck).toEqualTypeOf<MessageCheckResponse | null>();
    expect(dynamicCheck).toBeNull();

    const genericOpts: RequestOptions = { failOpen: true };
    const genericPdf = await client.disputePack.getDisputePdf("dp-1", undefined, genericOpts);
    expectTypeOf(genericPdf).toEqualTypeOf<Uint8Array | null>();
    expect(genericPdf).toBeNull();

    // getAiNotice and waitForListing honor failOpen: true cleanly without throwing or caching failure
    const notice = await client.getAiNotice({ failOpen: true });
    expectTypeOf(notice).toEqualTypeOf<string | null>();
    expect(notice).toBeNull();

    const listing = await client.orbit.waitForListing("run-1", { failOpen: true });
    expectTypeOf(listing).toEqualTypeOf<OrbitListingResponse | null>();
    expect(listing).toBeNull();
  });

  it("aborts immediately during default retry backoff without hanging on the backoff timer", async () => {
    const controller = new AbortController();

    const mockFetch = vi.fn(async () =>
      jsonResponse(
        { error: "Busy", code: "BACKEND_UNAVAILABLE", tryThis: "Retry", retryable: true },
        503,
      ),
    );

    const client = createPcificClient({
      apiKey: "pcific_test_123",
      fetch: mockFetch,
      maxRetries: 2,
      baseDelayMs: 5_000,
      maxDelayMs: 5_000,
    });

    const start = Date.now();
    const promise = client.account.getMe({ signal: controller.signal });
    setTimeout(() => {
      controller.abort(new DOMException("Cancelled", "AbortError"));
    }, 20);

    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(Date.now() - start).toBeLessThan(500);
  });
});

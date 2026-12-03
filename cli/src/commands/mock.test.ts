import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runSmokeSuite } from "./smoke.js";
import { runMockCommand, startMockServer, type MockServerHandle } from "./mock.js";

const openServers: MockServerHandle[] = [];

afterEach(async () => {
  while (openServers.length > 0) {
    await openServers.pop()!.close();
  }
});

describe("pcific mock offline HTTP server", () => {
  it("honors all 7 deterministic test markers and refuses pcific_live_ keys", async () => {
    const server = await startMockServer({ port: 0 });
    openServers.push(server);

    const headers = {
      "content-type": "application/json",
      authorization: "Bearer pcific_test_mock_ci_1234",
    };

    // Refuses live keys
    const liveRes = await fetch(`${server.url}/api/v1/key`, {
      headers: { authorization: "Bearer pcific_live_not_allowed" },
    });

    expect(liveRes.status).toBe(403);

    // Health + OpenAPI-backed /api/v1/key
    const keyRes = await fetch(`${server.url}/api/v1/key`, { headers });
    expect(keyRes.status).toBe(200);
    // SAFETY: /api/v1/key returns JSON object with kind and can scopes.
    const keyBody = (await keyRes.json()) as { kind: string; can: string[] };
    expect(keyBody.kind).toBe("test");
    expect(keyBody.can).toContain("safeguard");

    // [PCIFIC_TEST_PASS] on Safeguard
    const passRes = await fetch(`${server.url}/api/v1/safeguard/reviews`, {
      method: "POST",
      headers,
      body: JSON.stringify({ listing: { title: "Rolex [PCIFIC_TEST_PASS]" } }),
    });

    expect(passRes.status).toBe(200);
    // SAFETY: Safeguard mock returns review JSON with passed and verdict.
    const passBody = (await passRes.json()) as { passed: boolean; verdict: { meaning: string } };
    expect(passBody.passed).toBe(true);
    expect(passBody.verdict.meaning).toBe("pass");

    // [PCIFIC_TEST_CAUTION] on Safeguard
    const cautionRes = await fetch(`${server.url}/api/v1/safeguard/reviews`, {
      method: "POST",
      headers,
      body: JSON.stringify({ listing: { title: "Watch [PCIFIC_TEST_CAUTION]" } }),
    });

    // SAFETY: Safeguard mock returns review JSON.
    const cautionBody = (await cautionRes.json()) as { verdict: { meaning: string } };
    expect(cautionBody.verdict.meaning).toBe("caution");

    // [PCIFIC_TEST_BLOCK] on Message Check
    const blockRes = await fetch(`${server.url}/api/v1/message-check`, {
      method: "POST",
      headers,
      body: JSON.stringify({ text: "Pay me outside [PCIFIC_TEST_BLOCK]" }),
    });

    // SAFETY: Message Check mock returns verdict JSON.
    const blockBody = (await blockRes.json()) as { verdict: string };
    expect(blockBody.verdict).toBe("block");

    // [PCIFIC_TEST_CONFIRM] on Message Check
    const confirmRes = await fetch(`${server.url}/api/v1/message-check`, {
      method: "POST",
      headers,
      body: JSON.stringify({ text: "Call me [PCIFIC_TEST_CONFIRM]" }),
    });

    // SAFETY: Message Check mock returns verdict and confirmToken.
    const confirmBody = (await confirmRes.json()) as { verdict: string; confirmToken: string };
    expect(confirmBody.verdict).toBe("confirm");
    expect(confirmBody.confirmToken).toBeTruthy();

    // [PCIFIC_TEST_QUESTIONS] on Orbit
    const questionsRes = await fetch(`${server.url}/api/v1/listings`, {
      method: "POST",
      headers,
      body: JSON.stringify({ notes: "Bike [PCIFIC_TEST_QUESTIONS]" }),
    });

    // SAFETY: Orbit mock returns status and questions array.
    const questionsBody = (await questionsRes.json()) as { status: string; questions: unknown[] };
    expect(questionsBody.status).toBe("questions");
    expect(questionsBody.questions.length).toBeGreaterThan(0);

    // [PCIFIC_TEST_NOT_COVERED] on Ask PCIFIC
    const notCoveredRes = await fetch(`${server.url}/api/v1/ask-pcific`, {
      method: "POST",
      headers,
      body: JSON.stringify({ question: "Do you ship to Mars? [PCIFIC_TEST_NOT_COVERED]" }),
    });

    // SAFETY: Ask PCIFIC mock returns status JSON.
    const notCoveredBody = (await notCoveredRes.json()) as { status: string };
    expect(notCoveredBody.status).toBe("not_covered");

    // [PCIFIC_TEST_OUT_OF_CREDITS] returns 402
    const creditsRes = await fetch(`${server.url}/api/v1/ask-pcific`, {
      method: "POST",
      headers,
      body: JSON.stringify({ question: "Hello [PCIFIC_TEST_OUT_OF_CREDITS]" }),
    });

    expect(creditsRes.status).toBe(402);
    // SAFETY: Error response JSON has code and tryThis.
    const creditsBody = (await creditsRes.json()) as { code: string; tryThis: string };
    expect(creditsBody.code).toBe("OUT_OF_CREDITS");
    expect(creditsBody.tryThis).toBeTruthy();
  });

  it("streams SSE responses for Orbit, Safeguard, and Ask PCIFIC when Accept: text/event-stream is sent", async () => {
    const server = await startMockServer({ port: 0 });
    openServers.push(server);

    const sseHeaders = {
      "content-type": "application/json",
      accept: "text/event-stream",
      authorization: "Bearer pcific_test_mock_sse_1234",
    };

    const orbitRes = await fetch(`${server.url}/api/v1/listings`, {
      method: "POST",
      headers: sseHeaders,
      body: JSON.stringify({ notes: "Camera lens [PCIFIC_TEST_PASS]" }),
    });

    expect(orbitRes.headers.get("content-type")).toContain("text/event-stream");
    const orbitText = await orbitRes.text();
    expect(orbitText).toContain("event: done");

    const sgRes = await fetch(`${server.url}/api/v1/safeguard/reviews`, {
      method: "POST",
      headers: sseHeaders,
      body: JSON.stringify({ listing: { title: "Camera lens [PCIFIC_TEST_PASS]" } }),
    });

    expect(sgRes.headers.get("content-type")).toContain("text/event-stream");
    const sgText = await sgRes.text();
    expect(sgText).toContain("event: done");

    const askRes = await fetch(`${server.url}/api/v1/ask-pcific`, {
      method: "POST",
      headers: sseHeaders,
      body: JSON.stringify({ question: "What is the warranty?" }),
    });

    expect(askRes.headers.get("content-type")).toContain("text/event-stream");
    const askText = await askRes.text();
    expect(askText).toContain("event: block");
    expect(askText).toContain("event: done");
  });

  it("matches Message Check mock replies to the canonical public contract (including shadow, senderWarning, mask_warn, and optional receipt)", async () => {
    const server = await startMockServer({ port: 0 });
    openServers.push(server);

    const headers = {
      "content-type": "application/json",
      authorization: "Bearer pcific_test_mock_mc_1234",
    };

    const cases = [
      { text: "Hello [PCIFIC_TEST_PASS]", verdict: "allow", enforce: false, hasWarning: false, hasReceipt: true },
      { text: "Email me [PCIFIC_TEST_CAUTION]", verdict: "mask_warn", enforce: false, hasWarning: true, hasReceipt: true },
      { text: "Pay cash [PCIFIC_TEST_CONFIRM]", verdict: "confirm", enforce: false, hasWarning: true, hasReceipt: false },
      { text: "Wire money [PCIFIC_TEST_BLOCK]", verdict: "block", enforce: true, hasWarning: true, hasReceipt: false },
    ] as const;

    interface MessageCheckMockReply {
      id?: string;
      checkId?: string;
      verdict?: string;
      shadow?: boolean;
      enforce?: boolean;
      categories?: string[];
      maskSpans?: string[];
      maskedText?: string;
      readerWarning?: { title: string; body: string } | null;
      senderWarning?: { title: string; body: string } | null;
      reason?: string;
      decidedBy?: string;
      sentAnyway?: boolean;
      newAccount?: boolean | null;
      model?: null;
      warnings?: string[];
      receipt?: string;
      confirmToken?: string;
      confirmExpiresAt?: string;
    }

    for (const tc of cases) {
      const res = await fetch(`${server.url}/api/v1/message-check`, {
        method: "POST",
        headers,
        body: JSON.stringify({ text: tc.text }),
      });

      expect(res.status).toBe(200);
      // SAFETY: Mock Message Check response returns JSON matching MessageCheckMockReply.
      const body = (await res.json()) as MessageCheckMockReply;

      expect(body.verdict).toBe(tc.verdict);
      expect(body.id).toEqual(expect.any(String));
      expect(body.checkId).toEqual(expect.any(String));
      expect(body.shadow).toBe(false);
      expect(body.enforce).toBe(tc.enforce);
      expect(body.maskedText).toEqual(expect.any(String));
      expect(Array.isArray(body.categories)).toBe(true);
      expect(Array.isArray(body.maskSpans)).toBe(true);
      expect(body.readerWarning).toBeNull();
      expect(body.reason).toEqual(expect.any(String));
      expect(body.decidedBy).toBe("test_stub");
      expect(body.sentAnyway).toBe(false);
      expect(body.newAccount).toBeNull();
      expect(body.model).toBeNull();
      expect(Array.isArray(body.warnings)).toBe(true);

      if (tc.hasWarning) {
        expect(body.senderWarning).toEqual({
          title: expect.any(String),
          body: expect.any(String),
        });
      } else {
        expect(body.senderWarning).toBeNull();
      }

      if (tc.hasReceipt) {
        expect(body.receipt).toEqual(expect.any(String));
      } else {
        expect(body.receipt).toBeUndefined();
      }

      if (tc.verdict === "confirm") {
        expect(body.confirmToken).toEqual(expect.any(String));
        expect(body.confirmExpiresAt).toEqual(expect.any(String));
      }
    }
  });

  it("pauses TTY stdin and removes its data listener when shutting down pcific mock", async () => {
    class TtyPassThrough extends PassThrough {
      isTTY = true;
    }

    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const stdin = new TtyPassThrough();

    const pauseSpy = vi.spyOn(stdin, "pause");

    const runPromise = runMockCommand(["--port", "0", "--json"], {
      stdout,
      stderr,
      stdin,
    });

    // Wait for server startup JSON line before sending Ctrl+C
    await new Promise<void>((resolve) => {
      stdout.once("data", () => resolve());
    });

    expect(stdin.listenerCount("data")).toBeGreaterThan(0);
    stdin.write("\u0003");

    const exitCode = await runPromise;
    expect(exitCode).toBe(0);
    expect(pauseSpy).toHaveBeenCalled();
    expect(stdin.listenerCount("data")).toBe(0);
  });

  it("passes full pcific smoke suite across all 6 tools against pcific mock", async () => {
    const server = await startMockServer({ port: 0 });
    openServers.push(server);

    const suite = await runSmokeSuite({
      baseUrl: server.url,
      env: { PCIFIC_TEST_KEY: "pcific_test_mock_smoke_1234" },
    });

    expect(suite.ok).toBe(true);
    expect(suite.results).toHaveLength(6);
    expect(suite.results.every((entry) => entry.status === "pass")).toBe(true);
  });
});

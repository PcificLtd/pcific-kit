import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { verifyWebhookSignature } from "../../../sdk/src/verify.js";
import {
  buildSampleWebhookEvent,
  signWebhookPayload,
  WEBHOOK_EVENT_TYPES,
} from "./events.js";
import {
  deliverSignedWebhook,
  runWebhooksCommand,
  startWebhookListener,
  validateForwardUrl,
  type WebhookListenerHandle,
} from "./listen.js";

const openListeners: WebhookListenerHandle[] = [];

afterEach(async () => {
  while (openListeners.length > 0) {
    const handle = openListeners.pop()!;
    await handle.close();
  }
});

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function getHeader(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];

  return Array.isArray(value) ? value[0] : value;
}

function isAddressInfo(address: string | AddressInfo | null): address is AddressInfo {
  return address !== null && typeof address === "object";
}

describe("webhook events and signing", () => {
  it("exposes all 13 PCIFIC webhook events and produces valid signed envelopes verified by @pcific/sdk", async () => {
    expect(WEBHOOK_EVENT_TYPES).toHaveLength(13);

    const secret = "whsec_test_verification_key";
    const fixedTs = 1_700_000_000;

    for (const eventType of WEBHOOK_EVENT_TYPES) {
      const event = buildSampleWebhookEvent(eventType, {
        marketplaceId: "shop-test-1",
        test: true,
      });

      expect(event.type).toBe(eventType);
      expect(event.test).toBe(true);
      expect(event.marketplaceId).toBe("shop-test-1");
      expect(event.id.length).toBeGreaterThan(0);
      expect(event.createdAt.length).toBeGreaterThan(0);
      expect(Object.keys(event.data).length).toBeGreaterThan(0);

      const raw = JSON.stringify(event);
      const signature = signWebhookPayload(raw, secret, fixedTs);

      const verified = await verifyWebhookSignature({
        rawBody: raw,
        signatureHeader: signature,
        secret,
        now: fixedTs + 5,
      });

      expect(verified).toEqual({ valid: true, timestamp: fixedTs });
    }
  });
});

describe("validateForwardUrl", () => {
  it("allows localhost addresses and blocks remote URLs unless --allow-remote is set", () => {
    expect(validateForwardUrl("http://127.0.0.1:3000/webhooks", false).error).toBeUndefined();
    expect(validateForwardUrl("http://localhost:8080/webhooks", false).error).toBeUndefined();
    expect(validateForwardUrl("http://[::1]:3000/webhooks", false).error).toBeUndefined();

    const blocked = validateForwardUrl("https://example.com/webhooks", false);
    expect(blocked.error).toContain("--allow-remote");

    const allowed = validateForwardUrl("https://example.com/webhooks", true);
    expect(allowed.error).toBeUndefined();
  });
});

describe("startWebhookListener and runWebhooksCommand", () => {
  it("listens locally, signs triggered events, and forwards them to the receiver with verifiable PCIFIC-Signature", async () => {
    const received: Array<{
      body: string;
      signature: string | undefined;
      eventId: string | undefined;
      userAgent: string | undefined;
    }> = [];

    const receiver = createServer(async (req, res) => {
      const body = await readBody(req);
      received.push({
        body,
        signature: getHeader(req, "pcific-signature"),
        eventId: getHeader(req, "pcific-event-id"),
        userAgent: getHeader(req, "user-agent"),
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });

    await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", () => resolve()));
    const receiverAddr = receiver.address();

    if (!isAddressInfo(receiverAddr)) {
      throw new Error("Expected TCP AddressInfo from receiver server.");
    }

    const forwardUrl = `http://127.0.0.1:${receiverAddr.port}/pcific/webhooks`;

    try {
      const listener = await startWebhookListener({
        forwardUrl,
        port: 0,
      });

      openListeners.push(listener);

      expect(listener.secret.startsWith("whsec_local_")).toBe(true);

      const healthRes = await fetch(`${listener.url}/health`);
      expect(healthRes.status).toBe(200);
      // SAFETY: /health returns `{ ok, events }` JSON on HTTP 200.
      const healthBody = (await healthRes.json()) as { ok: boolean; events: string[] };
      expect(healthBody.ok).toBe(true);
      expect(healthBody.events).toHaveLength(13);

      const triggerRes = await fetch(`${listener.url}/trigger/dispute_pack.ready`, {
        method: "POST",
      });

      expect(triggerRes.status).toBe(200);
      // SAFETY: /trigger/<event> returns `{ delivered, eventType }` JSON on HTTP 200.
      const triggerBody = (await triggerRes.json()) as { delivered: boolean; eventType: string };
      expect(triggerBody.delivered).toBe(true);
      expect(triggerBody.eventType).toBe("dispute_pack.ready");

      const rootTriggerRes = await fetch(`${listener.url}/`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "safeguard.review_finished" }),
      });

      expect(rootTriggerRes.status).toBe(200);

      expect(received).toHaveLength(2);

      for (const item of received) {
        expect(item.userAgent).toBe("PCIFIC-Webhooks/1");
        expect(item.eventId).toBeTruthy();

        const verified = await verifyWebhookSignature({
          rawBody: item.body,
          signatureHeader: item.signature ?? "",
          secret: listener.secret,
        });

        expect(verified.valid).toBe(true);
      }
    } finally {
      await new Promise<void>((resolve) => receiver.close(() => resolve()));
    }
  });

  it("triggers a single signed webhook via runWebhooksCommand and reflects receiver status in exit code", async () => {
    let statusToReturn = 200;
    let lastSig = "";
    let lastBody = "";

    const receiver = createServer(async (req, res) => {
      lastBody = await readBody(req);
      lastSig = getHeader(req, "pcific-signature") ?? "";
      res.writeHead(statusToReturn, { "content-type": "text/plain" });
      res.end(statusToReturn === 200 ? "accepted" : "boom");
    });

    await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", () => resolve()));
    const receiverAddr = receiver.address();

    if (!isAddressInfo(receiverAddr)) {
      throw new Error("Expected TCP AddressInfo from receiver server.");
    }

    const forwardUrl = `http://127.0.0.1:${receiverAddr.port}/hook`;
    const secret = "whsec_trigger_secret";

    try {
      const okOut: string[] = [];

      const okCode = await runWebhooksCommand(
        ["trigger", "orbit.finished", "--forward", forwardUrl, "--secret", secret, "--json"],
        { stdout: (line) => okOut.push(line) },
      );

      expect(okCode).toBe(0);
      const report = JSON.parse(okOut.join("\n"));
      expect(report.ok).toBe(true);
      expect(report.status).toBe(200);

      const verified = await verifyWebhookSignature({
        rawBody: lastBody,
        signatureHeader: lastSig,
        secret,
      });

      expect(verified.valid).toBe(true);

      statusToReturn = 500;

      const failCode = await runWebhooksCommand(
        ["trigger", "orbit.finished", "--forward", forwardUrl, "--secret", secret],
        { stdout: () => {}, stderr: () => {} },
      );

      expect(failCode).toBe(1);

      const errLines: string[] = [];

      const remoteBlockedCode = await runWebhooksCommand(
        ["trigger", "orbit.finished", "--forward", "https://example.com/hook"],
        { stderr: (line) => errLines.push(line) },
      );

      expect(remoteBlockedCode).toBe(1);
      expect(errLines.join("\n")).toContain("--allow-remote");
    } finally {
      await new Promise<void>((resolve) => receiver.close(() => resolve()));
    }
  });

  it("lists configured test webhook endpoints and refuses live keys", async () => {
    const out: string[] = [];

    const code = await runWebhooksCommand(["list"], {
      baseUrl: "https://business.pcific.ai",
      env: { PCIFIC_TEST_KEY: "pcific_test_wh_123", PCIFIC_MARKETPLACE_ID: "shop-9" },
      fetch: async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        expect(url).toBe("https://business.pcific.ai/api/v1/webhooks?marketplaceId=shop-9");
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer pcific_test_wh_123");

        return new Response(
          JSON.stringify({
            endpoints: [
              {
                id: "ep-1",
                url: "https://example.com/pcific/webhooks",
                test: true,
                events: ["orbit.finished", "dispute_pack.ready"],
              },
            ],
            deletedEndpoints: [],
            eventTypes: [...WEBHOOK_EVENT_TYPES],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
      stdout: (line) => out.push(line),
    });

    expect(code).toBe(0);
    expect(out.join("\n")).toContain("https://example.com/pcific/webhooks");
    expect(out.join("\n")).toContain("Supported events (13)");

    const liveErr: string[] = [];

    const liveCode = await runWebhooksCommand(["list"], {
      env: { PCIFIC_TEST_KEY: "pcific_live_nope" },
      stderr: (line) => liveErr.push(line),
    });

    expect(liveCode).toBe(1);
    expect(liveErr.join("\n")).toContain("pcific_live_");
  });

  it("matches exact Rust backend webhook payload contracts for ask, message_check, and dispute_pack events", () => {
    const askDoc = buildSampleWebhookEvent("ask.document_changed");
    expect(askDoc.data).toMatchObject({ resource: "document", status: "ready" });

    const mcFlag = buildSampleWebhookEvent("message_check.flagged");
    expect(mcFlag.data).toMatchObject({ resource: "message_check_flag", status: "block" });

    const dpReady = buildSampleWebhookEvent("dispute_pack.ready");
    expect(dpReady.data).toMatchObject({
      resource: "dispute_pack",
      status: "ready",
      error: null,
      version: 1,
      suggestedEmail: null,
    });
    expect("listingCode" in dpReady.data).toBe(true);
    expect("reportUrl" in dpReady.data).toBe(true);
    expect("pdfUrl" in dpReady.data).toBe(true);
    expect("orderId" in dpReady.data).toBe(false);
    expect("listingRef" in dpReady.data).toBe(false);

    const dpReleased = buildSampleWebhookEvent("dispute_pack.released");
    expect(dpReleased.data).toMatchObject({
      resource: "dispute_pack",
      status: "released",
      delivery: "pdf",
      link: null,
      linkShown: false,
      expiresAt: null,
      revokedAt: null,
    });
    expect("releaseId" in dpReleased.data).toBe(true);
    expect("listingCode" in dpReleased.data).toBe(true);
    expect("sections" in dpReleased.data).toBe(true);
    expect("releasedBy" in dpReleased.data).toBe(true);
    expect("suggestedEmail" in dpReleased.data).toBe(true);

    const dpEmailProblem = buildSampleWebhookEvent("dispute_pack.email_problem");
    expect(dpEmailProblem.data).toMatchObject({
      resource: "dispute_pack",
      email: "sellerRelease",
      status: "bounced",
      problem: "bounced",
    });
    expect("listingCode" in dpEmailProblem.data).toBe(true);
    expect("emailId" in dpEmailProblem.data).toBe(true);
    expect("to" in dpEmailProblem.data).toBe(true);
    expect("message" in dpEmailProblem.data).toBe(true);
    expect("orderId" in dpEmailProblem.data).toBe(false);
  });

  it("sets redirect: 'manual' in deliverSignedWebhook so 3xx redirects cannot pivot off localhost", async () => {
    let seenRedirect: RequestRedirect | undefined;

    const event = buildSampleWebhookEvent("safeguard.review_finished");

    const report = await deliverSignedWebhook({
      forwardUrl: "http://127.0.0.1:9999/hook",
      secret: "whsec_test_redirect_check",
      event,
      fetch: async (_input, init) => {
        seenRedirect = init?.redirect;

        return new Response("", {
          status: 302,
          headers: { location: "https://evil.example.com/steal" },
        });
      },
    });

    expect(seenRedirect).toBe("manual");
    expect(report.ok).toBe(false);
    expect(report.status).toBe(302);
  });

  it("masks configured webhook secret as [configured] in listen output, rejects unknown/missing flags with structured errors, and supports WritableStream", async () => {
    const unknownOut: string[] = [];
    expect(
      await runWebhooksCommand(["trigger", "orbit.finished", "--bogus", "--json"], {
        stdout: (line) => unknownOut.push(line),
      }),
    ).toBe(1);

    // SAFETY: runWebhooksCommand --json emits structured error JSON.
    const unknownPayload = JSON.parse(unknownOut.join("\n")) as {
      ok: boolean;
      code: string;
      tryThis: string;
    };

    expect(unknownPayload.ok).toBe(false);
    expect(unknownPayload.code).toBe("UNKNOWN_FLAG");
    expect(unknownPayload.tryThis).toBeTruthy();

    const missingErr: string[] = [];
    expect(
      await runWebhooksCommand(["trigger", "orbit.finished", "--forward", "--allow-remote"], {
        stderr: (line) => missingErr.push(line),
      }),
    ).toBe(1);
    expect(missingErr.join("\n")).toContain("Missing value for --forward");
    expect(missingErr.join("\n")).toContain("Next:");

    // Verify configured secret is masked as [configured] in `listen --json`
    const configuredSecret = "whsec_supplied_secret_do_not_echo";

    const stdin = Object.assign(new PassThrough(), {
      isTTY: true,
      setRawMode: () => {},
    });

    const stdoutStream = new PassThrough();
    const outChunks: string[] = [];
    stdoutStream.on("data", (chunk: Buffer) => outChunks.push(chunk.toString("utf8")));

    const listenPromise = runWebhooksCommand(
      [
        "listen",
        "--forward",
        "http://127.0.0.1:49999/hook",
        "--port",
        "0",
        "--secret",
        configuredSecret,
        "--json",
      ],
      {
        stdin,
        stdout: stdoutStream,
        env: {},
      },
    );

    await new Promise<void>((resolve) => {
      const check = () => {
        if (outChunks.join("").includes("\n")) {
          resolve();
        } else {
          setTimeout(check, 10);
        }
      };

      check();
    });

    stdin.write("q");
    const listenExit = await listenPromise;
    expect(listenExit).toBe(0);

    const listenOutput = outChunks.join("");
    expect(listenOutput).not.toContain(configuredSecret);
    // SAFETY: webhooks listen --json emits `{ listening, secret }` startup JSON.
    const parsedListen = JSON.parse(listenOutput.trim()) as { listening: boolean; secret: string };
    expect(parsedListen.listening).toBe(true);
    expect(parsedListen.secret).toBe("[configured]");

    // Verify PCIFIC_WEBHOOK_SECRET from env is also masked as [configured]
    const envStdin = Object.assign(new PassThrough(), {
      isTTY: true,
      setRawMode: () => {},
    });

    const envStdout = new PassThrough();
    const envOutChunks: string[] = [];
    envStdout.on("data", (chunk: Buffer) => envOutChunks.push(chunk.toString("utf8")));

    const envListenPromise = runWebhooksCommand(
      ["listen", "--forward", "http://127.0.0.1:49999/hook", "--port", "0", "--json"],
      {
        stdin: envStdin,
        stdout: envStdout,
        env: { PCIFIC_WEBHOOK_SECRET: "whsec_env_secret_do_not_echo" },
      },
    );

    await new Promise<void>((resolve) => {
      const check = () => {
        if (envOutChunks.join("").includes("\n")) {
          resolve();
        } else {
          setTimeout(check, 10);
        }
      };

      check();
    });

    envStdin.write("q");
    expect(await envListenPromise).toBe(0);
    expect(envOutChunks.join("")).not.toContain("whsec_env_secret_do_not_echo");
    // SAFETY: webhooks listen --json emits `{ listening, secret }` startup JSON.
    const parsedEnvListen = JSON.parse(envOutChunks.join("").trim()) as { secret: string };
    expect(parsedEnvListen.secret).toBe("[configured]");

    // Verify freshly generated secret IS printed when no secret is supplied
    const genStdin = Object.assign(new PassThrough(), {
      isTTY: true,
      setRawMode: () => {},
    });

    const genStdout = new PassThrough();
    const genOutChunks: string[] = [];
    genStdout.on("data", (chunk: Buffer) => genOutChunks.push(chunk.toString("utf8")));

    const genListenPromise = runWebhooksCommand(
      ["listen", "--forward", "http://127.0.0.1:49999/hook", "--port", "0", "--json"],
      {
        stdin: genStdin,
        stdout: genStdout,
        env: {},
      },
    );

    await new Promise<void>((resolve) => {
      const check = () => {
        if (genOutChunks.join("").includes("\n")) {
          resolve();
        } else {
          setTimeout(check, 10);
        }
      };

      check();
    });

    genStdin.write("q");
    expect(await genListenPromise).toBe(0);
    // SAFETY: webhooks listen --json emits `{ listening, secret }` startup JSON.
    const parsedGenListen = JSON.parse(genOutChunks.join("").trim()) as { secret: string };
    expect(parsedGenListen.secret).toMatch(/^whsec_local_[0-9a-f]{48}$/);

    // Verify PCIFIC_BASE_URL is read from .env.local on `webhooks list` and secrets in errors are redacted
    const dir = mkdtempSync(join(tmpdir(), "pcific-wh-env-"));

    try {
      writeFileSync(
        join(dir, ".env.local"),
        "PCIFIC_TEST_KEY=pcific_test_your_wh_key # comment\nPCIFIC_BASE_URL=https://wh.pcific.test # override\n",
      );
      const seenUrls: string[] = [];
      const errOut: string[] = [];

      const listFailCode = await runWebhooksCommand(["list", "--json"], {
        cwd: dir,
        env: {},
        stdout: (line) => errOut.push(line),
        fetch: async (input) => {
          seenUrls.push(String(input));

          return new Response(
            JSON.stringify({
              code: "AUTH_ERROR",
              error: "Denied pcific_test_your_secret_echo and whsec_secret_echo",
              tryThis: "Rotate your key.",
            }),
            { status: 401 },
          );
        },
      });

      expect(listFailCode).toBe(1);
      expect(seenUrls[0]).toBe("https://wh.pcific.test/api/v1/webhooks");
      const rawErr = errOut.join("\n");
      expect(rawErr).not.toContain("your_secret_echo");
      expect(rawErr).not.toContain("whsec_secret_echo");
      // SAFETY: runWebhooksCommand --json emits structured error JSON.
      const parsedListErr = JSON.parse(rawErr) as { ok: boolean; code: string; tryThis: string };
      expect(parsedListErr.ok).toBe(false);
      expect(parsedListErr.code).toBe("AUTH_ERROR");
      expect(parsedListErr.tryThis).toBeTruthy();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("connects to live SSE /api/v1/webhooks/stream when test key is configured, signs and forwards real events, and supports --local and 404 fallback", async () => {
    const forwarded: Array<{ body: string; signature: string | undefined }> = [];

    const receiver = createServer(async (req, res) => {
      const body = await readBody(req);
      forwarded.push({
        body,
        signature: getHeader(req, "pcific-signature"),
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ received: true }));
    });

    await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", () => resolve()));
    const receiverAddr = receiver.address();

    if (!isAddressInfo(receiverAddr)) {
      throw new Error("Expected TCP AddressInfo from receiver server.");
    }

    const forwardUrl = `http://127.0.0.1:${receiverAddr.port}/hook`;
    let streamRequests = 0;
    let streamAuth = "";
    let streamPath = "";
    let return404 = false;

    const sseServer = createServer((req, res) => {
      streamRequests += 1;
      streamAuth = getHeader(req, "authorization") ?? "";
      streamPath = req.url ?? "";

      if (return404) {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ code: "NOT_FOUND", error: "Stream not enabled" }));

        return;
      }

      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
      });

      const envelope = buildSampleWebhookEvent("safeguard.review_finished", {
        marketplaceId: "shop-live-sse",
        test: true,
        eventId: "evt_sse_live_1",
      });

      res.write(`: heartbeat\n\nevent: webhook\ndata: ${JSON.stringify(envelope)}\n\n`);
      setTimeout(() => {
        res.end();
      }, 60);
    });

    await new Promise<void>((resolve) => sseServer.listen(0, "127.0.0.1", () => resolve()));
    const sseAddr = sseServer.address();

    if (!isAddressInfo(sseAddr)) {
      throw new Error("Expected TCP AddressInfo from SSE server.");
    }

    const sseBaseUrl = `http://127.0.0.1:${sseAddr.port}`;
    const secret = "whsec_sse_live_secret_123";

    try {
      const stdin = Object.assign(new PassThrough(), {
        isTTY: true,
        setRawMode: () => {},
      });

      const outLines: string[] = [];

      const listenPromise = runWebhooksCommand(
        [
          "listen",
          "--forward",
          forwardUrl,
          "--port",
          "0",
          "--secret",
          secret,
          "--base-url",
          sseBaseUrl,
        ],
        {
          stdin,
          stdout: (line) => outLines.push(line),
          stderr: (line) => outLines.push(line),
          env: {
            PCIFIC_TEST_KEY: "pcific_test_sse_key_1234",
            PCIFIC_MARKETPLACE_ID: "shop-live-sse",
          },
        },
      );

      await new Promise<void>((resolve, reject) => {
        const deadline = Date.now() + 3000;

        const poll = () => {
          if (forwarded.length >= 1) {
            resolve();
          } else if (Date.now() > deadline) {
            reject(new Error(`Timed out waiting for SSE forwarded webhook. Output: ${outLines.join("\n")}`));
          } else {
            setTimeout(poll, 20);
          }
        };

        poll();
      });

      stdin.write("q");
      expect(await listenPromise).toBe(0);

      expect(streamRequests).toBe(1);
      expect(streamAuth).toBe("Bearer pcific_test_sse_key_1234");
      expect(streamPath).toBe("/api/v1/webhooks/stream?marketplaceId=shop-live-sse");
      expect(forwarded).toHaveLength(1);

      const verified = await verifyWebhookSignature({
        rawBody: forwarded[0]!.body,
        signatureHeader: forwarded[0]!.signature ?? "",
        secret,
      });

      expect(verified.valid).toBe(true);
      expect(outLines.join("\n")).toContain("safeguard.review_finished");

      // --local must skip connecting to /api/v1/webhooks/stream
      const localStdin = Object.assign(new PassThrough(), {
        isTTY: true,
        setRawMode: () => {},
      });

      const localOut: string[] = [];

      const localPromise = runWebhooksCommand(
        ["listen", "--forward", forwardUrl, "--port", "0", "--local", "--base-url", sseBaseUrl],
        {
          stdin: localStdin,
          stdout: (line) => localOut.push(line),
          env: { PCIFIC_TEST_KEY: "pcific_test_sse_key_1234" },
        },
      );

      await new Promise<void>((resolve) => setTimeout(resolve, 60));
      localStdin.write("q");
      expect(await localPromise).toBe(0);
      expect(streamRequests).toBe(1);

      // 404 fallback stays running cleanly with a helpful message
      return404 = true;

      const fallbackStdin = Object.assign(new PassThrough(), {
        isTTY: true,
        setRawMode: () => {},
      });

      const fallbackOut: string[] = [];

      const fallbackPromise = runWebhooksCommand(
        ["listen", "--forward", forwardUrl, "--port", "0", "--base-url", sseBaseUrl],
        {
          stdin: fallbackStdin,
          stdout: (line) => fallbackOut.push(line),
          stderr: (line) => fallbackOut.push(line),
          env: { PCIFIC_TEST_KEY: "pcific_test_sse_key_1234" },
        },
      );

      await new Promise<void>((resolve) => setTimeout(resolve, 80));
      fallbackStdin.write("q");
      expect(await fallbackPromise).toBe(0);
      expect(fallbackOut.join("\n")).toMatch(/local/i);
    } finally {
      await new Promise<void>((resolve) => receiver.close(() => resolve()));
      await new Promise<void>((resolve) => sseServer.close(() => resolve()));
    }
  });
});

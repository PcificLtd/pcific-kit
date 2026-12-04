import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  isJsonNumber,
  isJsonObject,
  isJsonString,
  type ApiJsonObject,
  type ApiJsonValue,
} from "../api/catalog.js";
import { runCli } from "../bin.js";

function captureStreams() {
  const outChunks: string[] = [];
  const errChunks: string[] = [];
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  stdout.on("data", (chunk: Buffer) => outChunks.push(chunk.toString("utf8")));
  stderr.on("data", (chunk: Buffer) => errChunks.push(chunk.toString("utf8")));

  return {
    stdout,
    stderr,
    out: () => outChunks.join(""),
    err: () => errChunks.join(""),
  };
}

interface RecordedReq {
  method: string;
  pathname: string;
  stubHeader: string | undefined;
}

describe("pcific smoke and doctor --smoke", () => {
  const tempDirs: string[] = [];
  let server: Server;
  let baseUrl = "";
  let allowedScopes: string[] = [];
  let failSafeguard = false;
  const recorded: RecordedReq[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");

      const rawStub = req.headers["x-pcific-test-ai"];
      const stubHeader = Array.isArray(rawStub) ? rawStub[0] : rawStub;

      recorded.push({
        method: req.method ?? "GET",
        pathname: reqUrl.pathname,
        stubHeader,
      });

      if (reqUrl.pathname === "/api/v1/key") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            id: "key_smoke",
            name: "Smoke Test Key",
            kind: "test",
            prefix: "pcific_test_smk",
            can: allowedScopes,
            marketplace: { id: "mp_smoke_1", name: "Smoke Shop" },
          }),
        );

        return;
      }

      if (reqUrl.pathname === "/api/v1/usage") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ requests: 1 }));

        return;
      }

      if (reqUrl.pathname === "/api/v1/catalogue/status") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            catalogue: { enabled: true, status: "published", version: 1, entryCount: 2 },
          }),
        );

        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/v1/message-check") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ verdict: "allow", testAiStub: true }));

        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/v1/ask-pcific") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ status: "answered", text: "Stub answer", testAiStub: true }));

        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/v1/safeguard/reviews") {
        if (failSafeguard) {
          res.writeHead(422, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              code: "SCHEMA_REQUIRED",
              error: "Publish a listing schema before calling Safeguard.",
              tryThis: "Run npx pcific schema push --publish and retry.",
            }),
          );

          return;
        }

        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ reviewId: "rev_smoke_1", status: "done", testAiStub: true }));

        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/v1/listings") {
        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ runId: "run_smoke_1", status: "listing", testAiStub: true }));

        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/v1/pixel-trace/captures") {
        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: "cap_smoke_1", code: "PT-SMK", status: "open" }));

        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/v1/pixel-trace/captures/cap_smoke_1/retract") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: "cap_smoke_1", status: "retracted" }));

        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/v1/dispute-pack/disputes") {
        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: "dp_smoke_1", status: "queued" }));

        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/v1/dispute-pack/sales") {
        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify({ listing: { code: "LST-SMK" }, sale: { id: "sale_smoke_1" } }));

        return;
      }

      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: "NOT_FOUND", error: "Not found", tryThis: "Check path." }));
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    // SAFETY: server.listen on 127.0.0.1:0 returns IPv4 AddressInfo.
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(() => {
    recorded.length = 0;
    failSafeguard = false;

    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  });

  it("discovers scopes from /api/v1/key, runs free stub checks for permitted tools, retracts pixel-trace capture, and skips unpermitted tools", async () => {
    allowedScopes = ["message-check", "safeguard", "pixel-trace"];

    const dir = mkdtempSync(path.join(tmpdir(), "pcific-smoke-test-"));
    tempDirs.push(dir);
    writeFileSync(path.join(dir, ".env"), "PCIFIC_TEST_KEY=pcific_test_smoke_key_1234\n");

    const streams = captureStreams();

    const code = await runCli(["smoke", "--json", "--base-url", baseUrl], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: streams.stdout, stderr: streams.stderr },
    });

    expect(code).toBe(0);

    // SAFETY: pcific smoke --json emits structured JSON report.
    const report = JSON.parse(streams.out()) as {
      ok: boolean;
      results: Array<{ tool: string; status: string; latencyMs?: number }>;
    };

    expect(report.ok).toBe(true);
    const byTool = new Map(report.results.map((r) => [r.tool, r]));
    expect(byTool.get("message-check")?.status).toBe("pass");
    expect(byTool.get("safeguard")?.status).toBe("pass");
    expect(byTool.get("pixel-trace")?.status).toBe("pass");
    expect(byTool.get("ask-pcific")?.status).toBe("skip");
    expect(byTool.get("orbit")?.status).toBe("skip");
    expect(byTool.get("dispute-pack")?.status).toBe("skip");

    // Verify X-PCIFIC-Test-AI: stub on every tool POST and cleanup retract for pixel-trace
    const toolPosts = recorded.filter((r) => r.method === "POST");
    expect(toolPosts.map((r) => r.pathname)).toContain("/api/v1/pixel-trace/captures/cap_smoke_1/retract");
    expect(toolPosts.every((r) => r.stubHeader === "stub")).toBe(true);
  });

  it("supports --tools filter, reports tryThis on failure, and works via doctor --smoke", async () => {
    allowedScopes = ["message-check", "safeguard", "orbit", "ask-pcific", "pixel-trace", "dispute-pack"];
    failSafeguard = true;

    const dir = mkdtempSync(path.join(tmpdir(), "pcific-smoke-fail-"));
    tempDirs.push(dir);
    writeFileSync(path.join(dir, ".env"), "PCIFIC_TEST_KEY=pcific_test_smoke_key_1234\n");
    writeFileSync(path.join(dir, ".gitignore"), ".env\n");

    const smokeStreams = captureStreams();

    const smokeCode = await runCli(
      ["smoke", "--tools", "message-check,safeguard", "--json", "--base-url", baseUrl],
      {
        cwd: dir,
        env: {},
        uiOptions: { stdout: smokeStreams.stdout, stderr: smokeStreams.stderr },
      },
    );

    expect(smokeCode).toBe(1);

    // SAFETY: pcific smoke --json emits structured JSON report.
    const report = JSON.parse(smokeStreams.out()) as {
      ok: boolean;
      results: Array<{ tool: string; status: string; tryThis?: string }>;
    };

    expect(report.ok).toBe(false);
    expect(report.results).toHaveLength(2);
    const sg = report.results.find((r) => r.tool === "safeguard");
    expect(sg?.status).toBe("fail");
    expect(sg?.tryThis).toContain("npx pcific schema push --publish");

    // Now test doctor --smoke when everything passes
    failSafeguard = false;
    const doctorStreams = captureStreams();

    const doctorCode = await runCli(["doctor", "--smoke", "--json", "--base-url", baseUrl], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: doctorStreams.stdout, stderr: doctorStreams.stderr },
    });

    expect(doctorCode).toBe(0);

    // SAFETY: pcific doctor --json emits structured JSON report.
    const doctorReport = JSON.parse(doctorStreams.out()) as {
      ok: boolean;
      checks: Array<{ id: string; status: string }>;
    };

    expect(doctorReport.ok).toBe(true);
    expect(doctorReport.checks.some((c) => c.id === "smoke-message-check" && c.status === "pass")).toBe(
      true,
    );
    expect(doctorReport.checks.some((c) => c.id === "smoke-dispute-pack" && c.status === "pass")).toBe(
      true,
    );
  });

  it("discovers published schema category + valid fields for Safeguard and seeds Dispute Pack evidence before starting a dispute", async () => {
    const seededListingRefs = new Set<string>();
    let capturedSafeguardBody: ApiJsonObject | undefined;
    let capturedSaleBody: ApiJsonObject | undefined;
    let capturedDisputeBody: ApiJsonObject | undefined;

    const strictServer = createServer(async (req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      const chunks: Buffer[] = [];

      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }

      const rawBody = Buffer.concat(chunks).toString("utf8");
      // SAFETY: JSON.parse returns JSON values matching ApiJsonValue.
      const parsedRaw = rawBody.trim() ? (JSON.parse(rawBody) as ApiJsonValue) : {};
      const parsedBody: ApiJsonObject = isJsonObject(parsedRaw) ? parsedRaw : {};

      if (req.method === "GET" && reqUrl.pathname === "/api/v1/key") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            id: "key_strict",
            kind: "test",
            can: ["safeguard", "dispute-pack", "read"],
            marketplace: { id: "mp_strict_1", name: "Strict Shop" },
          }),
        );

        return;
      }

      if (req.method === "GET" && reqUrl.pathname === "/api/v1/schema-versions") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            versions: [{ version: 2, publishedAt: "2026-12-01T00:00:00Z", categoryCount: 2 }],
            newestCategories: [
              { category: "Watches", parent: null },
              { category: "Diver Watches", parent: "Watches" },
            ],
          }),
        );

        return;
      }

      if (req.method === "GET" && reqUrl.pathname === "/api/v1/schema-versions/2/categories/Watches") {
        res.writeHead(200, { "content-type": "application/schema+json" });
        res.end(
          JSON.stringify({
            type: "object",
            required: ["title", "condition", "askingPrice", "caseDiameterMm"],
            properties: {
              title: { type: "string", minLength: 3 },
              condition: { type: "string", enum: ["New", "Used"] },
              askingPrice: {
                type: "object",
                "x-pcific-money": true,
                required: ["amount", "currency"],
                properties: {
                  amount: { type: "integer", minimum: 100 },
                  currency: { type: "string", const: "GBP" },
                },
              },
              caseDiameterMm: { type: "integer", minimum: 28, maximum: 50 },
            },
          }),
        );

        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/v1/safeguard/reviews") {
        capturedSafeguardBody = parsedBody;

        if (!isJsonString(parsedBody.category) || parsedBody.category !== "Watches") {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              code: "CATEGORY_REQUIRED",
              error: "The request does not say the listing's category, so Safeguard does not know its fields.",
              tryThis: 'Send "category": "Watches".',
            }),
          );

          return;
        }

        const listing = isJsonObject(parsedBody.listing) ? parsedBody.listing : {};
        const price = isJsonObject(listing.askingPrice) ? listing.askingPrice : undefined;

        if (
          !isJsonString(listing.title) ||
          listing.title.length < 3 ||
          (listing.condition !== "New" && listing.condition !== "Used") ||
          !price ||
          !isJsonNumber(price.amount) ||
          price.amount < 100 ||
          price.currency !== "GBP" ||
          !isJsonNumber(listing.caseDiameterMm) ||
          listing.caseDiameterMm < 28 ||
          listing.caseDiameterMm > 50
        ) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              code: "INVALID_LISTING",
              error: "Listing does not match published Watches schema.",
              tryThis: "Provide valid title, condition, askingPrice, and caseDiameterMm.",
            }),
          );

          return;
        }

        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ reviewId: "rev_strict_1", status: "done", testAiStub: true }));

        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/v1/dispute-pack/sales") {
        capturedSaleBody = parsedBody;

        if (isJsonString(parsedBody.listingRef) && parsedBody.listingRef.length > 0) {
          seededListingRefs.add(parsedBody.listingRef);
        }

        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify({ listing: { code: "LST-1" }, sale: { id: "sale_1" } }));

        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/v1/dispute-pack/disputes") {
        capturedDisputeBody = parsedBody;
        const ref = isJsonString(parsedBody.listingRef) ? parsedBody.listingRef : "";

        if (!seededListingRefs.has(ref)) {
          res.writeHead(404, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              code: "DISPUTE_PACK_NO_EVIDENCE",
              error: "Dispute Pack holds no evidence for this listingRef, so there is nothing to build a pack from.",
              tryThis: "Send the listing, sale, messages or tracking with this listingRef first.",
            }),
          );

          return;
        }

        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: "dp_strict_1", status: "queued" }));

        return;
      }

      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: "NOT_FOUND", error: "Not found", tryThis: "Check path." }));
    });

    await new Promise<void>((resolve) => strictServer.listen(0, "127.0.0.1", () => resolve()));
    // SAFETY: strictServer.listen on 127.0.0.1:0 returns IPv4 AddressInfo.
    const strictAddr = strictServer.address() as AddressInfo;
    const strictUrl = `http://127.0.0.1:${strictAddr.port}`;

    try {
      const dir = mkdtempSync(path.join(tmpdir(), "pcific-smoke-strict-"));
      tempDirs.push(dir);
      writeFileSync(path.join(dir, ".env"), "PCIFIC_TEST_KEY=pcific_test_example_smoke_1234\n");

      const streams = captureStreams();

      const code = await runCli(
        ["smoke", "--tools", "safeguard,dispute-pack", "--json", "--base-url", strictUrl],
        {
          cwd: dir,
          env: {},
          uiOptions: { stdout: streams.stdout, stderr: streams.stderr },
        },
      );

      expect(code).toBe(0);

      // SAFETY: pcific smoke --json emits structured JSON report.
      const report = JSON.parse(streams.out()) as {
        ok: boolean;
        results: Array<{ tool: string; status: string }>;
      };

      expect(report.ok).toBe(true);
      expect(report.results.every((r) => r.status === "pass")).toBe(true);
      expect(capturedSafeguardBody?.category).toBe("Watches");
      expect(capturedSaleBody?.listingRef).toBe(capturedDisputeBody?.listingRef);
      expect(capturedSaleBody?.orderId).toBe(capturedDisputeBody?.orderId);
      expect(capturedSaleBody?.buyerId).toBe(capturedDisputeBody?.buyerId);
    } finally {
      await new Promise<void>((resolve, reject) =>
        strictServer.close((e) => (e ? reject(e) : resolve())),
      );
    }
  });
});

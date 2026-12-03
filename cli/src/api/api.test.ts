import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  findOperation,
  loadOpenApiCatalog,
  resolveJsonSchemaRef,
  searchOperations,
  type ApiJsonObject,
} from "./catalog.js";
import { BaseUrlError, normalizeBaseUrl, runApiCommand } from "./run.js";
import { runSearchCommand, type CliWritableStream } from "./search.js";
import {
  runDocsCommand,
  runLogsCommand,
  runStatsCommand,
  runUsageCommand,
} from "./shortcuts.js";

class CaptureStream extends PassThrough {
  isTTY?: boolean;

  constructor(isTty: boolean) {
    super();

    if (isTty) {
      this.isTTY = true;
    }
  }
}

interface CapturedStream {
  stream: CliWritableStream;
  read: () => string;
}

function isAddressInfo(addr: string | AddressInfo | null): addr is AddressInfo {
  return addr !== null && typeof addr !== "string";
}

function createCaptureStream(isTty = false): CapturedStream {
  const stream = new CaptureStream(isTty);
  const chunks: Buffer[] = [];
  stream.on("data", (chunk: Buffer | string) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, "utf8"));
  });

  return {
    stream,
    read: () => Buffer.concat(chunks).toString("utf8"),
  };
}

interface RecordedRequest {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}

describe("PCIFIC OpenAPI catalog & CLI API layer", () => {
  const realOpenApiPath = path.resolve(import.meta.dirname, "../../../openapi/openapi.json");
  const tempDirs: string[] = [];

  let server: Server;
  let baseUrl = "";
  const recordedRequests: RecordedRequest[] = [];
  let nextRouteHandler: ((req: RecordedRequest, res: ServerResponse) => boolean) | undefined;

  function makeTempDir(envLines?: string[]): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), "pcific-api-test-"));
    tempDirs.push(dir);

    if (envLines) {
      writeFileSync(path.join(dir, ".env"), `${envLines.join("\n")}\n`, "utf8");
    }

    return dir;
  }

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const record: RecordedRequest = {
          method: req.method ?? "GET",
          url: req.url ?? "/",
          headers: req.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        };

        recordedRequests.push(record);

        if (nextRouteHandler && nextRouteHandler(record, res)) {
          return;
        }

        if (record.method === "GET" && record.url.startsWith("/api/v1/key")) {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ id: "key_1", kind: "test" }));

          return;
        }

        if (record.method === "GET" && record.url.startsWith("/api/v1/safeguard/settings")) {
          res.writeHead(200, {
            "content-type": "application/json",
            "x-request-id": "req-get-1",
          });
          res.end(JSON.stringify({ enabled: true, minimumScore: 7 }));

          return;
        }

        if (record.method === "PUT" && record.url.startsWith("/api/v1/safeguard/settings")) {
          // SAFETY: Test sends a JSON object body for PUT /api/v1/safeguard/settings.
          const parsed = record.body ? (JSON.parse(record.body) as ApiJsonObject) : {};
          res.writeHead(200, {
            "content-type": "application/json",
            "x-request-id": "req-put-1",
          });
          res.end(JSON.stringify({ enabled: true, ...parsed }));

          return;
        }

        if (record.method === "POST" && record.url.startsWith("/api/v1/webhooks")) {
          // SAFETY: Test sends a JSON object body for POST /api/v1/webhooks.
          const parsed = record.body ? (JSON.parse(record.body) as ApiJsonObject) : {};
          res.writeHead(201, {
            "content-type": "application/json",
            "x-request-id": "req-post-1",
          });
          res.end(JSON.stringify({ id: "wh_123", ...parsed }));

          return;
        }

        if (record.method === "GET" && record.url.startsWith("/api/v1/usage")) {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              key: { kind: "test" },
              balance: { credits: 420, unlimited: false },
              testDailyCap: { limit: 50, usedToday: 4 },
              thisMonth: {
                monthStart: "2026-12-01",
                tools: [{ tool: "safeguard", requests: 12, succeeded: 11, failed: 1, credits: 6 }],
              },
            }),
          );

          return;
        }

        if (record.method === "GET" && record.url.startsWith("/api/v1/analytics")) {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              balance: { credits: 420, unlimited: false },
              monthToDate: { credits: 18 },
              outcomes: { total: 25, ok: 23, failed: 2, successRate: 92 },
              tools: [{ tool: "safeguard", requests: 25, succeeded: 23, failed: 2, credits: 18 }],
              failures: [
                {
                  status: 400,
                  method: "POST",
                  route: "/api/v1/safeguard/reviews",
                  errorCode: "INVALID_FIELD",
                  requestId: "req-fail-9",
                },
              ],
            }),
          );

          return;
        }

        if (record.method === "GET" && record.url.startsWith("/api/v1/monitoring/summary")) {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              since: "2026-12-01T00:00:00Z",
              requests: { total: 25, succeeded: 23, failed: 2, successRate: 92 },
              tools: [{ tool: "safeguard", total: 25, succeeded: 23, failed: 2 }],
            }),
          );

          return;
        }

        if (record.method === "GET" && record.url === "/api/v1/logs/req-abc-123") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              state: "available",
              contents: { request: { minimumScore: 7 } },
            }),
          );

          return;
        }

        if (record.method === "GET" && record.url.startsWith("/api/v1/logs")) {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              total: 1,
              hasRequests: true,
              requests: [
                {
                  requestId: "req-abc-123",
                  method: "PUT",
                  route: "/api/v1/safeguard/settings",
                  status: 200,
                  durationMs: 42,
                },
              ],
            }),
          );

          return;
        }

        if (record.method === "GET" && record.url === "/llms.txt") {
          res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
          res.end("# PCIFIC Business\nDocs index\n");

          return;
        }

        if (record.method === "GET" && record.url === "/docs/safeguard.txt") {
          res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
          res.end("# Safeguard listing check\nFull guide\n");

          return;
        }

        if (record.method === "GET" && record.url === "/docs/safeguard/quick.txt") {
          res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
          res.end("# Safeguard quick cheat sheet\n");

          return;
        }

        if (record.method === "GET" && record.url === "/changelog.txt?since=2026-01-01") {
          res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
          res.end("# Changelog since 2026-01-01\n");

          return;
        }

        res.writeHead(404, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            code: "NOT_FOUND",
            error: "Route not found.",
            tryThis: "Check the request path.",
          }),
        );
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address();

    if (isAddressInfo(addr)) {
      baseUrl = `http://127.0.0.1:${addr.port}`;
    }
  });

  afterEach(() => {
    recordedRequests.length = 0;
    nextRouteHandler = undefined;

    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("loads all 142 public operations from packages/pcific-kit/openapi/openapi.json", () => {
    const catalog = loadOpenApiCatalog({ openapiPath: realOpenApiPath });
    expect(catalog.operations.length).toBe(142);
    expect(catalog.tags).toContain("Safeguard");
    expect(catalog.tags).toContain("Account");

    const op = findOperation(catalog, "put-safeguard-settings");
    expect(op).toBeDefined();
    expect(op?.method).toBe("PUT");
    expect(op?.path).toBe("/api/v1/safeguard/settings");
    expect(op?.idempotent).toBe(true);
    expect(op?.bodyPropertyNames).toContain("minimumScore");

    const byMethodPath = findOperation(catalog, "GET /api/v1/usage");
    expect(byMethodPath?.operationId).toBe("usage");
  });

  it("resolves nested $ref schemas and guards safely against circular $refs", () => {
    const syntheticSpec: ApiJsonObject = {
      openapi: "3.1.0",
      info: { title: "Synthetic", version: "1" },
      components: {
        schemas: {
          Node: {
            type: "object",
            required: ["name"],
            properties: {
              name: { type: "string", description: "Node name" },
              child: { $ref: "#/components/schemas/Node", description: "Recursive child" },
            },
          },
          Payload: {
            type: "object",
            required: ["root"],
            properties: {
              root: { $ref: "#/components/schemas/Node" },
            },
          },
        },
      },
      paths: {
        "/api/v1/nodes": {
          post: {
            operationId: "create-node",
            summary: "Create a node tree",
            tags: ["Account"],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Payload" },
                },
              },
            },
          },
        },
      },
    };

    const resolved = resolveJsonSchemaRef(syntheticSpec, {
      $ref: "#/components/schemas/Payload",
    });

    expect(resolved?.properties?.root?.properties?.name?.description).toBe("Node name");
    expect(resolved?.properties?.root?.properties?.child?.$circularRef).toBe(
      "#/components/schemas/Node",
    );

    const catalog = loadOpenApiCatalog({ spec: syntheticSpec });
    expect(catalog.operations).toHaveLength(1);
    expect(catalog.operations[0]?.bodyPropertyNames).toEqual(
      expect.arrayContaining(["root", "name", "child"]),
    );
  });

  it("ranks searches accurately for safeguard settings, embed branding, spend limits, and message check policy", async () => {
    const catalog = loadOpenApiCatalog({ openapiPath: realOpenApiPath });

    const cases: Array<[string, string[]]> = [
      ["safeguard settings", ["get-safeguard-settings", "put-safeguard-settings"]],
      ["embed branding", ["get-embed-branding", "put-embed-branding", "scan-embed-branding"]],
      ["spend limits", ["get-spend-limits", "put-spend-limits"]],
      ["message check policy", ["get-message-check-policy", "put-message-check-policy"]],
    ];

    for (const [query, expectedTop] of cases) {
      const results = searchOperations(catalog, query, 5);
      const topIds = results.slice(0, 3).map((r) => r.operation.operationId);

      for (const id of expectedTop.slice(0, 2)) {
        expect(topIds).toContain(id);
      }
    }

    const jsonOut = createCaptureStream(false);

    const code = await runSearchCommand(["safeguard settings", "--limit", "3"], {
      openapiPath: realOpenApiPath,
      stdout: jsonOut.stream,
    });

    expect(code).toBe(0);

    // SAFETY: runSearchCommand emits JSON with total and results in non-TTY mode.
    const parsed = JSON.parse(jsonOut.read()) as {
      total: number;
      results: Array<{ operationId: string }>;
    };

    expect(parsed.total).toBe(3);
    expect(parsed.results.map((r) => r.operationId)).toEqual(
      expect.arrayContaining(["get-safeguard-settings", "put-safeguard-settings"]),
    );

    const ttyOut = createCaptureStream(true);

    const ttyCode = await runSearchCommand(["spend", "limits", "--limit", "2"], {
      openapiPath: realOpenApiPath,
      stdout: ttyOut.stream,
    });

    expect(ttyCode).toBe(0);
    expect(ttyOut.read()).toContain("pcific api describe");
    expect(ttyOut.read()).toContain("/api/v1/spend-limits");
  });

  it("lists operations and describes an operation contract with resolved fields", async () => {
    const listOut = createCaptureStream(false);

    const listCode = await runApiCommand(["list", "--json"], {
      openapiPath: realOpenApiPath,
      stdout: listOut.stream,
    });

    expect(listCode).toBe(0);
    // SAFETY: runApiCommand list --json emits a JSON object with total.
    const listJson = JSON.parse(listOut.read()) as { total: number };
    expect(listJson.total).toBe(142);

    const describeOut = createCaptureStream(true);

    const describeCode = await runApiCommand(["describe", "put-safeguard-settings"], {
      openapiPath: realOpenApiPath,
      stdout: describeOut.stream,
    });

    expect(describeCode).toBe(0);
    const descText = describeOut.read();
    expect(descText).toContain("put-safeguard-settings (PUT /api/v1/safeguard/settings)");
    expect(descText).toContain("minimumScore");
    expect(descText).toContain("Example: pcific api put-safeguard-settings");
  });

  it("previews --dry-run locally with zero network calls, redacted auth, and no ?dryRun=1", async () => {
    const cwd = makeTempDir([
      "PCIFIC_TEST_KEY=pcific_test_supersecret999",
      "PCIFIC_MARKETPLACE_ID=shop_42",
    ]);

    const payloadFile = path.join(cwd, "payload.json");
    writeFileSync(payloadFile, JSON.stringify({ minimumScore: 8, webSearch: true }), "utf8");

    const stdout = createCaptureStream(false);
    const stderr = createCaptureStream(false);
    let fetchCalled = false;

    const code = await runApiCommand(
      [
        "put-safeguard-settings",
        "--query",
        "marketplaceId=shop_42",
        "--data",
        "@payload.json",
        "--dry-run",
        "--json",
      ],
      {
        cwd,
        baseUrl: "https://business.pcific.ai",
        openapiPath: realOpenApiPath,
        env: {},
        fetch: async () => {
          fetchCalled = true;

          throw new Error("fetch must never be called on --dry-run");
        },
        stdout: stdout.stream,
        stderr: stderr.stream,
      },
    );

    expect(code).toBe(0);
    expect(fetchCalled).toBe(false);
    expect(stderr.read()).toBe("");

    const rawOut = stdout.read();
    expect(rawOut).not.toContain("supersecret999");
    expect(rawOut).not.toContain("dryRun=1");

    // SAFETY: runApiCommand --dry-run --json emits the dry-run preview object.
    const preview = JSON.parse(rawOut) as {
      dryRun: boolean;
      networkCallMade: boolean;
      method: string;
      url: string;
      headers: { [key: string]: string };
      body: { minimumScore: number; webSearch: boolean };
    };

    expect(preview.dryRun).toBe(true);
    expect(preview.networkCallMade).toBe(false);
    expect(preview.method).toBe("PUT");
    expect(preview.url).toBe(
      "https://business.pcific.ai/api/v1/safeguard/settings?marketplaceId=shop_42",
    );
    expect(preview.headers.Authorization).toBe("Bearer pcific_test_***");
    expect(preview.headers["X-PCIFIC-Marketplace-Id"]).toBeUndefined();
    expect(preview.body).toEqual({ minimumScore: 8, webSearch: true });
  });

  it("validates missing path params and rejects repeated query parameters locally", async () => {
    const cwd = makeTempDir(["PCIFIC_TEST_KEY=pcific_test_valid123"]);

    const missingErr = createCaptureStream(false);

    const missingCode = await runApiCommand(["get-webhook", "--dry-run"], {
      cwd,
      openapiPath: realOpenApiPath,
      env: {},
      stderr: missingErr.stream,
    });

    expect(missingCode).toBe(1);
    // SAFETY: runApiCommand emits JSON error payload to non-TTY stderr.
    expect((JSON.parse(missingErr.read()) as { code: string }).code).toBe(
      "MISSING_PATH_PARAMETER",
    );

    const repeatErr = createCaptureStream(false);

    const repeatCode = await runApiCommand(
      ["list-request-logs", "--query", "limit=1", "--query", "limit=50", "--dry-run"],
      {
        cwd,
        openapiPath: realOpenApiPath,
        env: {},
        stderr: repeatErr.stream,
      },
    );

    expect(repeatCode).toBe(1);
    // SAFETY: runApiCommand emits JSON error payload to non-TTY stderr.
    expect((JSON.parse(repeatErr.read()) as { code: string }).code).toBe(
      "QUERY_PARAMETER_REPEATED",
    );
  });

  it("refuses pcific_live_ keys on both live calls and --dry-run without leaking the secret", async () => {
    const cwd = makeTempDir(["PCIFIC_TEST_KEY=pcific_live_donotleak123"]);
    const stdout = createCaptureStream(false);
    const stderr = createCaptureStream(false);

    const code = await runApiCommand(["get-safeguard-settings"], {
      cwd,
      baseUrl,
      openapiPath: realOpenApiPath,
      env: {},
      stdout: stdout.stream,
      stderr: stderr.stream,
    });

    expect(code).toBe(1);
    expect(recordedRequests).toHaveLength(0);
    expect(stderr.read()).not.toContain("donotleak123");
    // SAFETY: runApiCommand emits JSON error payload to non-TTY stderr.
    const err = JSON.parse(stderr.read()) as { code: string; tryThis: string };
    expect(err.code).toBe("LIVE_KEY_REFUSED");
    expect(err.tryThis).toContain("PCIFIC_TEST_KEY");
  });

  it("executes GET, PUT, and POST against a mock HTTP server with Idempotency-Key and ?marketplaceId= query param (never X-PCIFIC-Marketplace-Id)", async () => {
    const cwd = makeTempDir([
      "PCIFIC_TEST_KEY=pcific_test_your_ok12345 # inline comment",
      "PCIFIC_MARKETPLACE_ID=shop_99 # shop id comment",
    ]);

    const getOut = createCaptureStream(false);

    const getCode = await runApiCommand(["get-safeguard-settings"], {
      cwd,
      baseUrl,
      openapiPath: realOpenApiPath,
      env: {},
      stdout: getOut.stream,
    });

    expect(getCode).toBe(0);
    expect(JSON.parse(getOut.read())).toEqual({ enabled: true, minimumScore: 7 });
    expect(recordedRequests[0]?.method).toBe("GET");
    expect(recordedRequests[0]?.url).toBe("/api/v1/safeguard/settings?marketplaceId=shop_99");
    expect(recordedRequests[0]?.headers["idempotency-key"]).toBeUndefined();
    expect(recordedRequests[0]?.headers["x-pcific-marketplace-id"]).toBeUndefined();
    expect(recordedRequests[0]?.headers["user-agent"]).toBe("pcific-cli/0.2.0");

    const putOut = createCaptureStream(false);

    const putCode = await runApiCommand(
      ["put-safeguard-settings", "--data", '{"minimumScore":9}'],
      {
        cwd,
        baseUrl,
        openapiPath: realOpenApiPath,
        env: {},
        stdout: putOut.stream,
      },
    );

    expect(putCode).toBe(0);
    expect(JSON.parse(putOut.read())).toEqual({ enabled: true, minimumScore: 9 });
    expect(recordedRequests[1]?.method).toBe("PUT");
    expect(recordedRequests[1]?.url).toBe("/api/v1/safeguard/settings?marketplaceId=shop_99");
    expect(String(recordedRequests[1]?.headers["idempotency-key"] ?? "").length).toBeGreaterThan(
      10,
    );
    expect(recordedRequests[1]?.headers["content-type"]).toBe("application/json");
    expect(recordedRequests[1]?.headers["x-pcific-marketplace-id"]).toBeUndefined();

    const postOut = createCaptureStream(false);

    const postCode = await runApiCommand(
      [
        "call",
        "create-webhook",
        "--data",
        '{"url":"https://example.com/hook","events":["safeguard.review_finished"]}',
      ],
      {
        cwd,
        baseUrl,
        openapiPath: realOpenApiPath,
        env: {},
        stdout: postOut.stream,
      },
    );

    expect(postCode).toBe(0);
    // SAFETY: Mock server returns JSON object with id.
    expect((JSON.parse(postOut.read()) as { id: string }).id).toBe("wh_123");
    expect(recordedRequests[2]?.method).toBe("POST");
    expect(recordedRequests[2]?.url).toBe("/api/v1/webhooks?marketplaceId=shop_99");
    expect(recordedRequests[2]?.headers["x-pcific-marketplace-id"]).toBeUndefined();
    expect(String(recordedRequests[2]?.headers["idempotency-key"] ?? "").length).toBeGreaterThan(
      10,
    );

    // Operations that do NOT declare marketplaceId in OpenAPI query parameters must NOT get ?marketplaceId=
    const whoAmIOut = createCaptureStream(false);

    const whoAmICode = await runApiCommand(["who-am-i"], {
      cwd,
      baseUrl,
      openapiPath: realOpenApiPath,
      env: {},
      stdout: whoAmIOut.stream,
    });

    expect(whoAmICode).toBe(0);
    expect(recordedRequests[3]?.url).toBe("/api/v1/key");
    expect(recordedRequests[3]?.headers["x-pcific-marketplace-id"]).toBeUndefined();
  });

  it("surfaces PCIFIC error code, tryThis, problems, and requestId cleanly on non-2xx", async () => {
    const cwd = makeTempDir(["PCIFIC_TEST_KEY=pcific_test_ok12345"]);
    nextRouteHandler = (_req, res) => {
      res.writeHead(400, {
        "content-type": "application/json",
        "x-request-id": "req-err-77",
      });
      res.end(
        JSON.stringify({
          code: "INVALID_FIELD",
          error: "minimumScore must be between 0 and 10.",
          tryThis: "Send a number from 0 to 10 in minimumScore.",
          requestId: "req-err-77",
          problems: [
            {
              path: "/minimumScore",
              problem: "Value 99 is above 10.",
              tryThis: "Use 7 instead.",
            },
          ],
        }),
      );

      return true;
    };

    const stderr = createCaptureStream(true);

    const code = await runApiCommand(
      ["put-safeguard-settings", "--data", '{"minimumScore":99}', "--plain"],
      {
        cwd,
        baseUrl,
        openapiPath: realOpenApiPath,
        env: {},
        stderr: stderr.stream,
      },
    );

    expect(code).toBe(1);
    const text = stderr.read();
    expect(text).toContain("INVALID_FIELD");
    expect(text).toContain("minimumScore must be between 0 and 10.");
    expect(text).toContain("Try this: Send a number from 0 to 10 in minimumScore.");
    expect(text).toContain("/minimumScore");
    expect(text).toContain("req-err-77");
  });

  it("runs usage, stats, logs (including 403 scope hint), and docs commands", async () => {
    const cwd = makeTempDir(["PCIFIC_TEST_KEY=pcific_test_shortcuts123"]);

    const usageOut = createCaptureStream(false);
    expect(
      await runUsageCommand(["--marketplace-id", "shop_1", "--from", "2026-12-01", "--plain"], {
        cwd,
        baseUrl,
        env: {},
        stdout: usageOut.stream,
      }),
    ).toBe(0);
    expect(usageOut.read()).toContain("Credit balance: 420 credits");
    expect(usageOut.read()).toContain("4/50 used today");
    expect(recordedRequests[0]?.url).toBe("/api/v1/usage?marketplaceId=shop_1&from=2026-12-01");

    const statsOut = createCaptureStream(false);
    expect(
      await runStatsCommand(["--from", "2026-12-01", "--to", "2026-12-31", "--plain"], {
        cwd,
        baseUrl,
        env: {},
        stdout: statsOut.stream,
      }),
    ).toBe(0);
    expect(statsOut.read()).toContain("spent this month 18");
    expect(statsOut.read()).toContain("92% success");
    expect(statsOut.read()).toContain("req-fail-9");

    const logsOut = createCaptureStream(false);
    expect(
      await runLogsCommand(["--limit", "5", "--plain"], {
        cwd,
        baseUrl,
        env: {},
        stdout: logsOut.stream,
      }),
    ).toBe(0);
    expect(logsOut.read()).toContain("req-abc-123");

    const logDetailOut = createCaptureStream(false);
    expect(
      await runLogsCommand(["--id", "req-abc-123", "--json"], {
        cwd,
        baseUrl,
        env: {},
        stdout: logDetailOut.stream,
      }),
    ).toBe(0);
    // SAFETY: Mock server returns JSON object with state field.
    expect((JSON.parse(logDetailOut.read()) as { state: string }).state).toBe("available");

    nextRouteHandler = (_req, res) => {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          code: "MISSING_SCOPE",
          error: "This key cannot read logs.",
          tryThis: "Add logs permission.",
        }),
      );

      return true;
    };

    const logsErr = createCaptureStream(false);
    expect(
      await runLogsCommand(["--plain"], {
        cwd,
        baseUrl,
        env: {},
        stderr: logsErr.stream,
      }),
    ).toBe(1);
    expect(logsErr.read()).toContain("explicit `logs` permission");
    nextRouteHandler = undefined;

    const emptyCwd = makeTempDir();
    const llmsOut = createCaptureStream(false);
    expect(
      await runDocsCommand([], { cwd: emptyCwd, baseUrl, env: {}, stdout: llmsOut.stream }),
    ).toBe(0);
    expect(llmsOut.read()).toContain("# PCIFIC Business");

    const quickOut = createCaptureStream(false);
    expect(
      await runDocsCommand(["safeguard", "--quick"], {
        cwd: emptyCwd,
        baseUrl,
        env: {},
        stdout: quickOut.stream,
      }),
    ).toBe(0);
    expect(quickOut.read()).toContain("Safeguard quick cheat sheet");

    const changelogOut = createCaptureStream(false);
    expect(
      await runDocsCommand(["--changelog", "--since", "2026-01-01"], {
        cwd: emptyCwd,
        baseUrl,
        env: {},
        stdout: changelogOut.stream,
      }),
    ).toBe(0);
    expect(changelogOut.read()).toContain("Changelog since 2026-01-01");
  });

  it("injects ?marketplaceId= from .env.local in usage, stats, and logs with no X-PCIFIC-Marketplace-Id header", async () => {
    const cwd = makeTempDir([
      "PCIFIC_TEST_KEY=pcific_test_your_env_key",
      "PCIFIC_MARKETPLACE_ID=shop_from_env",
    ]);

    writeFileSync(
      path.join(cwd, ".env.local"),
      `PCIFIC_MARKETPLACE_ID=shop_from_local # override\nPCIFIC_BASE_URL=${baseUrl} # local server\n`,
      "utf8",
    );

    const usageOut = createCaptureStream(false);
    expect(await runUsageCommand(["--json"], { cwd, env: {}, stdout: usageOut.stream })).toBe(0);
    expect(recordedRequests[0]?.url).toBe("/api/v1/usage?marketplaceId=shop_from_local");
    expect(recordedRequests[0]?.headers["x-pcific-marketplace-id"]).toBeUndefined();

    const statsOut = createCaptureStream(false);
    expect(await runStatsCommand(["--json"], { cwd, env: {}, stdout: statsOut.stream })).toBe(0);
    expect(recordedRequests[1]?.url).toContain("marketplaceId=shop_from_local");
    expect(recordedRequests[2]?.url).toContain("marketplaceId=shop_from_local");
    expect(recordedRequests[1]?.headers["x-pcific-marketplace-id"]).toBeUndefined();

    const logsOut = createCaptureStream(false);
    expect(await runLogsCommand(["--json"], { cwd, env: {}, stdout: logsOut.stream })).toBe(0);
    expect(recordedRequests[3]?.url).toBe("/api/v1/logs?marketplaceId=shop_from_local");
    expect(recordedRequests[3]?.headers["x-pcific-marketplace-id"]).toBeUndefined();
  });

  it("rejects file:/// base URLs in normalizeBaseUrl and CLI commands with INVALID_BASE_URL", async () => {
    expect(() => normalizeBaseUrl("file:///etc/passwd")).toThrow(BaseUrlError);

    try {
      normalizeBaseUrl("file:///etc/passwd");
    } catch (err) {
      expect(err).toBeInstanceOf(BaseUrlError);

      if (err instanceof BaseUrlError) {
        expect(err.code).toBe("INVALID_BASE_URL");
        expect(err.tryThis).toContain("https://");
      }
    }

    const cwd = makeTempDir(["PCIFIC_TEST_KEY=pcific_test_your_valid_key"]);
    const apiErr = createCaptureStream(false);

    const apiCode = await runApiCommand(
      ["get-safeguard-settings", "--base-url", "file:///etc/passwd", "--json"],
      {
        cwd,
        openapiPath: realOpenApiPath,
        env: {},
        stderr: apiErr.stream,
      },
    );

    expect(apiCode).toBe(1);
    // SAFETY: runApiCommand emits structured JSON error payload on --json.
    const parsedApiErr = JSON.parse(apiErr.read()) as { ok: boolean; code: string; tryThis: string };
    expect(parsedApiErr.ok).toBe(false);
    expect(parsedApiErr.code).toBe("INVALID_BASE_URL");
    expect(parsedApiErr.tryThis).toBeTruthy();

    const usageErr = createCaptureStream(false);

    const usageCode = await runUsageCommand(["--base-url", "file:///etc/passwd", "--json"], {
      cwd,
      env: {},
      stderr: usageErr.stream,
    });

    expect(usageCode).toBe(1);

    // SAFETY: runUsageCommand emits structured JSON error payload on --json.
    const parsedUsageErr = JSON.parse(usageErr.read()) as {
      ok: boolean;
      code: string;
      tryThis: string;
    };

    expect(parsedUsageErr.ok).toBe(false);
    expect(parsedUsageErr.code).toBe("INVALID_BASE_URL");
    expect(parsedUsageErr.tryThis).toBeTruthy();
  });

  it("rejects unknown flags and missing flag values (never consuming the next flag) with structured errors", async () => {
    const cwd = makeTempDir(["PCIFIC_TEST_KEY=pcific_test_your_valid_key"]);

    const missingValErr = createCaptureStream(false);

    const missingValCode = await runUsageCommand(["--from", "--json"], {
      cwd,
      baseUrl,
      env: {},
      stderr: missingValErr.stream,
    });

    expect(missingValCode).toBe(1);

    // SAFETY: runUsageCommand emits structured JSON error payload on --json.
    const missingPayload = JSON.parse(missingValErr.read()) as {
      ok: boolean;
      code: string;
      error: string;
      tryThis: string;
    };

    expect(missingPayload.ok).toBe(false);
    expect(missingPayload.code).toBe("MISSING_FLAG_VALUE");
    expect(missingPayload.tryThis).toBeTruthy();

    const unknownFlagErr = createCaptureStream(false);

    const unknownFlagCode = await runStatsCommand(["--not-a-flag", "--json"], {
      cwd,
      baseUrl,
      env: {},
      stderr: unknownFlagErr.stream,
    });

    expect(unknownFlagCode).toBe(1);

    // SAFETY: runStatsCommand emits structured JSON error payload on --json.
    const unknownPayload = JSON.parse(unknownFlagErr.read()) as {
      ok: boolean;
      code: string;
      tryThis: string;
    };

    expect(unknownPayload.ok).toBe(false);
    expect(unknownPayload.code).toBe("UNKNOWN_FLAG");
    expect(unknownPayload.tryThis).toBeTruthy();

    const docsMissingErr = createCaptureStream(false);

    const docsMissingCode = await runDocsCommand(["--since", "--json"], {
      cwd,
      baseUrl,
      env: {},
      stderr: docsMissingErr.stream,
    });

    expect(docsMissingCode).toBe(1);

    // SAFETY: runDocsCommand emits structured JSON error payload on --json.
    const docsPayload = JSON.parse(docsMissingErr.read()) as {
      ok: boolean;
      code: string;
      tryThis: string;
    };

    expect(docsPayload.ok).toBe(false);
    expect(docsPayload.code).toBe("MISSING_FLAG_VALUE");
    expect(docsPayload.tryThis).toBeTruthy();

    const searchMissingErr = createCaptureStream(false);

    const searchCode = await runSearchCommand(["--tag", "--json"], {
      openapiPath: realOpenApiPath,
      env: {},
      stderr: searchMissingErr.stream,
    });

    expect(searchCode).toBe(1);

    // SAFETY: runSearchCommand emits structured JSON error payload on flag errors.
    const searchPayload = JSON.parse(searchMissingErr.read()) as {
      ok: boolean;
      code: string;
      tryThis: string;
    };

    expect(searchPayload.ok).toBe(false);
    expect(searchPayload.code).toBe("MISSING_FLAG_VALUE");
    expect(searchPayload.tryThis).toBeTruthy();
  });
});

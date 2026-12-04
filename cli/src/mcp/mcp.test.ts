import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createMcpHandler, runMcpCommand, type JsonRpcResponse } from "./server.js";
import { MCP_TOOLS, redactSecret, type McpToolResult } from "./tools.js";

function isMcpToolResult(value: JsonRpcResponse["result"]): value is McpToolResult {
  return Boolean(value && "content" in value && Array.isArray(value.content));
}

function getToolResult(response: JsonRpcResponse | null): McpToolResult {
  if (!response || !isMcpToolResult(response.result)) {
    throw new Error("Expected MCP tool result payload in JSON-RPC response.");
  }

  return response.result;
}

describe("MCP JSON-RPC handler", () => {
  it("handles initialize (2024-11-05 and 2025-03-26), notifications/initialized, ping, and tools/list", async () => {
    const handle = createMcpHandler({
      env: { PCIFIC_TEST_KEY: "pcific_test_secret_value" },
    });

    const init2024 = await handle({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05" },
    });

    expect(init2024?.result).toMatchObject({
      protocolVersion: "2024-11-05",
      serverInfo: { name: "pcific-mcp" },
    });

    const init2025 = await handle({
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    });

    expect(init2025?.result).toMatchObject({ protocolVersion: "2025-03-26" });

    const notif = await handle({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });

    expect(notif).toBeNull();

    const ping = await handle({ jsonrpc: "2.0", id: 3, method: "ping" });
    expect(ping).toEqual({ jsonrpc: "2.0", id: 3, result: {} });

    const list = await handle({ jsonrpc: "2.0", id: 4, method: "tools/list" });

    if (!list?.result || !("tools" in list.result)) {
      throw new Error("Expected tools list in response.");
    }

    expect(list.result.tools.map((tool) => tool.name)).toEqual([
      "pcific_doctor",
      "pcific_check_changelog",
      "pcific_get_docs",
      "pcific_search_api",
      "pcific_describe_api",
      "pcific_schema_status",
      "pcific_test_safeguard",
      "pcific_test_orbit",
      "pcific_test_ask",
      "pcific_test_message_check",
      "pcific_test_pixel_trace",
      "pcific_test_dispute_pack",
      "pcific_smoke",
      "pcific_list_logs",
      "pcific_get_log",
    ]);
  });

  it("strictly refuses live API keys and never loads PCIFIC_LIVE_KEY or leaks secrets", async () => {
    const liveKey = "pcific_live_your_blocked_key";

    const handleLive = createMcpHandler({
      env: { PCIFIC_TEST_KEY: liveKey },
      fetch: async () => {
        throw new Error("fetch must never be called with a live key");
      },
    });

    const res = await handleLive({
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "pcific_doctor", arguments: {} },
    });

    const result = getToolResult(res);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("pcific_test_");
    expect(result.content[0].text).not.toContain(liveKey);

    const handleOnlyLive = createMcpHandler({
      env: { PCIFIC_LIVE_KEY: liveKey },
      fetch: async () => {
        throw new Error("fetch must never be called with PCIFIC_LIVE_KEY");
      },
    });

    const resOnlyLive = await handleOnlyLive({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: { name: "pcific_doctor", arguments: {} },
    });

    const resultOnlyLive = getToolResult(resOnlyLive);
    expect(resultOnlyLive.isError).toBe(true);
    expect(resultOnlyLive.content[0].text).toContain("Missing PCIFIC_TEST_KEY");
    expect(resultOnlyLive.content[0].text).not.toContain(liveKey);
  });

  it("executes keyless docs and changelog tools and validates doc slugs", async () => {
    const visited: string[] = [];

    const mockFetch: typeof globalThis.fetch = async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      visited.push(url);

      if (url.endsWith("/changelog.txt?since=2026-01-01")) {
        return new Response("2026-02-01 Added webhooks", { status: 200 });
      }

      if (url.endsWith("/llms.txt")) {
        return new Response("# PCIFIC Index", { status: 200 });
      }

      if (url.endsWith("/docs/safeguard/quick.txt")) {
        return new Response("# Safeguard Quick", { status: 200 });
      }

      return new Response("Not found", { status: 404 });
    };

    const handle = createMcpHandler({
      baseUrl: "https://business.pcific.ai",
      env: {},
      fetch: mockFetch,
    });

    const changelogRes = await handle({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "pcific_check_changelog", arguments: { since: "2026-01-01" } },
    });

    const changelog = getToolResult(changelogRes);
    expect(changelog.isError).toBeUndefined();
    expect(changelog.content[0].text).toContain("Added webhooks");

    const llmsRes = await handle({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "pcific_get_docs", arguments: {} },
    });

    expect(getToolResult(llmsRes).content[0].text).toContain("# PCIFIC Index");

    const quickRes = await handle({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "pcific_get_docs", arguments: { slug: "safeguard", quick: true } },
    });

    expect(getToolResult(quickRes).content[0].text).toContain("# Safeguard Quick");

    const badSlugRes = await handle({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "pcific_get_docs", arguments: { slug: "../secret" } },
    });

    expect(getToolResult(badSlugRes).isError).toBe(true);
    expect(visited).toHaveLength(3);
  });

  it("runs doctor, schema_status, safeguard & orbit polling, ask, message_check, and logs tools", async () => {
    const testKey = "pcific_test_key_999999";
    let safeguardPolls = 0;
    let orbitPolls = 0;
    const seenCalls: Array<{ method: string; path: string; idempotencyKey: string | null }> = [];

    const mockFetch: typeof globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);
      expect(headers.get("authorization")).toBe(`Bearer ${testKey}`);
      seenCalls.push({
        method,
        path: `${url.pathname}${url.search}`,
        idempotencyKey: headers.get("idempotency-key"),
      });

      if (url.pathname === "/api/v1/key") {
        return new Response(JSON.stringify({ kind: "test", can: ["safeguard", "orbit", "logs"] }), {
          status: 200,
        });
      }

      if (url.pathname === "/api/v1/usage") {
        return new Response(JSON.stringify({ credits: 100 }), { status: 200 });
      }

      if (url.pathname === "/api/v1/catalogue/status") {
        return new Response(JSON.stringify({ publishedVersion: 3 }), { status: 200 });
      }

      if (url.pathname === "/api/v1/schema-draft") {
        return new Response(JSON.stringify({ categories: [{ category: "Phones" }] }), {
          status: 200,
        });
      }

      if (method === "POST" && url.pathname === "/api/v1/safeguard/reviews") {
        return new Response(JSON.stringify({ reviewId: "rev_1", status: "pending" }), {
          status: 202,
        });
      }

      if (method === "GET" && url.pathname === "/api/v1/safeguard/reviews/rev_1") {
        safeguardPolls += 1;

        return new Response(
          JSON.stringify({
            reviewId: "rev_1",
            status: safeguardPolls >= 2 ? "done" : "running",
            verdict: safeguardPolls >= 2 ? "allow" : null,
          }),
          { status: 200 },
        );
      }

      if (method === "POST" && url.pathname === "/api/v1/listings") {
        return new Response(JSON.stringify({ runId: "run_1", status: "queued" }), { status: 202 });
      }

      if (method === "GET" && url.pathname === "/api/v1/listings/run_1") {
        orbitPolls += 1;

        return new Response(
          JSON.stringify({
            runId: "run_1",
            status: orbitPolls >= 2 ? "listing" : "running",
            processing: orbitPolls < 2,
          }),
          { status: 200 },
        );
      }

      if (method === "POST" && url.pathname === "/api/v1/ask-pcific") {
        return new Response(JSON.stringify({ answer: "30-day returns." }), { status: 200 });
      }

      if (method === "POST" && url.pathname === "/api/v1/message-check") {
        return new Response(JSON.stringify({ verdict: "allow" }), { status: 200 });
      }

      if (method === "GET" && url.pathname === "/api/v1/logs") {
        return new Response(JSON.stringify({ requests: [{ requestId: "req-1", status: 422 }] }), {
          status: 200,
        });
      }

      if (method === "GET" && url.pathname === "/api/v1/logs/req-1") {
        return new Response(
          JSON.stringify({ state: "stored", contents: { sent: {}, returned: {} } }),
          { status: 200 },
        );
      }

      return new Response(JSON.stringify({ code: "NOT_FOUND", error: "nope" }), { status: 404 });
    };

    const handle = createMcpHandler({
      baseUrl: "https://business.pcific.ai",
      env: { PCIFIC_TEST_KEY: testKey, PCIFIC_MARKETPLACE_ID: "shop-1" },
      fetch: mockFetch,
      sleep: async () => {},
    });

    const doctor = await handle({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "pcific_doctor", arguments: {} },
    });

    expect(JSON.parse(getToolResult(doctor).content[0].text)).toMatchObject({
      ok: true,
      catalogue: { publishedVersion: 3 },
    });

    const schemaStatus = await handle({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "pcific_schema_status", arguments: {} },
    });

    expect(JSON.parse(getToolResult(schemaStatus).content[0].text).ok).toBe(true);

    const sg = await handle({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "pcific_test_safeguard",
        arguments: { category: "Phones", listing: { title: "iPhone 15" }, pollIntervalMs: 1 },
      },
    });

    expect(JSON.parse(getToolResult(sg).content[0].text)).toMatchObject({
      status: "done",
      verdict: "allow",
    });

    const orbit = await handle({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "pcific_test_orbit",
        arguments: { notes: "Mint condition iPhone 15 128GB", pollIntervalMs: 1 },
      },
    });

    expect(JSON.parse(getToolResult(orbit).content[0].text)).toMatchObject({
      status: "listing",
      processing: false,
    });

    const ask = await handle({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "pcific_test_ask", arguments: { question: "What is the return window?" } },
    });

    expect(JSON.parse(getToolResult(ask).content[0].text).answer).toBe("30-day returns.");

    const mc = await handle({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "pcific_test_message_check", arguments: { text: "Hello, is this still available?" } },
    });

    expect(JSON.parse(getToolResult(mc).content[0].text).verdict).toBe("allow");

    const logs = await handle({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "pcific_list_logs", arguments: { limit: 10, tool: "safeguard", status: "failed" } },
    });

    expect(JSON.parse(getToolResult(logs).content[0].text).requests).toHaveLength(1);

    const logDetail = await handle({
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "pcific_get_log", arguments: { requestId: "req-1" } },
    });

    expect(JSON.parse(getToolResult(logDetail).content[0].text).state).toBe("stored");

    const postCalls = seenCalls.filter((entry) => entry.method === "POST");
    expect(postCalls).toHaveLength(4);

    for (const call of postCalls) {
      expect(call.idempotencyKey).toBeTruthy();
    }
  });

  it("communicates over newline-delimited stdio via runMcpCommand", async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const outChunks: string[] = [];

    stdout.on("data", (chunk: Buffer) => outChunks.push(chunk.toString("utf8")));

    const serverPromise = runMcpCommand([], {
      stdin,
      stdout,
      stderr,
      env: { PCIFIC_TEST_KEY: "pcific_test_stdio_123" },
    });

    stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" })}\n`);
    stdin.write("not-json\n");
    stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    stdin.end();

    const exitCode = await serverPromise;
    expect(exitCode).toBe(0);

    const lines = outChunks
      .join("")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));

    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
    expect(lines[1].error.code).toBe(-32700);
  });

  it("exits immediately with code 1 when runMcpCommand sees a live key in PCIFIC_TEST_KEY", async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const errChunks: string[] = [];
    stderr.on("data", (chunk: Buffer) => errChunks.push(chunk.toString("utf8")));

    const exitCode = await runMcpCommand([], {
      stdin,
      stdout,
      stderr,
      env: { PCIFIC_TEST_KEY: "pcific_live_forbidden" },
    });

    expect(exitCode).toBe(1);
    expect(errChunks.join("")).toContain("pcific_live_");
    expect(errChunks.join("")).not.toContain("pcific_live_forbidden");
  });

  it("uses real doc slugs in pcific_get_docs, dynamically redacts arbitrary secrets, and reads PCIFIC_BASE_URL from .env.local", async () => {
    const docsTool = MCP_TOOLS.find((tool) => tool.name === "pcific_get_docs");
    const slugDesc = docsTool?.inputSchema.properties.slug?.description ?? "";
    expect(slugDesc).toContain("listing-generation");
    expect(slugDesc).toContain("listing-fields-by-hand");
    expect(slugDesc).not.toContain("orbit");
    expect(slugDesc).not.toContain("schemas");

    const redacted = redactSecret(
      "leaked pcific_test_your_other_key and pcific_live_your_other_live and whsec_other_secret",
    );

    expect(redacted).not.toContain("your_other_key");
    expect(redacted).not.toContain("your_other_live");
    expect(redacted).not.toContain("other_secret");
    expect(redacted).toContain("pcific_test_***");
    expect(redacted).toContain("pcific_live_***");
    expect(redacted).toContain("whsec_***");
    expect(
      redactSecret("tools: pcific_test_safeguard, pcific_test_orbit, pcific_test_ask, pcific_test_message_check"),
    ).toBe("tools: pcific_test_safeguard, pcific_test_orbit, pcific_test_ask, pcific_test_message_check");

    const dir = mkdtempSync(join(tmpdir(), "pcific-mcp-env-"));

    try {
      writeFileSync(
        join(dir, ".env"),
        "PCIFIC_TEST_KEY=pcific_test_your_base_key\nPCIFIC_BASE_URL=https://env.pcific.test\n",
      );
      writeFileSync(
        join(dir, ".env.local"),
        "PCIFIC_BASE_URL=https://local.pcific.test # override comment\n",
      );

      const seenUrls: string[] = [];

      const handle = createMcpHandler({
        cwd: dir,
        env: {},
        fetch: async (input) => {
          seenUrls.push(String(input));

          return new Response(
            JSON.stringify({
              note: "echo pcific_test_your_arbitrary_token and whsec_arbitrary_token",
            }),
            { status: 200 },
          );
        },
      });

      const res = await handle({
        jsonrpc: "2.0",
        id: 42,
        method: "tools/call",
        params: { name: "pcific_test_ask", arguments: { question: "hi" } },
      });

      expect(seenUrls[0]).toBe("https://local.pcific.test/api/v1/ask-pcific");
      const text = getToolResult(res).content[0].text;
      expect(text).not.toContain("your_arbitrary_token");
      expect(text).not.toContain("arbitrary_token");
      expect(text).toContain("pcific_test_***");
      expect(text).toContain("whsec_***");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("supports pcific_search_api, pcific_describe_api, pcific_test_pixel_trace (with retract), pcific_test_dispute_pack, pcific_smoke, and stub: true header", async () => {
    const testKey = "pcific_test_example_mcp_key_1234";
    const seenHeaders: Array<{ path: string; method: string; stub: string | null }> = [];

    const mockFetch: typeof globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);
      seenHeaders.push({
        path: url.pathname,
        method,
        stub: headers.get("x-pcific-test-ai"),
      });

      if (url.pathname === "/api/v1/key") {
        return new Response(
          JSON.stringify({
            id: "key_1",
            kind: "test",
            can: ["message-check", "ask-pcific", "safeguard", "orbit", "pixel-trace", "dispute-pack"],
          }),
          { status: 200 },
        );
      }

      if (method === "POST" && url.pathname === "/api/v1/pixel-trace/captures") {
        return new Response(JSON.stringify({ id: "cap_99", code: "PT-99", status: "open" }), {
          status: 201,
        });
      }

      if (method === "POST" && url.pathname === "/api/v1/pixel-trace/captures/cap_99/retract") {
        return new Response(JSON.stringify({ id: "cap_99", status: "retracted" }), { status: 200 });
      }

      if (method === "POST" && url.pathname === "/api/v1/dispute-pack/sales") {
        return new Response(JSON.stringify({ listing: { code: "LST-99" }, sale: { id: "sale_99" } }), {
          status: 201,
        });
      }

      if (method === "POST" && url.pathname === "/api/v1/dispute-pack/disputes") {
        return new Response(JSON.stringify({ id: "dp_42", status: "queued" }), { status: 202 });
      }

      if (method === "POST" && url.pathname === "/api/v1/safeguard/reviews") {
        return new Response(JSON.stringify({ reviewId: "rev_s", status: "done", passed: true }), {
          status: 200,
        });
      }

      if (method === "POST" && url.pathname === "/api/v1/listings") {
        return new Response(
          JSON.stringify({ runId: "run_s", status: "listing", processing: false }),
          { status: 200 },
        );
      }

      if (method === "POST" && url.pathname === "/api/v1/ask-pcific") {
        return new Response(JSON.stringify({ status: "answered", answer: "Stub answer" }), {
          status: 200,
        });
      }

      if (method === "POST" && url.pathname === "/api/v1/message-check") {
        return new Response(JSON.stringify({ verdict: "allow" }), { status: 200 });
      }

      return new Response(JSON.stringify({ code: "NOT_FOUND", error: "nope" }), { status: 404 });
    };

    const handle = createMcpHandler({
      baseUrl: "https://business.pcific.ai",
      env: { PCIFIC_TEST_KEY: testKey },
      fetch: mockFetch,
    });

    // Offline API search & describe require no network call
    const searchRes = await handle({
      jsonrpc: "2.0",
      id: 100,
      method: "tools/call",
      params: { name: "pcific_search_api", arguments: { query: "safeguard settings", limit: 3 } },
    });

    const searchPayload = JSON.parse(getToolResult(searchRes).content[0].text);
    expect(searchPayload.results.length).toBeGreaterThan(0);
    expect(searchPayload.results[0].operationId).toContain("safeguard");

    const describeRes = await handle({
      jsonrpc: "2.0",
      id: 101,
      method: "tools/call",
      params: { name: "pcific_describe_api", arguments: { operation: "put-safeguard-settings" } },
    });

    const describePayload = JSON.parse(getToolResult(describeRes).content[0].text);
    expect(describePayload.operationId).toBe("put-safeguard-settings");
    expect(describePayload.method).toBe("PUT");

    // Redaction must NOT corrupt new tool names
    expect(
      redactSecret("tools: pcific_test_pixel_trace, pcific_test_dispute_pack"),
    ).toBe("tools: pcific_test_pixel_trace, pcific_test_dispute_pack");

    // PixelTrace create + retract with stub: true
    const ptRes = await handle({
      jsonrpc: "2.0",
      id: 102,
      method: "tools/call",
      params: {
        name: "pcific_test_pixel_trace",
        arguments: { listingId: "lst_1", listingTitle: "Vintage Camera", retract: true, stub: true },
      },
    });

    const ptPayload = JSON.parse(getToolResult(ptRes).content[0].text);
    expect(ptPayload.capture.id).toBe("cap_99");
    expect(ptPayload.retracted).toBe(true);

    // Dispute Pack with stub: true
    const dpRes = await handle({
      jsonrpc: "2.0",
      id: 103,
      method: "tools/call",
      params: {
        name: "pcific_test_dispute_pack",
        arguments: {
          listingRef: "lst_1",
          buyerId: "buyer_1",
          orderId: "ord_1",
          disputeId: "disp_1",
          reason: "item_not_as_described",
          stub: true,
        },
      },
    });

    expect(JSON.parse(getToolResult(dpRes).content[0].text).id).toBe("dp_42");

    // Safeguard, Orbit, Ask, Message Check with stub: true
    for (const [toolName, toolArgs] of [
      ["pcific_test_safeguard", { listing: { title: "Watch" }, stub: true }],
      ["pcific_test_orbit", { notes: "Watch notes", stub: true }],
      ["pcific_test_ask", { question: "Returns?", stub: true }],
      ["pcific_test_message_check", { text: "Hello", stub: true }],
    ] as const) {
      const res = await handle({
        jsonrpc: "2.0",
        id: 104,
        method: "tools/call",
        params: { name: toolName, arguments: toolArgs },
      });

      expect(getToolResult(res).isError).toBeUndefined();
    }

    // Smoke check tool
    const smokeRes = await handle({
      jsonrpc: "2.0",
      id: 105,
      method: "tools/call",
      params: { name: "pcific_smoke", arguments: {} },
    });

    const smokePayload = JSON.parse(getToolResult(smokeRes).content[0].text);
    expect(smokePayload.ok).toBe(true);
    expect(smokePayload.results.length).toBe(6);

    // Verify stub header was sent on all tool POST calls
    const postStubCalls = seenHeaders.filter((h) => h.method === "POST");
    expect(postStubCalls.length).toBeGreaterThanOrEqual(7);
    expect(postStubCalls.every((h) => h.stub === "stub")).toBe(true);
  });

  it("supports pcific mcp install with --dry-run and non-destructive JSON merging", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pcific-mcp-install-"));

    try {
      writeFileSync(
        join(dir, ".mcp.json"),
        JSON.stringify({ mcpServers: { other: { command: "node", args: ["other.js"] } } }),
      );
      writeFileSync(join(dir, "AGENTS.md"), "# Agent Guidelines\n");

      const dryOut = new PassThrough();
      const dryChunks: string[] = [];
      dryOut.on("data", (chunk: Buffer) => dryChunks.push(chunk.toString("utf8")));

      const dryCode = await runMcpCommand(["install", "--dry-run", "--json"], {
        cwd: dir,
        stdout: dryOut,
        stderr: new PassThrough(),
        env: {},
      });

      expect(dryCode).toBe(0);
      const dryJson = JSON.parse(dryChunks.join(""));
      expect(dryJson.dryRun).toBe(true);
      expect(dryJson.changes.length).toBeGreaterThan(0);

      // Dry-run must NOT modify .mcp.json
      const afterDry = JSON.parse(
        (await import("node:fs")).readFileSync(join(dir, ".mcp.json"), "utf8"),
      );

      expect(afterDry.mcpServers.pcific).toBeUndefined();

      const applyOut = new PassThrough();
      const applyChunks: string[] = [];
      applyOut.on("data", (chunk: Buffer) => applyChunks.push(chunk.toString("utf8")));

      const applyCode = await runMcpCommand(["install", "--json"], {
        cwd: dir,
        stdout: applyOut,
        stderr: new PassThrough(),
        env: { PCIFIC_TEST_KEY: "pcific_test_example_not_written_to_json" },
      });

      expect(applyCode).toBe(0);
      const mergedText = (await import("node:fs")).readFileSync(join(dir, ".mcp.json"), "utf8");
      expect(mergedText).not.toContain("pcific_test_");
      const merged = JSON.parse(mergedText);
      expect(merged.mcpServers.other).toEqual({ command: "node", args: ["other.js"] });
      expect(merged.mcpServers.pcific).toEqual({ command: "npx", args: ["-y", "pcific", "mcp"] });

      const agentsText = (await import("node:fs")).readFileSync(join(dir, "AGENTS.md"), "utf8");
      expect(agentsText).toContain("# Agent Guidelines");
      expect(agentsText).toContain("PCIFIC.md");
      expect(agentsText).toContain("SKILL.md");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("preserves existing per-server settings (such as env and cwd) when updating mcpServers.pcific", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pcific-mcp-preserve-"));

    try {
      writeFileSync(
        join(dir, ".mcp.json"),
        JSON.stringify(
          {
            mcpServers: {
              pcific: {
                command: "npx",
                args: ["pcific", "mcp"],
                env: {
                  PCIFIC_TEST_KEY: "pcific_test_example_preserved_1234",
                  PCIFIC_BASE_URL: "http://127.0.0.1:4321",
                },
                cwd: "./shop",
              },
              other: { command: "node", args: ["other.js"] },
            },
          },
          null,
          2,
        ),
      );

      const out = new PassThrough();

      const code = await runMcpCommand(["install", "--json"], {
        cwd: dir,
        stdout: out,
        stderr: new PassThrough(),
      });

      expect(code).toBe(0);

      // SAFETY: .mcp.json written by installMcpAgentSetup is valid JSON.
      const updated = JSON.parse(readFileSync(join(dir, ".mcp.json"), "utf8")) as {
        mcpServers: {
          pcific: {
            command: string;
            args: string[];
            env?: Record<string, string>;
            cwd?: string;
          };
          other: { command: string; args: string[] };
        };
      };

      expect(updated.mcpServers.pcific.command).toBe("npx");
      expect(updated.mcpServers.pcific.args).toEqual(["-y", "pcific", "mcp"]);
      expect(updated.mcpServers.pcific.env).toEqual({
        PCIFIC_TEST_KEY: "pcific_test_example_preserved_1234",
        PCIFIC_BASE_URL: "http://127.0.0.1:4321",
      });
      expect(updated.mcpServers.pcific.cwd).toBe("./shop");
      expect(updated.mcpServers.other).toEqual({ command: "node", args: ["other.js"] });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

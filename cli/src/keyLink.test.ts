import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildOpenBrowserCommand,
  collectKeyLink,
  DEFAULT_KEY_LINK_SCOPES,
  openBrowser,
  parseCollectedEnvLines,
  startKeyLink,
  waitForKeyLink,
} from "./keyLink.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "pcific-keylink-test-"));
  tempDirs.push(dir);

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("keyLink", () => {
  it("completes start -> wait (pending then ready) -> collect into private .env", async () => {
    const dir = makeTempDir();
    const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    let waitCount = 0;

    const fakeFetch: typeof globalThis.fetch = async (input, init) => {
      const url = input instanceof URL ? input.href : input instanceof Request ? input.url : input;
      const headers: Record<string, string> = {};

      if (init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)) {
        for (const [k, v] of Object.entries(init.headers)) {
          headers[k.toLowerCase()] = v;
        }
      }

      const body = init?.body ? String(init.body) : "";
      calls.push({ url, headers, body });

      const parsed = JSON.parse(body);

      if (!parsed.action) {
        return new Response(
          JSON.stringify({
            id: "3f2b8c1e-6d0a-4c57-9a1e-2b7d5f4c8a90",
            confirmationCode: "ABCD-EFGH",
            pollToken: "poll_tok_123",
            approvalUrl: "https://business.pcific.ai/dashboard/link-key?connection=3f2b8c1e-6d0a-4c57-9a1e-2b7d5f4c8a90",
            shopNote: "Shop checked on approval.",
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        );
      }

      if (parsed.action === "wait") {
        waitCount += 1;

        return new Response(
          JSON.stringify({
            status: waitCount === 1 ? "pending" : "ready",
            expiresAt: "2026-12-03T02:00:00Z",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (parsed.action === "collect") {
        return new Response(
          "\nPCIFIC_TEST_KEY=pcific_test_your_collected_secret\nPCIFIC_MARKETPLACE_ID=mkt_123\n",
          { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } },
        );
      }

      return new Response("unexpected", { status: 400 });
    };

    const started = await startKeyLink({
      baseUrl: "https://business.pcific.ai",
      suggestedName: "My shop",
      shop: "UK store",
      fetch: fakeFetch,
    });

    expect(started.confirmationCode).toBe("ABCD-EFGH");
    expect(started.shopNote).toBe("Shop checked on approval.");
    expect(JSON.parse(calls[0]!.body).scopes).toEqual([...DEFAULT_KEY_LINK_SCOPES]);
    expect(calls[0]!.headers.origin).toBeUndefined();

    const ticks: string[] = [];

    const waited = await waitForKeyLink({
      baseUrl: "https://business.pcific.ai",
      id: started.id,
      pollToken: started.pollToken,
      maxRounds: 5,
      waitSeconds: 25,
      onTick: (tick) => ticks.push(`${tick.round}:${tick.status}`),
      fetch: fakeFetch,
    });

    expect(waited.status).toBe("ready");
    expect(waited.timedOut).toBe(false);
    expect(ticks).toEqual(["1:pending", "2:ready"]);

    const collected = await collectKeyLink({
      baseUrl: "https://business.pcific.ai",
      id: started.id,
      pollToken: started.pollToken,
      cwd: dir,
      fetch: fakeFetch,
    });

    expect(collected.keysWritten).toEqual([
      "PCIFIC_TEST_KEY",
      "PCIFIC_MODE",
      "PCIFIC_MARKETPLACE_ID",
    ]);
    expect(collected.marketplaceId).toBe("mkt_123");

    const envContent = readFileSync(path.join(dir, ".env"), "utf8");
    expect(envContent).toContain("PCIFIC_TEST_KEY=pcific_test_your_collected_secret");
    expect(envContent).toContain("PCIFIC_MARKETPLACE_ID=mkt_123");
    expect(envContent).toContain("PCIFIC_MODE=test");
    expect(statSync(path.join(dir, ".env")).mode & 0o777).toBe(0o600);
  });

  it("clears stale PCIFIC_MARKETPLACE_ID when re-linking a whole-business key", async () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, ".env"),
      "PCIFIC_TEST_KEY=pcific_test_old\nPCIFIC_MARKETPLACE_ID=mkt_stale_shop\nOTHER=1\n",
      "utf8",
    );

    const fakeFetch: typeof globalThis.fetch = async () =>
      new Response("PCIFIC_TEST_KEY=pcific_test_whole_business\n", {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });

    const collected = await collectKeyLink({
      baseUrl: "https://business.pcific.ai",
      id: "conn_2",
      pollToken: "tok_2",
      cwd: dir,
      fetch: fakeFetch,
    });

    expect(collected.marketplaceId).toBeUndefined();
    const envContent = readFileSync(path.join(dir, ".env"), "utf8");
    expect(envContent).toContain("PCIFIC_TEST_KEY=pcific_test_whole_business");
    expect(envContent).toContain("OTHER=1");
    expect(envContent).not.toContain("PCIFIC_MARKETPLACE_ID");
    expect(envContent).not.toContain("mkt_stale_shop");
  });

  it("refuses live keys in parseCollectedEnvLines and hardens openBrowser against injection and Windows cmd", async () => {
    expect(() =>
      parseCollectedEnvLines("PCIFIC_TEST_KEY=pcific_live_never_allowed\n"),
    ).toThrow(/live/i);

    await expect(openBrowser("file:///etc/passwd")).resolves.toBe(false);
    await expect(openBrowser("javascript:alert(1)")).resolves.toBe(false);
    await expect(openBrowser("https://business.pcific.ai/?a=1&calc.exe")).resolves.toBe(false);
    await expect(openBrowser('https://business.pcific.ai/"quoted"')).resolves.toBe(false);
    await expect(openBrowser("https://business.pcific.ai/path|evil")).resolves.toBe(false);
    await expect(openBrowser("https://business.pcific.ai/path\ncalc")).resolves.toBe(false);
    await expect(openBrowser("https://business.pcific.ai/%COMSPEC%")).resolves.toBe(false);

    const winCmd = buildOpenBrowserCommand(
      "https://business.pcific.ai/dashboard/link-key?connection=abc",
      "win32",
    );

    expect(winCmd).toEqual({
      command: "powershell.exe",
      args: [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Start-Process",
        "--",
        "https://business.pcific.ai/dashboard/link-key?connection=abc",
      ],
    });
  });
});

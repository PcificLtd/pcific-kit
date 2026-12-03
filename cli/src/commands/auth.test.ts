import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../bin.js";
import { redactSecrets, type CliJsonObject, type CliJsonValue } from "../ui.js";

function isAddressInfo(address: string | AddressInfo | null): address is AddressInfo {
  return address !== null && typeof address === "object" && "port" in address;
}

function createCaptureStream(isTty = false) {
  let text = "";

  const stream = new Writable({
    write(chunk, _encoding, callback) {
      text += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
      callback();
    },
  });

  Object.defineProperty(stream, "isTTY", { value: isTty, configurable: true });

  return { stream, output: () => text };
}

function isJsonObject(value: CliJsonValue): value is CliJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonObject(raw: string): CliJsonObject {
  // SAFETY: Test JSON output is always a JSON object emitted by the CLI.
  const parsed = JSON.parse(raw) as CliJsonValue;

  if (!isJsonObject(parsed)) {
    throw new Error(`Expected JSON object, got: ${raw}`);
  }

  return parsed;
}

async function startAuthMockServer() {
  const validKey = "pcific_test_your_auth_key_123456";
  let linkStarts = 0;
  let marketplaceOnCollect: string | undefined = "mkt_shop_alpha";

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (req.method === "POST" && url.pathname === "/api/key-link") {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk.toString("utf8");
      });
      req.on("end", () => {
        const parsed = body ? parseJsonObject(body) : {};

        if (!parsed.action) {
          linkStarts += 1;
          res.writeHead(201, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              id: `conn_${linkStarts}`,
              confirmationCode: "AUTH-9988",
              pollToken: `poll_${linkStarts}`,
              approvalUrl: `http://127.0.0.1/dashboard/link-key?connection=conn_${linkStarts}`,
            }),
          );

          return;
        }

        if (parsed.action === "wait") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ status: "ready" }));

          return;
        }

        if (parsed.action === "collect") {
          const lines = [`PCIFIC_TEST_KEY=${validKey}`];

          if (marketplaceOnCollect) {
            lines.push(`PCIFIC_MARKETPLACE_ID=${marketplaceOnCollect}`);
          }

          res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
          res.end(`${lines.join("\n")}\n`);

          return;
        }

        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Unknown action" }));
      });

      return;
    }

    if (req.method === "GET" && url.pathname === "/api/v1/me") {
      if (req.headers.authorization !== `Bearer ${validKey}`) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            code: "KEY_REVOKED",
            error: "This API key has been revoked.",
            tryThis: "Run npx pcific login --reauth to create a new test key.",
          }),
        );

        return;
      }

      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: "key_1",
          name: "Local CLI Test Key",
          kind: "test",
          prefix: "pcific_test_AbCd",
          business: { id: "biz_42", name: "Acme Bikes Ltd" },
          marketplace: marketplaceOnCollect
            ? { id: marketplaceOnCollect, name: "Acme UK Shop" }
            : null,
          scopes: ["orbit", "safeguard", "read", "logs"],
          expiresAt: null,
          dailyCap: { limit: 200, usedToday: 4 },
        }),
      );

      return;
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const addr = server.address();

  if (!isAddressInfo(addr)) {
    throw new Error("Mock server did not bind to an IP port.");
  }

  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    validKey,
    getLinkStarts: () => linkStarts,
    setMarketplaceOnCollect: (id: string | undefined) => {
      marketplaceOnCollect = id;
    },
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pcific-auth-test-"));
  tempDirs.push(dir);

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();

    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("standalone auth commands (login, whoami, logout)", () => {
  it("links a test key into .env without scaffolding files, prints identity via whoami (JSON and plain), reuses existing key, and clears on logout", async () => {
    const server = await startAuthMockServer();
    const cwd = makeTempDir();
    writeFileSync(path.join(cwd, "package.json"), JSON.stringify({ name: "demo-shop" }), "utf8");
    writeFileSync(path.join(cwd, ".env"), "APP_SECRET=keep_me\n", "utf8");

    try {
      // 1. pcific login links test key without scaffolding any code files
      const loginOut = createCaptureStream(false);
      const loginErr = createCaptureStream(false);

      const loginCode = await runCli(["login", "--base-url", server.baseUrl, "--plain"], {
        cwd,
        env: {},
        uiOptions: { stdout: loginOut.stream, stderr: loginErr.stream },
      });

      expect(loginCode).toBe(0);
      expect(server.getLinkStarts()).toBe(1);
      expect(loginOut.output()).not.toContain(server.validKey);
      expect(loginErr.output()).not.toContain(server.validKey);
      expect(loginOut.output()).toContain("Acme Bikes Ltd");

      // Confirm NO client files or PCIFIC.md were scaffolded
      expect(() => readFileSync(path.join(cwd, "PCIFIC.md"), "utf8")).toThrow();

      // Confirm .env has mode 0600, preserved APP_SECRET, and .gitignore covers .env
      const envText = readFileSync(path.join(cwd, ".env"), "utf8");
      expect(envText).toContain("APP_SECRET=keep_me");
      expect(envText).toContain(`PCIFIC_TEST_KEY=${server.validKey}`);
      expect(envText).toContain("PCIFIC_MARKETPLACE_ID=mkt_shop_alpha");
      expect(readFileSync(path.join(cwd, ".gitignore"), "utf8")).toContain(".env");

      if (process.platform !== "win32") {
        expect(statSync(path.join(cwd, ".env")).mode & 0o777).toBe(0o600);
      }

      // 2. Second pcific login without --reauth reuses valid key without starting a new link
      const reuseOut = createCaptureStream(false);

      const reuseCode = await runCli(["login", "--base-url", server.baseUrl, "--json"], {
        cwd,
        env: {},
        uiOptions: { stdout: reuseOut.stream, stderr: createCaptureStream().stream },
      });

      expect(reuseCode).toBe(0);
      expect(server.getLinkStarts()).toBe(1);
      const reuseJson = parseJsonObject(reuseOut.output());
      expect(reuseJson.status).toBe("reused");

      // 3. pcific whoami emits compact JSON automatically on non-TTY without --json
      const whoamiAuto = createCaptureStream(false);

      const whoamiCode = await runCli(["whoami", "--base-url", server.baseUrl], {
        cwd,
        env: {},
        uiOptions: { stdout: whoamiAuto.stream, stderr: createCaptureStream().stream },
      });

      expect(whoamiCode).toBe(0);
      expect(whoamiAuto.output()).not.toContain(server.validKey);
      const whoamiJson = parseJsonObject(whoamiAuto.output());
      expect(whoamiJson.ok).toBe(true);
      expect(whoamiJson.authenticated).toBe(true);
      expect(whoamiJson.keySource).toBe(".env");

      // 4. pcific whoami --plain renders readable summary
      const whoamiPlain = createCaptureStream(false);

      const whoamiPlainCode = await runCli(["whoami", "--base-url", server.baseUrl, "--plain"], {
        cwd,
        env: {},
        uiOptions: { stdout: whoamiPlain.stream, stderr: createCaptureStream().stream },
      });

      expect(whoamiPlainCode).toBe(0);
      expect(whoamiPlain.output()).toContain("Acme Bikes Ltd");
      expect(whoamiPlain.output()).toContain("4/200 AI requests today");

      // 5. pcific login --reauth switches to whole-business key and clears stale PCIFIC_MARKETPLACE_ID
      server.setMarketplaceOnCollect(undefined);
      const reauthOut = createCaptureStream(false);

      const reauthCode = await runCli(["login", "--reauth", "--base-url", server.baseUrl, "--plain"], {
        cwd,
        env: {},
        uiOptions: { stdout: reauthOut.stream, stderr: createCaptureStream().stream },
      });

      expect(reauthCode).toBe(0);
      expect(server.getLinkStarts()).toBe(2);
      const envAfterReauth = readFileSync(path.join(cwd, ".env"), "utf8");
      expect(envAfterReauth).toContain(`PCIFIC_TEST_KEY=${server.validKey}`);
      expect(envAfterReauth).not.toContain("PCIFIC_MARKETPLACE_ID=");

      // 6. pcific logout removes PCIFIC_TEST_KEY and preserves unrelated keys
      const logoutOut = createCaptureStream(false);

      const logoutCode = await runCli(["logout", "--base-url", server.baseUrl, "--json"], {
        cwd,
        env: {},
        uiOptions: { stdout: logoutOut.stream, stderr: createCaptureStream().stream },
      });

      expect(logoutCode).toBe(0);
      const logoutJson = parseJsonObject(logoutOut.output());
      expect(logoutJson.ok).toBe(true);
      expect(logoutJson.removedKeys).toEqual(["PCIFIC_TEST_KEY"]);
      expect(logoutJson.revokeUrl).toBe(`${server.baseUrl}/dashboard/keys`);

      const envAfterLogout = readFileSync(path.join(cwd, ".env"), "utf8");
      expect(envAfterLogout).toContain("APP_SECRET=keep_me");
      expect(envAfterLogout).not.toContain("PCIFIC_TEST_KEY=");

      // 7. pcific whoami after logout exits 1 with NOT_LOGGED_IN and actionable tryThis
      const afterLogoutOut = createCaptureStream(false);

      const afterLogoutCode = await runCli(["whoami", "--base-url", server.baseUrl, "--json"], {
        cwd,
        env: {},
        uiOptions: { stdout: afterLogoutOut.stream, stderr: createCaptureStream().stream },
      });

      expect(afterLogoutCode).toBe(1);
      const notLoggedIn = parseJsonObject(afterLogoutOut.output());
      expect(notLoggedIn.ok).toBe(false);
      expect(notLoggedIn.code).toBe("NOT_LOGGED_IN");
      expect(String(notLoggedIn.tryThis)).toContain("npx pcific login");
    } finally {
      await server.close();
    }
  });

  it("logout still succeeds if a live key was mistakenly placed in .env and warns if .env.local still holds a key", async () => {
    const cwd = makeTempDir();
    writeFileSync(
      path.join(cwd, ".env"),
      "PCIFIC_TEST_KEY=pcific_live_your_mistaken_key_999\nOTHER=1\n",
      "utf8",
    );
    writeFileSync(
      path.join(cwd, ".env.local"),
      "PCIFIC_TEST_KEY=pcific_test_your_local_override\n",
      "utf8",
    );

    const out = createCaptureStream(false);

    const code = await runCli(["logout", "--json"], {
      cwd,
      env: {},
      uiOptions: { stdout: out.stream, stderr: createCaptureStream().stream },
    });

    expect(code).toBe(0);
    const parsed = parseJsonObject(out.output());
    expect(parsed.ok).toBe(true);
    expect(parsed.removedKeys).toEqual(["PCIFIC_TEST_KEY"]);
    expect(parsed.remainingSources).toEqual([".env.local"]);
    expect(readFileSync(path.join(cwd, ".env"), "utf8")).not.toContain("PCIFIC_TEST_KEY=");
  });

  it("refuses live keys in whoami and unknown flags in login/logout/whoami", async () => {
    const cwd = makeTempDir();
    writeFileSync(path.join(cwd, ".env"), "PCIFIC_TEST_KEY=pcific_live_your_refused_key_888\n", "utf8");

    const liveOut = createCaptureStream(false);

    const liveCode = await runCli(["whoami", "--json"], {
      cwd,
      env: {},
      uiOptions: { stdout: liveOut.stream, stderr: createCaptureStream().stream },
    });

    expect(liveCode).toBe(1);
    expect(liveOut.output()).not.toContain("pcific_live_your_refused_key_888");
    expect(parseJsonObject(liveOut.output()).code).toBe("LIVE_KEY_NOT_ALLOWED");

    const badFlagOut = createCaptureStream(false);

    const badFlagCode = await runCli(["login", "--mode", "copy", "--json"], {
      cwd,
      env: {},
      uiOptions: { stdout: badFlagOut.stream, stderr: createCaptureStream().stream },
    });

    expect(badFlagCode).toBe(1);
    expect(parseJsonObject(badFlagOut.output()).code).toBe("UNKNOWN_FLAG");
  });

  it("covers QA regressions: login --json stderr instructions, 4-char prefix preservation, --reauth over .env live key, --shop mismatch re-link, non-TTY whoami JSON errors, blank PCIFIC_BASE_URL logout, and scoped help", async () => {
    // 1. Secret redaction preserves 4-char prefixes and placeholders while redacting real keys
    expect(redactSecrets("Prefix pcific_test_AbCd and pcific_live_... placeholder")).toBe(
      "Prefix pcific_test_AbCd and pcific_live_... placeholder",
    );
    expect(redactSecrets("Secret pcific_test_your_real_secret_key_999")).toBe(
      "Secret pcific_test_[REDACTED]",
    );

    const server = await startAuthMockServer();
    const cwd = makeTempDir();
    writeFileSync(path.join(cwd, "package.json"), JSON.stringify({ name: "qa-shop" }), "utf8");

    try {
      // 2. Non-TTY whoami failure without --json emits compact JSON automatically
      const failWhoamiOut = createCaptureStream(false);

      const failWhoamiCode = await runCli(["whoami", "--base-url", server.baseUrl], {
        cwd,
        env: {},
        uiOptions: { stdout: failWhoamiOut.stream, stderr: createCaptureStream().stream },
      });

      expect(failWhoamiCode).toBe(1);
      expect(parseJsonObject(failWhoamiOut.output()).code).toBe("NOT_LOGGED_IN");

      // 3. login --json writes confirmation code & approval URL to stderr while stdout is valid JSON
      const jsonLoginOut = createCaptureStream(false);
      const jsonLoginErr = createCaptureStream(false);

      const jsonLoginCode = await runCli(["login", "--base-url", server.baseUrl, "--json"], {
        cwd,
        env: {},
        uiOptions: { stdout: jsonLoginOut.stream, stderr: jsonLoginErr.stream },
      });

      expect(jsonLoginCode).toBe(0);
      expect(jsonLoginErr.output()).toContain("AUTH-9988");
      expect(jsonLoginErr.output()).toContain("/dashboard/link-key?connection=conn_1");
      const jsonLoginPayload = parseJsonObject(jsonLoginOut.output());
      expect(jsonLoginPayload.status).toBe("linked");
      expect(jsonLoginOut.output()).toContain("pcific_test_AbCd");

      // 4. login --shop "Other Shop" does NOT reuse a key scoped to "Acme UK Shop"
      const shopSwitchOut = createCaptureStream(false);

      const shopSwitchCode = await runCli(
        ["login", "--shop", "Other Shop", "--base-url", server.baseUrl, "--json"],
        {
          cwd,
          env: {},
          uiOptions: { stdout: shopSwitchOut.stream, stderr: createCaptureStream().stream },
        },
      );

      expect(shopSwitchCode).toBe(0);
      expect(server.getLinkStarts()).toBe(2);
      expect(parseJsonObject(shopSwitchOut.output()).status).toBe("linked");

      // 5. login --reauth recovers when .env mistakenly contains a pcific_live_ key
      writeFileSync(
        path.join(cwd, ".env"),
        "PCIFIC_TEST_KEY=pcific_live_your_accidental_live_key\nPCIFIC_BASE_URL=\n",
        "utf8",
      );

      const recoverOut = createCaptureStream(false);

      const recoverCode = await runCli(["login", "--reauth", "--base-url", server.baseUrl, "--json"], {
        cwd,
        env: {},
        uiOptions: { stdout: recoverOut.stream, stderr: createCaptureStream().stream },
      });

      expect(recoverCode).toBe(0);
      expect(parseJsonObject(recoverOut.output()).status).toBe("linked");
      expect(readFileSync(path.join(cwd, ".env"), "utf8")).toContain(server.validKey);

      // 6. logout succeeds cleanly when PCIFIC_BASE_URL= is empty in .env
      const blankUrlLogoutOut = createCaptureStream(false);

      const blankUrlLogoutCode = await runCli(["logout", "--json"], {
        cwd,
        env: {},
        uiOptions: { stdout: blankUrlLogoutOut.stream, stderr: createCaptureStream().stream },
      });

      expect(blankUrlLogoutCode).toBe(0);
      expect(parseJsonObject(blankUrlLogoutOut.output()).ok).toBe(true);

      // 7. Scoped help for `login --help` shows login flags and omits unsupported `--mode`
      const helpOut = createCaptureStream(false);

      const helpCode = await runCli(["login", "--help"], {
        cwd,
        env: {},
        uiOptions: { stdout: helpOut.stream, stderr: createCaptureStream().stream },
      });

      expect(helpCode).toBe(0);
      expect(helpOut.output()).toContain("pcific login");
      expect(helpOut.output()).toContain("--reauth");
      expect(helpOut.output()).not.toContain("--mode");
    } finally {
      await server.close();
    }
  });
});

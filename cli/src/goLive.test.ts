import { execFileSync } from "node:child_process";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { CliWritableStream } from "./api/search.js";
import { runGoLiveCommand, validateBrowserUrl } from "./goLive.js";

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

interface MockServerState {
  keyStatus: number;
  catalogueStatus: "published" | "none";
  catalogueVersion: number | null;
  webhooks: Array<{ id: string; url: string; test: boolean }>;
}

describe("pcific go-live preflight command", () => {
  const tempDirs: string[] = [];
  let server: Server;
  let baseUrl = "";

  let mockState: MockServerState = {
    keyStatus: 200,
    catalogueStatus: "published",
    catalogueVersion: 3,
    webhooks: [{ id: "wh_live_1", url: "https://shop.example/hook", test: false }],
  };

  function makeProjectDir(opts: {
    envLines?: string[];
    gitignore?: string;
    sourceCode?: string;
  }): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), "pcific-golive-test-"));
    tempDirs.push(dir);

    if (opts.envLines) {
      writeFileSync(path.join(dir, ".env"), `${opts.envLines.join("\n")}\n`, "utf8");
    }

    if (opts.gitignore !== undefined) {
      writeFileSync(path.join(dir, ".gitignore"), opts.gitignore, "utf8");
    }

    if (opts.sourceCode !== undefined) {
      mkdirSync(path.join(dir, "src"), { recursive: true });
      writeFileSync(path.join(dir, "src", "pcific.ts"), opts.sourceCode, "utf8");
    }

    return dir;
  }

  beforeAll(async () => {
    server = createServer((req, res: ServerResponse) => {
      const url = req.url ?? "/";

      if (url.startsWith("/api/v1/key")) {
        if (mockState.keyStatus !== 200) {
          res.writeHead(mockState.keyStatus, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              code: "KEY_REVOKED",
              error: "This test key was revoked.",
              tryThis: "Run npx pcific init --reauth to link a fresh test key.",
            }),
          );

          return;
        }

        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            id: "key_1",
            name: "Dev test key",
            kind: "test",
            prefix: "pcific_test_abc",
            can: ["safeguard", "orbit", "read", "webhooks"],
            marketplace: { id: "mp_shop_01", name: "Acme Cameras" },
          }),
        );

        return;
      }

      if (url.startsWith("/api/v1/catalogue/status")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            catalogue: {
              enabled: true,
              status: mockState.catalogueStatus,
              version: mockState.catalogueVersion,
              entryCount: mockState.catalogueStatus === "published" ? 12 : 0,
            },
            message: "Ready",
          }),
        );

        return;
      }

      if (url.startsWith("/api/v1/webhooks")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            endpoints: mockState.webhooks,
            deletedEndpoints: [],
            eventTypes: ["safeguard.review_finished"],
          }),
        );

        return;
      }

      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: "NOT_FOUND", error: "Not found", tryThis: "Check URL" }));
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
    mockState = {
      keyStatus: 200,
      catalogueStatus: "published",
      catalogueVersion: 3,
      webhooks: [{ id: "wh_live_1", url: "https://shop.example/hook", test: false }],
    };

    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("runs full preflight, opens /dashboard/keys, and prints production env vars and host commands", async () => {
    const cwd = makeProjectDir({
      envLines: ["PCIFIC_TEST_KEY=pcific_test_abc_secret999"],
      gitignore: "node_modules/\n.env\n",
      sourceCode: `
        const mode = process.env.PCIFIC_MODE ?? "test";
        const key = mode === "live" ? process.env.PCIFIC_LIVE_KEY : process.env.PCIFIC_TEST_KEY;
      `,
    });

    const stdout = createCaptureStream(true);
    const openedUrls: string[] = [];

    const code = await runGoLiveCommand([], {
      cwd,
      baseUrl,
      env: {},
      openBrowser: async (url) => {
        openedUrls.push(url);

        return true;
      },
      stdout: stdout.stream,
    });

    expect(code).toBe(0);
    expect(openedUrls).toEqual([`${baseUrl}/dashboard/keys`]);

    const output = stdout.read();
    expect(output).not.toContain("secret999");
    expect(output).toContain("[PASS] Test API key & shop identity");
    expect(output).toContain("Acme Cameras");
    expect(output).toContain("[PASS] Published listing schema");
    expect(output).toContain("[PASS] Webhook endpoints");
    expect(output).toContain("[PASS] .gitignore protects .env");
    expect(output).toContain("[PASS] Codebase key selection");
    expect(output).toContain(`${baseUrl}/dashboard/keys`);
    expect(output).toContain("PCIFIC_MODE=live");
    expect(output).toContain("PCIFIC_LIVE_KEY=<paste from dashboard>");
    expect(output).toContain("PCIFIC_MARKETPLACE_ID=mp_shop_01");
    expect(output).toContain("vercel env add PCIFIC_LIVE_KEY production");
    expect(output).toContain("wrangler secret put PCIFIC_LIVE_KEY");
    expect(output).toContain("fly secrets set");
    expect(output).toContain("railway variables --set");
  });

  it("warns when no listing schema is published, .env is unignored, or PCIFIC_MODE is missing", async () => {
    mockState.catalogueStatus = "none";
    mockState.catalogueVersion = null;
    mockState.webhooks = [];

    const cwd = makeProjectDir({
      envLines: [
        "PCIFIC_TEST_KEY=pcific_test_abc_secret111",
        "PCIFIC_LIVE_KEY=pcific_live_your_local_key_check",
      ],
      gitignore: "node_modules/\n",
      sourceCode: `const key = process.env.PCIFIC_TEST_KEY;`,
    });

    const stdout = createCaptureStream(false);
    let opened = false;

    const code = await runGoLiveCommand(["--json"], {
      cwd,
      baseUrl,
      env: {},
      openBrowser: async () => {
        opened = true;

        return true;
      },
      stdout: stdout.stream,
    });

    expect(code).toBe(0);
    expect(opened).toBe(false);
    expect(stdout.read()).not.toContain("should_not_be_here");

    // SAFETY: runGoLiveCommand --json emits the structured preflight report object.
    const report = JSON.parse(stdout.read()) as {
      dashboardUrl: string;
      browserOpened: boolean;
      checks: Array<{ id: string; status: string; tryThis?: string }>;
    };

    expect(report.dashboardUrl).toBe(`${baseUrl}/dashboard/keys`);
    expect(report.browserOpened).toBe(false);

    const byId = new Map<string, { status: string; tryThis?: string }>(
      report.checks.map((c) => [c.id, c]),
    );

    expect(byId.get("catalogue")?.status).toBe("warn");
    expect(byId.get("catalogue")?.tryThis).toContain("npx pcific schema push --publish");
    expect(byId.get("webhooks")?.status).toBe("info");
    expect(byId.get("gitignore")?.status).toBe("warn");
    expect(byId.get("local-live-key")?.status).toBe("warn");
    expect(byId.get("codebase-key-selection")?.status).toBe("warn");
  });

  it("refuses pcific_live_ keys and honors --no-open", async () => {
    const liveCwd = makeProjectDir({
      envLines: ["PCIFIC_TEST_KEY=pcific_live_refuseme999"],
    });

    const stderr = createCaptureStream(false);

    const liveCode = await runGoLiveCommand([], {
      cwd: liveCwd,
      baseUrl,
      env: {},
      stderr: stderr.stream,
    });

    expect(liveCode).toBe(1);
    expect(stderr.read()).toContain("LIVE_KEY_REFUSED");
    expect(stderr.read()).not.toContain("refuseme999");

    const okCwd = makeProjectDir({
      envLines: ["PCIFIC_TEST_KEY=pcific_test_valid123"],
    });

    const stdout = createCaptureStream(true);
    let opened = false;

    const noOpenCode = await runGoLiveCommand(["--no-open"], {
      cwd: okCwd,
      baseUrl,
      env: {},
      openBrowser: async () => {
        opened = true;

        return true;
      },
      stdout: stdout.stream,
    });

    expect(noOpenCode).toBe(0);
    expect(opened).toBe(false);
  });

  it("exits 1 and does not open the browser when /api/v1/key fails", async () => {
    mockState.keyStatus = 401;

    const cwd = makeProjectDir({
      envLines: ["PCIFIC_TEST_KEY=pcific_test_revoked123"],
    });

    const stdout = createCaptureStream(true);
    let opened = false;

    const code = await runGoLiveCommand([], {
      cwd,
      baseUrl,
      env: {},
      openBrowser: async () => {
        opened = true;

        return true;
      },
      stdout: stdout.stream,
    });

    expect(code).toBe(1);
    expect(opened).toBe(false);
    expect(stdout.read()).toContain("[FAIL] Test API key & shop identity");
    expect(stdout.read()).toContain("KEY_REVOKED");
  });

  it("validates browser URLs against non-http(s) protocols and shell metacharacters", () => {
    expect(validateBrowserUrl("https://business.pcific.ai/dashboard/keys")?.protocol).toBe("https:");
    expect(validateBrowserUrl("file:///etc/passwd")).toBeNull();
    expect(validateBrowserUrl("javascript:alert(1)")).toBeNull();
    expect(validateBrowserUrl("https://business.pcific.ai/keys?a=1&b=2")).toBeNull();
    expect(validateBrowserUrl('https://business.pcific.ai/keys"calc')).toBeNull();
    expect(validateBrowserUrl("https://business.pcific.ai/keys\ncalc")).toBeNull();
  });

  it("scans .env.local for misplaced PCIFIC_LIVE_KEY, reads PCIFIC_BASE_URL from .env.local, and rejects invalid --base-url", async () => {
    const cwd = makeProjectDir({
      envLines: ["PCIFIC_TEST_KEY=pcific_test_your_env_key"],
      gitignore: ".env\n.env.local\n",
    });

    writeFileSync(
      path.join(cwd, ".env.local"),
      `PCIFIC_LIVE_KEY=pcific_live_your_misplaced_key # comment\nPCIFIC_BASE_URL=${baseUrl} # local override\n`,
      "utf8",
    );

    const stdout = createCaptureStream(false);

    const code = await runGoLiveCommand(["--json"], {
      cwd,
      env: {},
      stdout: stdout.stream,
    });

    expect(code).toBe(0);

    // SAFETY: runGoLiveCommand --json emits the structured preflight report object.
    const report = JSON.parse(stdout.read()) as {
      dashboardUrl: string;
      checks: Array<{ id: string; status: string; detail: string }>;
    };

    expect(report.dashboardUrl).toBe(`${baseUrl}/dashboard/keys`);
    const localLiveCheck = report.checks.find((c) => c.id === "local-live-key");
    expect(localLiveCheck?.status).toBe("warn");
    expect(localLiveCheck?.detail).toContain(".env.local");

    const badUrlErr = createCaptureStream(false);

    const badUrlCode = await runGoLiveCommand(["--base-url", "file:///etc/passwd", "--json"], {
      cwd,
      env: {},
      stderr: badUrlErr.stream,
    });

    expect(badUrlCode).toBe(1);

    // SAFETY: runGoLiveCommand --json emits structured JSON error payload.
    const parsedErr = JSON.parse(badUrlErr.read()) as {
      ok: boolean;
      code: string;
      tryThis: string;
    };

    expect(parsedErr.ok).toBe(false);
    expect(parsedErr.code).toBe("INVALID_BASE_URL");
    expect(parsedErr.tryThis).toBeTruthy();
  });

  it("passes codebase-key-selection in Package mode when @pcific/sdk is used without hardcoded pcific_live_", async () => {
    const cwd = makeProjectDir({
      envLines: ["PCIFIC_TEST_KEY=pcific_test_pkg_mode_123"],
      gitignore: ".env\n",
    });

    writeFileSync(
      path.join(cwd, "package.json"),
      JSON.stringify({ name: "pkg-shop", dependencies: { "@pcific/sdk": "0.3.0" } }),
      "utf8",
    );
    mkdirSync(path.join(cwd, "src", "lib"), { recursive: true });
    writeFileSync(
      path.join(cwd, "src", "lib", "pcific.ts"),
      'import { createPcificClient } from "@pcific/sdk";\nexport const getPcific = () => createPcificClient();\n',
      "utf8",
    );
    writeFileSync(
      path.join(cwd, "PCIFIC.md"),
      "<!-- @pcific-generated 2026-12-03 mode=package -->\n- Client import: `./src/lib/pcific.ts`\n",
      "utf8",
    );

    const stdout = createCaptureStream(false);

    const code = await runGoLiveCommand(["--json"], {
      cwd,
      baseUrl,
      env: {},
      stdout: stdout.stream,
    });

    expect(code).toBe(0);

    // SAFETY: runGoLiveCommand --json emits structured preflight report JSON.
    const report = JSON.parse(stdout.read()) as {
      checks: Array<{ id: string; status: string; detail: string }>;
    };

    const keySelection = report.checks.find((c) => c.id === "codebase-key-selection");
    expect(keySelection?.status).toBe("pass");
    expect(keySelection?.detail).toContain("@pcific/sdk");
  });

  it("warns if a hardcoded pcific_live_ string literal is found in Package mode", async () => {
    const cwd = makeProjectDir({
      envLines: ["PCIFIC_TEST_KEY=pcific_test_example_pkg_123"],
      gitignore: ".env\n",
    });

    writeFileSync(
      path.join(cwd, "package.json"),
      JSON.stringify({ name: "pkg-shop", dependencies: { "@pcific/sdk": "0.3.0" } }),
      "utf8",
    );
    mkdirSync(path.join(cwd, "src", "lib"), { recursive: true });
    writeFileSync(
      path.join(cwd, "src", "lib", "pcific.ts"),
      'import { createPcificClient } from "@pcific/sdk";\nexport const c = createPcificClient({ apiKey: "pcific_live_example_hardcoded123" });\n',
      "utf8",
    );

    const stdout = createCaptureStream(false);

    const code = await runGoLiveCommand(["--json"], {
      cwd,
      baseUrl,
      env: {},
      stdout: stdout.stream,
    });

    expect(code).toBe(0);

    // SAFETY: runGoLiveCommand --json emits structured preflight report JSON.
    const report = JSON.parse(stdout.read()) as {
      checks: Array<{ id: string; status: string; detail: string }>;
    };

    const keySelection = report.checks.find((c) => c.id === "codebase-key-selection");
    expect(keySelection?.status).toBe("warn");
  });

  it("scans past 200 files without hitting the old 200-file cap and ignores test files", async () => {
    const cwd = makeProjectDir({
      envLines: ["PCIFIC_TEST_KEY=pcific_test_many_files_123"],
      gitignore: ".env\n",
    });

    mkdirSync(path.join(cwd, "src", "aaa"), { recursive: true });

    for (let i = 0; i < 230; i += 1) {
      writeFileSync(
        path.join(cwd, "src", "aaa", `file_${String(i).padStart(3, "0")}.ts`),
        `export const n${i} = ${i};\n`,
        "utf8",
      );
    }

    // Put a decoy test file that should be ignored
    writeFileSync(
      path.join(cwd, "src", "aaa", "ignored.test.ts"),
      "export const decoy = true;\n",
      "utf8",
    );

    // Put the real PCIFIC_MODE / PCIFIC_LIVE_KEY file past file #230
    mkdirSync(path.join(cwd, "src", "zzz"), { recursive: true });
    writeFileSync(
      path.join(cwd, "src", "zzz", "client.ts"),
      "const mode = process.env.PCIFIC_MODE;\nconst key = process.env.PCIFIC_LIVE_KEY;\nexport { mode, key };\n",
      "utf8",
    );

    const stdout = createCaptureStream(false);

    const code = await runGoLiveCommand(["--json"], {
      cwd,
      baseUrl,
      env: {},
      stdout: stdout.stream,
    });

    expect(code).toBe(0);

    // SAFETY: runGoLiveCommand --json emits structured preflight report JSON.
    const report = JSON.parse(stdout.read()) as {
      checks: Array<{ id: string; status: string; detail: string }>;
    };

    const keySelection = report.checks.find((c) => c.id === "codebase-key-selection");
    expect(keySelection?.status).toBe("pass");
  });

  it("includes non-ignored untracked source files in git go-live scans while skipping gitignored files", async () => {
    const cwd = makeProjectDir({
      envLines: ["PCIFIC_TEST_KEY=pcific_test_example_git_123"],
      gitignore: ".env\nignored-dir/\n",
    });

    writeFileSync(
      path.join(cwd, "package.json"),
      JSON.stringify({ name: "git-shop", dependencies: { "@pcific/sdk": "0.3.0" } }),
      "utf8",
    );
    mkdirSync(path.join(cwd, "src", "lib"), { recursive: true });
    writeFileSync(
      path.join(cwd, "src", "lib", "pcific.ts"),
      'import { createPcificClient } from "@pcific/sdk";\nexport const getPcific = () => createPcificClient();\n',
      "utf8",
    );

    execFileSync("git", ["init"], { cwd, stdio: "ignore" });
    execFileSync("git", ["add", "package.json", ".gitignore", "src/lib/pcific.ts"], {
      cwd,
      stdio: "ignore",
    });

    // Ignored file with live key should NOT trigger warning on its own
    mkdirSync(path.join(cwd, "ignored-dir"), { recursive: true });
    writeFileSync(
      path.join(cwd, "ignored-dir", "scratch.ts"),
      'export const ignoredKey = "pcific_live_example_ignored999";\n',
      "utf8",
    );

    // Untracked non-ignored route with hardcoded live key MUST be scanned and trigger warning
    mkdirSync(path.join(cwd, "src", "routes"), { recursive: true });
    writeFileSync(
      path.join(cwd, "src", "routes", "checkout.ts"),
      'export const leak = "pcific_live_example_untracked999";\n',
      "utf8",
    );

    const stdout = createCaptureStream(false);

    const code = await runGoLiveCommand(["--json"], {
      cwd,
      baseUrl,
      env: {},
      stdout: stdout.stream,
    });

    expect(code).toBe(0);

    // SAFETY: runGoLiveCommand --json emits structured preflight report JSON.
    const report = JSON.parse(stdout.read()) as {
      checks: Array<{ id: string; status: string; detail: string }>;
    };

    const keySelection = report.checks.find((c) => c.id === "codebase-key-selection");
    expect(keySelection?.status).toBe("warn");
    expect(keySelection?.detail).toContain("src/routes/checkout.ts");
    expect(keySelection?.detail).not.toContain("ignored-dir/scratch.ts");
  });
});

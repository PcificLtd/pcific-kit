import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { CLI_VERSION, parseArgs, runCli } from "./bin.js";
import { resolveInsideWorkspace, resolvePackageManagerBinary } from "./templates.js";
import type { CliJsonObject } from "./ui.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "pcific-commands-test-"));
  tempDirs.push(dir);

  return dir;
}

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

interface MockServerState {
  validKey: string;
  keyLinkStarts: number;
  changelogText: string;
  catalogueStatus: number;
  catalogueState: "published" | "none";
  seenRequests: Array<{ path: string; search: string; headers: Record<string, string | string[] | undefined> }>;
  onCollect?: () => void;
}

async function startMockPcificServer(initial: Partial<MockServerState> = {}) {
  const state: MockServerState = {
    validKey: initial.validKey ?? "pcific_test_your_mock_key_987654321",
    keyLinkStarts: 0,
    changelogText: initial.changelogText ?? "2026-12-03: Added pcific-chat session-url refresh.\n",
    catalogueStatus: initial.catalogueStatus ?? 200,
    catalogueState: initial.catalogueState ?? "published",
    seenRequests: [],
    onCollect: initial.onCollect,
  };

  const waitCounts = new Map<string, number>();

  const readBody = (req: IncomingMessage): Promise<string> =>
    new Promise((resolve) => {
      const parts: Buffer[] = [];
      req.on("data", (chunk: Buffer) => parts.push(chunk));
      req.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
    });

  const sendJson = (res: ServerResponse, status: number, body: CliJsonObject) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };

  let boundPort = 0;

  const server = createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    state.seenRequests.push({
      path: reqUrl.pathname,
      search: reqUrl.search,
      headers: { ...req.headers },
    });

    if (req.method === "POST" && reqUrl.pathname === "/api/key-link") {
      const body = JSON.parse(await readBody(req));

      if (!body.action) {
        state.keyLinkStarts += 1;
        const id = "3f2b8c1e-6d0a-4c57-9a1e-2b7d5f4c8a90";
        sendJson(res, 201, {
          id,
          confirmationCode: "WXYZ-2345",
          pollToken: "tok_abc",
          approvalUrl: `http://127.0.0.1:${boundPort}/dashboard/link-key?connection=${id}`,
        });

        return;
      }

      if (body.action === "wait") {
        const prev = waitCounts.get(body.id) ?? 0;
        waitCounts.set(body.id, prev + 1);
        sendJson(res, 200, { status: prev === 0 ? "ready" : "ready" });

        return;
      }

      if (body.action === "collect") {
        state.onCollect?.();
        res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
        res.end(`\nPCIFIC_TEST_KEY=${state.validKey}\nPCIFIC_MARKETPLACE_ID=mkt_local_1\n`);

        return;
      }
    }

    if (req.method === "GET" && reqUrl.pathname === "/changelog.txt") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end(state.changelogText);

      return;
    }

    const auth = req.headers.authorization;

    if (auth !== `Bearer ${state.validKey}`) {
      sendJson(res, 401, {
        code: "UNAUTHORIZED",
        error: "Invalid PCIFIC API key.",
        tryThis: "Run npx pcific init --reauth to link a valid test key.",
      });

      return;
    }

    if (req.method === "GET" && reqUrl.pathname === "/api/v1/key") {
      sendJson(res, 200, {
        id: "key_1",
        name: "Local Test Key",
        kind: "test",
        prefix: "pcific_test_",
        can: ["orbit", "safeguard", "read"],
        marketplace: null,
      });

      return;
    }

    if (req.method === "GET" && reqUrl.pathname === "/api/v1/usage") {
      sendJson(res, 200, { requests: 12, period: "30d" });

      return;
    }

    if (req.method === "GET" && reqUrl.pathname === "/api/v1/catalogue/status") {
      if (state.catalogueStatus === 200) {
        if (state.catalogueState === "none") {
          sendJson(res, 200, {
            catalogue: {
              enabled: false,
              status: "none",
              version: null,
              entryCount: 0,
              lastUpdatedAt: null,
            },
          });
        } else {
          sendJson(res, 200, {
            catalogue: {
              enabled: true,
              status: "published",
              version: 3,
              entryCount: 8,
              lastUpdatedAt: "2026-12-03T01:00:00Z",
            },
          });
        }
      } else {
        sendJson(res, state.catalogueStatus, {
          error: "No catalogue schema published yet.",
          tryThis: "Run npx pcific schema push --publish.",
        });
      }

      return;
    }

    sendJson(res, 404, { error: "Not found", tryThis: "Check the endpoint path." });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  // SAFETY: server.listen on 127.0.0.1:0 always binds an IPv4 AddressInfo object.
  const address = server.address() as AddressInfo;
  boundPort = address.port;

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    state,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

let activeServer: { close: () => Promise<void> } | null = null;

afterEach(async () => {
  if (activeServer) {
    await activeServer.close();
    activeServer = null;
  }

  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("CLI commands (init, sync, doctor, bin)", () => {
  it("parses CLI flags and handles --version and --help", async () => {
    const parsed = parseArgs([
      "init",
      "--mode",
      "package",
      "--yes",
      "--skip-auth",
      "--base-url=http://localhost:3000",
      "--json",
    ]);

    expect(parsed.command).toBe("init");
    expect(parsed.flags.mode).toBe("package");
    expect(parsed.flags.yes).toBe(true);
    expect(parsed.flags.skipAuth).toBe(true);
    expect(parsed.flags.baseUrl).toBe("http://localhost:3000");
    expect(parsed.flags.json).toBe(true);

    const versionStreams = captureStreams();

    const versionCode = await runCli(["--version"], {
      uiOptions: { stdout: versionStreams.stdout, stderr: versionStreams.stderr },
    });

    expect(versionCode).toBe(0);
    expect(versionStreams.out().trim()).toBe(CLI_VERSION);

    const helpStreams = captureStreams();

    const helpCode = await runCli(["--help"], {
      uiOptions: { stdout: helpStreams.stdout, stderr: helpStreams.stderr },
    });

    expect(helpCode).toBe(0);
    expect(helpStreams.out()).toContain("pcific <command> [options]");
  });

  it("runs init in Copy mode (Next.js TS), gitignores .env before collecting key, generates lazy SDK + standalone Kit + secure route + PCIFIC.md, previews sync without --apply, applies sync with --apply, and passes doctor", async () => {
    const dir = makeTempDir();
    let gitignorePresentBeforeCollect = false;

    const server = await startMockPcificServer({
      onCollect: () => {
        const gitignorePath = path.join(dir, ".gitignore");
        gitignorePresentBeforeCollect =
          existsSync(gitignorePath) && readFileSync(gitignorePath, "utf8").includes(".env");
      },
    });

    activeServer = server;

    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "acme-shop",
        dependencies: { next: "15.0.0" },
        devDependencies: { typescript: "5.8.0" },
      }),
    );
    writeFileSync(path.join(dir, "tsconfig.json"), "{}");
    mkdirSync(path.join(dir, "src", "app"), { recursive: true });

    const initStreams = captureStreams();

    const initCode = await runCli(
      ["init", "--mode", "copy", "--yes", "--plain", "--base-url", server.baseUrl],
      {
        cwd: dir,
        env: {},
        uiOptions: { stdout: initStreams.stdout, stderr: initStreams.stderr },
        openBrowser: async () => false,
      },
    );

    expect(initCode).toBe(0);
    expect(gitignorePresentBeforeCollect).toBe(true);
    expect(server.state.keyLinkStarts).toBe(1);
    expect(initStreams.out()).not.toContain(server.state.validKey);

    // .env and .gitignore created cleanly
    const envContent = readFileSync(path.join(dir, ".env"), "utf8");
    expect(envContent).toContain(`PCIFIC_TEST_KEY=${server.state.validKey}`);
    expect(envContent).toContain("PCIFIC_MARKETPLACE_ID=mkt_local_1");
    expect(readFileSync(path.join(dir, ".gitignore"), "utf8")).toContain(".env");

    // Generated Copy mode files
    const indexPath = path.join(dir, "src/lib/pcific/index.ts");
    const kitPath = path.join(dir, "src/lib/pcific/kit.ts");
    const instancePath = path.join(dir, "src/lib/pcific/client-instance.ts");
    const routePath = path.join(dir, "src/app/api/pcific/embed-session/route.ts");
    const guidePath = path.join(dir, "PCIFIC.md");

    expect(existsSync(indexPath)).toBe(true);
    expect(existsSync(kitPath)).toBe(true);
    expect(existsSync(instancePath)).toBe(true);
    expect(existsSync(routePath)).toBe(true);
    expect(existsSync(guidePath)).toBe(true);

    const indexText = readFileSync(indexPath, "utf8");
    expect(indexText).toMatch(/^\/\/ @pcific-generated \d{4}-\d{2}-\d{2} mode=copy/);
    expect(indexText).toContain('export { getPcific } from "./client-instance.js";');
    expect(indexText).not.toContain('./kit.js');

    const instanceText = readFileSync(instancePath, "utf8");
    expect(instanceText).toContain("export function getPcific()");
    expect(instanceText).not.toContain("export const pcific = createPcificClient");

    const routeText = readFileSync(routePath, "utf8");
    expect(routeText).toContain("getPcific().embed.createSession");
    expect(routeText).toContain("APP_ORIGIN");
    expect(routeText).toContain("readAppOrigin()");
    expect(routeText).toContain('sec-fetch-site');
    expect(routeText).toContain("ALLOWED_TOOLS");
    expect(routeText).toContain("TODO: verify your signed-in user session");

    expect(readFileSync(guidePath, "utf8")).toContain("/changelog.txt?since=");

    // Running init a second time reuses valid key without starting a new key-link!
    const secondInitStreams = captureStreams();

    const secondCode = await runCli(
      ["init", "--mode", "copy", "--yes", "--json", "--base-url", server.baseUrl],
      {
        cwd: dir,
        env: {},
        uiOptions: { stdout: secondInitStreams.stdout, stderr: secondInitStreams.stderr },
        openBrowser: async () => false,
      },
    );

    expect(secondCode).toBe(0);
    expect(server.state.keyLinkStarts).toBe(1);
    const secondJson = JSON.parse(secondInitStreams.out());
    expect(secondJson.authStatus).toBe("reused");
    expect(secondJson.filesSkipped).toContain("src/app/api/pcific/embed-session/route.ts");

    // Customize user route and stamp managed file, then run sync WITHOUT --apply: must preview only!
    writeFileSync(routePath, "// custom user route code\n", "utf8");
    writeFileSync(indexPath, "// @pcific-generated 2026-01-01 mode=copy\n// sentinel-before-sync\n", "utf8");

    const previewStreams = captureStreams();

    const previewCode = await runCli(["sync", "--json", "--base-url", server.baseUrl], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: previewStreams.stdout, stderr: previewStreams.stderr },
    });

    expect(previewCode).toBe(0);
    const previewJson = JSON.parse(previewStreams.out());
    expect(previewJson.mode).toBe("copy");
    expect(previewJson.applied).toBe(false);
    expect(previewJson.filesUpdated).toEqual([]);
    expect(previewJson.filesWouldUpdate.length).toBeGreaterThan(5);
    expect(readFileSync(indexPath, "utf8")).toBe(
      "// @pcific-generated 2026-01-01 mode=copy\n// sentinel-before-sync\n",
    );

    // Now run sync WITH --apply: managed SDK files update, custom route is untouched!
    const syncStreams = captureStreams();

    const syncCode = await runCli(["sync", "--apply", "--json", "--base-url", server.baseUrl], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: syncStreams.stdout, stderr: syncStreams.stderr },
    });

    expect(syncCode).toBe(0);
    const syncJson = JSON.parse(syncStreams.out());
    expect(syncJson.mode).toBe("copy");
    expect(syncJson.applied).toBe(true);
    expect(syncJson.changelog).toContain("pcific-chat");
    expect(syncJson.filesUpdated.length).toBeGreaterThan(5);
    expect(readFileSync(indexPath, "utf8")).toContain('export { getPcific } from "./client-instance.js";');
    expect(readFileSync(indexPath, "utf8")).not.toContain('./kit.js');
    expect(readFileSync(routePath, "utf8")).toBe("// custom user route code\n");

    // Run doctor in --json mode
    server.state.seenRequests.length = 0;
    const doctorStreams = captureStreams();

    const doctorCode = await runCli(["doctor", "--json", "--base-url", server.baseUrl], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: doctorStreams.stdout, stderr: doctorStreams.stderr },
    });

    expect(doctorCode).toBe(0);
    const doctorJson = JSON.parse(doctorStreams.out());
    expect(doctorJson.ok).toBe(true);
    expect(doctorJson.checks.every((c: { status: string }) => c.status === "pass")).toBe(true);

    const apiKeyCheck = doctorJson.checks.find((c: { id: string }) => c.id === "api-key");
    expect(apiKeyCheck.detail).toContain("test key");
    expect(apiKeyCheck.detail).toContain("3 permissions");

    const catCheck = doctorJson.checks.find((c: { id: string }) => c.id === "api-catalogue");
    expect(catCheck.detail).toContain("v3");
    expect(catCheck.detail).toContain("8 categories");

    // Verify no X-PCIFIC-Marketplace-Id header is sent and marketplaceId is sent as query param
    const usageReq = server.state.seenRequests.find((r) => r.path === "/api/v1/usage");
    const catReq = server.state.seenRequests.find((r) => r.path === "/api/v1/catalogue/status");
    expect(usageReq?.search).toBe("?marketplaceId=mkt_local_1");
    expect(catReq?.search).toBe("?marketplaceId=mkt_local_1");
    expect(usageReq?.headers["x-pcific-marketplace-id"]).toBeUndefined();
    expect(catReq?.headers["x-pcific-marketplace-id"]).toBeUndefined();
  });

  it("runs init in Package mode with --skip-install and sync reports package update command", async () => {
    const server = await startMockPcificServer();
    activeServer = server;

    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "astro-demo", dependencies: { astro: "5.0.0" } }),
    );
    writeFileSync(path.join(dir, "pnpm-lock.yaml"), "");
    writeFileSync(path.join(dir, "tsconfig.json"), "{}");

    const initStreams = captureStreams();

    const initCode = await runCli(
      ["init", "--mode", "package", "--skip-auth", "--skip-install", "--json", "--base-url", server.baseUrl],
      {
        cwd: dir,
        env: {},
        uiOptions: { stdout: initStreams.stdout, stderr: initStreams.stderr },
      },
    );

    expect(initCode).toBe(0);
    const initJson = JSON.parse(initStreams.out());
    expect(initJson.mode).toBe("package");
    expect(initJson.clientFile).toBe("lib/pcific.ts");
    expect(initJson.routeFile).toBe("src/pages/api/pcific/embed-session.ts");
    expect(readFileSync(path.join(dir, "lib/pcific.ts"), "utf8")).toContain('from "@pcific/sdk"');
    expect(readFileSync(path.join(dir, "lib/pcific.ts"), "utf8")).toContain('from "@pcific/sdk/kit"');

    const syncStreams = captureStreams();

    const syncCode = await runCli(["sync", "--json", "--base-url", server.baseUrl], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: syncStreams.stdout, stderr: syncStreams.stderr },
    });

    expect(syncCode).toBe(0);
    const syncJson = JSON.parse(syncStreams.out());
    expect(syncJson.mode).toBe("package");
    expect(syncJson.updateCommand).toBe("pnpm update @pcific/sdk");
  });

  it("generates runnable JS + .d.ts files in Copy mode for plain Express projects and defaults withKit to false", async () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "plain-js-shop", type: "module", dependencies: { express: "5.0.0" } }),
    );

    const streams = captureStreams();

    const code = await runCli(["init", "--mode", "copy", "--skip-auth", "--json"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: streams.stdout, stderr: streams.stderr },
    });

    expect(code).toBe(0);
    expect(existsSync(path.join(dir, "lib/pcific/index.js"))).toBe(true);
    expect(existsSync(path.join(dir, "lib/pcific/index.d.ts"))).toBe(true);
    expect(existsSync(path.join(dir, "lib/pcific/kit.js"))).toBe(false);
    expect(existsSync(path.join(dir, "lib/pcific/kit.d.ts"))).toBe(false);
    expect(existsSync(path.join(dir, "lib/pcific/client-instance.js"))).toBe(true);
    expect(existsSync(path.join(dir, "lib/pcific-embed-route.mjs"))).toBe(true);
    expect(readFileSync(path.join(dir, "lib/pcific/index.js"), "utf8")).not.toContain("./kit.js");
  });

  it("respects --no-kit in Copy mode for Next.js and keeps kit omitted on sync --apply", async () => {
    const server = await startMockPcificServer();
    activeServer = server;

    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "next-no-kit", dependencies: { next: "15.0.0" } }),
    );
    writeFileSync(path.join(dir, "tsconfig.json"), "{}");

    const initStreams = captureStreams();

    const initCode = await runCli(["init", "--mode", "copy", "--skip-auth", "--no-kit", "--json"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: initStreams.stdout, stderr: initStreams.stderr },
    });

    expect(initCode).toBe(0);
    expect(existsSync(path.join(dir, "lib/pcific/kit.ts"))).toBe(false);
    expect(JSON.parse(initStreams.out()).kitFile).toBeNull();

    const syncStreams = captureStreams();

    const syncCode = await runCli(["sync", "--apply", "--json", "--base-url", server.baseUrl], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: syncStreams.stdout, stderr: syncStreams.stderr },
    });

    expect(syncCode).toBe(0);
    expect(existsSync(path.join(dir, "lib/pcific/kit.ts"))).toBe(false);
  });

  it("syncs Python projects by regenerating pcific_client.py instead of writing TS files", async () => {
    const server = await startMockPcificServer();
    activeServer = server;

    const dir = makeTempDir();
    writeFileSync(path.join(dir, "pyproject.toml"), '[project]\nname = "py-shop"\n', "utf8");

    const initStreams = captureStreams();

    const initCode = await runCli(
      ["init", "--mode", "copy", "--skip-auth", "--json", "--base-url", server.baseUrl],
      {
        cwd: dir,
        env: {},
        uiOptions: { stdout: initStreams.stdout, stderr: initStreams.stderr },
      },
    );

    expect(initCode).toBe(0);
    expect(existsSync(path.join(dir, "pcific_client.py"))).toBe(true);

    writeFileSync(
      path.join(dir, "pcific_client.py"),
      "# @pcific-generated 2026-01-01 mode=copy\n# stale python client\n",
      "utf8",
    );

    const syncStreams = captureStreams();

    const syncCode = await runCli(["sync", "--apply", "--json", "--base-url", server.baseUrl], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: syncStreams.stdout, stderr: syncStreams.stderr },
    });

    expect(syncCode).toBe(0);
    const syncJson = JSON.parse(syncStreams.out());
    expect(syncJson.filesUpdated).toContain("pcific_client.py");
    expect(readFileSync(path.join(dir, "pcific_client.py"), "utf8")).toContain("class PcificClient:");
    expect(existsSync(path.join(dir, "index.ts"))).toBe(false);
  });

  it("rejects path traversal in resolveInsideWorkspace, init --dir, and sync --dir", async () => {
    const dir = makeTempDir();
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "safe-app" }));

    expect(() => resolveInsideWorkspace(dir, "../escape")).toThrow(/escapes/i);
    expect(() => resolveInsideWorkspace(dir, "/tmp/absolute")).toThrow(/workspace/i);

    const initStreams = captureStreams();

    const initCode = await runCli(["init", "--skip-auth", "--dir", "../outside", "--json"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: initStreams.stdout, stderr: initStreams.stderr },
    });

    expect(initCode).toBe(1);
    expect(JSON.parse(initStreams.out()).code).toBe("INVALID_TARGET_DIR");

    writeFileSync(
      path.join(dir, "PCIFIC.md"),
      "<!-- @pcific-generated 2026-12-01 mode=copy -->\n- Managed path: `../outside`\n",
      "utf8",
    );

    const syncStreams = captureStreams();

    const syncCode = await runCli(["sync", "--apply", "--json"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: syncStreams.stdout, stderr: syncStreams.stderr },
    });

    expect(syncCode).toBe(1);
    expect(JSON.parse(syncStreams.out()).code).toBe("INVALID_TARGET_DIR");
  });

  it("doctor warns on catalogue status none and when PCIFIC_LIVE_KEY is present locally", async () => {
    const server = await startMockPcificServer({ catalogueState: "none" });
    activeServer = server;

    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, ".env"),
      `PCIFIC_TEST_KEY=${server.state.validKey}\nPCIFIC_LIVE_KEY=pcific_live_local_oops\n`,
      "utf8",
    );
    writeFileSync(path.join(dir, ".gitignore"), ".env\n", "utf8");

    const streams = captureStreams();

    const code = await runCli(["doctor", "--json", "--base-url", server.baseUrl], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: streams.stdout, stderr: streams.stderr },
    });

    expect(code).toBe(0);
    const parsed = JSON.parse(streams.out());
    expect(parsed.ok).toBe(true);

    const liveWarn = parsed.checks.find((c: { id: string }) => c.id === "live-key");
    expect(liveWarn?.status).toBe("warn");

    const catWarn = parsed.checks.find((c: { id: string }) => c.id === "api-catalogue");
    expect(catWarn?.status).toBe("warn");
    expect(catWarn?.tryThis).toContain("npx pcific schema push --publish");
  });

  it("rejects unknown flags on init, sync, and doctor and emits compact JSON automatically for non-TTY delegated commands", async () => {
    const dir = makeTempDir();

    for (const argv of [
      ["init", "--bogus-flag", "--json"],
      ["sync", "--bogus-flag", "--json"],
      ["doctor", "--bogus-flag", "--json"],
      ["doctor", "--mode", "copy", "--json"],
    ]) {
      const streams = captureStreams();

      const code = await runCli(argv, {
        cwd: dir,
        env: {},
        uiOptions: { stdout: streams.stdout, stderr: streams.stderr },
      });

      expect(code).toBe(1);
      expect(JSON.parse(streams.out()).code).toBe("UNKNOWN_FLAG");
    }

    // Delegated subcommand without --plain or --json on a non-TTY stream emits automatic compact JSON
    const searchStreams = captureStreams();

    const searchCode = await runCli(["search", "safeguard"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: searchStreams.stdout, stderr: searchStreams.stderr },
    });

    expect(searchCode).toBe(0);
    const searchOutput = searchStreams.out().trim();
    expect(() => JSON.parse(searchOutput)).not.toThrow();
    expect(JSON.parse(searchOutput).results.length).toBeGreaterThan(0);

    // Windows .cmd shims
    expect(resolvePackageManagerBinary("npm", "win32")).toBe("npm.cmd");
    expect(resolvePackageManagerBinary("pnpm", "win32")).toBe("pnpm.cmd");
    expect(resolvePackageManagerBinary("yarn", "win32")).toBe("yarn.cmd");
    expect(resolvePackageManagerBinary("bun", "win32")).toBe("bun");
    expect(resolvePackageManagerBinary("pnpm", "darwin")).toBe("pnpm");
  });

  it("doctor exits 1 when API key is missing or unauthorized", async () => {
    const server = await startMockPcificServer();
    activeServer = server;

    const dir = makeTempDir();
    writeFileSync(path.join(dir, ".env"), "PCIFIC_TEST_KEY=pcific_test_wrong_key\n", "utf8");
    writeFileSync(path.join(dir, ".gitignore"), ".env\n", "utf8");

    const streams = captureStreams();

    const code = await runCli(["doctor", "--json", "--base-url", server.baseUrl], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: streams.stdout, stderr: streams.stderr },
    });

    expect(code).toBe(1);
    const parsed = JSON.parse(streams.out());
    expect(parsed.ok).toBe(false);
    expect(
      parsed.checks.some((c: { id: string; status: string }) => c.id === "api-key" && c.status === "fail"),
    ).toBe(true);
  });

  it("defaults Node/TS repos to package mode and Python repos to copy mode", async () => {
    const tsDir = makeTempDir();
    writeFileSync(
      path.join(tsDir, "package.json"),
      JSON.stringify({ name: "default-pkg-app", dependencies: { next: "15.0.0" } }),
    );
    writeFileSync(path.join(tsDir, "tsconfig.json"), "{}");

    const tsStreams = captureStreams();

    const tsCode = await runCli(["init", "--yes", "--skip-auth", "--skip-install", "--json"], {
      cwd: tsDir,
      env: {},
      uiOptions: { stdout: tsStreams.stdout, stderr: tsStreams.stderr },
    });

    expect(tsCode).toBe(0);
    const tsJson = JSON.parse(tsStreams.out());
    expect(tsJson.mode).toBe("package");
    expect(existsSync(path.join(tsDir, "lib/pcific.ts"))).toBe(true);

    const pyDir = makeTempDir();
    writeFileSync(path.join(pyDir, "pyproject.toml"), '[project]\nname = "default-py-app"\n');

    const pyStreams = captureStreams();

    const pyCode = await runCli(["init", "--yes", "--skip-auth", "--json"], {
      cwd: pyDir,
      env: {},
      uiOptions: { stdout: pyStreams.stdout, stderr: pyStreams.stderr },
    });

    expect(pyCode).toBe(0);
    const pyJson = JSON.parse(pyStreams.out());
    expect(pyJson.mode).toBe("copy");
    expect(existsSync(path.join(pyDir, "pcific_client.py"))).toBe(true);
  });

  it("refuses to overwrite hand-written files without @pcific-generated during init and sync unless --force is passed", async () => {
    const server = await startMockPcificServer();
    activeServer = server;

    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "non-destructive-app", dependencies: { next: "15.0.0" } }),
    );
    writeFileSync(path.join(dir, "tsconfig.json"), "{}");
    mkdirSync(path.join(dir, "src", "lib", "pcific"), { recursive: true });

    const handWrittenClient = "// my hand-written pcific helper\nexport const custom = 42;\n";
    writeFileSync(path.join(dir, "src/lib/pcific/client.ts"), handWrittenClient, "utf8");
    const handWrittenPkgClient = "// my hand-written package wrapper\nexport const wrapper = 1;\n";
    writeFileSync(path.join(dir, "src/lib/pcific.ts"), handWrittenPkgClient, "utf8");

    // Package mode init without --force must NOT overwrite src/lib/pcific.ts
    const pkgInitStreams = captureStreams();

    const pkgInitCode = await runCli(
      ["init", "--mode", "package", "--skip-auth", "--skip-install", "--json"],
      {
        cwd: dir,
        env: {},
        uiOptions: { stdout: pkgInitStreams.stdout, stderr: pkgInitStreams.stderr },
      },
    );

    expect(pkgInitCode).toBe(0);
    const pkgInitJson = JSON.parse(pkgInitStreams.out());
    expect(pkgInitJson.filesSkipped).toContain("src/lib/pcific.ts");
    expect(readFileSync(path.join(dir, "src/lib/pcific.ts"), "utf8")).toBe(handWrittenPkgClient);

    // Copy mode init without --force must NOT overwrite src/lib/pcific/client.ts
    const copyInitStreams = captureStreams();

    const copyInitCode = await runCli(
      ["init", "--mode", "copy", "--skip-auth", "--json"],
      {
        cwd: dir,
        env: {},
        uiOptions: { stdout: copyInitStreams.stdout, stderr: copyInitStreams.stderr },
      },
    );

    expect(copyInitCode).toBe(0);
    const copyInitJson = JSON.parse(copyInitStreams.out());
    expect(copyInitJson.filesSkipped).toContain("src/lib/pcific/client.ts");
    expect(readFileSync(path.join(dir, "src/lib/pcific/client.ts"), "utf8")).toBe(handWrittenClient);

    // Sync --apply without --force must NOT overwrite hand-written client.ts
    const syncStreams = captureStreams();

    const syncCode = await runCli(["sync", "--apply", "--json", "--base-url", server.baseUrl], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: syncStreams.stdout, stderr: syncStreams.stderr },
    });

    expect(syncCode).toBe(0);
    const syncJson = JSON.parse(syncStreams.out());
    expect(syncJson.filesSkipped).toContain("src/lib/pcific/client.ts");
    expect(readFileSync(path.join(dir, "src/lib/pcific/client.ts"), "utf8")).toBe(handWrittenClient);

    // Sync --apply --force DOES overwrite client.ts
    const forceSyncStreams = captureStreams();

    const forceSyncCode = await runCli(
      ["sync", "--apply", "--force", "--json", "--base-url", server.baseUrl],
      {
        cwd: dir,
        env: {},
        uiOptions: { stdout: forceSyncStreams.stdout, stderr: forceSyncStreams.stderr },
      },
    );

    expect(forceSyncCode).toBe(0);
    expect(readFileSync(path.join(dir, "src/lib/pcific/client.ts"), "utf8")).toContain(
      "@pcific-generated",
    );

    // Init --force DOES overwrite src/lib/pcific.ts
    const forceInitStreams = captureStreams();

    const forceInitCode = await runCli(
      ["init", "--mode", "package", "--skip-auth", "--skip-install", "--force", "--json"],
      {
        cwd: dir,
        env: {},
        uiOptions: { stdout: forceInitStreams.stdout, stderr: forceInitStreams.stderr },
      },
    );

    expect(forceInitCode).toBe(0);
    expect(readFileSync(path.join(dir, "src/lib/pcific.ts"), "utf8")).toContain("@pcific-generated");
  });

  it("supports init --setup-agent to merge MCP config and agent docs non-destructively", async () => {
    const dir = makeTempDir();
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "agent-app" }));
    writeFileSync(path.join(dir, "tsconfig.json"), "{}");
    mkdirSync(path.join(dir, ".cursor"), { recursive: true });
    writeFileSync(
      path.join(dir, ".cursor", "mcp.json"),
      JSON.stringify({ mcpServers: { existing: { command: "echo", args: ["hi"] } } }),
    );
    writeFileSync(path.join(dir, "CLAUDE.md"), "# Existing Project Notes\n");

    const streams = captureStreams();

    const code = await runCli(
      ["init", "--skip-auth", "--skip-install", "--setup-agent", "--json"],
      {
        cwd: dir,
        env: {},
        uiOptions: { stdout: streams.stdout, stderr: streams.stderr },
      },
    );

    expect(code).toBe(0);
    const cursorCfg = JSON.parse(readFileSync(path.join(dir, ".cursor/mcp.json"), "utf8"));
    expect(cursorCfg.mcpServers.existing).toEqual({ command: "echo", args: ["hi"] });
    expect(cursorCfg.mcpServers.pcific).toEqual({ command: "npx", args: ["-y", "pcific", "mcp"] });
    expect(readFileSync(path.join(dir, "CLAUDE.md"), "utf8")).toContain("PCIFIC.md");
  });
});

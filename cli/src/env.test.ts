import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  assertTestKeyOnly,
  CliError,
  DEFAULT_BASE_URL,
  ensureEnvGitignored,
  readEnvFile,
  readMergedProjectEnv,
  resolveCliConfig,
  writeEnvKeysAtomically,
} from "./env.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "pcific-env-test-"));
  tempDirs.push(dir);

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("env", () => {
  it("reads .env safely while ignoring comments and handling quotes", () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, ".env"),
      [
        "# Database settings",
        "DATABASE_URL=postgres://localhost/db",
        'export PCIFIC_TEST_KEY="pcific_test_abc123"',
        "PCIFIC_MARKETPLACE_ID='shop_42'",
        "QUOTED_SPACES=\"hello world\"",
      ].join("\n"),
      "utf8",
    );

    const parsed = readEnvFile(dir);
    expect(parsed).toEqual({
      DATABASE_URL: "postgres://localhost/db",
      PCIFIC_TEST_KEY: "pcific_test_abc123",
      PCIFIC_MARKETPLACE_ID: "shop_42",
      QUOTED_SPACES: "hello world",
    });
  });

  it("writes keys atomically with 0600 permissions while preserving comments and other keys", () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, ".env"),
      [
        "# Existing comment",
        "OTHER_KEY=keep-me",
        "PCIFIC_TEST_KEY=pcific_test_old",
        "",
      ].join("\n"),
      "utf8",
    );

    const envPath = writeEnvKeysAtomically(dir, {
      PCIFIC_TEST_KEY: "pcific_test_new123",
      PCIFIC_MARKETPLACE_ID: "mkt_99",
      PCIFIC_MODE: "test",
    });

    const content = readFileSync(envPath, "utf8");
    expect(content).toContain("# Existing comment");
    expect(content).toContain("OTHER_KEY=keep-me");
    expect(content).toContain("PCIFIC_TEST_KEY=pcific_test_new123");
    expect(content).not.toContain("pcific_test_old");
    expect(content).toContain("PCIFIC_MARKETPLACE_ID=mkt_99");
    expect(content).toContain("PCIFIC_MODE=test");

    const mode = statSync(envPath).mode & 0o777;
    expect(mode).toBe(0o600);
  });

  it("refuses pcific_live_ keys in assertTestKeyOnly, writeEnvKeysAtomically, and resolveCliConfig", () => {
    expect(() => assertTestKeyOnly("pcific_live_secret123")).toThrow(CliError);

    const dir = makeTempDir();
    expect(() =>
      writeEnvKeysAtomically(dir, { PCIFIC_TEST_KEY: "pcific_live_secret123" }),
    ).toThrow(/live/i);

    writeFileSync(path.join(dir, ".env"), "PCIFIC_TEST_KEY=pcific_live_secret123\n", "utf8");
    expect(() => resolveCliConfig(dir, { env: {} })).toThrow(/live/i);
  });

  it("manages .gitignore across created, added, and already-ignored states", () => {
    const dir = makeTempDir();

    const first = ensureEnvGitignored(dir);
    expect(first.status).toBe("created");
    expect(existsSync(path.join(dir, ".gitignore"))).toBe(true);
    expect(readFileSync(path.join(dir, ".gitignore"), "utf8")).toContain(".env");

    const second = ensureEnvGitignored(dir);
    expect(second.status).toBe("already-ignored");

    const dir2 = makeTempDir();
    writeFileSync(path.join(dir2, ".gitignore"), "node_modules/\ndist/", "utf8");
    const added = ensureEnvGitignored(dir2);
    expect(added.status).toBe("added");
    expect(readFileSync(path.join(dir2, ".gitignore"), "utf8")).toBe(
      "node_modules/\ndist/\n.env\n",
    );
  });

  it("resolves config with precedence: flag > process.env > .env > default", () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, ".env"),
      [
        "PCIFIC_BASE_URL=https://from-file.pcific.ai/",
        "PCIFIC_TEST_KEY=pcific_test_from_file",
        "PCIFIC_MARKETPLACE_ID=mkt_file",
      ].join("\n"),
      "utf8",
    );

    const fromFile = resolveCliConfig(dir, { env: {} });
    expect(fromFile.baseUrl).toBe("https://from-file.pcific.ai");
    expect(fromFile.testKey).toBe("pcific_test_from_file");
    expect(fromFile.testKeySource).toBe(".env");
    expect(fromFile.marketplaceId).toBe("mkt_file");

    const fromEnv = resolveCliConfig(dir, {
      env: {
        PCIFIC_BASE_URL: "https://from-env.pcific.ai/",
        PCIFIC_TEST_KEY: "pcific_test_from_env",
        PCIFIC_MARKETPLACE_ID: "mkt_env",
      },
    });

    expect(fromEnv.baseUrl).toBe("https://from-env.pcific.ai");
    expect(fromEnv.testKey).toBe("pcific_test_from_env");
    expect(fromEnv.testKeySource).toBe("process.env");
    expect(fromEnv.marketplaceId).toBe("mkt_env");

    const fromFlag = resolveCliConfig(dir, {
      baseUrl: "http://localhost:4321///",
      env: { PCIFIC_BASE_URL: "https://from-env.pcific.ai" },
    });

    expect(fromFlag.baseUrl).toBe("http://localhost:4321");

    const emptyDir = makeTempDir();
    const defaults = resolveCliConfig(emptyDir, { env: {} });
    expect(defaults.baseUrl).toBe(DEFAULT_BASE_URL);
    expect(defaults.testKey).toBeUndefined();
  });

  it("strips unquoted inline # comments while preserving quoted # values, escapes, and export prefixes", () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, ".env"),
      [
        "PCIFIC_TEST_KEY=pcific_test_your_abc # dev key",
        'export QUOTED_HASH="foo # bar" # trailing comment',
        "SINGLE_HASH='baz # qux' # trailing comment",
        'ESCAPED="hello \\"world\\" \\\\ ok"',
        "EMPTY_WITH_COMMENT=# nothing here",
      ].join("\n"),
      "utf8",
    );

    const parsed = readEnvFile(dir);
    expect(parsed).toEqual({
      PCIFIC_TEST_KEY: "pcific_test_your_abc",
      QUOTED_HASH: "foo # bar",
      SINGLE_HASH: "baz # qux",
      ESCAPED: 'hello "world" \\ ok',
      EMPTY_WITH_COMMENT: "",
    });
  });

  it("loads .env and .env.local with .env.local overriding .env, and merges process env cleanly", () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, ".env"),
      [
        "PCIFIC_TEST_KEY=pcific_test_from_dotenv",
        "PCIFIC_MARKETPLACE_ID=mkt_base",
        "ONLY_BASE=base_val",
      ].join("\n"),
      "utf8",
    );
    writeFileSync(
      path.join(dir, ".env.local"),
      [
        "PCIFIC_TEST_KEY=pcific_test_from_local # override",
        "ONLY_LOCAL=local_val",
      ].join("\n"),
      "utf8",
    );

    expect(readEnvFile(dir, { includeLocal: false })).toEqual({
      PCIFIC_TEST_KEY: "pcific_test_from_dotenv",
      PCIFIC_MARKETPLACE_ID: "mkt_base",
      ONLY_BASE: "base_val",
    });

    expect(readEnvFile(dir)).toEqual({
      PCIFIC_TEST_KEY: "pcific_test_from_local",
      PCIFIC_MARKETPLACE_ID: "mkt_base",
      ONLY_BASE: "base_val",
      ONLY_LOCAL: "local_val",
    });

    const merged = readMergedProjectEnv(dir, {
      PCIFIC_MARKETPLACE_ID: "mkt_proc",
      PCIFIC_TEST_KEY: undefined,
    });

    expect(merged.PCIFIC_TEST_KEY).toBe("pcific_test_from_local");
    expect(merged.PCIFIC_MARKETPLACE_ID).toBe("mkt_proc");
    expect(merged.ONLY_LOCAL).toBe("local_val");

    const resolved = resolveCliConfig(dir, { env: {} });
    expect(resolved.testKey).toBe("pcific_test_from_local");
    expect(resolved.testKeySource).toBe(".env.local");
    expect(resolved.marketplaceId).toBe("mkt_base");
  });

  it("deletes keys when writeEnvKeysAtomically receives null values", () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, ".env"),
      [
        "# Keep comment",
        "PCIFIC_TEST_KEY=pcific_test_old",
        "PCIFIC_MARKETPLACE_ID=mkt_stale",
        "OTHER=keep",
        "",
      ].join("\n"),
      "utf8",
    );

    const envPath = writeEnvKeysAtomically(dir, {
      PCIFIC_TEST_KEY: "pcific_test_new",
      PCIFIC_MARKETPLACE_ID: null,
    });

    const content = readFileSync(envPath, "utf8");
    expect(content).toContain("# Keep comment");
    expect(content).toContain("PCIFIC_TEST_KEY=pcific_test_new");
    expect(content).toContain("OTHER=keep");
    expect(content).not.toContain("PCIFIC_MARKETPLACE_ID");
    expect(content).not.toContain("mkt_stale");
  });
});

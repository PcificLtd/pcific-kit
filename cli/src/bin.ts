#!/usr/bin/env node
import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runApiCommand } from "./api/run.js";
import { runSearchCommand } from "./api/search.js";
import {
  runDocsCommand,
  runLogsCommand,
  runStatsCommand,
  runUsageCommand,
} from "./api/shortcuts.js";
import { runAddCommand, type AddTargetKind } from "./commands/add.js";
import { runLogin, runLogout, runWhoami } from "./commands/auth.js";
import { runDoctor } from "./commands/doctor.js";
import { runInit } from "./commands/init.js";
import { runMockCommand } from "./commands/mock.js";
import { runSmokeCommand } from "./commands/smoke.js";
import { runSync } from "./commands/sync.js";
import { CliError } from "./env.js";
import { runGoLiveCommand } from "./goLive.js";
import { runMcpCommand } from "./mcp/server.js";
import { runSchemaCommand } from "./schema/push.js";
import type { ScaffoldMode } from "./templates.js";
import { createUi, redactSecrets, type UiOptions } from "./ui.js";
import { runWebhooksCommand } from "./webhooks/listen.js";

export const CLI_VERSION = "0.2.0";

const ALL_COMMANDS = [
  "init",
  "add",
  "login",
  "logout",
  "whoami",
  "sync",
  "doctor",
  "smoke",
  "mock",
  "search",
  "api",
  "schema",
  "usage",
  "stats",
  "logs",
  "docs",
  "mcp",
  "webhooks",
  "go-live",
] as const;

const TOP_LEVEL_HELP_COMMANDS = new Set([
  "",
  "help",
  "init",
  "add",
  "login",
  "logout",
  "whoami",
  "sync",
  "doctor",
]);

export interface ParsedCliArgs {
  command: string;
  positionals: string[];
  flags: {
    help: boolean;
    version: boolean;
    plain: boolean;
    json: boolean;
    yes: boolean;
    skipAuth: boolean;
    skipInstall: boolean;
    reauth: boolean;
    force: boolean;
    setupAgent: boolean;
    smoke: boolean;
    withKit?: boolean;
    withRoute?: boolean;
    noRoute: boolean;
    apply: boolean;
    mode?: ScaffoldMode;
    framework?: AddTargetKind;
    baseUrl?: string;
    dir?: string;
    shop?: string;
  };
  seenFlags: string[];
  unknownFlags: string[];
  rawArgs: string[];
}

export interface RunCliDeps {
  cwd?: string;
  env?: Record<string, string | undefined>;
  fetch?: typeof globalThis.fetch;
  uiOptions?: UiOptions;
  openBrowser?: (url: string) => Promise<boolean>;
  runPackageManager?: (cwd: string, command: string, args: string[]) => Promise<void>;
}

const COMMAND_HELP_TEXT = new Map<string, string>([
  [
    "login",
    [
      "pcific login - Sign in through your browser and link a test key into .env (no file scaffolding)",
      "",
      "Usage:",
      "  pcific login [options]",
      "",
      "Options:",
      "  --reauth            Link a new test key even if one already works",
      "  --shop <name>       Request a specific shop name during key linking",
      "  --base-url <url>    Override API base URL (default: https://business.pcific.ai)",
      "  --plain             Plain single-line output with no ANSI colors or spinners",
      "  --json              Machine-readable JSON output (approval code/link sent to stderr)",
      "  --help, -h          Show this help text",
    ].join("\n"),
  ],
  [
    "logout",
    [
      "pcific logout - Remove local PCIFIC_TEST_KEY and PCIFIC_MARKETPLACE_ID from .env",
      "",
      "Usage:",
      "  pcific logout [options]",
      "",
      "Options:",
      "  --base-url <url>    Override API base URL for the dashboard revoke link",
      "  --plain             Plain single-line output with no ANSI colors or spinners",
      "  --json              Machine-readable JSON output",
      "  --help, -h          Show this help text",
    ].join("\n"),
  ],
  [
    "whoami",
    [
      "pcific whoami - Show the connected business, shop, key prefix, scopes, and daily test cap",
      "",
      "Usage:",
      "  pcific whoami [options]",
      "",
      "Options:",
      "  --base-url <url>    Override API base URL (default: https://business.pcific.ai)",
      "  --plain             Plain readable text (overrides automatic non-TTY JSON)",
      "  --json              Machine-readable JSON output",
      "  --help, -h          Show this help text",
    ].join("\n"),
  ],
  [
    "add",
    [
      "pcific add - Copy PCIFIC UI components (Svelte 5 / Astro), typed React wrappers, or email templates",
      "",
      "Usage:",
      "  pcific add <safeguard|orbit|ask|pixel-trace|trust|chat|emails|all>... [options]",
      "",
      "Options:",
      "  --dir <path>                 Target folder (default: src/components/pcific or components/pcific)",
      "  --framework <svelte|react|plain>  Override detected UI target",
      "  --force                      Overwrite existing files that lack @pcific-generated",
      "  --skip-install               Skip installing missing peer dependencies",
      "  --plain                      Plain single-line output",
      "  --json                       Machine-readable JSON output",
      "  --help, -h                   Show this help text",
    ].join("\n"),
  ],
  [
    "sync",
    [
      "pcific sync - Check /changelog.txt and refresh managed PCIFIC files",
      "",
      "Usage:",
      "  pcific sync [options]",
      "",
      "Options:",
      "  --apply, --yes      Apply updates to managed Copy-mode files (previews by default)",
      "  --force             Overwrite existing files that lack @pcific-generated",
      "  --dir <path>        Override target folder for managed client files",
      "  --base-url <url>    Override API base URL (default: https://business.pcific.ai)",
      "  --plain             Plain single-line output with no ANSI colors or spinners",
      "  --json              Machine-readable JSON output",
      "  --help, -h          Show this help text",
    ].join("\n"),
  ],
  [
    "doctor",
    [
      "pcific doctor - Check .env, .gitignore, API key, usage, and catalogue readiness",
      "",
      "Usage:",
      "  pcific doctor [options]",
      "",
      "Options:",
      "  --smoke             Also run free X-PCIFIC-Test-AI: stub smoke checks across permitted tools",
      "  --base-url <url>    Override API base URL (default: https://business.pcific.ai)",
      "  --plain             Plain single-line output with no ANSI colors or spinners",
      "  --json              Machine-readable JSON output",
      "  --help, -h          Show this help text",
    ].join("\n"),
  ],
]);

const HELP_TEXT = [
  `pcific v${CLI_VERSION} - Connect, scaffold, search, edit, test, and verify PCIFIC integrations`,
  "",
  "Usage:",
  "  pcific <command> [options]",
  "",
  "Setup & authentication:",
  "  init       Link a test key into .env, scaffold your client (package or copy), and verify setup",
  "  add        Add PCIFIC UI components (Svelte 5 / Astro), typed React wrappers, or email templates",
  "  login      Sign in through your browser and link a test key into .env (no file scaffolding)",
  "  logout     Remove local PCIFIC_TEST_KEY and PCIFIC_MARKETPLACE_ID from .env",
  "  whoami     Show the connected business, shop, key prefix, scopes, and daily test cap",
  "  sync       Check /changelog.txt and refresh managed PCIFIC files",
  "  doctor     Check .env, .gitignore, API key, usage, and catalogue readiness",
  "  smoke      Run one free X-PCIFIC-Test-AI: stub smoke check per permitted tool",
  "  mock       Run an offline OpenAPI-backed local mock server for development and CI",
  "  go-live    Run production preflight checks and open /dashboard/keys for live key handoff",
  "",
  "Universal OpenAPI CLI (Cloudflare cf style, all 192 operations):",
  "  search     Search all PCIFIC API operations offline (e.g. pcific search \"safeguard settings\")",
  "  api        List, describe, preview (--dry-run), or call any PCIFIC API operation",
  "  schema     Discover Zod/TypeScript/Prisma/JSON schemas, diff, push, and publish",
  "",
  "Inspection, testing & agents:",
  "  usage      Show credit balance, monthly tool usage, spend limits, and daily test cap",
  "  stats      Show credit analytics, per-tool totals, outcomes, and recent failures",
  "  logs       List recent requests or inspect one request by ID",
  "  docs       Read /llms.txt, /docs/<slug>.txt, quick cheat sheets, or /changelog.txt",
  "  mcp        Start the local test-key-only stdio MCP server (or run `pcific mcp install`)",
  "  webhooks   Listen for live/local test webhooks, trigger signed events, or list endpoints",
  "",
  "Common options:",
  "  --mode <package|copy>   Scaffold mode for init (default: package for Node/TS/JS, copy for Python)",
  "  --yes, -y               Accept defaults without interactive prompts",
  "  --force                 Overwrite existing files that lack @pcific-generated",
  "  --setup-agent           Configure Cursor / Claude Code MCP config and agent docs during init",
  "  --smoke                 Run free stub smoke checks during doctor",
  "  --skip-auth             Skip test key linking during init",
  "  --skip-install          Skip package manager install in package mode or add",
  "  --reauth                Link a new test key even if one already works",
  "  --with-kit              Include PCIFIC Kit helpers (default: on)",
  "  --with-route            Generate starter embed-session route",
  "  --no-route              Skip generating starter embed-session route",
  "  --dir <path>            Override target folder for generated files",
  "  --shop <name>           Request a specific shop name during key linking",
  "  --base-url <url>        Override API base URL (default: https://business.pcific.ai)",
  "  --plain                 Plain single-line output with no ANSI colors or spinners",
  "  --json                  Machine-readable JSON output",
  "  --version, -v           Print version",
  "  --help, -h              Show this help text",
].join("\n");

interface ParsedFlagValue {
  value: string;
  nextIndex: number;
}

function readFlagValue(argv: readonly string[], index: number, flagName: string): ParsedFlagValue {
  const token = argv[index]!;
  const eqIndex = token.indexOf("=");

  if (eqIndex !== -1) {
    const value = token.slice(eqIndex + 1);

    if (!value) {
      throw new CliError(`Flag "${flagName}" requires a value.`, {
        code: "MISSING_FLAG_VALUE",
        tryThis: `Pass a value after ${flagName}, for example ${flagName} <value>.`,
      });
    }

    return { value, nextIndex: index };
  }

  const next = argv[index + 1];

  if (!next || next.startsWith("-")) {
    throw new CliError(`Flag "${flagName}" requires a value.`, {
      code: "MISSING_FLAG_VALUE",
      tryThis: `Pass a value after ${flagName}, for example ${flagName} <value>.`,
    });
  }

  return { value: next, nextIndex: index + 1 };
}

export function parseArgs(argv: readonly string[]): ParsedCliArgs {
  const positionals: string[] = [];
  const seenFlags: string[] = [];
  const unknownFlags: string[] = [];

  const flags: ParsedCliArgs["flags"] = {
    help: false,
    version: false,
    plain: false,
    json: false,
    yes: false,
    skipAuth: false,
    skipInstall: false,
    reauth: false,
    force: false,
    setupAgent: false,
    smoke: false,
    noRoute: false,
    apply: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!;

    if (token === "--help" || token === "-h") {
      flags.help = true;
      seenFlags.push("--help");
    } else if (token === "--version" || token === "-v") {
      flags.version = true;
      seenFlags.push("--version");
    } else if (token === "--plain") {
      flags.plain = true;
      seenFlags.push("--plain");
    } else if (token === "--json") {
      flags.json = true;
      seenFlags.push("--json");
    } else if (token === "--yes" || token === "-y") {
      flags.yes = true;
      seenFlags.push("--yes");
    } else if (token === "--skip-auth") {
      flags.skipAuth = true;
      seenFlags.push("--skip-auth");
    } else if (token === "--skip-install") {
      flags.skipInstall = true;
      seenFlags.push("--skip-install");
    } else if (token === "--reauth") {
      flags.reauth = true;
      seenFlags.push("--reauth");
    } else if (token === "--force") {
      flags.force = true;
      seenFlags.push("--force");
    } else if (token === "--setup-agent") {
      flags.setupAgent = true;
      seenFlags.push("--setup-agent");
    } else if (token === "--smoke") {
      flags.smoke = true;
      seenFlags.push("--smoke");
    } else if (token === "--with-kit") {
      flags.withKit = true;
      seenFlags.push("--with-kit");
    } else if (token === "--no-kit") {
      flags.withKit = false;
      seenFlags.push("--no-kit");
    } else if (token === "--with-route") {
      flags.withRoute = true;
      seenFlags.push("--with-route");
    } else if (token === "--no-route") {
      flags.noRoute = true;
      seenFlags.push("--no-route");
    } else if (token === "--apply") {
      flags.apply = true;
      seenFlags.push("--apply");
    } else if (token === "--framework" || token.startsWith("--framework=")) {
      const parsed = readFlagValue(argv, index, "--framework");
      index = parsed.nextIndex;
      seenFlags.push("--framework");

      if (parsed.value !== "svelte" && parsed.value !== "react" && parsed.value !== "plain") {
        throw new CliError(`Invalid --framework "${parsed.value}". Expected "svelte", "react", or "plain".`, {
          code: "INVALID_FRAMEWORK",
          tryThis: 'Pass "--framework svelte", "--framework react", or "--framework plain".',
        });
      }

      flags.framework = parsed.value;
    } else if (token === "--mode" || token.startsWith("--mode=")) {
      const parsed = readFlagValue(argv, index, "--mode");
      index = parsed.nextIndex;
      seenFlags.push("--mode");

      if (parsed.value !== "copy" && parsed.value !== "package") {
        throw new CliError(`Invalid --mode "${parsed.value}". Expected "copy" or "package".`, {
          code: "INVALID_MODE",
          tryThis: 'Pass "--mode copy" or "--mode package".',
        });
      }

      flags.mode = parsed.value;
    } else if (token === "--base-url" || token.startsWith("--base-url=")) {
      const parsed = readFlagValue(argv, index, "--base-url");
      index = parsed.nextIndex;
      seenFlags.push("--base-url");
      flags.baseUrl = parsed.value;
    } else if (token === "--dir" || token.startsWith("--dir=")) {
      const parsed = readFlagValue(argv, index, "--dir");
      index = parsed.nextIndex;
      seenFlags.push("--dir");
      flags.dir = parsed.value;
    } else if (token === "--shop" || token.startsWith("--shop=")) {
      const parsed = readFlagValue(argv, index, "--shop");
      index = parsed.nextIndex;
      seenFlags.push("--shop");
      flags.shop = parsed.value;
    } else if (token.startsWith("-")) {
      unknownFlags.push(token);
    } else {
      positionals.push(token);
    }
  }

  const command = positionals[0] ?? "";

  return {
    command,
    positionals: positionals.slice(1),
    flags,
    seenFlags,
    unknownFlags,
    rawArgs: [...argv],
  };
}

const ALLOWED_COMMAND_FLAGS = new Map<string, ReadonlySet<string>>([
  ["", new Set(["--help", "--version", "--plain", "--json"])],
  ["help", new Set(["--help", "--version", "--plain", "--json"])],
  [
    "init",
    new Set([
      "--help",
      "--plain",
      "--json",
      "--yes",
      "--mode",
      "--force",
      "--setup-agent",
      "--skip-auth",
      "--skip-install",
      "--reauth",
      "--with-kit",
      "--no-kit",
      "--with-route",
      "--no-route",
      "--dir",
      "--shop",
      "--base-url",
    ]),
  ],
  [
    "add",
    new Set([
      "--help",
      "--plain",
      "--json",
      "--dir",
      "--force",
      "--skip-install",
      "--framework",
    ]),
  ],
  ["login", new Set(["--help", "--plain", "--json", "--reauth", "--shop", "--base-url"])],
  ["logout", new Set(["--help", "--plain", "--json", "--base-url"])],
  ["whoami", new Set(["--help", "--plain", "--json", "--base-url"])],
  ["sync", new Set(["--help", "--plain", "--json", "--yes", "--apply", "--force", "--dir", "--base-url"])],
  ["doctor", new Set(["--help", "--plain", "--json", "--smoke", "--base-url"])],
]);

function assertKnownFlagsForCommand(parsed: ParsedCliArgs): void {
  const allowed = ALLOWED_COMMAND_FLAGS.get(parsed.command);

  if (!allowed) return;

  const commandLabel = parsed.command ? `pcific ${parsed.command}` : "pcific";

  if (parsed.unknownFlags.length > 0) {
    throw new CliError(`Unknown flag "${parsed.unknownFlags[0]}" for "${commandLabel}".`, {
      code: "UNKNOWN_FLAG",
      tryThis: "Run pcific --help to see the supported flags.",
    });
  }

  for (const flag of parsed.seenFlags) {
    if (!allowed.has(flag)) {
      throw new CliError(`Flag "${flag}" is not supported by "${commandLabel}".`, {
        code: "UNKNOWN_FLAG",
        tryThis: "Run pcific --help to see the supported flags for this command.",
      });
    }
  }
}

export async function runCli(argv: readonly string[], deps: RunCliDeps = {}): Promise<number> {
  const cwd = deps.cwd ?? process.cwd();
  const stdout = deps.uiOptions?.stdout ?? process.stdout;
  const stderr = deps.uiOptions?.stderr ?? process.stderr;

  const quickJson = argv.includes("--json");
  const quickPlain = argv.includes("--plain");

  const ui = createUi({
    ...deps.uiOptions,
    plain: quickPlain || deps.uiOptions?.plain,
    json: quickJson || deps.uiOptions?.json,
    env: deps.env ?? deps.uiOptions?.env,
  });

  try {
    const parsed = parseArgs(argv);
    assertKnownFlagsForCommand(parsed);

    if (parsed.flags.version && (!parsed.command || parsed.command === "help")) {
      if (ui.json) {
        ui.emitJson({ version: CLI_VERSION });
      } else {
        stdout.write(`${CLI_VERSION}\n`);
      }

      return 0;
    }

    if (!parsed.command || parsed.command === "help" || (parsed.flags.help && TOP_LEVEL_HELP_COMMANDS.has(parsed.command))) {
      const scopedHelp =
        parsed.flags.help && parsed.command
          ? COMMAND_HELP_TEXT.get(parsed.command)
          : undefined;

      if (ui.json) {
        ui.emitJson(
          scopedHelp
            ? {
                version: CLI_VERSION,
                command: parsed.command,
                flags: [...(ALLOWED_COMMAND_FLAGS.get(parsed.command) ?? [])],
              }
            : {
                version: CLI_VERSION,
                commands: [...ALL_COMMANDS],
              },
        );
      } else {
        stdout.write(`${scopedHelp ?? HELP_TEXT}\n`);
      }

      return 0;
    }

    if (parsed.command === "init") {
      const result = await runInit({
        cwd,
        mode: parsed.flags.mode,
        yes: parsed.flags.yes,
        skipAuth: parsed.flags.skipAuth,
        skipInstall: parsed.flags.skipInstall,
        reauth: parsed.flags.reauth,
        force: parsed.flags.force,
        setupAgent: parsed.flags.setupAgent,
        withKit: parsed.flags.withKit,
        withRoute: parsed.flags.withRoute,
        noRoute: parsed.flags.noRoute,
        baseUrl: parsed.flags.baseUrl,
        dir: parsed.flags.dir,
        shop: parsed.flags.shop,
        ui,
        stderr,
        env: deps.env,
        fetch: deps.fetch,
        openBrowser: deps.openBrowser,
        runPackageManager: deps.runPackageManager,
      });

      return result.exitCode;
    }

    if (parsed.command === "add") {
      const result = await runAddCommand({
        cwd,
        tools: parsed.positionals,
        dir: parsed.flags.dir,
        force: parsed.flags.force,
        skipInstall: parsed.flags.skipInstall,
        frameworkOverride: parsed.flags.framework,
        ui,
        runPackageManager: deps.runPackageManager,
      });

      return result.exitCode;
    }

    if (parsed.command === "login") {
      const result = await runLogin({
        cwd,
        shop: parsed.flags.shop,
        reauth: parsed.flags.reauth,
        baseUrl: parsed.flags.baseUrl,
        ui,
        stderr,
        env: deps.env,
        fetch: deps.fetch,
        openBrowser: deps.openBrowser,
      });

      return result.exitCode;
    }

    if (parsed.command === "logout") {
      const result = runLogout({
        cwd,
        baseUrl: parsed.flags.baseUrl,
        ui,
        env: deps.env,
      });

      return result.exitCode;
    }

    if (parsed.command === "whoami") {
      const result = await runWhoami({
        cwd,
        baseUrl: parsed.flags.baseUrl,
        explicitPlain: parsed.flags.plain || Boolean(deps.uiOptions?.plain),
        explicitJson: parsed.flags.json || Boolean(deps.uiOptions?.json),
        ui,
        stdout,
        env: deps.env,
        fetch: deps.fetch,
      });

      return result.exitCode;
    }

    if (parsed.command === "sync") {
      const result = await runSync({
        cwd,
        baseUrl: parsed.flags.baseUrl,
        dir: parsed.flags.dir,
        apply: parsed.flags.apply || parsed.flags.yes,
        force: parsed.flags.force,
        ui,
        env: deps.env,
        fetch: deps.fetch,
        runPackageManager: deps.runPackageManager,
      });

      return result.exitCode;
    }

    if (parsed.command === "doctor") {
      const result = await runDoctor({
        cwd,
        baseUrl: parsed.flags.baseUrl,
        smoke: parsed.flags.smoke,
        ui,
        env: deps.env,
        fetch: deps.fetch,
      });

      return result.exitCode;
    }

    const commandIndex = argv.indexOf(parsed.command);
    const subArgs = commandIndex === -1 ? [] : argv.slice(commandIndex + 1);
    const explicitPlain = parsed.flags.plain || Boolean(deps.uiOptions?.plain);
    const explicitJson = parsed.flags.json || Boolean(deps.uiOptions?.json);

    const writeStdoutLine = (line: string): void => {
      stdout.write(`${redactSecrets(line)}\n`);
    };

    const writeStderrLine = (line: string): void => {
      stderr.write(`${redactSecrets(line)}\n`);
    };

    if (parsed.command === "smoke") {
      return await runSmokeCommand(subArgs, {
        cwd,
        baseUrl: parsed.flags.baseUrl,
        plain: explicitPlain,
        json: explicitJson,
        env: deps.env,
        fetch: deps.fetch,
        stdout,
        stderr,
      });
    }

    if (parsed.command === "mock") {
      return await runMockCommand(subArgs, {
        cwd,
        plain: explicitPlain,
        json: explicitJson,
        stdout,
        stderr,
        stdin: deps.uiOptions?.stdin,
      });
    }

    if (parsed.command === "search") {
      return await runSearchCommand(subArgs, {
        cwd,
        plain: explicitPlain,
        json: explicitJson,
        env: deps.env,
        stdout,
        stderr,
      });
    }

    if (parsed.command === "api") {
      return await runApiCommand(subArgs, {
        cwd,
        baseUrl: parsed.flags.baseUrl,
        plain: explicitPlain,
        json: explicitJson,
        env: deps.env,
        fetch: deps.fetch,
        stdout,
        stderr,
      });
    }

    if (parsed.command === "usage") {
      return await runUsageCommand(subArgs, {
        cwd,
        baseUrl: parsed.flags.baseUrl,
        plain: explicitPlain,
        json: explicitJson,
        env: deps.env,
        fetch: deps.fetch,
        stdout,
        stderr,
      });
    }

    if (parsed.command === "stats") {
      return await runStatsCommand(subArgs, {
        cwd,
        baseUrl: parsed.flags.baseUrl,
        plain: explicitPlain,
        json: explicitJson,
        env: deps.env,
        fetch: deps.fetch,
        stdout,
        stderr,
      });
    }

    if (parsed.command === "logs") {
      return await runLogsCommand(subArgs, {
        cwd,
        baseUrl: parsed.flags.baseUrl,
        plain: explicitPlain,
        json: explicitJson,
        env: deps.env,
        fetch: deps.fetch,
        stdout,
        stderr,
      });
    }

    if (parsed.command === "docs") {
      return await runDocsCommand(subArgs, {
        cwd,
        baseUrl: parsed.flags.baseUrl,
        plain: explicitPlain,
        json: explicitJson,
        env: deps.env,
        fetch: deps.fetch,
        stdout,
        stderr,
      });
    }

    if (parsed.command === "go-live") {
      return await runGoLiveCommand(subArgs, {
        cwd,
        baseUrl: parsed.flags.baseUrl,
        plain: explicitPlain,
        json: explicitJson,
        env: deps.env,
        openBrowser: deps.openBrowser,
        fetch: deps.fetch,
        stdout,
        stderr,
      });
    }

    if (parsed.command === "schema") {
      return await runSchemaCommand(subArgs, {
        cwd,
        baseUrl: parsed.flags.baseUrl,
        plain: explicitPlain,
        json: explicitJson,
        env: deps.env,
        fetch: deps.fetch,
        stdout: writeStdoutLine,
        stderr: writeStderrLine,
      });
    }

    if (parsed.command === "mcp") {
      return await runMcpCommand(subArgs, {
        cwd,
        baseUrl: parsed.flags.baseUrl,
        env: deps.env,
        fetch: deps.fetch,
        stdin: deps.uiOptions?.stdin,
        stdout: deps.uiOptions?.stdout,
        stderr: deps.uiOptions?.stderr,
      });
    }

    if (parsed.command === "webhooks") {
      return await runWebhooksCommand(subArgs, {
        cwd,
        baseUrl: parsed.flags.baseUrl,
        plain: explicitPlain,
        json: explicitJson,
        env: deps.env,
        fetch: deps.fetch,
        stdout: writeStdoutLine,
        stderr: writeStderrLine,
      });
    }

    throw new CliError(`Unknown command "${parsed.command}".`, {
      code: "UNKNOWN_COMMAND",
      tryThis: `Run pcific --help to see available commands (${ALL_COMMANDS.join(", ")}).`,
    });
  } catch (failure) {
    const cliError =
      failure instanceof CliError
        ? failure
        : new CliError(
            redactSecrets(failure instanceof Error ? failure.message : "An unexpected error occurred."),
            {
              code: "UNEXPECTED_ERROR",
              tryThis: "Run pcific doctor or re-run with --plain for clean logs.",
            },
          );

    if (ui.json) {
      ui.emitJson({
        ok: false,
        code: cliError.code,
        error: redactSecrets(cliError.message),
        tryThis: redactSecrets(cliError.tryThis),
      });
    } else {
      ui.error(redactSecrets(cliError.message), redactSecrets(cliError.tryThis));
    }

    return 1;
  }
}

function isMainEntry(): boolean {
  const entry = process.argv[1];

  if (!entry) return false;

  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isMainEntry()) {
  runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}

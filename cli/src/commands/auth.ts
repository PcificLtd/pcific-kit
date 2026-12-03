import { existsSync } from "node:fs";
import path from "node:path";
import { detectProject } from "../detect.js";
import {
  CliError,
  DEFAULT_BASE_URL,
  ensureEnvGitignored,
  normalizeBaseUrl,
  readEnvFile,
  readMergedProjectEnv,
  resolveCliConfig,
  writeEnvKeysAtomically,
} from "../env.js";
import {
  collectKeyLink,
  openBrowser,
  startKeyLink,
  waitForKeyLink,
} from "../keyLink.js";
import { redactSecrets, type CliJsonObject, type CliJsonValue, type CliUi } from "../ui.js";

const CLI_USER_AGENT = "pcific-cli/0.2.0";

export interface WhoamiIdentity {
  id?: string;
  name?: string;
  kind?: string;
  prefix?: string;
  business?: { id?: string; name?: string };
  marketplace?: { id?: string; name?: string } | null;
  scopes: string[];
  expiresAt?: string | null;
  dailyCap?: { limit?: number; usedToday?: number } | null;
}

export interface LoginCommandOptions {
  cwd: string;
  shop?: string;
  reauth?: boolean;
  baseUrl?: string;
  maxWaitRounds?: number;
  waitSeconds?: number;
  ui: CliUi;
  stderr?: NodeJS.WritableStream;
  env?: Record<string, string | undefined>;
  fetch?: typeof globalThis.fetch;
  openBrowser?: (url: string) => Promise<boolean>;
}

export interface LoginCommandResult {
  exitCode: number;
  status: "linked" | "reused";
  baseUrl: string;
  marketplaceId?: string;
  shadowedBy?: string[];
  identity?: WhoamiIdentity;
}

export interface LogoutCommandOptions {
  cwd: string;
  baseUrl?: string;
  ui: CliUi;
  env?: Record<string, string | undefined>;
}

export interface LogoutCommandResult {
  exitCode: number;
  removedKeys: string[];
  envFileExisted: boolean;
  remainingSources: string[];
}

export interface WhoamiCommandOptions {
  cwd: string;
  baseUrl?: string;
  explicitJson?: boolean;
  explicitPlain?: boolean;
  ui: CliUi;
  stdout?: NodeJS.WritableStream;
  env?: Record<string, string | undefined>;
  fetch?: typeof globalThis.fetch;
}

export interface WhoamiCommandResult {
  exitCode: number;
  authenticated: boolean;
  baseUrl: string;
  keySource?: string;
  marketplaceId?: string;
  identity?: WhoamiIdentity;
}

function isJsonObject(value: CliJsonValue | null | undefined): value is CliJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: CliJsonValue | undefined): value is string {
  return typeof value === "string";
}

function isNumber(value: CliJsonValue | undefined): value is number {
  return typeof value === "number";
}

function asNonEmptyString(value: CliJsonValue | undefined): string | undefined {
  return isString(value) && value.length > 0 ? value : undefined;
}

function asFiniteNumber(value: CliJsonValue | undefined): number | undefined {
  return isNumber(value) && Number.isFinite(value) ? value : undefined;
}

function parseJsonValue(rawText: string): CliJsonValue | null {
  if (!rawText) return null;

  try {
    // SAFETY: JSON.parse output conforms to the recursive CliJsonValue data model.
    return JSON.parse(rawText) as CliJsonValue;
  } catch {
    return null;
  }
}

function isStreamTty(stream: NodeJS.WritableStream): boolean {
  return "isTTY" in stream && stream.isTTY === true;
}

function parseWhoamiBody(raw: CliJsonValue | null): WhoamiIdentity {
  if (!isJsonObject(raw)) {
    return { scopes: [] };
  }

  const obj = raw;
  const businessRaw = isJsonObject(obj.business) ? obj.business : undefined;
  const marketplaceRaw = isJsonObject(obj.marketplace) ? obj.marketplace : null;
  const dailyCapRaw = isJsonObject(obj.dailyCap) ? obj.dailyCap : null;
  const rawScopes = Array.isArray(obj.scopes) ? obj.scopes : Array.isArray(obj.can) ? obj.can : [];

  const scopes: string[] = [];

  for (const item of rawScopes) {
    if (isString(item) && item.length > 0) {
      scopes.push(item);
    }
  }

  return {
    id: asNonEmptyString(obj.id),
    name: asNonEmptyString(obj.name),
    kind: asNonEmptyString(obj.kind),
    prefix: asNonEmptyString(obj.prefix),
    business: businessRaw
      ? { id: asNonEmptyString(businessRaw.id), name: asNonEmptyString(businessRaw.name) }
      : undefined,
    marketplace: marketplaceRaw
      ? { id: asNonEmptyString(marketplaceRaw.id), name: asNonEmptyString(marketplaceRaw.name) }
      : null,
    scopes,
    expiresAt: obj.expiresAt === null ? null : asNonEmptyString(obj.expiresAt),
    dailyCap: dailyCapRaw
      ? { limit: asFiniteNumber(dailyCapRaw.limit), usedToday: asFiniteNumber(dailyCapRaw.usedToday) }
      : null,
  };
}

function toJsonIdentity(identity: WhoamiIdentity): CliJsonObject {
  const obj: CliJsonObject = {
    scopes: identity.scopes,
  };

  if (identity.id !== undefined) obj.id = identity.id;

  if (identity.name !== undefined) obj.name = identity.name;

  if (identity.kind !== undefined) obj.kind = identity.kind;

  if (identity.prefix !== undefined) obj.prefix = identity.prefix;

  if (identity.business) {
    const biz: CliJsonObject = {};

    if (identity.business.id !== undefined) biz.id = identity.business.id;

    if (identity.business.name !== undefined) biz.name = identity.business.name;
    obj.business = biz;
  }

  if (identity.marketplace === null) {
    obj.marketplace = null;
  } else if (identity.marketplace) {
    const mkt: CliJsonObject = {};

    if (identity.marketplace.id !== undefined) mkt.id = identity.marketplace.id;

    if (identity.marketplace.name !== undefined) mkt.name = identity.marketplace.name;
    obj.marketplace = mkt;
  }

  if (identity.expiresAt !== undefined) obj.expiresAt = identity.expiresAt;

  if (identity.dailyCap === null) {
    obj.dailyCap = null;
  } else if (identity.dailyCap) {
    const cap: CliJsonObject = {};

    if (identity.dailyCap.limit !== undefined) cap.limit = identity.dailyCap.limit;

    if (identity.dailyCap.usedToday !== undefined) cap.usedToday = identity.dailyCap.usedToday;
    obj.dailyCap = cap;
  }

  return obj;
}

export async function fetchKeyIdentity(options: {
  baseUrl: string;
  testKey: string;
  fetch?: typeof globalThis.fetch;
}): Promise<
  | { ok: true; identity: WhoamiIdentity }
  | { ok: false; status: number; code: string; error: string; tryThis: string }
> {
  const fetchImpl = options.fetch ?? globalThis.fetch;

  let response: Response;

  try {
    response = await fetchImpl(`${options.baseUrl}/api/v1/me`, {
      method: "GET",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${options.testKey}`,
        "user-agent": CLI_USER_AGENT,
      },
    });
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : "Network error.";

    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      error: redactSecrets(`Could not reach ${options.baseUrl}/api/v1/me: ${message}`),
      tryThis: "Check your internet connection or --base-url, then try again.",
    };
  }

  const rawText = await response.text();
  const parsed = parseJsonValue(rawText);

  if (!response.ok) {
    const body: CliJsonObject = isJsonObject(parsed) ? parsed : {};
    const code = asNonEmptyString(body.code) ?? `HTTP_${response.status}`;

    const error = redactSecrets(
      asNonEmptyString(body.error) ?? `PCIFIC returned HTTP ${response.status} from /api/v1/me.`,
    );

    const tryThis = redactSecrets(
      asNonEmptyString(body.tryThis) ??
        (response.status === 401
          ? "Run npx pcific login --reauth to link a fresh test key into .env."
          : "Run npx pcific doctor to inspect your local configuration."),
    );

    return { ok: false, status: response.status, code, error, tryThis };
  }

  return { ok: true, identity: parseWhoamiBody(parsed) };
}

function formatIdentitySummary(identity: WhoamiIdentity, configuredShopId?: string): string[] {
  const lines: string[] = [];

  if (identity.business?.name) {
    const idPart = identity.business.id ? ` (${identity.business.id})` : "";
    lines.push(`Business:  ${identity.business.name}${idPart}`);
  }

  const keyLabel = [identity.name, identity.prefix ? `${identity.prefix}...` : undefined]
    .filter(Boolean)
    .join(" ");

  if (keyLabel) {
    lines.push(`Key:       ${keyLabel}${identity.kind ? ` [${identity.kind}]` : ""}`);
  }

  if (identity.marketplace?.name || identity.marketplace?.id) {
    const shopName = identity.marketplace.name ?? "Shop";
    const shopId = identity.marketplace.id ? ` (${identity.marketplace.id})` : "";
    lines.push(`Shop:      ${shopName}${shopId}`);
  } else if (configuredShopId) {
    lines.push(`Shop:      All shops (default in .env: ${configuredShopId})`);
  } else {
    lines.push("Shop:      All shops (business-wide)");
  }

  if (identity.scopes.length > 0) {
    lines.push(`Scopes:    ${identity.scopes.join(", ")}`);
  }

  if (
    identity.dailyCap &&
    identity.dailyCap.usedToday !== undefined &&
    identity.dailyCap.limit !== undefined
  ) {
    lines.push(`Test cap:  ${identity.dailyCap.usedToday}/${identity.dailyCap.limit} AI requests today`);
  }

  if (identity.expiresAt) {
    lines.push(`Expires:   ${identity.expiresAt}`);
  }

  return lines;
}

export async function runLogin(options: LoginCommandOptions): Promise<LoginCommandResult> {
  const { cwd, ui } = options;
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const openBrowserFn = options.openBrowser ?? openBrowser;

  ui.header("Login", "Connect this project to your PCIFIC Business account");

  const config = resolveCliConfig(cwd, {
    baseUrl: options.baseUrl,
    env: options.env,
    allowReplaceDotEnvLiveKey: Boolean(options.reauth),
  });

  const project = detectProject(cwd);

  const gitignore = ensureEnvGitignored(cwd);

  if (gitignore.status === "added") {
    ui.ok("Added .env to .gitignore.");
  } else if (gitignore.status === "created") {
    ui.ok("Created .gitignore with .env.");
  }

  if (config.testKey && !options.reauth) {
    const checkSpin = ui.spinner("Checking existing PCIFIC_TEST_KEY");

    const me = await fetchKeyIdentity({
      baseUrl: config.baseUrl,
      testKey: config.testKey,
      fetch: fetchImpl,
    });

    const shopMatches = !options.shop || (me.ok && me.identity.marketplace?.name === options.shop);

    if (me.ok && shopMatches) {
      checkSpin.succeed(
        `Already logged in${me.identity.business?.name ? ` as ${me.identity.business.name}` : ""}.`,
      );

      if (ui.json) {
        ui.emitJson({
          command: "login",
          ok: true,
          status: "reused",
          baseUrl: config.baseUrl,
          marketplaceId: config.marketplaceId ?? null,
          identity: toJsonIdentity(me.identity),
        });
      } else {
        const lines = formatIdentitySummary(me.identity, config.marketplaceId);
        lines.push("", "Run npx pcific login --reauth to link a new test key or switch shops.");
        ui.box("PCIFIC account", lines);
      }

      return {
        exitCode: 0,
        status: "reused",
        baseUrl: config.baseUrl,
        marketplaceId: config.marketplaceId,
        identity: me.identity,
      };
    }

    if (me.ok && options.shop) {
      checkSpin.warn(
        `Existing PCIFIC_TEST_KEY is for ${me.identity.marketplace?.name ?? "all shops"}, not "${options.shop}"; starting a fresh login.`,
      );
    } else if (!me.ok) {
      checkSpin.warn(
        `Existing PCIFIC_TEST_KEY could not be verified (${me.error}); starting a fresh login.`,
      );
    }
  }

  const startSpin = ui.spinner("Starting browser sign-in connection");
  let started;

  try {
    started = await startKeyLink({
      baseUrl: config.baseUrl,
      suggestedName: project.projectName,
      shop: options.shop,
      retryCommand: "pcific login",
      fetch: fetchImpl,
    });
  } catch (failure) {
    startSpin.fail("Could not start browser sign-in connection.");

    throw failure;
  }

  startSpin.succeed("Sign-in connection started.");

  const boxLines = [
    `Confirmation code: ${started.confirmationCode}`,
    `Approval link:     ${started.approvalUrl}`,
    "",
    "Open the link (sign in if asked), type the code, review permissions, and click Generate.",
  ];

  if (started.shopNote) {
    boxLines.push("", started.shopNote);
  }

  if (ui.json) {
    const errStream = options.stderr ?? process.stderr;
    errStream.write(`${boxLines.join("\n")}\n`);
  } else {
    ui.box("Approve PCIFIC login in your browser", boxLines);
  }

  if (ui.interactive) {
    const opened = await openBrowserFn(started.approvalUrl);

    if (opened) {
      ui.info("Opened approval link in your default browser.");
    }
  }

  const waitSpin = ui.spinner("Waiting for approval in browser");
  let waitResult;

  try {
    waitResult = await waitForKeyLink({
      baseUrl: config.baseUrl,
      id: started.id,
      pollToken: started.pollToken,
      maxRounds: options.maxWaitRounds ?? 12,
      waitSeconds: options.waitSeconds ?? 25,
      retryCommand: "pcific login",
      fetch: fetchImpl,
      onTick: ({ round, maxRounds }) => {
        waitSpin.update(`Waiting for approval (round ${round}/${maxRounds})`);
      },
    });
  } catch (failure) {
    waitSpin.fail("Waiting for approval failed.");

    throw failure;
  }

  if (waitResult.timedOut) {
    waitSpin.fail("Timed out waiting for browser approval.");
    throw new CliError("Timed out waiting for the key connection to be approved.", {
      code: "KEY_LINK_TIMEOUT",
      tryThis: "Run npx pcific login again and click Generate within 5 minutes.",
    });
  }

  if (waitResult.status !== "ready") {
    waitSpin.fail(`Sign-in ended with status "${waitResult.status}".`);
    throw new CliError(`Key connection ended with status "${waitResult.status}".`, {
      code: `KEY_LINK_${waitResult.status.toUpperCase()}`,
      tryThis: "Run npx pcific login to start a fresh browser sign-in.",
    });
  }

  waitSpin.succeed("Approved. Writing test key privately into .env.");

  const collected = await collectKeyLink({
    baseUrl: config.baseUrl,
    id: started.id,
    pollToken: started.pollToken,
    cwd,
    retryCommand: "pcific login",
    fetch: fetchImpl,
  });

  // Always verify the newly collected .env key (not a shadowing .env.local or process.env key)
  const freshDotEnv = readEnvFile(cwd, { includeLocal: false });
  const newlyLinkedKey = freshDotEnv.PCIFIC_TEST_KEY;
  const shadowedBy: string[] = [];
  const mergedWithLocal = readEnvFile(cwd, { includeLocal: true });
  const procEnv = options.env ?? process.env;

  if (mergedWithLocal.PCIFIC_TEST_KEY && mergedWithLocal.PCIFIC_TEST_KEY !== newlyLinkedKey) {
    shadowedBy.push(".env.local");
  }

  if (procEnv.PCIFIC_TEST_KEY && procEnv.PCIFIC_TEST_KEY.trim().length > 0) {
    shadowedBy.push("process.env");
  }

  let identity: WhoamiIdentity | undefined;

  if (newlyLinkedKey) {
    const verified = await fetchKeyIdentity({
      baseUrl: config.baseUrl,
      testKey: newlyLinkedKey,
      fetch: fetchImpl,
    });

    if (verified.ok) {
      identity = verified.identity;
    }
  }

  if (ui.json) {
    ui.emitJson({
      command: "login",
      ok: true,
      status: "linked",
      baseUrl: config.baseUrl,
      envPath: ".env",
      marketplaceId: collected.marketplaceId ?? null,
      shadowedBy,
      identity: identity ? toJsonIdentity(identity) : null,
    });
  } else {
    const lines = identity ? formatIdentitySummary(identity, collected.marketplaceId) : [];
    lines.push("Saved:     PCIFIC_TEST_KEY written privately into .env (mode 0600, never printed)");

    if (shadowedBy.length > 0) {
      lines.push(
        `Warning:   PCIFIC_TEST_KEY is also set in ${shadowedBy.join(" and ")}, which overrides .env.`,
      );
    }

    ui.box("Signed in to PCIFIC", lines);
  }

  return {
    exitCode: 0,
    status: "linked",
    baseUrl: config.baseUrl,
    marketplaceId: collected.marketplaceId,
    shadowedBy,
    identity,
  };
}

export function runLogout(options: LogoutCommandOptions): LogoutCommandResult {
  const { cwd, ui } = options;
  const mergedBefore = readMergedProjectEnv(cwd, options.env);

  const rawBaseUrl =
    options.baseUrl?.trim() || mergedBefore.PCIFIC_BASE_URL?.trim() || DEFAULT_BASE_URL;

  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const envPath = path.join(cwd, ".env");
  const envFileExisted = existsSync(envPath);
  const removedKeys: string[] = [];

  if (envFileExisted) {
    const existingDotEnv = readEnvFile(cwd, { includeLocal: false });

    if (existingDotEnv.PCIFIC_TEST_KEY !== undefined) {
      removedKeys.push("PCIFIC_TEST_KEY");
    }

    if (existingDotEnv.PCIFIC_MARKETPLACE_ID !== undefined) {
      removedKeys.push("PCIFIC_MARKETPLACE_ID");
    }

    if (removedKeys.length > 0) {
      writeEnvKeysAtomically(cwd, {
        PCIFIC_TEST_KEY: null,
        PCIFIC_MARKETPLACE_ID: null,
      });
    }
  }

  const remainingSources: string[] = [];
  const mergedFilesAfter = readEnvFile(cwd, { includeLocal: true });
  const procEnv = options.env ?? process.env;

  if (mergedFilesAfter.PCIFIC_TEST_KEY) {
    remainingSources.push(".env.local");
  }

  if (procEnv.PCIFIC_TEST_KEY && procEnv.PCIFIC_TEST_KEY.trim().length > 0) {
    remainingSources.push("process.env");
  }

  if (ui.json) {
    ui.emitJson({
      command: "logout",
      ok: true,
      removedKeys,
      envFileExisted,
      remainingSources,
      revokeUrl: `${baseUrl}/dashboard/keys`,
    });
  } else {
    ui.header("Logout", "Disconnect local PCIFIC test credentials");

    if (removedKeys.length > 0) {
      ui.ok(`Removed ${removedKeys.join(" and ")} from .env.`);
    } else {
      ui.info("No PCIFIC_TEST_KEY or PCIFIC_MARKETPLACE_ID found in .env.");
    }

    if (remainingSources.length > 0) {
      ui.warn(
        `PCIFIC_TEST_KEY is still set in ${remainingSources.join(" and ")}. Remove or unset it there to fully disconnect.`,
      );
    }

    ui.info(`To revoke the key on PCIFIC too, open ${baseUrl}/dashboard/keys.`);
  }

  return {
    exitCode: 0,
    removedKeys,
    envFileExisted,
    remainingSources,
  };
}

export async function runWhoami(options: WhoamiCommandOptions): Promise<WhoamiCommandResult> {
  const { cwd, ui } = options;
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const stdout = options.stdout ?? process.stdout;
  const isTty = isStreamTty(stdout);
  const useJson = Boolean(options.explicitJson) || (!options.explicitPlain && !isTty);

  const emitFailure = (code: string, message: string, tryThis: string): WhoamiCommandResult => {
    const cleanMessage = redactSecrets(message);
    const cleanTryThis = redactSecrets(tryThis);

    if (useJson) {
      stdout.write(
        `${JSON.stringify({ ok: false, code, error: cleanMessage, tryThis: cleanTryThis })}\n`,
      );
    } else {
      ui.error(cleanMessage, cleanTryThis);
    }

    return {
      exitCode: 1,
      authenticated: false,
      baseUrl: DEFAULT_BASE_URL,
    };
  };

  let config;

  try {
    config = resolveCliConfig(cwd, { baseUrl: options.baseUrl, env: options.env });
  } catch (failure) {
    if (failure instanceof CliError) {
      return emitFailure(failure.code, failure.message, failure.tryThis);
    }

    return emitFailure(
      "CONFIG_ERROR",
      failure instanceof Error ? failure.message : "Invalid configuration.",
      "Check .env and run npx pcific doctor.",
    );
  }

  if (!config.testKey) {
    return emitFailure(
      "NOT_LOGGED_IN",
      "Not signed in to PCIFIC in this project (no PCIFIC_TEST_KEY found).",
      "Run npx pcific login to connect a test key through your browser.",
    );
  }

  const result = await fetchKeyIdentity({
    baseUrl: config.baseUrl,
    testKey: config.testKey,
    fetch: fetchImpl,
  });

  if (!result.ok) {
    return emitFailure(result.code, result.error, result.tryThis);
  }

  const payload: CliJsonObject = {
    command: "whoami",
    ok: true,
    authenticated: true,
    baseUrl: config.baseUrl,
    keySource: config.testKeySource ?? null,
    marketplaceId: config.marketplaceId ?? null,
    identity: toJsonIdentity(result.identity),
  };

  if (useJson) {
    const formatted =
      isTty && !options.explicitJson ? JSON.stringify(payload, null, 2) : JSON.stringify(payload);

    stdout.write(`${redactSecrets(formatted)}\n`);
  } else {
    ui.header("Whoami", "Active PCIFIC account and key identity");
    const lines = formatIdentitySummary(result.identity, config.marketplaceId);

    if (config.testKeySource) {
      lines.push(`Source:    ${config.testKeySource}`);
    }

    ui.box("Signed in", lines);
  }

  return {
    exitCode: 0,
    authenticated: true,
    baseUrl: config.baseUrl,
    keySource: config.testKeySource,
    marketplaceId: config.marketplaceId,
    identity: result.identity,
  };
}

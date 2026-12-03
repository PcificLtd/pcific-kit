import { execFile } from "node:child_process";
import { assertTestKeyOnly, CliError, normalizeBaseUrl, writeEnvKeysAtomically } from "./env.js";
import type { CliJsonObject, CliJsonValue } from "./ui.js";

export const DEFAULT_KEY_LINK_SCOPES = [
  "orbit",
  "safeguard",
  "ask-pcific",
  "pixel-trace",
  "message-check",
  "dispute-pack",
  "settings",
  "listing-fields",
  "documents",
  "webhooks",
  "read",
  "logs",
] as const;

export type KeyLinkStatus =
  | "pending"
  | "ready"
  | "connected"
  | "revoked"
  | "cancelled"
  | "expired";

export interface StartKeyLinkOptions {
  baseUrl: string;
  suggestedName: string;
  destination?: string;
  scopes?: readonly string[];
  shop?: string;
  retryCommand?: string;
  fetch?: typeof globalThis.fetch;
}

export interface StartedKeyLink {
  id: string;
  confirmationCode: string;
  pollToken: string;
  approvalUrl: string;
  shopNote?: string;
  expiresAt?: string;
}

export interface WaitForKeyLinkTick {
  round: number;
  maxRounds: number;
  status: KeyLinkStatus;
}

export interface WaitForKeyLinkOptions {
  baseUrl: string;
  id: string;
  pollToken: string;
  maxRounds?: number;
  waitSeconds?: number;
  retryCommand?: string;
  onTick?: (tick: WaitForKeyLinkTick) => void;
  signal?: AbortSignal;
  fetch?: typeof globalThis.fetch;
}

export interface WaitForKeyLinkResult {
  status: KeyLinkStatus;
  expiresAt?: string;
  timedOut: boolean;
}

export interface CollectKeyLinkOptions {
  baseUrl: string;
  id: string;
  pollToken: string;
  cwd: string;
  retryCommand?: string;
  fetch?: typeof globalThis.fetch;
}

export interface CollectKeyLinkResult {
  envPath: string;
  keysWritten: string[];
  marketplaceId?: string;
}

function isJsonObject(value: CliJsonValue | undefined): value is CliJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: CliJsonValue | undefined): value is string {
  return typeof value === "string";
}

function isKeyLinkStatus(value: string): value is KeyLinkStatus {
  return (
    value === "pending" ||
    value === "ready" ||
    value === "connected" ||
    value === "revoked" ||
    value === "cancelled" ||
    value === "expired"
  );
}

async function parseErrorResponse(
  response: Response,
  fallbackMessage: string,
  retryCommand = "pcific init",
): Promise<CliError> {
  const rawText = await response.text().catch(() => "");

  if (rawText.trim().startsWith("{")) {
    try {
      // SAFETY: JSON.parse returns JSON values matching CliJsonValue.
      const parsed = JSON.parse(rawText) as CliJsonValue;

      if (isJsonObject(parsed)) {
        const errorText = isString(parsed.error) ? parsed.error : fallbackMessage;

        const tryThis = isString(parsed.tryThis)
          ? parsed.tryThis
          : `Check your network connection and PCIFIC_BASE_URL, then run ${retryCommand} again.`;

        const code = isString(parsed.code) ? parsed.code : `HTTP_${response.status}`;

        return new CliError(errorText, { code, tryThis });
      }
    } catch {
      // Fall through to generic HTTP error.
    }
  }

  return new CliError(`${fallbackMessage} (HTTP ${response.status}).`, {
    code: `HTTP_${response.status}`,
    tryThis: `Check your connection to PCIFIC and retry ${retryCommand}.`,
  });
}

async function parseJsonObject(
  response: Response,
  context: string,
  retryCommand = "pcific init",
): Promise<CliJsonObject> {
  const text = await response.text();

  try {
    // SAFETY: JSON.parse returns JSON values matching CliJsonValue.
    const parsed = JSON.parse(text) as CliJsonValue;

    if (isJsonObject(parsed)) {
      return parsed;
    }
  } catch {
    // Handled below.
  }

  throw new CliError(`PCIFIC returned an unexpected response while ${context}.`, {
    code: "INVALID_KEY_LINK_RESPONSE",
    tryThis: `Check PCIFIC_BASE_URL points to your PCIFIC server, then run ${retryCommand} again.`,
  });
}

/**
 * Starts a new key-linking session via `POST /api/key-link`.
 */
export async function startKeyLink(options: StartKeyLinkOptions): Promise<StartedKeyLink> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const retryCommand = options.retryCommand ?? "pcific init";

  const body: CliJsonObject = {
    suggestedName: options.suggestedName,
    destination: options.destination ?? ".env",
    scopes: [...(options.scopes ?? DEFAULT_KEY_LINK_SCOPES)],
  };

  if (options.shop) {
    body.shop = options.shop;
  }

  const response = await fetchImpl(`${baseUrl}/api/key-link`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response, "Could not start PCIFIC key linking", retryCommand);
  }

  const data = await parseJsonObject(response, "starting key linking", retryCommand);
  const id = isString(data.id) ? data.id : "";
  const confirmationCode = isString(data.confirmationCode) ? data.confirmationCode : "";
  const pollToken = isString(data.pollToken) ? data.pollToken : "";
  const approvalUrl = isString(data.approvalUrl) ? data.approvalUrl : "";

  if (!id || !confirmationCode || !pollToken || !approvalUrl) {
    throw new CliError("PCIFIC key-link start response was missing required fields.", {
      code: "INCOMPLETE_KEY_LINK_RESPONSE",
      tryThis: `Retry ${retryCommand} or create a test key manually in your PCIFIC dashboard.`,
    });
  }

  return {
    id,
    confirmationCode,
    pollToken,
    approvalUrl,
    shopNote: isString(data.shopNote) ? data.shopNote : undefined,
    expiresAt: isString(data.expiresAt) ? data.expiresAt : undefined,
  };
}

/**
 * Long-polls `POST /api/key-link` with `action: "wait"` until approval finishes
 * or `maxRounds` completes (default 12 rounds x 25s = 5 minutes).
 */
export async function waitForKeyLink(options: WaitForKeyLinkOptions): Promise<WaitForKeyLinkResult> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const maxRounds = options.maxRounds ?? 12;
  const waitSeconds = options.waitSeconds ?? 25;
  const retryCommand = options.retryCommand ?? "pcific init";

  let lastExpiresAt: string | undefined;

  for (let round = 1; round <= maxRounds; round += 1) {
    if (options.signal?.aborted) {
      throw new CliError("Key linking was cancelled.", {
        code: "KEY_LINK_ABORTED",
        tryThis: `Run ${retryCommand} when you are ready to link a test key.`,
      });
    }

    const response = await fetchImpl(`${baseUrl}/api/key-link`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-pcific-link-token": options.pollToken,
      },
      body: JSON.stringify({
        id: options.id,
        action: "wait",
        waitSeconds,
      }),
      signal: options.signal,
    });

    if (!response.ok) {
      throw await parseErrorResponse(response, "Could not check PCIFIC key-link status", retryCommand);
    }

    const data = await parseJsonObject(response, "waiting for key approval", retryCommand);
    const rawStatus = isString(data.status) ? data.status : "";

    if (!isKeyLinkStatus(rawStatus)) {
      throw new CliError(`Unexpected key-link status "${rawStatus}".`, {
        code: "INVALID_KEY_LINK_STATUS",
        tryThis: `Start a fresh connection with ${retryCommand}.`,
      });
    }

    lastExpiresAt = isString(data.expiresAt) ? data.expiresAt : lastExpiresAt;
    options.onTick?.({ round, maxRounds, status: rawStatus });

    if (rawStatus !== "pending") {
      return {
        status: rawStatus,
        expiresAt: lastExpiresAt,
        timedOut: false,
      };
    }
  }

  return {
    status: "pending",
    expiresAt: lastExpiresAt,
    timedOut: true,
  };
}

export interface ParsedCollectedEnvLines {
  testKey: string;
  marketplaceId?: string;
}

/**
 * Parses the plain-text response returned by `action: "collect"`.
 * Accepts only `PCIFIC_TEST_KEY` and `PCIFIC_MARKETPLACE_ID` lines.
 */
export function parseCollectedEnvLines(
  rawText: string,
  retryCommand = "pcific init",
): ParsedCollectedEnvLines {
  let testKey = "";
  let marketplaceId: string | undefined;

  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith("#")) continue;

    if (line.startsWith("PCIFIC_TEST_KEY=")) {
      testKey = line.slice("PCIFIC_TEST_KEY=".length).trim();

      continue;
    }

    if (line.startsWith("PCIFIC_MARKETPLACE_ID=")) {
      const value = line.slice("PCIFIC_MARKETPLACE_ID=".length).trim();

      if (value) {
        marketplaceId = value;
      }
    }
  }

  if (!testKey) {
    throw new CliError("Key collection response did not include PCIFIC_TEST_KEY.", {
      code: "MISSING_COLLECTED_KEY",
      tryThis: `Run ${retryCommand} to start a new key connection.`,
    });
  }

  assertTestKeyOnly(testKey);

  return { testKey, marketplaceId };
}

/**
 * Collects the one-time test key package and writes it atomically straight to `.env`.
 * Never returns or logs the secret key.
 */
export async function collectKeyLink(options: CollectKeyLinkOptions): Promise<CollectKeyLinkResult> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const retryCommand = options.retryCommand ?? "pcific init";

  const response = await fetchImpl(`${baseUrl}/api/key-link`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-pcific-link-token": options.pollToken,
    },
    body: JSON.stringify({
      id: options.id,
      action: "collect",
    }),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response, "Could not collect PCIFIC test key", retryCommand);
  }

  const rawText = await response.text();
  const parsed = parseCollectedEnvLines(rawText, retryCommand);
  const keysWritten = ["PCIFIC_TEST_KEY", "PCIFIC_MODE"];

  if (parsed.marketplaceId) {
    keysWritten.push("PCIFIC_MARKETPLACE_ID");
  }

  const envPath = writeEnvKeysAtomically(options.cwd, {
    PCIFIC_TEST_KEY: parsed.testKey,
    PCIFIC_MODE: "test",
    PCIFIC_MARKETPLACE_ID: parsed.marketplaceId ?? null,
  });

  return {
    envPath,
    keysWritten,
    marketplaceId: parsed.marketplaceId,
  };
}

const SHELL_METACHARS_PATTERN = /["'&|<>^%!]/;

function hasUnsafeBrowserUrlChars(value: string): boolean {
  if (SHELL_METACHARS_PATTERN.test(value)) {
    return true;
  }

  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);

    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }

  return false;
}

export interface BrowserCommandSpec {
  command: string;
  args: string[];
}

export function buildOpenBrowserCommand(
  url: string,
  platform: NodeJS.Platform = process.platform,
): BrowserCommandSpec | null {
  if (hasUnsafeBrowserUrlChars(url)) {
    return null;
  }

  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  const safeUrl = parsed.toString();

  if (hasUnsafeBrowserUrlChars(safeUrl)) {
    return null;
  }

  if (platform === "win32") {
    return {
      command: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-Command", "Start-Process", "--", safeUrl],
    };
  }

  if (platform === "darwin") {
    return { command: "open", args: [safeUrl] };
  }

  return { command: "xdg-open", args: [safeUrl] };
}

/**
 * Safely opens an http(s) URL in the user's default browser without shell interpolation.
 * Fails silently and returns false in headless environments or for unsafe URLs.
 */
export function openBrowser(
  url: string,
  platform: NodeJS.Platform = process.platform,
): Promise<boolean> {
  const spec = buildOpenBrowserCommand(url, platform);

  if (!spec) {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    try {
      const child = execFile(spec.command, spec.args, { timeout: 5_000 }, (error) => {
        resolve(!error);
      });

      child.unref();
    } catch {
      resolve(false);
    }
  });
}

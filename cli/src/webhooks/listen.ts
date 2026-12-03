import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import {
  BaseUrlError,
  DEFAULT_BASE_URL,
  normalizeBaseUrl,
  readMergedEnv,
  redactSecrets,
} from "../api/run.js";
import {
  buildSampleWebhookEvent,
  isWebhookEventType,
  signWebhookPayload,
  WEBHOOK_EVENT_TYPES,
  type SampleWebhookEnvelope,
  type WebhookEventType,
  type WebhookJsonObject,
  type WebhookJsonValue,
} from "./events.js";

export type CliOutputSink =
  | (NodeJS.WritableStream & { isTTY?: boolean })
  | ((line: string) => void);

export type CliInputStream = NodeJS.ReadableStream & {
  isTTY?: boolean;
  setRawMode?: (mode: boolean) => void;
};

export interface WebhooksCommandOptions {
  cwd?: string;
  baseUrl?: string;
  plain?: boolean;
  json?: boolean;
  fetch?: typeof globalThis.fetch;
  env?: Record<string, string | undefined>;
  stdout?: CliOutputSink;
  stderr?: CliOutputSink;
  stdin?: CliInputStream;
}

export interface DeliveryReport {
  ok: boolean;
  eventId: string;
  eventType: string;
  forwardUrl: string;
  signature: string;
  status: number;
  latencyMs: number;
  responseBody: string;
  error?: string;
}

export interface WebhookListenerHandle {
  url: string;
  port: number;
  secret: string;
  forwardUrl: string;
  server: Server;
  deliver: (eventType: WebhookEventType, customBody?: WebhookJsonObject) => Promise<DeliveryReport>;
  close: () => Promise<void>;
}

export interface ForwardUrlValidation {
  url?: URL;
  code?: "INVALID_FORWARD_URL" | "REMOTE_FORWARD_BLOCKED";
  error?: string;
  tryThis?: string;
}

const LOCALHOST_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

const TTY_SHORTCUTS = new Map<string, WebhookEventType>([
  ["d", "dispute_pack.ready"],
  ["s", "safeguard.review_finished"],
  ["o", "orbit.finished"],
  ["m", "message_check.flagged"],
]);

function isJsonString(value: WebhookJsonValue | undefined): value is string {
  return typeof value === "string";
}

function isJsonBoolean(value: WebhookJsonValue | undefined): value is boolean {
  return typeof value === "boolean";
}

function isJsonObject(value: WebhookJsonValue | undefined): value is WebhookJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonValue(text: string): WebhookJsonValue {
  // SAFETY: JSON.parse returns only JSON primitives, arrays, or plain objects matching WebhookJsonValue.
  return JSON.parse(text) as WebhookJsonValue;
}

function isAddressInfo(address: string | AddressInfo | null): address is AddressInfo {
  return address !== null && typeof address === "object";
}

export function generateLocalWebhookSecret(): string {
  return `whsec_local_${randomBytes(24).toString("hex")}`;
}

export function validateForwardUrl(
  rawUrl: string,
  allowRemote: boolean,
): ForwardUrlValidation {
  let parsed: URL;

  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      code: "INVALID_FORWARD_URL",
      error: `Invalid --forward URL "${rawUrl}".`,
      tryThis:
        "Provide a full http:// or https:// address such as --forward http://127.0.0.1:3000/api/webhooks/pcific.",
    };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      code: "INVALID_FORWARD_URL",
      error: `Unsupported protocol "${parsed.protocol}" in --forward URL.`,
      tryThis: "Use an http:// or https:// URL such as http://127.0.0.1:3000/api/webhooks/pcific.",
    };
  }

  const host = parsed.hostname.toLowerCase();

  if (!allowRemote && !LOCALHOST_HOSTS.has(host)) {
    return {
      code: "REMOTE_FORWARD_BLOCKED",
      error: `Refusing to forward local test webhooks to non-localhost host "${parsed.hostname}" without --allow-remote.`,
      tryThis:
        "Use a localhost / 127.0.0.1 / ::1 URL, or pass --allow-remote explicitly if you intend to send to a remote host.",
    };
  }

  return { url: parsed };
}

export async function deliverSignedWebhook(options: {
  forwardUrl: string;
  secret: string;
  event: SampleWebhookEnvelope;
  fetch?: typeof globalThis.fetch;
}): Promise<DeliveryReport> {
  const fetchFn = options.fetch ?? globalThis.fetch;
  const rawBody = JSON.stringify(options.event);
  const signature = signWebhookPayload(rawBody, options.secret);
  const start = Date.now();

  try {
    const response = await fetchFn(options.forwardUrl, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "PCIFIC-Webhooks/1",
        "PCIFIC-Event-Id": options.event.id,
        "PCIFIC-Signature": signature,
      },
      body: rawBody,
    });

    const responseBody = redactSecrets(await response.text());
    const latencyMs = Date.now() - start;

    return {
      ok: response.ok,
      eventId: options.event.id,
      eventType: options.event.type,
      forwardUrl: options.forwardUrl,
      signature,
      status: response.status,
      latencyMs,
      responseBody,
    };
  } catch (error) {
    const latencyMs = Date.now() - start;

    return {
      ok: false,
      eventId: options.event.id,
      eventType: options.event.type,
      forwardUrl: options.forwardUrl,
      signature,
      status: 0,
      latencyMs,
      responseBody: "",
      error: redactSecrets(error instanceof Error ? error.message : String(error)),
    };
  }
}

function readRequestBody(req: IncomingMessage, maxBytes = 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on("data", (chunk: Buffer) => {
      total += chunk.length;

      if (total > maxBytes) {
        reject(new Error("Request body exceeds 1 MiB limit."));
        req.destroy();

        return;
      }

      chunks.push(chunk);
    });

    req.on("end", () => {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });

    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: WebhookJsonObject): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(text),
  });
  res.end(text);
}

export async function startWebhookListener(options: {
  forwardUrl: string;
  port?: number;
  secret?: string;
  marketplaceId?: string;
  allowRemote?: boolean;
  fetch?: typeof globalThis.fetch;
  onDelivery?: (report: DeliveryReport) => void;
}): Promise<WebhookListenerHandle> {
  const check = validateForwardUrl(options.forwardUrl, Boolean(options.allowRemote));

  if (check.error) {
    throw new Error(check.error);
  }

  const secret = options.secret ?? generateLocalWebhookSecret();
  const port = options.port ?? 4242;
  const fetchFn = options.fetch ?? globalThis.fetch;

  const deliver = async (
    eventType: WebhookEventType,
    customBody?: WebhookJsonObject,
  ): Promise<DeliveryReport> => {
    const baseEvent = buildSampleWebhookEvent(eventType, {
      marketplaceId: options.marketplaceId,
      test: true,
    });

    const event: SampleWebhookEnvelope = customBody
      ? {
          id: isJsonString(customBody.id) ? customBody.id : baseEvent.id,
          type: eventType,
          createdAt: isJsonString(customBody.createdAt)
            ? customBody.createdAt
            : baseEvent.createdAt,
          marketplaceId: isJsonString(customBody.marketplaceId)
            ? customBody.marketplaceId
            : baseEvent.marketplaceId,
          test: isJsonBoolean(customBody.test) ? customBody.test : true,
          data: isJsonObject(customBody.data) ? customBody.data : baseEvent.data,
        }
      : baseEvent;

    const report = await deliverSignedWebhook({
      forwardUrl: options.forwardUrl,
      secret,
      event,
      fetch: fetchFn,
    });

    options.onDelivery?.(report);

    return report;
  };

  const server = createServer(async (req, res) => {
    const method = req.method ?? "GET";
    const parsedUrl = new URL(req.url ?? "/", "http://127.0.0.1");

    if (method === "GET" && parsedUrl.pathname === "/health") {
      sendJson(res, 200, {
        ok: true,
        forwardUrl: options.forwardUrl,
        events: [...WEBHOOK_EVENT_TYPES],
      });

      return;
    }

    if (method !== "POST") {
      sendJson(res, 405, {
        code: "METHOD_NOT_ALLOWED",
        error: `Expected POST /trigger/<eventType> or POST /, received ${method}.`,
        tryThis: "Send POST /trigger/safeguard.review_finished to forward a signed sample webhook.",
      });

      return;
    }

    let rawBody = "";

    try {
      rawBody = await readRequestBody(req);
    } catch (error) {
      sendJson(res, 413, {
        code: "BODY_TOO_LARGE",
        error: error instanceof Error ? error.message : String(error),
        tryThis: "Send a webhook payload smaller than 1 MiB.",
      });

      return;
    }

    let customBody: WebhookJsonObject | undefined;

    if (rawBody.trim().length > 0) {
      try {
        const parsed = parseJsonValue(rawBody);

        if (!isJsonObject(parsed)) {
          sendJson(res, 400, {
            code: "INVALID_JSON",
            error: "Request body must be a JSON object.",
            tryThis: "Send an empty body or a JSON object overriding sample event fields.",
          });

          return;
        }

        customBody = parsed;
      } catch {
        sendJson(res, 400, {
          code: "INVALID_JSON",
          error: "Request body is not valid JSON.",
          tryThis: "Fix the JSON syntax or omit the body to use the default sample event.",
        });

        return;
      }
    }

    let eventTypeName = "";

    if (parsedUrl.pathname.startsWith("/trigger/")) {
      eventTypeName = decodeURIComponent(parsedUrl.pathname.slice("/trigger/".length));
    } else if (parsedUrl.pathname === "/") {
      const fromQuery = parsedUrl.searchParams.get("event") ?? parsedUrl.searchParams.get("type");
      const fromBody = customBody && isJsonString(customBody.type) ? customBody.type : undefined;
      eventTypeName = fromQuery ?? fromBody ?? "";
    } else {
      sendJson(res, 404, {
        code: "NOT_FOUND",
        error: `Unknown path "${parsedUrl.pathname}".`,
        tryThis: 'Send POST /trigger/<eventType> or POST / with {"type": "<eventType>"}.',
      });

      return;
    }

    if (!isWebhookEventType(eventTypeName)) {
      sendJson(res, 400, {
        code: "WEBHOOK_EVENT_INVALID",
        error: eventTypeName
          ? `Unsupported webhook event "${eventTypeName}".`
          : "Missing webhook event type.",
        tryThis: `Choose one of: ${WEBHOOK_EVENT_TYPES.join(", ")}.`,
      });

      return;
    }

    const report = await deliver(eventTypeName, customBody);

    const responsePayload: WebhookJsonObject = {
      delivered: report.ok,
      eventId: report.eventId,
      eventType: report.eventType,
      status: report.status,
      latencyMs: report.latencyMs,
      signature: report.signature,
      responseBody: report.responseBody,
    };

    if (report.error) {
      responsePayload.error = report.error;
    }

    sendJson(res, report.ok ? 200 : 502, responsePayload);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();

  if (!isAddressInfo(addr)) {
    throw new Error("Expected TCP AddressInfo from local webhook listener.");
  }

  const boundPort = addr.port;

  return {
    url: `http://127.0.0.1:${boundPort}`,
    port: boundPort,
    secret,
    forwardUrl: options.forwardUrl,
    server,
    deliver,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      }),
  };
}

interface ParsedWebhookArgs {
  subcommand: string;
  eventType?: string;
  forward?: string;
  port?: number;
  secret?: string;
  marketplaceId?: string;
  baseUrl?: string;
  allowRemote: boolean;
  local: boolean;
  plain: boolean;
  json: boolean;
  help: boolean;
}

type ParseWebhookArgsResult =
  | { ok: true; parsed: ParsedWebhookArgs }
  | {
      ok: false;
      code: "UNKNOWN_FLAG" | "MISSING_FLAG_VALUE" | "INVALID_PORT";
      error: string;
      tryThis: string;
      json: boolean;
    };

interface WebhookErrorJson {
  ok: false;
  code: string;
  error: string;
  tryThis: string;
  status?: number;
  eventTypes?: readonly string[];
}

function isWritableStreamSink(
  sink: CliOutputSink,
): sink is NodeJS.WritableStream & { isTTY?: boolean } {
  return "write" in sink;
}

function createLineWriter(
  sink: CliOutputSink | undefined,
  fallback: NodeJS.WritableStream,
  redact: boolean,
): (line: string) => void {
  if (sink && !isWritableStreamSink(sink)) {
    return (line: string) => {
      sink(redact ? redactSecrets(line) : line);
    };
  }

  const stream = sink ?? fallback;

  return (line: string) => {
    stream.write(`${redact ? redactSecrets(line) : line}\n`);
  };
}

function readWebhookFlagValue(
  args: string[],
  index: number,
  flag: string,
  tryThis: string,
): { ok: true; value: string; nextIndex: number } | { ok: false; error: string; tryThis: string } {
  const token = args[index]!;

  if (token.startsWith(`${flag}=`)) {
    const value = token.slice(flag.length + 1);

    if (!value) {
      return { ok: false, error: `Missing value for ${flag}.`, tryThis };
    }

    return { ok: true, value, nextIndex: index };
  }

  const next = args[index + 1];

  if (!next || next.startsWith("-")) {
    return { ok: false, error: `Missing value for ${flag}.`, tryThis };
  }

  return { ok: true, value: next, nextIndex: index + 1 };
}

function parseWebhookArgs(args: string[], options: WebhooksCommandOptions): ParseWebhookArgsResult {
  const wantsJson = Boolean(options.json) || args.includes("--json");

  const parsed: ParsedWebhookArgs = {
    subcommand: "help",
    allowRemote: false,
    local: false,
    plain: Boolean(options.plain),
    json: wantsJson,
    help: false,
  };

  const positionals: string[] = [];

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;

    if (arg === "--help" || arg === "-h") {
      parsed.help = true;
    } else if (arg === "--allow-remote") {
      parsed.allowRemote = true;
    } else if (arg === "--local") {
      parsed.local = true;
    } else if (arg === "--plain") {
      parsed.plain = true;
    } else if (arg === "--json") {
      parsed.json = true;
    } else if (arg === "--forward" || arg.startsWith("--forward=")) {
      const read = readWebhookFlagValue(
        args,
        index,
        "--forward",
        "Pass a receiver URL, for example --forward http://127.0.0.1:3000/api/webhooks/pcific.",
      );

      if (!read.ok) {
        return { ok: false, code: "MISSING_FLAG_VALUE", error: read.error, tryThis: read.tryThis, json: wantsJson };
      }

      parsed.forward = read.value;
      index = read.nextIndex;
    } else if (arg === "--port" || arg.startsWith("--port=")) {
      const read = readWebhookFlagValue(
        args,
        index,
        "--port",
        "Pass a port number between 0 and 65535, for example --port 4242.",
      );

      if (!read.ok) {
        return { ok: false, code: "MISSING_FLAG_VALUE", error: read.error, tryThis: read.tryThis, json: wantsJson };
      }

      const portValue = Number(read.value);

      if (!Number.isInteger(portValue) || portValue < 0 || portValue > 65535) {
        return {
          ok: false,
          code: "INVALID_PORT",
          error: `Invalid --port value "${read.value}".`,
          tryThis: "Pass a whole port number between 0 and 65535, for example --port 4242.",
          json: wantsJson,
        };
      }

      parsed.port = portValue;
      index = read.nextIndex;
    } else if (arg === "--secret" || arg.startsWith("--secret=")) {
      const read = readWebhookFlagValue(
        args,
        index,
        "--secret",
        "Pass a webhook signing secret, for example --secret whsec_... or set PCIFIC_WEBHOOK_SECRET.",
      );

      if (!read.ok) {
        return { ok: false, code: "MISSING_FLAG_VALUE", error: read.error, tryThis: read.tryThis, json: wantsJson };
      }

      parsed.secret = read.value;
      index = read.nextIndex;
    } else if (arg === "--marketplace-id" || arg.startsWith("--marketplace-id=")) {
      const read = readWebhookFlagValue(
        args,
        index,
        "--marketplace-id",
        "Pass a shop ID, for example --marketplace-id <shop-id>.",
      );

      if (!read.ok) {
        return { ok: false, code: "MISSING_FLAG_VALUE", error: read.error, tryThis: read.tryThis, json: wantsJson };
      }

      parsed.marketplaceId = read.value;
      index = read.nextIndex;
    } else if (arg === "--base-url" || arg.startsWith("--base-url=")) {
      const read = readWebhookFlagValue(
        args,
        index,
        "--base-url",
        `Pass an http:// or https:// URL, for example --base-url ${DEFAULT_BASE_URL}.`,
      );

      if (!read.ok) {
        return { ok: false, code: "MISSING_FLAG_VALUE", error: read.error, tryThis: read.tryThis, json: wantsJson };
      }

      parsed.baseUrl = read.value;
      index = read.nextIndex;
    } else if (arg.startsWith("-")) {
      return {
        ok: false,
        code: "UNKNOWN_FLAG",
        error: `Unknown flag "${arg}" for pcific webhooks.`,
        tryThis: "Run pcific webhooks --help to see supported options.",
        json: wantsJson,
      };
    } else {
      positionals.push(arg);
    }
  }

  if (positionals.length > 0) {
    parsed.subcommand = positionals[0]!;
  }

  if (positionals.length > 1) {
    parsed.eventType = positionals[1];
  }

  return { ok: true, parsed };
}

function emitWebhookError(
  out: (line: string) => void,
  err: (line: string) => void,
  asJson: boolean,
  payload: {
    code: string;
    error: string;
    tryThis: string;
    status?: number;
    eventTypes?: readonly string[];
  },
): void {
  const cleanError = redactSecrets(payload.error);
  const cleanTryThis = redactSecrets(payload.tryThis);

  if (asJson) {
    const jsonPayload: WebhookErrorJson = {
      ok: false,
      code: payload.code,
      error: cleanError,
      tryThis: cleanTryThis,
    };

    if (payload.status !== undefined) jsonPayload.status = payload.status;

    if (payload.eventTypes !== undefined) jsonPayload.eventTypes = payload.eventTypes;

    out(JSON.stringify(jsonPayload, null, 2));

    return;
  }

  err(cleanError);
  err(`Next: ${cleanTryThis}`);
}

function printUsage(out: (line: string) => void): void {
  out("Usage:");
  out("  pcific webhooks listen --forward <url> [--port <port>] [--secret <secret>] [--local] [--base-url <url>] [--marketplace-id <id>] [--allow-remote] [--plain] [--json]");
  out("  pcific webhooks trigger <eventType> --forward <url> [--secret <secret>] [--marketplace-id <id>] [--allow-remote] [--plain] [--json]");
  out("  pcific webhooks list [--plain] [--json]");
}

function formatDeliveryLine(report: DeliveryReport): string {
  const statusLabel = report.status > 0 ? `HTTP ${report.status}` : "NETWORK_ERROR";

  const summary = report.error
    ? report.error
    : report.responseBody.trim().slice(0, 120) || "(empty body)";

  return `[${report.ok ? "OK" : "FAIL"}] ${report.eventType} -> ${statusLabel} (${report.latencyMs}ms) id=${report.eventId} body=${summary}`;
}

function enableRawMode(stdin: CliInputStream, enabled: boolean): void {
  if (stdin.isTTY && stdin.setRawMode) {
    stdin.setRawMode(enabled);
  }
}

function parseWebhookEnvelopeFromSse(rawData: string): SampleWebhookEnvelope | null {
  if (!rawData.trim()) return null;

  let decoded: WebhookJsonValue;

  try {
    decoded = parseJsonValue(rawData);
  } catch {
    return null;
  }

  if (!isJsonObject(decoded)) return null;

  const candidate = isJsonObject(decoded.event) ? decoded.event : decoded;
  const rawType = isJsonString(candidate.type) ? candidate.type : undefined;

  if (!rawType) return null;

  const eventType: WebhookEventType = isWebhookEventType(rawType)
    ? rawType
    : "safeguard.review_finished";

  const id = isJsonString(candidate.id) && candidate.id ? candidate.id : `evt_${randomUUID()}`;

  const createdAt = isJsonString(candidate.createdAt)
    ? candidate.createdAt
    : new Date().toISOString();

  const marketplaceId = isJsonString(candidate.marketplaceId)
    ? candidate.marketplaceId
    : "shop_test";

  const test = isJsonBoolean(candidate.test) ? candidate.test : true;
  const data = isJsonObject(candidate.data) ? candidate.data : {};

  return {
    id,
    type: eventType,
    createdAt,
    marketplaceId,
    test,
    data,
  };
}

async function consumeLiveWebhookStream(options: {
  baseUrl: string;
  testKey: string;
  marketplaceId?: string;
  forwardUrl: string;
  secret: string;
  localUrl: string;
  fetchFn: typeof globalThis.fetch;
  signal: AbortSignal;
  onDelivery: (report: DeliveryReport) => void;
  onNotice: (message: string) => void;
}): Promise<void> {
  const streamUrl = new URL(`${options.baseUrl}/api/v1/webhooks/stream`);

  if (options.marketplaceId) {
    streamUrl.searchParams.set("marketplaceId", options.marketplaceId);
  }

  let response: Response;

  try {
    response = await options.fetchFn(streamUrl.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${options.testKey}`,
        Accept: "text/event-stream",
      },
      signal: options.signal,
    });
  } catch (failure) {
    if (options.signal.aborted) return;

    const msg = failure instanceof Error ? failure.message : String(failure);
    options.onNotice(
      `Could not connect to live test webhook stream (${msg}); continuing in local trigger mode on ${options.localUrl}.`,
    );

    return;
  }

  if (response.status === 404 || response.status === 501) {
    options.onNotice(
      `Live test webhook stream is not enabled on ${options.baseUrl} (HTTP ${response.status}); continuing in local trigger mode on ${options.localUrl}.`,
    );

    return;
  }

  if (!response.ok || !response.body) {
    options.onNotice(
      `Live test webhook stream returned HTTP ${response.status}; continuing in local trigger mode on ${options.localUrl}.`,
    );

    return;
  }

  options.onNotice(`Connected to live test webhook stream (${streamUrl.toString()}).`);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processBlock = async (block: string): Promise<void> => {
    const dataLines: string[] = [];

    for (const rawLine of block.split(/\r?\n/)) {
      if (!rawLine || rawLine.startsWith(":")) continue;

      if (rawLine.startsWith("data:")) {
        dataLines.push(rawLine.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return;

    const envelope = parseWebhookEnvelopeFromSse(dataLines.join("\n"));

    if (!envelope) return;

    const report = await deliverSignedWebhook({
      forwardUrl: options.forwardUrl,
      secret: options.secret,
      event: envelope,
      fetch: options.fetchFn,
    });

    options.onDelivery(report);
  };

  try {
    while (!options.signal.aborted) {
      const chunk = await reader.read();

      if (chunk.done) break;

      buffer += decoder.decode(chunk.value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        if (options.signal.aborted) break;
        await processBlock(block);
      }
    }

    if (!options.signal.aborted && buffer.trim().length > 0) {
      await processBlock(buffer);
    }
  } catch {
    // Stream aborted or closed cleanly on shutdown.
  } finally {
    reader.releaseLock();
  }
}

export async function runWebhooksCommand(
  args: string[],
  options: WebhooksCommandOptions = {},
): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const fetchFn = options.fetch ?? globalThis.fetch;
  const out = createLineWriter(options.stdout, process.stdout, true);
  const outRaw = createLineWriter(options.stdout, process.stdout, false);
  const err = createLineWriter(options.stderr, process.stderr, true);

  const parsedResult = parseWebhookArgs(args, options);

  if (!parsedResult.ok) {
    emitWebhookError(out, err, parsedResult.json, {
      code: parsedResult.code,
      error: parsedResult.error,
      tryThis: parsedResult.tryThis,
    });

    return 1;
  }

  const parsed = parsedResult.parsed;

  if (parsed.help || parsed.subcommand === "help") {
    printUsage(out);

    return 0;
  }

  const env = readMergedEnv(cwd, options.env);

  if (parsed.subcommand === "trigger") {
    if (!parsed.eventType || !isWebhookEventType(parsed.eventType)) {
      const msg = parsed.eventType
        ? `Unsupported webhook event "${parsed.eventType}".`
        : "Missing webhook event type.";

      emitWebhookError(out, err, parsed.json, {
        code: "WEBHOOK_EVENT_INVALID",
        error: msg,
        tryThis: `Choose one of: ${WEBHOOK_EVENT_TYPES.join(", ")}.`,
        eventTypes: WEBHOOK_EVENT_TYPES,
      });

      return 1;
    }

    if (!parsed.forward) {
      emitWebhookError(out, err, parsed.json, {
        code: "MISSING_REQUIRED_FLAG",
        error: "Missing required flag --forward <url>.",
        tryThis:
          "Pass --forward http://127.0.0.1:3000/api/webhooks/pcific (your local webhook receiver URL).",
      });

      return 1;
    }

    const urlCheck = validateForwardUrl(parsed.forward, parsed.allowRemote);

    if (urlCheck.error) {
      emitWebhookError(out, err, parsed.json, {
        code: urlCheck.code ?? "INVALID_FORWARD_URL",
        error: urlCheck.error,
        tryThis:
          urlCheck.tryThis ??
          "Pass a valid http:// or https:// localhost URL to --forward.",
      });

      return 1;
    }

    const secret =
      parsed.secret ?? (env.get("PCIFIC_WEBHOOK_SECRET")?.trim() || generateLocalWebhookSecret());

    const marketplaceId = parsed.marketplaceId ?? (env.get("PCIFIC_MARKETPLACE_ID")?.trim() || undefined);

    const event = buildSampleWebhookEvent(parsed.eventType, {
      marketplaceId,
      test: true,
      eventId: randomUUID(),
    });

    const report = await deliverSignedWebhook({
      forwardUrl: parsed.forward,
      secret,
      event,
      fetch: fetchFn,
    });

    if (parsed.json) {
      out(JSON.stringify(report, null, 2));
    } else {
      out(`Event: ${report.eventType} (${report.eventId})`);
      out(`Target: ${report.forwardUrl}`);
      out(`PCIFIC-Signature: ${report.signature}`);
      out(formatDeliveryLine(report));
    }

    return report.ok ? 0 : 1;
  }

  if (parsed.subcommand === "list") {
    const testKey = env.get("PCIFIC_TEST_KEY")?.trim();

    if (testKey && testKey.startsWith("pcific_live_")) {
      emitWebhookError(out, err, parsed.json, {
        code: "LIVE_KEY_REFUSED",
        error: "Refusing to run webhooks list with a live API key (pcific_live_***).",
        tryThis: "Set PCIFIC_TEST_KEY to a test key (pcific_test_...) in your environment or .env file.",
      });

      return 1;
    }

    if (!testKey) {
      if (env.get("PCIFIC_LIVE_KEY")?.trim()) {
        emitWebhookError(out, err, parsed.json, {
          code: "LIVE_KEY_REFUSED",
          error: "PCIFIC_TEST_KEY is not set, and webhooks list never uses PCIFIC_LIVE_KEY.",
          tryThis: "Set PCIFIC_TEST_KEY to a test key (pcific_test_...) in your environment or .env file.",
        });

        return 1;
      }

      emitWebhookError(out, err, parsed.json, {
        code: "MISSING_TEST_KEY",
        error: "Missing PCIFIC_TEST_KEY.",
        tryThis:
          "Set PCIFIC_TEST_KEY in your environment or .env file to a test key (pcific_test_...) or run `npx pcific init`.",
      });

      return 1;
    }

    let baseUrl: string;

    try {
      baseUrl = normalizeBaseUrl(
        parsed.baseUrl ?? options.baseUrl ?? env.get("PCIFIC_BASE_URL")?.trim() ?? DEFAULT_BASE_URL,
      );
    } catch (error) {
      if (error instanceof BaseUrlError) {
        emitWebhookError(out, err, parsed.json, {
          code: error.code,
          error: error.message,
          tryThis: error.tryThis,
        });

        return 1;
      }

      throw error;
    }

    const marketplaceId = parsed.marketplaceId ?? (env.get("PCIFIC_MARKETPLACE_ID")?.trim() || undefined);
    const url = new URL(`${baseUrl}/api/v1/webhooks`);

    if (marketplaceId) {
      url.searchParams.set("marketplaceId", marketplaceId);
    }

    let response: Response;

    try {
      response = await fetchFn(url.toString(), {
        method: "GET",
        headers: {
          Authorization: `Bearer ${testKey}`,
          Accept: "application/json",
        },
      });
    } catch (error) {
      const msg = `Failed to reach ${url.toString()}: ${error instanceof Error ? error.message : String(error)}`;

      emitWebhookError(out, err, parsed.json, {
        code: "NETWORK_ERROR",
        error: msg,
        tryThis: `Check your network connection and base URL (${baseUrl}), then retry.`,
      });

      return 1;
    }

    const rawText = await response.text();
    let payload: WebhookJsonObject = {};

    try {
      const decoded = parseJsonValue(rawText);
      payload = isJsonObject(decoded) ? decoded : { raw: rawText };
    } catch {
      payload = { raw: rawText };
    }

    if (!response.ok) {
      const errorText = isJsonString(payload.error)
        ? payload.error
        : `HTTP ${response.status}: ${rawText || "Request failed."}`;

      const tryThisText = isJsonString(payload.tryThis)
        ? payload.tryThis
        : "Check your API key permissions (`webhooks`) and base URL, then retry.";

      const codeText = isJsonString(payload.code) ? payload.code : `HTTP_${response.status}`;

      emitWebhookError(out, err, parsed.json, {
        code: codeText,
        error: `${codeText}: ${errorText}`,
        tryThis: tryThisText,
        status: response.status,
      });

      return 1;
    }

    if (parsed.json) {
      out(JSON.stringify(payload, null, 2));

      return 0;
    }

    const rawEndpoints = Array.isArray(payload.endpoints) ? payload.endpoints : [];
    const endpoints: WebhookJsonObject[] = rawEndpoints.filter(isJsonObject);
    const testEndpoints = endpoints.filter((ep) => ep.test === true);
    const liveCount = endpoints.length - testEndpoints.length;
    const rawEventTypes = Array.isArray(payload.eventTypes) ? payload.eventTypes : [];

    const eventTypes =
      rawEventTypes.length > 0
        ? rawEventTypes.filter(isJsonString)
        : [...WEBHOOK_EVENT_TYPES];

    if (testEndpoints.length === 0) {
      out("No test webhook endpoints configured.");
    } else {
      out(`Configured test webhook endpoints (${testEndpoints.length}):`);

      for (const ep of testEndpoints) {
        const epEvents = Array.isArray(ep.events)
          ? ep.events.filter(isJsonString).join(", ")
          : "";

        const epId = isJsonString(ep.id) ? ep.id : "";
        const epUrl = isJsonString(ep.url) ? ep.url : "";
        out(`  - ${epId}: ${epUrl} [${epEvents}]`);
      }
    }

    if (liveCount > 0) {
      out(
        `(${liveCount} live endpoint${liveCount === 1 ? "" : "s"} also configured on the dashboard)`,
      );
    }

    out(`Supported events (${eventTypes.length}): ${eventTypes.join(", ")}`);

    return 0;
  }

  if (parsed.subcommand === "listen") {
    if (!parsed.forward) {
      emitWebhookError(out, err, parsed.json, {
        code: "MISSING_REQUIRED_FLAG",
        error: "Missing required flag --forward <url>.",
        tryThis:
          "Pass --forward http://127.0.0.1:3000/api/webhooks/pcific (your local webhook receiver URL).",
      });

      return 1;
    }

    const urlCheck = validateForwardUrl(parsed.forward, parsed.allowRemote);

    if (urlCheck.error) {
      emitWebhookError(out, err, parsed.json, {
        code: urlCheck.code ?? "INVALID_FORWARD_URL",
        error: urlCheck.error,
        tryThis:
          urlCheck.tryThis ??
          "Pass a valid http:// or https:// localhost URL to --forward.",
      });

      return 1;
    }

    const port = parsed.port ?? 4242;
    const configuredSecret = parsed.secret ?? (env.get("PCIFIC_WEBHOOK_SECRET")?.trim() || undefined);
    const secretWasGenerated = !configuredSecret;
    const secret = configuredSecret ?? generateLocalWebhookSecret();
    const marketplaceId = parsed.marketplaceId ?? (env.get("PCIFIC_MARKETPLACE_ID")?.trim() || undefined);

    const testKey = env.get("PCIFIC_TEST_KEY")?.trim();

    if (testKey && testKey.startsWith("pcific_live_")) {
      emitWebhookError(out, err, parsed.json, {
        code: "LIVE_KEY_REFUSED",
        error: "Refusing to run webhooks listen with a live API key (pcific_live_***).",
        tryThis: "Set PCIFIC_TEST_KEY to a test key (pcific_test_...) in your environment or .env file.",
      });

      return 1;
    }

    let resolvedStreamBaseUrl: string | undefined;

    if (testKey && !parsed.local) {
      try {
        resolvedStreamBaseUrl = normalizeBaseUrl(
          parsed.baseUrl ?? options.baseUrl ?? env.get("PCIFIC_BASE_URL")?.trim() ?? DEFAULT_BASE_URL,
        );
      } catch (error) {
        if (error instanceof BaseUrlError) {
          emitWebhookError(out, err, parsed.json, {
            code: error.code,
            error: error.message,
            tryThis: error.tryThis,
          });

          return 1;
        }

        throw error;
      }
    }

    const emitDelivery = (report: DeliveryReport): void => {
      if (parsed.json) {
        out(JSON.stringify(report));
      } else {
        out(formatDeliveryLine(report));
      }
    };

    let handle: WebhookListenerHandle;

    try {
      handle = await startWebhookListener({
        forwardUrl: parsed.forward,
        port,
        secret,
        marketplaceId,
        allowRemote: parsed.allowRemote,
        fetch: fetchFn,
        onDelivery: emitDelivery,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);

      emitWebhookError(out, err, parsed.json, {
        code: "LISTENER_START_FAILED",
        error: msg,
        tryThis: "Check that the port is free (or pass --port 0) and that --forward is valid.",
      });

      return 1;
    }

    const displayedSecret = secretWasGenerated ? handle.secret : "[configured]";
    const liveStreamEnabled = Boolean(testKey && resolvedStreamBaseUrl && !parsed.local);

    if (parsed.json) {
      const startPayload = JSON.stringify({
        listening: true,
        url: handle.url,
        port: handle.port,
        forwardUrl: handle.forwardUrl,
        secret: displayedSecret,
        liveStream: liveStreamEnabled,
      });

      if (secretWasGenerated) {
        outRaw(startPayload);
      } else {
        out(startPayload);
      }
    } else {
      out(`PCIFIC local webhook listener running on ${handle.url}`);
      out(`Forwarding signed events to: ${handle.forwardUrl}`);

      if (secretWasGenerated) {
        outRaw(`Local signing secret (put in .env as PCIFIC_WEBHOOK_SECRET): ${handle.secret}`);
      } else {
        out("Local signing secret: [configured]");
      }

      if (liveStreamEnabled) {
        out(`Connecting to live test webhook stream at ${resolvedStreamBaseUrl}/api/v1/webhooks/stream (use --local to stay offline)...`);
      }

      out(`Trigger via HTTP: POST ${handle.url}/trigger/<eventType>`);
      out(
        "Shortcuts (TTY): [d] dispute_pack.ready  [s] safeguard.review_finished  [o] orbit.finished  [m] message_check.flagged  [q] quit",
      );
    }

    const streamAbort = new AbortController();

    if (liveStreamEnabled && testKey && resolvedStreamBaseUrl) {
      void consumeLiveWebhookStream({
        baseUrl: resolvedStreamBaseUrl,
        testKey,
        marketplaceId,
        forwardUrl: handle.forwardUrl,
        secret: handle.secret,
        localUrl: handle.url,
        fetchFn,
        signal: streamAbort.signal,
        onDelivery: emitDelivery,
        onNotice: (message) => {
          if (!parsed.json) {
            out(message);
          }
        },
      });
    }

    const stdin: CliInputStream = options.stdin ?? process.stdin;

    return new Promise<number>((resolve) => {
      let closed = false;

      const shutdown = (): void => {
        if (closed) return;
        closed = true;

        streamAbort.abort();
        enableRawMode(stdin, false);
        stdin.pause();
        process.off("SIGINT", shutdown);
        process.off("SIGTERM", shutdown);
        void handle.close().finally(() => resolve(0));
      };

      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);

      if (stdin.isTTY) {
        enableRawMode(stdin, true);
        stdin.resume();
        stdin.setEncoding("utf8");
        stdin.on("data", (chunk: string) => {
          const key = chunk.toLowerCase();

          if (key === "q" || key === "\u0003") {
            shutdown();

            return;
          }

          const eventType = TTY_SHORTCUTS.get(key);

          if (eventType) {
            void handle.deliver(eventType);
          }
        });
      }
    });
  }

  emitWebhookError(out, err, parsed.json, {
    code: "UNKNOWN_SUBCOMMAND",
    error: `Unknown webhooks subcommand "${parsed.subcommand}". Expected "listen", "trigger", or "list".`,
    tryThis: 'Run "pcific webhooks listen", "pcific webhooks trigger", "pcific webhooks list", or "pcific webhooks --help".',
  });

  return 1;
}

import { isJsonNumber, isJsonObject, type ApiJsonObject, type ApiJsonValue } from "./catalog.js";
import {
  BaseUrlError,
  CLI_USER_AGENT,
  DEFAULT_BASE_URL,
  buildQueryString,
  callPcificTestApi,
  formatApiError,
  isStreamTty,
  normalizeBaseUrl,
  readMergedEnv,
  redactSecrets,
  resolveTestKey,
  type ApiCommandOptions,
} from "./run.js";
import type { CliWritableStream } from "./search.js";

export type ShortcutCommandOptions = Omit<ApiCommandOptions, "openapiPath">;

type ParsedFlagValue =
  | {
      ok: true;
      value: string;
      nextIndex: number;
    }
  | {
      ok: false;
      code: "MISSING_FLAG_VALUE";
      error: string;
      tryThis: string;
    };

function writeOut(stream: CliWritableStream, text: string): void {
  stream.write(`${redactSecrets(text)}\n`);
}

function writeShortcutError(
  stderr: CliWritableStream,
  useJson: boolean,
  payload: {
    code: string;
    error: string;
    tryThis: string;
    status?: number;
    requestId?: string;
  },
): void {
  if (useJson) {
    writeOut(stderr, JSON.stringify({ ok: false, ...payload }));

    return;
  }

  const statusPart = payload.status ? ` (HTTP ${payload.status})` : "";
  writeOut(stderr, `Error [${payload.code}]${statusPart}: ${payload.error}`);
  writeOut(stderr, `Try this: ${payload.tryThis}`);

  if (payload.requestId) {
    writeOut(stderr, `Request ID: ${payload.requestId}`);
  }
}

function readFlagValue(
  args: string[],
  index: number,
  flag: string,
  tryThis: string,
): ParsedFlagValue {
  const token = args[index]!;

  if (token.startsWith(`${flag}=`)) {
    const value = token.slice(flag.length + 1);

    if (!value) {
      return {
        ok: false,
        code: "MISSING_FLAG_VALUE",
        error: `Missing value for ${flag}.`,
        tryThis,
      };
    }

    return { ok: true, value, nextIndex: index };
  }

  const next = args[index + 1];

  if (!next || next.startsWith("-")) {
    return {
      ok: false,
      code: "MISSING_FLAG_VALUE",
      error: `Missing value for ${flag}.`,
      tryThis,
    };
  }

  return { ok: true, value: next, nextIndex: index + 1 };
}

function resolveValidatedBaseUrl(
  raw: string | undefined,
  stderr: CliWritableStream,
  useJson: boolean,
): string | null {
  try {
    return normalizeBaseUrl(raw);
  } catch (err) {
    if (err instanceof BaseUrlError) {
      writeShortcutError(stderr, useJson, {
        code: err.code,
        error: err.message,
        tryThis: err.tryThis,
      });

      return null;
    }

    throw err;
  }
}

function formatNumber(value: ApiJsonValue | undefined): string {
  if (isJsonNumber(value)) {
    return String(value);
  }

  return "0";
}

function buildUniqueQuery(pairs: Array<[string, string | undefined]>): Array<[string, string]> {
  const seen = new Set<string>();
  const out: Array<[string, string]> = [];

  for (const [key, value] of pairs) {
    if (!value || seen.has(key)) {
      continue;
    }

    seen.add(key);
    out.push([key, value]);
  }

  return out;
}

const USAGE_HELP = [
  "Usage: pcific usage [--marketplace-id <id>] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--json] [--plain]",
  "",
  "Show credit balance, this month's requests per tool, spend limits, and daily test cap.",
].join("\n");

export async function runUsageCommand(
  args: string[],
  options: ShortcutCommandOptions = {},
): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const stdout: CliWritableStream = options.stdout ?? process.stdout;
  const stderr: CliWritableStream = options.stderr ?? process.stderr;

  let jsonFlag = Boolean(options.json) || args.includes("--json");
  let plainFlag = Boolean(options.plain) || args.includes("--plain");
  let marketplaceIdFlag: string | undefined;
  let fromFlag: string | undefined;
  let toFlag: string | undefined;
  let keyKindFlag: string | undefined;
  let baseUrlFlag: string | undefined;

  const getUseJson = () => jsonFlag || (!plainFlag && !isStreamTty(stdout));

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;

    if (arg === "--help" || arg === "-h") {
      writeOut(stdout, USAGE_HELP);

      return 0;
    }

    if (arg === "--json") {
      jsonFlag = true;
      continue;
    }

    if (arg === "--plain") {
      plainFlag = true;
      continue;
    }

    if (arg === "--marketplace-id" || arg.startsWith("--marketplace-id=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--marketplace-id",
        "Pass a shop ID, for example --marketplace-id <shop-id>.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      marketplaceIdFlag = parsed.value;
      continue;
    }

    if (arg === "--from" || arg.startsWith("--from=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--from",
        "Pass a start date, for example --from 2026-01-01.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      fromFlag = parsed.value;
      continue;
    }

    if (arg === "--to" || arg.startsWith("--to=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--to",
        "Pass an end date, for example --to 2026-01-31.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      toFlag = parsed.value;
      continue;
    }

    if (arg === "--key-kind" || arg.startsWith("--key-kind=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--key-kind",
        "Pass a key kind (test or live), for example --key-kind test.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      keyKindFlag = parsed.value;
      continue;
    }

    if (arg === "--base-url" || arg.startsWith("--base-url=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--base-url",
        `Pass a URL, for example --base-url ${DEFAULT_BASE_URL}.`,
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      baseUrlFlag = parsed.value;
      continue;
    }

    writeShortcutError(stderr, getUseJson(), {
      code: "UNKNOWN_FLAG",
      error: `Unknown argument "${arg}" for pcific usage.`,
      tryThis: "Run pcific usage --help to see supported options.",
    });

    return 1;
  }

  const useJson = getUseJson();
  const keyResult = resolveTestKey(cwd, options.env);

  if (!keyResult.ok) {
    writeShortcutError(stderr, useJson, keyResult);

    return 1;
  }

  const marketplaceId = marketplaceIdFlag ?? keyResult.marketplaceId;

  const baseUrl = resolveValidatedBaseUrl(
    baseUrlFlag ?? options.baseUrl ?? keyResult.baseUrl,
    stderr,
    useJson,
  );

  if (!baseUrl) {
    return 1;
  }

  const query = buildUniqueQuery([
    ["marketplaceId", marketplaceId],
    ["from", fromFlag],
    ["to", toFlag],
    ["keyKind", keyKindFlag],
  ]);

  try {
    const res = await callPcificTestApi({
      method: "GET",
      path: "/api/v1/usage",
      baseUrl,
      apiKey: keyResult.apiKey,
      query,
      fetchFn: options.fetch,
    });

    if (!res.ok) {
      writeShortcutError(
        stderr,
        useJson,
        res.error ?? formatApiError(res.status, res.body, res.requestId),
      );

      return 1;
    }

    if (useJson) {
      writeOut(stdout, JSON.stringify(res.body));

      return 0;
    }

    const data = isJsonObject(res.body) ? res.body : {};
    const balance = isJsonObject(data.balance) ? data.balance : {};
    const testCap = isJsonObject(data.testDailyCap) ? data.testDailyCap : {};
    const thisMonth = isJsonObject(data.thisMonth) ? data.thisMonth : {};
    const tools = Array.isArray(thisMonth.tools) ? thisMonth.tools : [];

    writeOut(stdout, "PCIFIC Usage");

    if (balance.unlimited) {
      writeOut(stdout, "  Credit balance: unlimited");
    } else {
      writeOut(stdout, `  Credit balance: ${formatNumber(balance.credits)} credits`);
    }

    if (isJsonNumber(testCap.limit)) {
      writeOut(
        stdout,
        `  Test daily AI cap: ${formatNumber(testCap.usedToday)}/${formatNumber(testCap.limit)} used today`,
      );
    }

    if (tools.length > 0) {
      writeOut(stdout, "  This month by tool:");

      for (const tool of tools) {
        if (!isJsonObject(tool)) {
          continue;
        }

        writeOut(
          stdout,
          `    - ${String(tool.tool ?? "unknown")}: ${formatNumber(tool.requests)} requests (${formatNumber(tool.succeeded)} ok, ${formatNumber(tool.failed)} failed, ${formatNumber(tool.credits)} credits)`,
        );
      }
    }

    return 0;
  } catch (err) {
    writeShortcutError(stderr, useJson, {
      code: "NETWORK_ERROR",
      error: `Failed to fetch usage: ${err instanceof Error ? err.message : String(err)}`,
      tryThis: `Check connectivity to ${baseUrl} and try again.`,
    });

    return 1;
  }
}

const STATS_HELP = [
  "Usage: pcific stats [--marketplace-id <id>] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--json] [--plain]",
  "",
  "Show credit spend, per-tool totals, request outcomes, and recent failures from /api/v1/analytics and /api/v1/monitoring/summary.",
].join("\n");

export async function runStatsCommand(
  args: string[],
  options: ShortcutCommandOptions = {},
): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const stdout: CliWritableStream = options.stdout ?? process.stdout;
  const stderr: CliWritableStream = options.stderr ?? process.stderr;

  let jsonFlag = Boolean(options.json) || args.includes("--json");
  let plainFlag = Boolean(options.plain) || args.includes("--plain");
  let marketplaceIdFlag: string | undefined;
  let fromFlag: string | undefined;
  let toFlag: string | undefined;
  let keyKindFlag: string | undefined;
  let baseUrlFlag: string | undefined;

  const getUseJson = () => jsonFlag || (!plainFlag && !isStreamTty(stdout));

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;

    if (arg === "--help" || arg === "-h") {
      writeOut(stdout, STATS_HELP);

      return 0;
    }

    if (arg === "--json") {
      jsonFlag = true;
      continue;
    }

    if (arg === "--plain") {
      plainFlag = true;
      continue;
    }

    if (arg === "--marketplace-id" || arg.startsWith("--marketplace-id=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--marketplace-id",
        "Pass a shop ID, for example --marketplace-id <shop-id>.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      marketplaceIdFlag = parsed.value;
      continue;
    }

    if (arg === "--from" || arg.startsWith("--from=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--from",
        "Pass a start date, for example --from 2026-01-01.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      fromFlag = parsed.value;
      continue;
    }

    if (arg === "--to" || arg.startsWith("--to=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--to",
        "Pass an end date, for example --to 2026-01-31.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      toFlag = parsed.value;
      continue;
    }

    if (arg === "--key-kind" || arg.startsWith("--key-kind=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--key-kind",
        "Pass a key kind (test or live), for example --key-kind test.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      keyKindFlag = parsed.value;
      continue;
    }

    if (arg === "--base-url" || arg.startsWith("--base-url=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--base-url",
        `Pass a URL, for example --base-url ${DEFAULT_BASE_URL}.`,
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      baseUrlFlag = parsed.value;
      continue;
    }

    writeShortcutError(stderr, getUseJson(), {
      code: "UNKNOWN_FLAG",
      error: `Unknown argument "${arg}" for pcific stats.`,
      tryThis: "Run pcific stats --help to see supported options.",
    });

    return 1;
  }

  const useJson = getUseJson();
  const keyResult = resolveTestKey(cwd, options.env);

  if (!keyResult.ok) {
    writeShortcutError(stderr, useJson, keyResult);

    return 1;
  }

  const marketplaceId = marketplaceIdFlag ?? keyResult.marketplaceId;

  const baseUrl = resolveValidatedBaseUrl(
    baseUrlFlag ?? options.baseUrl ?? keyResult.baseUrl,
    stderr,
    useJson,
  );

  if (!baseUrl) {
    return 1;
  }

  const query = buildUniqueQuery([
    ["marketplaceId", marketplaceId],
    ["from", fromFlag],
    ["to", toFlag],
    ["keyKind", keyKindFlag],
  ]);

  try {
    const [analyticsRes, monitoringRes] = await Promise.all([
      callPcificTestApi({
        method: "GET",
        path: "/api/v1/analytics",
        baseUrl,
        apiKey: keyResult.apiKey,
        query,
        fetchFn: options.fetch,
      }),
      callPcificTestApi({
        method: "GET",
        path: "/api/v1/monitoring/summary",
        baseUrl,
        apiKey: keyResult.apiKey,
        query,
        fetchFn: options.fetch,
      }),
    ]);

    if (!analyticsRes.ok) {
      writeShortcutError(
        stderr,
        useJson,
        analyticsRes.error ??
          formatApiError(analyticsRes.status, analyticsRes.body, analyticsRes.requestId),
      );

      return 1;
    }

    if (!monitoringRes.ok) {
      writeShortcutError(
        stderr,
        useJson,
        monitoringRes.error ??
          formatApiError(monitoringRes.status, monitoringRes.body, monitoringRes.requestId),
      );

      return 1;
    }

    if (useJson) {
      writeOut(
        stdout,
        JSON.stringify({
          analytics: analyticsRes.body,
          monitoring: monitoringRes.body,
        }),
      );

      return 0;
    }

    const analytics = isJsonObject(analyticsRes.body) ? analyticsRes.body : {};
    const monitoring = isJsonObject(monitoringRes.body) ? monitoringRes.body : {};
    const balance = isJsonObject(analytics.balance) ? analytics.balance : {};
    const monthToDate = isJsonObject(analytics.monthToDate) ? analytics.monthToDate : {};

    const outcomes = isJsonObject(analytics.outcomes)
      ? analytics.outcomes
      : isJsonObject(monitoring.requests)
        ? monitoring.requests
        : {};

    const tools = Array.isArray(analytics.tools)
      ? analytics.tools
      : Array.isArray(monitoring.tools)
        ? monitoring.tools
        : [];

    const failures = Array.isArray(analytics.failures) ? analytics.failures : [];

    writeOut(stdout, "PCIFIC Stats");
    writeOut(
      stdout,
      `  Credits: balance ${balance.unlimited ? "unlimited" : formatNumber(balance.credits)}, spent this month ${formatNumber(monthToDate.credits)}`,
    );
    const totalReq = formatNumber(outcomes.total);
    const okReq = formatNumber(outcomes.ok ?? outcomes.succeeded);
    const failedReq = formatNumber(outcomes.failed);
    const rate = isJsonNumber(outcomes.successRate) ? ` (${outcomes.successRate}% success)` : "";
    writeOut(stdout, `  Outcomes: ${totalReq} total, ${okReq} ok, ${failedReq} failed${rate}`);

    if (tools.length > 0) {
      writeOut(stdout, "  Per-tool totals:");

      for (const tool of tools) {
        if (!isJsonObject(tool)) {
          continue;
        }

        const reqs = tool.requests ?? tool.total;

        const creditPart =
          tool.credits !== undefined ? `, ${formatNumber(tool.credits)} credits` : "";

        writeOut(
          stdout,
          `    - ${String(tool.tool ?? "unknown")}: ${formatNumber(reqs)} requests (${formatNumber(tool.succeeded)} ok, ${formatNumber(tool.failed)} failed${creditPart})`,
        );
      }
    }

    if (failures.length > 0) {
      writeOut(stdout, "  Recent failures:");

      for (const failure of failures.slice(0, 5)) {
        if (!isJsonObject(failure)) {
          continue;
        }

        writeOut(
          stdout,
          `    - [${String(failure.status ?? "err")}] ${String(failure.method ?? "")} ${String(failure.route ?? "")} (${String(failure.errorCode ?? "unknown")}) requestId=${String(failure.requestId ?? "")}`,
        );
      }
    } else {
      writeOut(stdout, "  Recent failures: none");
    }

    return 0;
  } catch (err) {
    writeShortcutError(stderr, useJson, {
      code: "NETWORK_ERROR",
      error: `Failed to fetch stats: ${err instanceof Error ? err.message : String(err)}`,
      tryThis: `Check connectivity to ${baseUrl} and try again.`,
    });

    return 1;
  }
}

const LOGS_HELP = [
  "Usage: pcific logs [--limit N] [--id <requestId>] [--tool <name>] [--status <code|ok|failed>] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--marketplace-id <id>] [--json] [--plain]",
  "",
  "Inspect request logs via GET /api/v1/logs or GET /api/v1/logs/{requestId}.",
  "Requires a test key with the explicit `logs` permission (off by default).",
].join("\n");

export async function runLogsCommand(
  args: string[],
  options: ShortcutCommandOptions = {},
): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const stdout: CliWritableStream = options.stdout ?? process.stdout;
  const stderr: CliWritableStream = options.stderr ?? process.stderr;

  let jsonFlag = Boolean(options.json) || args.includes("--json");
  let plainFlag = Boolean(options.plain) || args.includes("--plain");
  let limitFlag: string | undefined;
  let idFlag: string | undefined;
  let toolFlag: string | undefined;
  let statusFlag: string | undefined;
  let fromFlag: string | undefined;
  let toFlag: string | undefined;
  let marketplaceIdFlag: string | undefined;
  let baseUrlFlag: string | undefined;

  const getUseJson = () => jsonFlag || (!plainFlag && !isStreamTty(stdout));

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;

    if (arg === "--help" || arg === "-h") {
      writeOut(stdout, LOGS_HELP);

      return 0;
    }

    if (arg === "--json") {
      jsonFlag = true;
      continue;
    }

    if (arg === "--plain") {
      plainFlag = true;
      continue;
    }

    if (arg === "--limit" || arg === "-n" || arg.startsWith("--limit=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--limit",
        "Pass a positive integer, for example --limit 20.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      const numeric = Number.parseInt(parsed.value, 10);

      if (!Number.isFinite(numeric) || numeric < 1) {
        writeShortcutError(stderr, getUseJson(), {
          code: "INVALID_LIMIT",
          error: `Invalid --limit value "${parsed.value}".`,
          tryThis: "Pass a positive integer, for example --limit 20.",
        });

        return 1;
      }

      limitFlag = String(numeric);
      continue;
    }

    if (arg === "--id" || arg.startsWith("--id=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--id",
        "Pass a requestId from pcific logs or X-Request-Id, for example --id <requestId>.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      idFlag = parsed.value;
      continue;
    }

    if (arg === "--tool" || arg.startsWith("--tool=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--tool",
        "Pass a tool name, for example --tool safeguard.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      toolFlag = parsed.value;
      continue;
    }

    if (arg === "--status" || arg.startsWith("--status=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--status",
        "Pass a status filter, for example --status failed.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      statusFlag = parsed.value;
      continue;
    }

    if (arg === "--from" || arg.startsWith("--from=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--from",
        "Pass a start date, for example --from 2026-01-01.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      fromFlag = parsed.value;
      continue;
    }

    if (arg === "--to" || arg.startsWith("--to=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--to",
        "Pass an end date, for example --to 2026-01-31.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      toFlag = parsed.value;
      continue;
    }

    if (arg === "--marketplace-id" || arg.startsWith("--marketplace-id=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--marketplace-id",
        "Pass a shop ID, for example --marketplace-id <shop-id>.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      marketplaceIdFlag = parsed.value;
      continue;
    }

    if (arg === "--base-url" || arg.startsWith("--base-url=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--base-url",
        `Pass a URL, for example --base-url ${DEFAULT_BASE_URL}.`,
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, getUseJson(), parsed);

        return 1;
      }

      i = parsed.nextIndex;
      baseUrlFlag = parsed.value;
      continue;
    }

    writeShortcutError(stderr, getUseJson(), {
      code: "UNKNOWN_FLAG",
      error: `Unknown argument "${arg}" for pcific logs.`,
      tryThis: "Run pcific logs --help to see supported options.",
    });

    return 1;
  }

  const useJson = getUseJson();
  const keyResult = resolveTestKey(cwd, options.env);

  if (!keyResult.ok) {
    writeShortcutError(stderr, useJson, keyResult);

    return 1;
  }

  const marketplaceId = marketplaceIdFlag ?? keyResult.marketplaceId;

  const baseUrl = resolveValidatedBaseUrl(
    baseUrlFlag ?? options.baseUrl ?? keyResult.baseUrl,
    stderr,
    useJson,
  );

  if (!baseUrl) {
    return 1;
  }

  const endpointPath = idFlag ? `/api/v1/logs/${encodeURIComponent(idFlag)}` : "/api/v1/logs";

  const query = idFlag
    ? []
    : buildUniqueQuery([
        ["limit", limitFlag],
        ["tool", toolFlag],
        ["status", statusFlag],
        ["from", fromFlag],
        ["to", toFlag],
        ["marketplaceId", marketplaceId],
      ]);

  try {
    const res = await callPcificTestApi({
      method: "GET",
      path: endpointPath,
      baseUrl,
      apiKey: keyResult.apiKey,
      query,
      fetchFn: options.fetch,
    });

    if (!res.ok) {
      const baseErr = res.error ?? formatApiError(res.status, res.body, res.requestId);

      if (res.status === 403) {
        writeShortcutError(stderr, useJson, {
          ...baseErr,
          error: `${baseErr.error} Reading /api/v1/logs requires the explicit \`logs\` permission (the \`read\` permission alone does not open logs).`,
          tryThis:
            "Link or create a test key with the `logs` scope enabled (for example via `npx pcific init --reauth` or in Dashboard > Keys), then re-run `pcific logs`.",
        });

        return 1;
      }

      writeShortcutError(stderr, useJson, baseErr);

      return 1;
    }

    if (useJson) {
      writeOut(stdout, JSON.stringify(res.body));

      return 0;
    }

    if (idFlag) {
      writeOut(stdout, JSON.stringify(res.body, null, 2));

      return 0;
    }

    const data = isJsonObject(res.body) ? res.body : {};
    const requests = Array.isArray(data.requests) ? data.requests : [];
    const total = formatNumber(data.total ?? requests.length);

    writeOut(stdout, `PCIFIC Request Logs (${requests.length} of ${total}):`);

    if (requests.length === 0) {
      writeOut(stdout, "  No matching request logs found.");

      return 0;
    }

    for (const row of requests) {
      if (!isJsonObject(row)) {
        continue;
      }

      const errPart = row.errorCode ? ` error=${String(row.errorCode)}` : "";
      writeOut(
        stdout,
        `  [${String(row.status ?? "-")}] ${String(row.method ?? "")} ${String(row.route ?? "")}${errPart} (${String(row.durationMs ?? 0)}ms) id=${String(row.requestId ?? row.id ?? "")}`,
      );
    }

    return 0;
  } catch (err) {
    writeShortcutError(stderr, useJson, {
      code: "NETWORK_ERROR",
      error: `Failed to fetch logs: ${err instanceof Error ? err.message : String(err)}`,
      tryThis: `Check connectivity to ${baseUrl} and try again.`,
    });

    return 1;
  }
}

const DOCS_HELP = [
  "Usage: pcific docs [slug] [--quick] [--changelog] [--since YYYY-MM-DD] [--base-url <url>] [--json]",
  "",
  "Fetch plain-text PCIFIC documentation (no API key required).",
  "",
  "Examples:",
  "  pcific docs                       Fetch /llms.txt index",
  "  pcific docs safeguard             Fetch /docs/safeguard.txt",
  "  pcific docs safeguard --quick     Fetch /docs/safeguard/quick.txt",
  "  pcific docs --changelog           Fetch /changelog.txt",
  "  pcific docs --changelog --since 2026-01-01",
].join("\n");

const COMMON_DOC_SLUGS = [
  "getting-started",
  "build-it-yourself",
  "api-keys",
  "marketplace-configuration",
  "listing-fields-by-hand",
  "safeguard",
  "listing-generation",
  "ask-pcific",
  "pixel-trace",
  "message-check",
  "dispute-pack",
  "webhooks",
  "errors-and-limits",
];

export async function runDocsCommand(
  args: string[],
  options: ShortcutCommandOptions = {},
): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const stdout: CliWritableStream = options.stdout ?? process.stdout;
  const stderr: CliWritableStream = options.stderr ?? process.stderr;

  let jsonFlag = Boolean(options.json) || args.includes("--json");
  let quickFlag = false;
  let changelogFlag = false;
  let sinceFlag: string | undefined;
  let baseUrlFlag: string | undefined;
  let slug: string | undefined;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;

    if (arg === "--help" || arg === "-h") {
      writeOut(stdout, DOCS_HELP);

      return 0;
    }

    if (arg === "--json") {
      jsonFlag = true;
      continue;
    }

    if (arg === "--plain") {
      continue;
    }

    if (arg === "--quick") {
      quickFlag = true;
      continue;
    }

    if (arg === "--changelog") {
      changelogFlag = true;
      continue;
    }

    if (arg === "--since" || arg.startsWith("--since=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--since",
        "Pass a date in YYYY-MM-DD format, for example --since 2026-01-01.",
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, jsonFlag, parsed);

        return 1;
      }

      i = parsed.nextIndex;
      sinceFlag = parsed.value;
      continue;
    }

    if (arg === "--base-url" || arg.startsWith("--base-url=")) {
      const parsed = readFlagValue(
        args,
        i,
        "--base-url",
        `Pass a URL, for example --base-url ${DEFAULT_BASE_URL}.`,
      );

      if (!parsed.ok) {
        writeShortcutError(stderr, jsonFlag, parsed);

        return 1;
      }

      i = parsed.nextIndex;
      baseUrlFlag = parsed.value;
      continue;
    }

    if (arg.startsWith("-")) {
      writeShortcutError(stderr, jsonFlag, {
        code: "UNKNOWN_FLAG",
        error: `Unknown flag "${arg}" for pcific docs.`,
        tryThis: "Run pcific docs --help to see supported options.",
      });

      return 1;
    }

    if (!slug) {
      slug = arg.trim();
    }
  }

  const mergedEnv = readMergedEnv(cwd, options.env);

  const baseUrl = resolveValidatedBaseUrl(
    baseUrlFlag ?? options.baseUrl ?? mergedEnv.get("PCIFIC_BASE_URL") ?? DEFAULT_BASE_URL,
    stderr,
    jsonFlag,
  );

  if (!baseUrl) {
    return 1;
  }

  let docPath: string;
  let query: Array<[string, string]> = [];

  if (changelogFlag || slug === "changelog") {
    docPath = "/changelog.txt";
    query = buildUniqueQuery([["since", sinceFlag]]);
  } else if (slug) {
    const cleanSlug = slug.replace(/^\/+|\/+$/g, "").replace(/\.txt$/, "");
    docPath = quickFlag
      ? `/docs/${encodeURIComponent(cleanSlug)}/quick.txt`
      : `/docs/${encodeURIComponent(cleanSlug)}.txt`;
  } else {
    docPath = "/llms.txt";
  }

  const url = `${baseUrl}${docPath}${buildQueryString(query)}`;
  const fetchImpl = options.fetch ?? globalThis.fetch;

  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        Accept: "text/plain",
        "User-Agent": CLI_USER_AGENT,
      },
    });

    const text = await response.text();

    if (!response.ok) {
      writeShortcutError(stderr, jsonFlag, {
        status: response.status,
        code: response.status === 404 ? "DOC_NOT_FOUND" : `HTTP_${response.status}`,
        error:
          response.status === 404 && slug
            ? `Documentation page "${slug}" was not found at ${url}.`
            : `Failed to fetch documentation at ${url} (HTTP ${response.status}).`,
        tryThis:
          response.status === 404
            ? `Run \`pcific docs\` to see all available slugs, or try one of: ${COMMON_DOC_SLUGS.join(", ")}.`
            : "Check the base URL and try again.",
      });

      return 1;
    }

    if (jsonFlag) {
      const payload: ApiJsonObject = {
        url,
        slug: slug ?? (changelogFlag ? "changelog" : "llms"),
        quick: quickFlag,
        changelog: changelogFlag || slug === "changelog",
        content: text,
      };

      if (sinceFlag) {
        payload.since = sinceFlag;
      }

      writeOut(stdout, JSON.stringify(payload));

      return 0;
    }

    stdout.write(text.endsWith("\n") ? text : `${text}\n`);

    return 0;
  } catch (err) {
    writeShortcutError(stderr, jsonFlag, {
      code: "NETWORK_ERROR",
      error: `Failed to fetch docs from ${url}: ${err instanceof Error ? err.message : String(err)}`,
      tryThis: `Check your internet connection and base URL (${baseUrl}), then retry.`,
    });

    return 1;
  }
}

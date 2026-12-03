import { createInterface } from "node:readline";
import {
  BaseUrlError,
  DEFAULT_BASE_URL,
  normalizeBaseUrl,
  readMergedEnv,
} from "../api/run.js";
import { runMcpInstallCommand } from "./install.js";
import {
  executeMcpTool,
  isMcpJsonObject,
  isMcpNumber,
  isMcpString,
  MCP_TOOLS,
  parseMcpJsonValue,
  redactSecret,
  resolveMcpTestKey,
  type McpJsonObject,
  type McpJsonValue,
  type McpToolContext,
  type McpToolDefinition,
  type McpToolResult,
} from "./tools.js";

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: McpJsonObject;
}

export interface InitializeResult {
  protocolVersion: string;
  capabilities: { tools: Record<string, never> };
  serverInfo: { name: string; version: string };
}

export interface ToolsListResult {
  tools: McpToolDefinition[];
}

export type JsonRpcResultPayload =
  | InitializeResult
  | ToolsListResult
  | McpToolResult
  | Record<string, never>;

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result?: JsonRpcResultPayload;
  error?: {
    code: number;
    message: string;
    data?: McpJsonValue;
  };
}

export interface McpServerOptions {
  cwd?: string;
  baseUrl?: string;
  stdin?: NodeJS.ReadableStream;
  stdout?: NodeJS.WritableStream;
  stderr?: NodeJS.WritableStream;
  fetch?: typeof globalThis.fetch;
  env?: Record<string, string | undefined>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2024-11-05", "2025-03-26"]);

const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

const SERVER_INFO = {
  name: "pcific-mcp",
  version: "0.2.0",
};

function toJsonRpcId(value: McpJsonValue | undefined): JsonRpcId {
  if (isMcpString(value) || isMcpNumber(value)) return value;

  return null;
}

export function createMcpHandler(
  options: Omit<McpServerOptions, "stdin" | "stdout" | "stderr"> = {},
): (rawMessage: McpJsonValue) => Promise<JsonRpcResponse | null> {
  const cwd = options.cwd ?? process.cwd();
  const mergedEnv = readMergedEnv(cwd, options.env);
  const resolvedBaseUrl = options.baseUrl ?? mergedEnv.get("PCIFIC_BASE_URL")?.trim() ?? DEFAULT_BASE_URL;

  const ctx: McpToolContext = {
    cwd,
    baseUrl: resolvedBaseUrl,
    fetch: options.fetch ?? globalThis.fetch,
    env: options.env,
    sleep: options.sleep,
    now: options.now,
  };

  return async function handleMessage(rawMessage: McpJsonValue): Promise<JsonRpcResponse | null> {
    if (
      !isMcpJsonObject(rawMessage) ||
      rawMessage.jsonrpc !== "2.0" ||
      !isMcpString(rawMessage.method)
    ) {
      return {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32600,
          message: "Invalid JSON-RPC 2.0 request.",
        },
      };
    }

    const hasId = "id" in rawMessage && rawMessage.id !== undefined;
    const id = hasId ? toJsonRpcId(rawMessage.id) : null;
    const method = rawMessage.method;
    const params = isMcpJsonObject(rawMessage.params) ? rawMessage.params : {};

    if (method === "notifications/initialized" || method === "notifications/cancelled") {
      return null;
    }

    if (!hasId) {
      return null;
    }

    if (method === "initialize") {
      const requestedVersion = isMcpString(params.protocolVersion)
        ? params.protocolVersion
        : DEFAULT_PROTOCOL_VERSION;

      const negotiatedVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requestedVersion)
        ? requestedVersion
        : DEFAULT_PROTOCOL_VERSION;

      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: negotiatedVersion,
          capabilities: {
            tools: {},
          },
          serverInfo: SERVER_INFO,
        },
      };
    }

    if (method === "ping") {
      return {
        jsonrpc: "2.0",
        id,
        result: {},
      };
    }

    if (method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: MCP_TOOLS,
        },
      };
    }

    if (method === "tools/call") {
      const toolName = isMcpString(params.name) ? params.name : "";

      if (!toolName) {
        return {
          jsonrpc: "2.0",
          id,
          error: {
            code: -32602,
            message: "Missing tool name in tools/call params.",
          },
        };
      }

      const result = await executeMcpTool(toolName, params.arguments, ctx);

      return {
        jsonrpc: "2.0",
        id,
        result,
      };
    }

    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32601,
        message: `Method not found: ${method}`,
      },
    };
  };
}

export async function runMcpCommand(
  args: string[],
  options: McpServerOptions = {},
): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;

  if (args[0] === "install") {
    return runMcpInstallCommand(args.slice(1), { cwd, stdout, stderr });
  }

  let baseUrlFlag: string | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;

    if (arg === "--help" || arg === "-h") {
      stdout.write("Usage:\n");
      stdout.write("  pcific mcp [--base-url <url>]          Start the local stdio MCP server (test keys only)\n");
      stdout.write("  pcific mcp install [--dry-run] [--json] Merge PCIFIC MCP config into Cursor / Claude Code\n");

      return 0;
    }

    if (arg === "--base-url" || arg.startsWith("--base-url=")) {
      const value = arg.startsWith("--base-url=") ? arg.slice("--base-url=".length) : args[index + 1];

      if (!value || (!arg.startsWith("--base-url=") && value.startsWith("-"))) {
        stderr.write(
          `${redactSecret("Error [MISSING_FLAG_VALUE]: Missing value for --base-url.\nNext: Pass a URL, for example --base-url https://business.pcific.ai")}\n`,
        );

        return 1;
      }

      if (!arg.startsWith("--base-url=")) {
        index += 1;
      }

      baseUrlFlag = value;
      continue;
    }

    if (arg.startsWith("-")) {
      stderr.write(
        `${redactSecret(`Error [UNKNOWN_FLAG]: Unknown flag "${arg}" for pcific mcp.\nNext: Run pcific mcp --help to see supported options.`)}\n`,
      );

      return 1;
    }
  }

  // Upfront live-key guard: refuse immediately if PCIFIC_TEST_KEY contains a live key
  const keyCheck = resolveMcpTestKey(cwd, options.env);

  if (keyCheck.error && keyCheck.error.includes("pcific_live_")) {
    stderr.write(`${redactSecret(keyCheck.error)}\n`);

    return 1;
  }

  let baseUrl: string;

  try {
    baseUrl = normalizeBaseUrl(
      baseUrlFlag ?? options.baseUrl ?? keyCheck.baseUrl ?? DEFAULT_BASE_URL,
    );
  } catch (error) {
    if (error instanceof BaseUrlError) {
      stderr.write(
        `${redactSecret(`Error [${error.code}]: ${error.message}\nNext: ${error.tryThis}`)}\n`,
      );

      return 1;
    }

    throw error;
  }

  const secretToRedact = keyCheck.apiKey;

  const handleMessage = createMcpHandler({
    cwd,
    baseUrl,
    fetch: options.fetch,
    env: options.env,
    sleep: options.sleep,
    now: options.now,
  });

  const rl = createInterface({
    input: stdin,
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    const trimmed = line.trim();

    if (trimmed.length === 0) continue;

    let parsed: McpJsonValue;

    try {
      parsed = parseMcpJsonValue(trimmed);
    } catch {
      const parseError: JsonRpcResponse = {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32700,
          message: "Parse error: invalid JSON.",
        },
      };

      stdout.write(`${JSON.stringify(parseError)}\n`);
      continue;
    }

    try {
      const response = await handleMessage(parsed);

      if (response !== null) {
        stdout.write(`${redactSecret(JSON.stringify(response), secretToRedact)}\n`);
      }
    } catch (error) {
      const message = redactSecret(
        error instanceof Error ? error.message : String(error),
        secretToRedact,
      );

      stderr.write(`pcific-mcp internal error: ${message}\n`);
    }
  }

  return 0;
}

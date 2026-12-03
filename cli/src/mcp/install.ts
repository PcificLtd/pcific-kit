import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { redactSecrets } from "../api/run.js";
import type { CliJsonObject, CliJsonValue } from "../ui.js";

export type AgentInstallClient = "auto" | "cursor" | "claude" | "all";

export interface McpInstallOptions {
  cwd?: string;
  client?: AgentInstallClient;
  dryRun?: boolean;
  includeDocs?: boolean;
}

export interface McpInstallFileChange {
  path: string;
  action: "created" | "updated" | "unchanged";
  kind: "mcp-config" | "agent-doc";
  preview?: string;
}

export interface McpInstallResult {
  ok: boolean;
  dryRun: boolean;
  changes: McpInstallFileChange[];
  warnings: string[];
}

export interface RunMcpInstallOptions {
  cwd?: string;
  stdout?: NodeJS.WritableStream;
  stderr?: NodeJS.WritableStream;
}

const DOC_START_MARKER = "<!-- pcific-agent-setup:start -->";

const DOC_END_MARKER = "<!-- pcific-agent-setup:end -->";

const PCIFIC_MCP_ENTRY: CliJsonObject = {
  command: "npx",
  args: ["-y", "pcific", "mcp"],
};

const PCIFIC_AGENT_DOC_SECTION = [
  DOC_START_MARKER,
  "## PCIFIC Integration",
  "",
  "- Integration config and generated paths: `PCIFIC.md`",
  "- Full CLI and API skill reference: `SKILL.md` (or run `npx pcific docs`)",
  "- Local test-key-only MCP server: `npx pcific mcp` (reads `PCIFIC_TEST_KEY` from `.env`; never use `pcific_live_*` keys locally)",
  DOC_END_MARKER,
].join("\n");

function isJsonObject(value: CliJsonValue | undefined): value is CliJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJsonFile(absPath: string): { ok: true; data: CliJsonObject } | { ok: false; error: string } {
  if (!existsSync(absPath)) {
    return { ok: true, data: {} };
  }

  try {
    const raw = readFileSync(absPath, "utf8").trim();

    if (!raw) {
      return { ok: true, data: {} };
    }

    // SAFETY: JSON.parse returns JSON values matching CliJsonValue.
    const parsed = JSON.parse(raw) as CliJsonValue;

    if (!isJsonObject(parsed)) {
      return { ok: false, error: `${path.basename(absPath)} does not contain a JSON object.` };
    }

    return { ok: true, data: parsed };
  } catch (failure) {
    return {
      ok: false,
      error: `Could not parse ${path.basename(absPath)}: ${failure instanceof Error ? failure.message : String(failure)}`,
    };
  }
}

interface MergedContent {
  content: string;
  changed: boolean;
}

interface AgentInstallTargets {
  mcpConfigPaths: string[];
  agentDocPaths: string[];
}

function mergeMcpJson(existing: CliJsonObject): MergedContent {
  const existingServers = isJsonObject(existing.mcpServers) ? { ...existing.mcpServers } : {};
  const prevPcific = existingServers.pcific;

  const alreadyEqual =
    isJsonObject(prevPcific) &&
    prevPcific.command === "npx" &&
    Array.isArray(prevPcific.args) &&
    prevPcific.args.length === 3 &&
    prevPcific.args[0] === "-y" &&
    prevPcific.args[1] === "pcific" &&
    prevPcific.args[2] === "mcp";

  existingServers.pcific = isJsonObject(prevPcific)
    ? {
        ...prevPcific,
        ...PCIFIC_MCP_ENTRY,
      }
    : { ...PCIFIC_MCP_ENTRY };

  const merged: CliJsonObject = {
    ...existing,
    mcpServers: existingServers,
  };

  return {
    content: `${JSON.stringify(merged, null, 2)}\n`,
    changed: !alreadyEqual,
  };
}

function mergeAgentDocContent(existing: string): MergedContent {
  const startIdx = existing.indexOf(DOC_START_MARKER);
  const endIdx = existing.indexOf(DOC_END_MARKER);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = existing.slice(0, startIdx);
    const after = existing.slice(endIdx + DOC_END_MARKER.length);
    const updated = `${before}${PCIFIC_AGENT_DOC_SECTION}${after}`;

    return { content: updated, changed: updated !== existing };
  }

  const sep = existing.endsWith("\n\n") ? "" : existing.endsWith("\n") ? "\n" : existing.length === 0 ? "" : "\n\n";
  const updated = `${existing}${sep}${PCIFIC_AGENT_DOC_SECTION}\n`;

  return { content: updated, changed: true };
}

export function detectAgentInstallTargets(
  cwd: string,
  client: AgentInstallClient = "auto",
): AgentInstallTargets {
  const mcpConfigPaths: string[] = [];

  const hasCursor =
    existsSync(path.join(cwd, ".cursor", "mcp.json")) || existsSync(path.join(cwd, ".cursor"));

  const hasClaude =
    existsSync(path.join(cwd, ".mcp.json")) || existsSync(path.join(cwd, "CLAUDE.md"));

  if (client === "cursor") {
    mcpConfigPaths.push(".cursor/mcp.json");
  } else if (client === "claude") {
    mcpConfigPaths.push(".mcp.json");
  } else if (client === "all") {
    mcpConfigPaths.push(".cursor/mcp.json", ".mcp.json");
  } else {
    if (hasCursor) {
      mcpConfigPaths.push(".cursor/mcp.json");
    }

    if (hasClaude) {
      mcpConfigPaths.push(".mcp.json");
    }

    if (mcpConfigPaths.length === 0) {
      mcpConfigPaths.push(".mcp.json");
    }
  }

  const agentDocPaths: string[] = [];

  for (const candidate of ["CLAUDE.md", "AGENTS.md"]) {
    if (existsSync(path.join(cwd, candidate))) {
      agentDocPaths.push(candidate);
    }
  }

  return { mcpConfigPaths, agentDocPaths };
}

export function installMcpAgentSetup(options: McpInstallOptions = {}): McpInstallResult {
  const cwd = options.cwd ?? process.cwd();
  const dryRun = Boolean(options.dryRun);
  const client = options.client ?? "auto";
  const includeDocs = options.includeDocs ?? true;

  const { mcpConfigPaths, agentDocPaths } = detectAgentInstallTargets(cwd, client);
  const changes: McpInstallFileChange[] = [];
  const warnings: string[] = [];

  for (const relPath of mcpConfigPaths) {
    const absPath = path.join(cwd, relPath);
    const existed = existsSync(absPath);
    const parsed = readJsonFile(absPath);

    if (!parsed.ok) {
      warnings.push(`Skipped ${relPath}: ${parsed.error}`);
      continue;
    }

    const merged = mergeMcpJson(parsed.data);

    const action: McpInstallFileChange["action"] = !existed
      ? "created"
      : merged.changed
        ? "updated"
        : "unchanged";

    if (!dryRun && action !== "unchanged") {
      mkdirSync(path.dirname(absPath), { recursive: true });
      writeFileSync(absPath, merged.content, "utf8");
    }

    changes.push({
      path: relPath,
      action,
      kind: "mcp-config",
      preview: dryRun ? merged.content : undefined,
    });
  }

  if (includeDocs) {
    for (const relPath of agentDocPaths) {
      const absPath = path.join(cwd, relPath);
      const existing = existsSync(absPath) ? readFileSync(absPath, "utf8") : "";
      const merged = mergeAgentDocContent(existing);
      const action: McpInstallFileChange["action"] = !merged.changed ? "unchanged" : "updated";

      if (!dryRun && action !== "unchanged") {
        writeFileSync(absPath, merged.content, "utf8");
      }

      changes.push({
        path: relPath,
        action,
        kind: "agent-doc",
        preview: dryRun ? merged.content : undefined,
      });
    }
  }

  return {
    ok: warnings.length === 0,
    dryRun,
    changes,
    warnings,
  };
}

const MCP_INSTALL_HELP = [
  "Usage: pcific mcp install [--client <auto|cursor|claude|all>] [--dry-run] [--json] [--plain]",
  "",
  "Detect Cursor (.cursor/mcp.json), Claude Code (.mcp.json), and agent docs (CLAUDE.md / AGENTS.md)",
  "and non-destructively merge the test-key-only PCIFIC MCP server configuration.",
  "",
  "Options:",
  "  --client <target>   Target client: auto (default), cursor, claude, or all",
  "  --dry-run           Preview changes without modifying any files",
  "  --json              Emit machine-readable JSON output",
  "  --plain             Plain text output",
  "  --help, -h          Show this help text",
].join("\n");

export function runMcpInstallCommand(
  args: string[],
  options: RunMcpInstallOptions = {},
): number {
  const cwd = options.cwd ?? process.cwd();
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;

  let dryRun = false;
  let jsonFlag = false;
  let client: AgentInstallClient = "auto";

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;

    if (arg === "--help" || arg === "-h") {
      stdout.write(`${MCP_INSTALL_HELP}\n`);

      return 0;
    }

    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }

    if (arg === "--json") {
      jsonFlag = true;
      continue;
    }

    if (arg === "--plain") {
      continue;
    }

    if (arg === "--client" || arg.startsWith("--client=")) {
      const value = arg.startsWith("--client=") ? arg.slice("--client=".length) : args[i + 1];

      if (!value || (!arg.startsWith("--client=") && value.startsWith("-"))) {
        const msg = 'Missing value for --client. Pass "auto", "cursor", "claude", or "all".';

        if (jsonFlag) {
          stdout.write(
            `${JSON.stringify({ ok: false, code: "MISSING_FLAG_VALUE", error: msg, tryThis: "Pass --client cursor, --client claude, --client all, or omit for auto-detection." })}\n`,
          );
        } else {
          stderr.write(`Error [MISSING_FLAG_VALUE]: ${msg}\n`);
        }

        return 1;
      }

      if (!arg.startsWith("--client=")) {
        i += 1;
      }

      if (value !== "auto" && value !== "cursor" && value !== "claude" && value !== "all") {
        const msg = `Invalid --client "${value}". Expected "auto", "cursor", "claude", or "all".`;

        if (jsonFlag) {
          stdout.write(
            `${JSON.stringify({ ok: false, code: "INVALID_CLIENT", error: msg, tryThis: "Pass --client cursor, --client claude, --client all, or --client auto." })}\n`,
          );
        } else {
          stderr.write(`Error [INVALID_CLIENT]: ${msg}\n`);
        }

        return 1;
      }

      client = value;
      continue;
    }

    if (arg.startsWith("-")) {
      const msg = `Unknown flag "${arg}" for pcific mcp install.`;

      if (jsonFlag) {
        stdout.write(
          `${JSON.stringify({ ok: false, code: "UNKNOWN_FLAG", error: msg, tryThis: "Run pcific mcp install --help to see supported flags." })}\n`,
        );
      } else {
        stderr.write(`Error [UNKNOWN_FLAG]: ${msg}\nNext: Run pcific mcp install --help to see supported flags.\n`);
      }

      return 1;
    }
  }

  const result = installMcpAgentSetup({ cwd, client, dryRun });

  if (jsonFlag) {
    stdout.write(`${redactSecrets(JSON.stringify(result))}\n`);

    return result.ok ? 0 : 1;
  }

  stdout.write(
    dryRun
      ? "PCIFIC MCP agent setup preview (--dry-run, no files written):\n"
      : "PCIFIC MCP agent setup complete:\n",
  );

  for (const change of result.changes) {
    const verb = dryRun ? `would ${change.action === "created" ? "create" : change.action === "updated" ? "update" : "keep"}` : change.action;
    stdout.write(`  [${verb}] ${change.path} (${change.kind})\n`);
  }

  for (const warning of result.warnings) {
    stderr.write(`Warning: ${redactSecrets(warning)}\n`);
  }

  stdout.write("MCP server runs test-key-only via PCIFIC_TEST_KEY in .env (no secrets written to JSON).\n");

  return result.ok ? 0 : 1;
}

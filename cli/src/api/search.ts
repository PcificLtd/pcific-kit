import { loadOpenApiCatalog, searchOperations, type OpenApiOperation } from "./catalog.js";

export type CliWritableStream = NodeJS.WritableStream & { isTTY?: boolean };

export interface SearchCommandOptions {
  cwd?: string;
  plain?: boolean;
  json?: boolean;
  openapiPath?: string;
  env?: Record<string, string | undefined>;
  stdout?: CliWritableStream;
  stderr?: CliWritableStream;
}

function isStreamTty(stream: CliWritableStream): boolean {
  return Boolean(stream.isTTY);
}

function writeLine(stream: CliWritableStream, text: string): void {
  stream.write(`${text}\n`);
}

function buildRunHint(op: OpenApiOperation): string {
  const parts = ["pcific", "api", op.operationId];

  for (const param of op.parameters) {
    if (param.in === "path") {
      parts.push("--param", `${param.name}=<${param.name}>`);
    }
  }

  if (op.method !== "GET" && op.requestBodySchema) {
    parts.push("--data", "'{}'", "--dry-run");
  }

  return parts.join(" ");
}

const SEARCH_HELP = [
  "Usage: pcific search <query> [--limit N] [--tag <tag>] [--json] [--plain]",
  "",
  "Search all PCIFIC OpenAPI operations locally with zero network calls.",
  "",
  "Examples:",
  '  pcific search "safeguard settings"',
  '  pcific search "embed branding" --limit 5',
  '  pcific search "spend limits" --json',
].join("\n");

export async function runSearchCommand(
  args: string[],
  options: SearchCommandOptions = {},
): Promise<number> {
  const stdout: CliWritableStream = options.stdout ?? process.stdout;
  const stderr: CliWritableStream = options.stderr ?? process.stderr;

  let jsonFlag = Boolean(options.json);
  let plainFlag = Boolean(options.plain);
  let limit = 10;
  let tagFilter: string | undefined;
  let showHelp = false;
  const queryParts: string[] = [];

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;

    if (arg === "--help" || arg === "-h") {
      showHelp = true;
      continue;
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
      const rawValue = arg.startsWith("--limit=") ? arg.slice("--limit=".length) : args[i + 1];

      if (!arg.startsWith("--limit=")) {
        if (!rawValue || rawValue.startsWith("-")) {
          writeLine(
            stderr,
            JSON.stringify({
              ok: false,
              error: "Missing value for --limit.",
              code: "MISSING_FLAG_VALUE",
              tryThis: "Pass a whole number between 1 and 200, for example --limit 10.",
            }),
          );

          return 1;
        }

        i += 1;
      }

      const parsed = Number.parseInt(rawValue ?? "", 10);

      if (!Number.isFinite(parsed) || parsed < 1 || parsed > 200) {
        writeLine(
          stderr,
          JSON.stringify({
            ok: false,
            error: `Invalid --limit value "${rawValue ?? ""}".`,
            code: "INVALID_LIMIT",
            tryThis: "Pass a whole number between 1 and 200, for example --limit 10.",
          }),
        );

        return 1;
      }

      limit = parsed;
      continue;
    }

    if (arg === "--tag" || arg.startsWith("--tag=")) {
      const rawValue = arg.startsWith("--tag=") ? arg.slice("--tag=".length) : args[i + 1];

      if (!rawValue || (!arg.startsWith("--tag=") && rawValue.startsWith("-"))) {
        writeLine(
          stderr,
          JSON.stringify({
            ok: false,
            error: "Missing value for --tag.",
            code: "MISSING_FLAG_VALUE",
            tryThis: "Pass a tag name, for example --tag Safeguard.",
          }),
        );

        return 1;
      }

      if (!arg.startsWith("--tag=")) {
        i += 1;
      }

      tagFilter = rawValue;
      continue;
    }

    if (arg.startsWith("-")) {
      writeLine(
        stderr,
        JSON.stringify({
          ok: false,
          error: `Unknown flag "${arg}" for pcific search.`,
          code: "UNKNOWN_FLAG",
          tryThis: 'Run pcific search --help or pcific search "safeguard settings".',
        }),
      );

      return 1;
    }

    queryParts.push(arg);
  }

  if (showHelp) {
    writeLine(stdout, SEARCH_HELP);

    return 0;
  }

  const query = queryParts.join(" ").trim();
  const useJson = jsonFlag || (!plainFlag && !isStreamTty(stdout));

  if (!query && !tagFilter) {
    const errPayload = {
      ok: false,
      error: "Missing search query.",
      code: "MISSING_QUERY",
      tryThis: 'Pass a keyword or phrase, for example: pcific search "safeguard settings".',
    };

    if (useJson) {
      writeLine(stderr, JSON.stringify(errPayload));
    } else {
      writeLine(stderr, `Error [${errPayload.code}]: ${errPayload.error}`);
      writeLine(stderr, `Next: ${errPayload.tryThis}`);
    }

    return 1;
  }

  const catalog = loadOpenApiCatalog({ openapiPath: options.openapiPath });
  const rawResults = searchOperations(catalog, query, tagFilter ? catalog.operations.length : limit);

  const filtered = tagFilter
    ? rawResults
        .filter((entry) =>
          entry.operation.tags.some((tag) => tag.toLowerCase() === tagFilter.toLowerCase()),
        )
        .slice(0, limit)
    : rawResults;

  const items = filtered.map((entry) => ({
    operationId: entry.operation.operationId,
    method: entry.operation.method,
    path: entry.operation.path,
    tags: entry.operation.tags,
    summary: entry.operation.summary,
    describe: `pcific api describe ${entry.operation.operationId}`,
    run: buildRunHint(entry.operation),
  }));

  if (useJson) {
    writeLine(
      stdout,
      JSON.stringify({
        query,
        total: items.length,
        results: items,
      }),
    );

    return 0;
  }

  if (items.length === 0) {
    writeLine(stdout, `No PCIFIC operations matched "${query}".`);
    writeLine(stdout, "Try broader keywords or run: pcific api list");

    return 0;
  }

  writeLine(stdout, `Found ${items.length} operation${items.length === 1 ? "" : "s"} for "${query}":`);
  writeLine(stdout, "");

  for (const item of items) {
    writeLine(stdout, `${item.operationId}  ${item.method} ${item.path}`);

    if (item.summary) {
      writeLine(stdout, `  ${item.summary}`);
    }

    writeLine(stdout, `  Next: ${item.describe}`);
    writeLine(stdout, `  Run:  ${item.run}`);
    writeLine(stdout, "");
  }

  return 0;
}

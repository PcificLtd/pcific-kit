import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { detectProject } from "../detect.js";
import { CliError, resolveCliConfig, type ResolvedCliConfig } from "../env.js";
import { readPcificGenerationMeta } from "../templates.js";
import type { CliJsonObject, CliJsonValue, CliUi } from "../ui.js";
import { runSmokeSuite } from "./smoke.js";

export type CheckStatus = "pass" | "warn" | "fail";

export interface DoctorCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  tryThis?: string;
}

export interface DoctorCommandOptions {
  cwd: string;
  baseUrl?: string;
  smoke?: boolean;
  ui: CliUi;
  env?: Record<string, string | undefined>;
  fetch?: typeof globalThis.fetch;
  suppressHeader?: boolean;
  suppressJson?: boolean;
}

export interface DoctorResult {
  ok: boolean;
  exitCode: number;
  checks: DoctorCheck[];
}

function isJsonObject(value: CliJsonValue | undefined): value is CliJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: CliJsonValue | undefined): value is string {
  return typeof value === "string";
}

function isNumber(value: CliJsonValue | undefined): value is number {
  return typeof value === "number";
}

function checkGitignoreStatus(cwd: string): DoctorCheck {
  const gitignorePath = path.join(cwd, ".gitignore");

  if (!existsSync(gitignorePath)) {
    return {
      id: "gitignore",
      label: ".gitignore",
      status: "warn",
      detail: "No .gitignore file found to protect .env.",
      tryThis: "Create a .gitignore file containing .env, or run npx pcific init.",
    };
  }

  const content = readFileSync(gitignorePath, "utf8");
  let ignored = false;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith("#")) continue;

    if (line === "!.env" || line === "!/.env") {
      ignored = false;

      continue;
    }

    if (
      line === ".env" ||
      line === "/.env" ||
      line === "**/.env" ||
      line === ".env*" ||
      line === "/.env*" ||
      line === "*.env"
    ) {
      ignored = true;
    }
  }

  if (!ignored) {
    return {
      id: "gitignore",
      label: ".gitignore",
      status: "warn",
      detail: ".env is not ignored in .gitignore.",
      tryThis: "Add .env to .gitignore so your API key is never committed.",
    };
  }

  return {
    id: "gitignore",
    label: ".gitignore",
    status: "pass",
    detail: ".env is ignored in .gitignore.",
  };
}

interface ApiRequestHeaders {
  accept: string;
  authorization: string;
}

function makeApiHeaders(config: ResolvedCliConfig): ApiRequestHeaders {
  return {
    accept: "application/json",
    authorization: `Bearer ${config.testKey ?? ""}`,
  };
}

function withMarketplaceQuery(url: string, marketplaceId?: string): string {
  if (!marketplaceId) return url;
  const separator = url.includes("?") ? "&" : "?";

  return `${url}${separator}marketplaceId=${encodeURIComponent(marketplaceId)}`;
}

async function fetchJsonEndpoint(
  fetchImpl: typeof globalThis.fetch,
  url: string,
  headers: ApiRequestHeaders,
): Promise<{ ok: boolean; status: number; body: CliJsonObject | null; errorText?: string; tryThis?: string }> {
  try {
    const requestHeaders = new Headers({
      accept: headers.accept,
      authorization: headers.authorization,
    });

    const response = await fetchImpl(url, { method: "GET", headers: requestHeaders });
    const text = await response.text();
    let parsedObj: CliJsonObject | null = null;

    if (text.trim().startsWith("{")) {
      try {
        // SAFETY: JSON.parse returns JSON values matching CliJsonValue.
        const parsed = JSON.parse(text) as CliJsonValue;

        if (isJsonObject(parsed)) {
          parsedObj = parsed;
        }
      } catch {
        // Non-JSON payload handled below.
      }
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        body: parsedObj,
        errorText: parsedObj && isString(parsedObj.error) ? parsedObj.error : `HTTP ${response.status}`,
        tryThis: parsedObj && isString(parsedObj.tryThis) ? parsedObj.tryThis : undefined,
      };
    }

    return { ok: true, status: response.status, body: parsedObj };
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : "Network request failed.";

    return {
      ok: false,
      status: 0,
      body: null,
      errorText: message,
      tryThis: "Check your internet connection and PCIFIC_BASE_URL, then retry npx pcific doctor.",
    };
  }
}

export async function verifyTestKey(options: {
  baseUrl: string;
  testKey: string;
  fetch?: typeof globalThis.fetch;
}): Promise<{
  valid: boolean;
  name?: string;
  kind?: string;
  can?: string[];
  marketplaceName?: string;
  error?: string;
}> {
  const fetchImpl = options.fetch ?? globalThis.fetch;

  const headers: ApiRequestHeaders = {
    accept: "application/json",
    authorization: `Bearer ${options.testKey}`,
  };

  const res = await fetchJsonEndpoint(fetchImpl, `${options.baseUrl}/api/v1/key`, headers);

  if (!res.ok) {
    return { valid: false, error: res.errorText };
  }

  const body = res.body;
  const name = body && isString(body.name) ? body.name : undefined;
  const kind = body && isString(body.kind) ? body.kind : undefined;
  const marketplaceRaw = body && isJsonObject(body.marketplace) ? body.marketplace : undefined;
  const marketplaceName = marketplaceRaw && isString(marketplaceRaw.name) ? marketplaceRaw.name : undefined;
  const rawCan = body?.can;
  const can: string[] = [];

  if (Array.isArray(rawCan)) {
    for (const item of rawCan) {
      if (isString(item)) can.push(item);
    }
  }

  return { valid: true, name, kind, can, marketplaceName };
}

export async function runDoctor(options: DoctorCommandOptions): Promise<DoctorResult> {
  const { cwd, ui } = options;
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const checks: DoctorCheck[] = [];

  if (!options.suppressHeader) {
    ui.header("Doctor", "Checking local setup and PCIFIC API connectivity");
  }

  let config: ResolvedCliConfig | null = null;

  try {
    config = resolveCliConfig(cwd, { baseUrl: options.baseUrl, env: options.env });
  } catch (failure) {
    const cliErr =
      failure instanceof CliError
        ? failure
        : new CliError(failure instanceof Error ? failure.message : "Invalid configuration.", {
            tryThis: "Check .env and environment variables, then retry npx pcific doctor.",
          });

    checks.push({
      id: "config",
      label: "Key safety",
      status: "fail",
      detail: cliErr.message,
      tryThis: cliErr.tryThis,
    });
  }

  checks.push(checkGitignoreStatus(cwd));

  if (config) {
    if (config.mode === "live") {
      checks.push({
        id: "mode",
        label: "CLI mode",
        status: "warn",
        detail: 'PCIFIC_MODE is set to "live" locally. CLI commands always use test keys only.',
        tryThis: 'Set PCIFIC_MODE=test in your local .env and reserve PCIFIC_MODE=live for production.',
      });
    } else {
      checks.push({
        id: "mode",
        label: "Key safety",
        status: "pass",
        detail: "Test mode active; no live key used by CLI.",
      });
    }

    if (config.liveKeyPresent) {
      checks.push({
        id: "live-key",
        label: "PCIFIC_LIVE_KEY",
        status: "warn",
        detail: "PCIFIC_LIVE_KEY is present in your local environment or .env. CLI tools never use live keys.",
        tryThis: "Remove PCIFIC_LIVE_KEY from local .env and store it only in your production deployment secrets.",
      });
    }

    if (!config.envFileExists && !config.testKey) {
      checks.push({
        id: "env",
        label: ".env file",
        status: "fail",
        detail: "No .env file and no PCIFIC_TEST_KEY in environment.",
        tryThis: "Run npx pcific init to link a test key into .env.",
      });
    } else if (!config.testKey) {
      checks.push({
        id: "env",
        label: "PCIFIC_TEST_KEY",
        status: "fail",
        detail: ".env exists but PCIFIC_TEST_KEY is missing.",
        tryThis: "Run npx pcific init to link a test key into .env.",
      });
    } else {
      checks.push({
        id: "env",
        label: "PCIFIC_TEST_KEY",
        status: "pass",
        detail: `Loaded test key from ${config.testKeySource ?? ".env"}.`,
      });
    }
  }

  const project = detectProject(cwd);
  const meta = readPcificGenerationMeta(cwd, project);

  if (meta?.mode === "copy") {
    const target = meta.targetDir ?? project.existingCopyDir ?? "pcific";
    checks.push({
      id: "local-files",
      label: "Local SDK files",
      status: "pass",
      detail: `Copy mode detected at ${target}${meta.date ? ` (generated ${meta.date})` : ""}.`,
    });
  } else if (meta?.mode === "package" || project.existingMode === "package") {
    checks.push({
      id: "local-files",
      label: "Local SDK package",
      status: "pass",
      detail: "Package mode detected (@pcific/sdk).",
    });
  } else {
    checks.push({
      id: "local-files",
      label: "Local SDK setup",
      status: "warn",
      detail: "No generated PCIFIC client files or @pcific/sdk dependency found yet.",
      tryThis: "Run npx pcific init to scaffold your client and PCIFIC.md.",
    });
  }

  if (config?.testKey) {
    const headers = makeApiHeaders(config);
    const keyRes = await fetchJsonEndpoint(fetchImpl, `${config.baseUrl}/api/v1/key`, headers);

    if (keyRes.ok) {
      const name = keyRes.body && isString(keyRes.body.name) ? keyRes.body.name : "Test key";
      const kind = keyRes.body && isString(keyRes.body.kind) ? keyRes.body.kind : "test";

      const canList = Array.isArray(keyRes.body?.can)
        ? keyRes.body.can.filter((entry): entry is string => isString(entry))
        : [];

      const permSuffix = canList.length > 0 ? `, ${canList.length} permissions` : "";
      checks.push({
        id: "api-key",
        label: "GET /api/v1/key",
        status: "pass",
        detail: `Authenticated (${name}, ${kind} key${permSuffix}).`,
      });
    } else {
      checks.push({
        id: "api-key",
        label: "GET /api/v1/key",
        status: "fail",
        detail: keyRes.errorText ?? "API key check failed.",
        tryThis: keyRes.tryThis ?? "Run npx pcific init --reauth to link a fresh test key.",
      });
    }

    const usageUrl = withMarketplaceQuery(`${config.baseUrl}/api/v1/usage`, config.marketplaceId);
    const usageRes = await fetchJsonEndpoint(fetchImpl, usageUrl, headers);

    if (usageRes.ok) {
      checks.push({
        id: "api-usage",
        label: "GET /api/v1/usage",
        status: "pass",
        detail: "Usage endpoint reachable.",
      });
    } else if (usageRes.status === 403) {
      checks.push({
        id: "api-usage",
        label: "GET /api/v1/usage",
        status: "warn",
        detail: "Key does not have read permission for usage metrics.",
        tryThis: 'Include the "read" permission when linking a key or run npx pcific init --reauth.',
      });
    } else {
      checks.push({
        id: "api-usage",
        label: "GET /api/v1/usage",
        status: "fail",
        detail: usageRes.errorText ?? "Could not fetch usage.",
        tryThis: usageRes.tryThis ?? "Check your PCIFIC connection and retry npx pcific doctor.",
      });
    }

    const catalogueUrl = withMarketplaceQuery(
      `${config.baseUrl}/api/v1/catalogue/status`,
      config.marketplaceId,
    );

    const catalogueRes = await fetchJsonEndpoint(fetchImpl, catalogueUrl, headers);

    if (catalogueRes.ok) {
      const catalogueObj = isJsonObject(catalogueRes.body?.catalogue)
        ? catalogueRes.body.catalogue
        : null;

      const catStatus = catalogueObj && isString(catalogueObj.status) ? catalogueObj.status : "none";

      if (catStatus === "published") {
        const version = isNumber(catalogueObj?.version) ? `v${catalogueObj.version}` : null;

        const entryCount = isNumber(catalogueObj?.entryCount)
          ? `${catalogueObj.entryCount} ${catalogueObj.entryCount === 1 ? "category" : "categories"}`
          : null;

        const summary = [version, entryCount].filter(Boolean).join(", ");

        checks.push({
          id: "api-catalogue",
          label: "GET /api/v1/catalogue/status",
          status: "pass",
          detail: summary ? `Published (${summary}).` : "Published.",
        });
      } else if (catStatus === "none") {
        checks.push({
          id: "api-catalogue",
          label: "GET /api/v1/catalogue/status",
          status: "warn",
          detail: "No listing field schema published yet.",
          tryThis: "Run npx pcific schema push --publish to upload and publish your listing fields.",
        });
      } else {
        checks.push({
          id: "api-catalogue",
          label: "GET /api/v1/catalogue/status",
          status: "warn",
          detail: `Catalogue status: ${catStatus}.`,
          tryThis: "Run npx pcific schema push --publish to upload and publish your listing fields.",
        });
      }
    } else if (catalogueRes.status === 404) {
      checks.push({
        id: "api-catalogue",
        label: "GET /api/v1/catalogue/status",
        status: "warn",
        detail: "No listing field schema uploaded yet.",
        tryThis: "Run npx pcific schema push --publish to upload and publish your listing fields.",
      });
    } else if (catalogueRes.status === 403) {
      checks.push({
        id: "api-catalogue",
        label: "GET /api/v1/catalogue/status",
        status: "warn",
        detail: "Key lacks permission to inspect catalogue status.",
        tryThis: 'Enable "read" or "listing-fields" scope on your test key.',
      });
    } else {
      checks.push({
        id: "api-catalogue",
        label: "GET /api/v1/catalogue/status",
        status: "fail",
        detail: catalogueRes.errorText ?? "Could not fetch catalogue status.",
        tryThis: catalogueRes.tryThis ?? "Check your PCIFIC connection and retry npx pcific doctor.",
      });
    }

    if (options.smoke && keyRes.ok) {
      const smokeSuite = await runSmokeSuite({
        cwd,
        baseUrl: config.baseUrl,
        marketplaceId: config.marketplaceId,
        env: options.env,
        fetch: fetchImpl,
      });

      if (smokeSuite.error) {
        checks.push({
          id: "smoke",
          label: "Smoke check",
          status: "fail",
          detail: smokeSuite.error.error,
          tryThis: smokeSuite.error.tryThis,
        });
      } else {
        for (const entry of smokeSuite.results) {
          checks.push({
            id: `smoke-${entry.tool}`,
            label: `Smoke (${entry.tool})`,
            status: entry.status === "fail" ? "fail" : "pass",
            detail: entry.detail,
            tryThis: entry.tryThis,
          });
        }
      }
    }
  }

  for (const check of checks) {
    if (check.status === "pass") {
      ui.ok(`${check.label}: ${check.detail}`);
    } else if (check.status === "warn") {
      ui.warn(`${check.label}: ${check.detail}`);

      if (check.tryThis) {
        ui.info(`  Next: ${check.tryThis}`);
      }
    } else {
      ui.error(`${check.label}: ${check.detail}`, check.tryThis);
    }
  }

  const hasFailure = checks.some((check) => check.status === "fail");

  const result: DoctorResult = {
    ok: !hasFailure,
    exitCode: hasFailure ? 1 : 0,
    checks,
  };

  if (ui.json && !options.suppressJson) {
    ui.emitJson({
      command: "doctor",
      ok: result.ok,
      baseUrl: config?.baseUrl ?? null,
      checks: checks.map((check) => {
        const entry: CliJsonObject = {
          id: check.id,
          label: check.label,
          status: check.status,
          detail: check.detail,
        };

        if (check.tryThis) {
          entry.tryThis = check.tryThis;
        }

        return entry;
      }),
    });
  }

  return result;
}

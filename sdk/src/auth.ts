import { PcificConfigError } from "./errors.js";

export type PcificMode = "test" | "live";

export interface ResolvePcificAuthOptions {
  apiKey?: string;
  liveKey?: string;
  testKey?: string;
  mode?: PcificMode | string;
  env?: Record<string, string | undefined>;
  warn?: (message: string) => void;
}

export interface ResolvedPcificAuth {
  apiKey: string;
  mode: PcificMode;
  source: "apiKey" | "liveKey" | "testKey" | "PCIFIC_LIVE_KEY" | "PCIFIC_TEST_KEY";
}

interface NodeLikeGlobal {
  process?: { env?: Record<string, string | undefined> };
}

function readDefaultEnv(): Record<string, string | undefined> {
  if (typeof globalThis !== "undefined" && "process" in globalThis) {
    // SAFETY: We just verified "process" exists on globalThis; reading optional process.env is safe in Node and edge runtimes.
    const proc = (globalThis as NodeLikeGlobal).process;

    if (proc?.env) return proc.env;
  }

  return {};
}

function nonEmpty(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : undefined;
}

function resolveMode(
  explicitMode: string | undefined,
  envMode: string | undefined,
  nodeEnv: string | undefined,
): PcificMode {
  const raw = nonEmpty(explicitMode) ?? nonEmpty(envMode);

  if (raw === undefined) {
    return nodeEnv === "production" ? "live" : "test";
  }

  if (raw === "live" || raw === "test") {
    return raw;
  }

  throw new PcificConfigError(
    `Invalid PCIFIC_MODE "${raw}". Expected "test" or "live".`,
    {
      code: "INVALID_PCIFIC_MODE",
      tryThis: 'Set PCIFIC_MODE to "test" or "live", or leave it unset to default to "live" in production and "test" elsewhere.',
    },
  );
}

/**
 * Resolves the PCIFIC API key using explicit PCIFIC_MODE selection.
 * Defaults to "live" when NODE_ENV === "production" and "test" otherwise.
 * Empty PCIFIC_MODE ("") is treated as unset.
 */
export function resolvePcificAuth(options: ResolvePcificAuthOptions = {}): ResolvedPcificAuth {
  const env = options.env ?? readDefaultEnv();
  const warn = options.warn ?? ((message: string) => console.warn(message));
  const isProduction = env.NODE_ENV === "production";

  const directKey = nonEmpty(options.apiKey);

  if (directKey !== undefined) {
    const inferredMode: PcificMode = directKey.startsWith("pcific_live_")
      ? "live"
      : directKey.startsWith("pcific_test_")
        ? "test"
        : resolveMode(options.mode, env.PCIFIC_MODE, env.NODE_ENV);

    if (inferredMode === "live" && !isProduction) {
      warn('[pcific] Using a live API key outside production (NODE_ENV !== "production").');
    }

    return { apiKey: directKey, mode: inferredMode, source: "apiKey" };
  }

  const mode = resolveMode(options.mode, env.PCIFIC_MODE, env.NODE_ENV);

  if (mode === "live") {
    const explicitLive = nonEmpty(options.liveKey);
    const envLive = nonEmpty(env.PCIFIC_LIVE_KEY);
    const key = explicitLive ?? envLive;

    if (!key) {
      throw new PcificConfigError(
        'Missing PCIFIC live API key for mode "live". Set PCIFIC_LIVE_KEY or pass liveKey.',
        {
          code: "MISSING_LIVE_KEY",
          tryThis: 'Set the PCIFIC_LIVE_KEY environment variable, or set PCIFIC_MODE="test" to use PCIFIC_TEST_KEY.',
        },
      );
    }

    if (!isProduction) {
      warn("[pcific] Using PCIFIC_LIVE_KEY outside production (PCIFIC_MODE=live).");
    }

    return {
      apiKey: key,
      mode: "live",
      source: explicitLive ? "liveKey" : "PCIFIC_LIVE_KEY",
    };
  }

  const explicitTest = nonEmpty(options.testKey);
  const envTest = nonEmpty(env.PCIFIC_TEST_KEY);
  const key = explicitTest ?? envTest;

  if (!key) {
    throw new PcificConfigError(
      'Missing PCIFIC test API key for mode "test". Set PCIFIC_TEST_KEY or pass testKey.',
      {
        code: "MISSING_TEST_KEY",
        tryThis: "Set the PCIFIC_TEST_KEY environment variable, or pass testKey / apiKey when constructing the client.",
      },
    );
  }

  return {
    apiKey: key,
    mode: "test",
    source: explicitTest ? "testKey" : "PCIFIC_TEST_KEY",
  };
}

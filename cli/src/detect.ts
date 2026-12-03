import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { CliJsonObject, CliJsonValue } from "./ui.js";

export type ProjectLanguage = "typescript" | "javascript" | "python";

export type ProjectFramework =
  | "nextjs-app"
  | "nextjs-pages"
  | "astro"
  | "sveltekit"
  | "remix"
  | "express"
  | "node"
  | "python";

export type PackageManager = "pnpm" | "yarn" | "bun" | "npm";

export type ExistingPcificMode = "copy" | "package" | "none";

export interface DetectedProject {
  language: ProjectLanguage;
  framework: ProjectFramework;
  packageManager: PackageManager;
  srcDir: "src" | "";
  defaultLibDir: string;
  existingMode: ExistingPcificMode;
  existingCopyDir?: string;
  agentFiles: string[];
  projectName: string;
  hasPackageJson: boolean;
}

const AGENT_FILE_CANDIDATES = [
  "CLAUDE.md",
  "AGENTS.md",
  ".cursor/rules",
  ".github/copilot-instructions.md",
] as const;

const COPY_DIR_CANDIDATES = [
  "src/lib/pcific",
  "lib/pcific",
  "src/pcific",
  "pcific",
] as const;

function isJsonObject(value: CliJsonValue | undefined): value is CliJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: CliJsonValue | undefined): value is string {
  return typeof value === "string";
}

function readPackageJson(cwd: string): CliJsonObject | null {
  const pkgPath = path.join(cwd, "package.json");

  if (!existsSync(pkgPath)) return null;

  try {
    // SAFETY: JSON.parse returns JSON values matching CliJsonValue.
    const parsed = JSON.parse(readFileSync(pkgPath, "utf8")) as CliJsonValue;

    return isJsonObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function collectDependencies(pkg: CliJsonObject | null): Set<string> {
  const deps = new Set<string>();

  if (!pkg) return deps;

  for (const field of ["dependencies", "devDependencies", "peerDependencies"]) {
    const section = pkg[field];

    if (isJsonObject(section)) {
      for (const name of Object.keys(section)) {
        deps.add(name);
      }
    }
  }

  return deps;
}

function detectPackageManager(cwd: string, pkg: CliJsonObject | null): PackageManager {
  if (existsSync(path.join(cwd, "pnpm-lock.yaml"))) return "pnpm";

  if (existsSync(path.join(cwd, "yarn.lock"))) return "yarn";

  if (existsSync(path.join(cwd, "bun.lock")) || existsSync(path.join(cwd, "bun.lockb"))) {
    return "bun";
  }

  if (pkg && isString(pkg.packageManager)) {
    const field = pkg.packageManager.toLowerCase();

    if (field.startsWith("pnpm@")) return "pnpm";

    if (field.startsWith("yarn@")) return "yarn";

    if (field.startsWith("bun@")) return "bun";
  }

  return "npm";
}

function isDirectory(targetPath: string): boolean {
  if (!existsSync(targetPath)) return false;

  try {
    return statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
}

function detectPython(cwd: string, hasPackageJson: boolean): boolean {
  const hasPythonMarker =
    existsSync(path.join(cwd, "pyproject.toml")) ||
    existsSync(path.join(cwd, "requirements.txt")) ||
    existsSync(path.join(cwd, "setup.py")) ||
    existsSync(path.join(cwd, "Pipfile"));

  return hasPythonMarker && !hasPackageJson;
}

function detectLanguage(
  cwd: string,
  hasPackageJson: boolean,
  deps: Set<string>,
): ProjectLanguage {
  if (detectPython(cwd, hasPackageJson)) {
    return "python";
  }

  if (
    existsSync(path.join(cwd, "tsconfig.json")) ||
    existsSync(path.join(cwd, "tsconfig.base.json")) ||
    deps.has("typescript")
  ) {
    return "typescript";
  }

  return "javascript";
}

function detectFramework(
  cwd: string,
  language: ProjectLanguage,
  deps: Set<string>,
): ProjectFramework {
  if (language === "python") {
    return "python";
  }

  if (deps.has("next")) {
    if (isDirectory(path.join(cwd, "src", "app")) || isDirectory(path.join(cwd, "app"))) {
      return "nextjs-app";
    }

    if (isDirectory(path.join(cwd, "src", "pages")) || isDirectory(path.join(cwd, "pages"))) {
      return "nextjs-pages";
    }

    return "nextjs-app";
  }

  if (deps.has("astro")) {
    return "astro";
  }

  if (deps.has("@sveltejs/kit")) {
    return "sveltekit";
  }

  if (deps.has("@remix-run/node") || deps.has("@remix-run/react") || deps.has("react-router")) {
    return "remix";
  }

  if (deps.has("express")) {
    return "express";
  }

  return "node";
}

function fileHasGeneratedStamp(filePath: string): boolean {
  if (!existsSync(filePath)) return false;

  try {
    const content = readFileSync(filePath, "utf8");

    return content.includes("@pcific-generated");
  } catch {
    return false;
  }
}

function directoryHasGeneratedStamp(absDir: string): boolean {
  let entries: string[];

  try {
    entries = readdirSync(absDir);
  } catch {
    return false;
  }

  for (const entry of entries) {
    const absFile = path.join(absDir, entry);

    try {
      if (!statSync(absFile).isFile()) continue;
    } catch {
      continue;
    }

    if (fileHasGeneratedStamp(absFile)) {
      return true;
    }
  }

  return false;
}

function findExistingCopyDir(cwd: string): string | undefined {
  for (const relDir of COPY_DIR_CANDIDATES) {
    const absDir = path.join(cwd, relDir);

    if (!isDirectory(absDir)) continue;

    if (directoryHasGeneratedStamp(absDir)) {
      return relDir;
    }
  }

  return undefined;
}

interface DetectedExistingMode {
  mode: ExistingPcificMode;
  copyDir?: string;
}

function detectExistingMode(
  cwd: string,
  deps: Set<string>,
): DetectedExistingMode {
  const copyDir = findExistingCopyDir(cwd);

  if (copyDir) {
    return { mode: "copy", copyDir };
  }

  if (fileHasGeneratedStamp(path.join(cwd, "pcific_client.py"))) {
    return { mode: "copy", copyDir: "." };
  }

  if (deps.has("@pcific/sdk")) {
    return { mode: "package" };
  }

  const guidePath = path.join(cwd, "PCIFIC.md");

  if (existsSync(guidePath)) {
    const guide = readFileSync(guidePath, "utf8");

    if (/mode:\s*copy/i.test(guide)) return { mode: "copy" };

    if (/mode:\s*package/i.test(guide)) return { mode: "package" };
  }

  return { mode: "none" };
}

function sanitizeProjectName(raw: string): string {
  const cleaned = raw
    .replace(/^@[^/]+\//, "")
    .replace(/[<>]/g, "")
    .replace(/[\r\n\t]+/g, " ")
    .trim();

  if (!cleaned) return "My shop";

  return cleaned.slice(0, 80);
}

function detectProjectName(cwd: string, pkg: CliJsonObject | null): string {
  if (pkg && isString(pkg.name) && pkg.name.trim().length > 0) {
    return sanitizeProjectName(pkg.name);
  }

  const pyprojectPath = path.join(cwd, "pyproject.toml");

  if (existsSync(pyprojectPath)) {
    const content = readFileSync(pyprojectPath, "utf8");
    const match = content.match(/^\s*name\s*=\s*["']([^"']+)["']/m);

    if (match?.[1]) {
      return sanitizeProjectName(match[1]);
    }
  }

  return sanitizeProjectName(path.basename(cwd));
}

/**
 * Inspects a workspace directory to detect language, framework, package manager,
 * source layout, existing PCIFIC integration mode, and coding-agent instruction files.
 */
export function detectProject(cwd: string): DetectedProject {
  const pkg = readPackageJson(cwd);
  const hasPackageJson = pkg !== null;
  const deps = collectDependencies(pkg);
  const language = detectLanguage(cwd, hasPackageJson, deps);
  const framework = detectFramework(cwd, language, deps);
  const packageManager = detectPackageManager(cwd, pkg);
  const srcDir: "src" | "" = isDirectory(path.join(cwd, "src")) ? "src" : "";
  const defaultLibDir = srcDir ? "src/lib" : "lib";
  const existing = detectExistingMode(cwd, deps);

  const agentFiles: string[] = [];

  for (const candidate of AGENT_FILE_CANDIDATES) {
    if (existsSync(path.join(cwd, candidate))) {
      agentFiles.push(candidate);
    }
  }

  return {
    language,
    framework,
    packageManager,
    srcDir,
    defaultLibDir,
    existingMode: existing.mode,
    existingCopyDir: existing.copyDir,
    agentFiles,
    projectName: detectProjectName(cwd, pkg),
    hasPackageJson,
  };
}

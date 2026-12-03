import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import {
  countSchemaFields,
  ensureDescriptions,
  inferCategoryName,
  isJsonObjectValue,
  parseJsonText,
  type DiscoveredSchema,
  type JsonSchemaObject,
  type JsonSchemaValue,
} from "./helpers.js";
import { extractPrismaSchemasFromSource } from "./prismaToJsonSchema.js";
import { extractTypeScriptSchemasFromSource } from "./tsToJsonSchema.js";
import { extractZodSchemasFromSource } from "./zodToJsonSchema.js";

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  ".next",
  ".astro",
  "build",
  "coverage",
  ".venv",
  "__pycache__",
]);

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs"]);

export interface DiscoverSchemasOptions {
  cwd: string;
  file?: string;
  model?: string;
  category?: string;
}

export interface DiscoverSchemasResult {
  schemas: DiscoveredSchema[];
  warnings: string[];
}

interface ParsedJsonSchemaFileResult {
  schema: DiscoveredSchema | null;
  warning?: string;
}

function isTestOrDeclarationFile(fileName: string): boolean {
  return (
    fileName.endsWith(".d.ts") ||
    /\.(test|spec)\.(ts|tsx|js|mjs)$/u.test(fileName)
  );
}

function isJsonSchemaCandidatePath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/gu, "/");

  if (normalized.endsWith(".pcific.schema.json")) return true;

  if (/^(?:pcific\/schemas|schemas)\/[^/]+\.json$/u.test(normalized)) {
    return true;
  }

  return false;
}

function collectFiles(rootDir: string): string[] {
  const collected: string[] = [];

  function walk(currentDir: string): void {
    let entries;

    try {
      entries = readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;

        walk(join(currentDir, entry.name));
      } else if (entry.isFile()) {
        collected.push(join(currentDir, entry.name));
      }
    }
  }

  walk(rootDir);

  return collected.sort();
}

function parseJsonSchemaFile(
  absPath: string,
  relPath: string,
  overrideCategory?: string,
): ParsedJsonSchemaFileResult {
  let rawText: string;

  try {
    rawText = readFileSync(absPath, "utf8");
  } catch (error) {
    return {
      schema: null,
      warning: `Could not read ${relPath}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  let parsed: JsonSchemaValue;

  try {
    parsed = parseJsonText(rawText);
  } catch (error) {
    return {
      schema: null,
      warning: `Skipped invalid JSON file ${relPath}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  if (!isJsonObjectValue(parsed) || !isJsonObjectValue(parsed.properties)) {
    return { schema: null };
  }

  const fileName = basename(absPath);
  const category = overrideCategory ?? inferCategoryName(fileName);
  // SAFETY: Verified parsed is a plain JSON object with a plain-object `properties` map.
  const rawSchema = parsed as JsonSchemaObject;
  const { schema, inferredDescriptions } = ensureDescriptions(rawSchema, category);
  const fieldCount = countSchemaFields(schema);

  if (fieldCount === 0) {
    return { schema: null };
  }

  return {
    schema: {
      category,
      source: "json-schema",
      filePath: relPath,
      symbolName: fileName,
      schema,
      fieldCount,
      inferredDescriptions,
    },
  };
}

function discoverFromSingleFile(
  absPath: string,
  relPath: string,
  options: DiscoverSchemasOptions,
): DiscoverSchemasResult {
  const warnings: string[] = [];
  const ext = extname(absPath).toLowerCase();

  if (ext === ".json") {
    const result = parseJsonSchemaFile(absPath, relPath, options.category);

    if (result.warning) warnings.push(result.warning);

    return {
      schemas: result.schema ? [result.schema] : [],
      warnings,
    };
  }

  let source: string;

  try {
    source = readFileSync(absPath, "utf8");
  } catch (error) {
    return {
      schemas: [],
      warnings: [
        `Could not read ${relPath}: ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }

  if (ext === ".prisma") {
    const candidates = extractPrismaSchemasFromSource(source, {
      model: options.model,
      includeAll: !options.model,
    });

    return {
      schemas: candidates.map((candidate) => ({
        category:
          options.category && candidates.length === 1
            ? options.category
            : candidate.category,
        source: "prisma",
        filePath: relPath,
        symbolName: candidate.symbolName,
        schema: candidate.schema,
        fieldCount: countSchemaFields(candidate.schema),
        inferredDescriptions: candidate.inferredDescriptions,
      })),
      warnings,
    };
  }

  if (CODE_EXTENSIONS.has(ext)) {
    const schemas: DiscoveredSchema[] = [];

    const zodCandidates = extractZodSchemasFromSource(source, {
      filePath: relPath,
      includeAll: true,
    });

    for (const candidate of zodCandidates) {
      schemas.push({
        category:
          options.category && zodCandidates.length === 1
            ? options.category
            : candidate.category,
        source: "zod",
        filePath: relPath,
        symbolName: candidate.symbolName,
        schema: candidate.schema,
        fieldCount: countSchemaFields(candidate.schema),
        inferredDescriptions: candidate.inferredDescriptions,
      });
    }

    if (ext === ".ts" || ext === ".tsx") {
      const tsCandidates = extractTypeScriptSchemasFromSource(source, {
        filePath: relPath,
        includeAll: true,
      });

      const seenSymbols = new Set(schemas.map((entry) => entry.symbolName.toLowerCase()));

      for (const candidate of tsCandidates) {
        if (seenSymbols.has(candidate.symbolName.toLowerCase())) continue;

        schemas.push({
          category:
            options.category && schemas.length === 0 && tsCandidates.length === 1
              ? options.category
              : candidate.category,
          source: "typescript",
          filePath: relPath,
          symbolName: candidate.symbolName,
          schema: candidate.schema,
          fieldCount: countSchemaFields(candidate.schema),
          inferredDescriptions: candidate.inferredDescriptions,
        });
      }
    }

    return { schemas, warnings };
  }

  return {
    schemas: [],
    warnings: [
      `Unsupported schema file extension "${ext}" for ${relPath}. Supported formats: .json, .ts, .tsx, .js, .mjs, .prisma.`,
    ],
  };
}

export function discoverSchemas(options: DiscoverSchemasOptions): DiscoverSchemasResult {
  const rootDir = resolve(options.cwd);

  if (options.file) {
    const absPath = resolve(rootDir, options.file);
    const relPath = relative(rootDir, absPath) || basename(absPath);

    try {
      const stat = statSync(absPath);

      if (!stat.isFile()) {
        return {
          schemas: [],
          warnings: [`"${options.file}" is not a file. Pass a path to a JSON Schema, TypeScript, Zod, or Prisma file.`],
        };
      }
    } catch {
      return {
        schemas: [],
        warnings: [`File not found: ${options.file}. Check the path and try again.`],
      };
    }

    return discoverFromSingleFile(absPath, relPath, options);
  }

  const allFiles = collectFiles(rootDir);
  const warnings: string[] = [];
  const discovered: DiscoveredSchema[] = [];

  // 1. Existing JSON Schema files first (highest precedence)
  for (const absPath of allFiles) {
    const relPath = relative(rootDir, absPath);

    if (!isJsonSchemaCandidatePath(relPath)) continue;

    const result = parseJsonSchemaFile(absPath, relPath);

    if (result.warning) warnings.push(result.warning);

    if (result.schema) discovered.push(result.schema);
  }

  // 2. Zod schemas and 3. TypeScript interfaces/types
  for (const absPath of allFiles) {
    const ext = extname(absPath).toLowerCase();

    if (!CODE_EXTENSIONS.has(ext)) continue;

    const fileName = basename(absPath);

    if (isTestOrDeclarationFile(fileName)) continue;

    const relPath = relative(rootDir, absPath);
    let source: string;

    try {
      source = readFileSync(absPath, "utf8");
    } catch {
      continue;
    }

    const firstLine = source.split(/\r?\n/u, 1)[0] ?? "";

    if (firstLine.includes("@pcific-generated")) continue;

    if (/(?:z|zod)\.(?:object|strictObject|looseObject)\s*\(/u.test(source)) {
      const zodCandidates = extractZodSchemasFromSource(source, { filePath: relPath });

      for (const candidate of zodCandidates) {
        discovered.push({
          category: candidate.category,
          source: "zod",
          filePath: relPath,
          symbolName: candidate.symbolName,
          schema: candidate.schema,
          fieldCount: countSchemaFields(candidate.schema),
          inferredDescriptions: candidate.inferredDescriptions,
        });
      }
    }

    if (ext === ".ts" || ext === ".tsx") {
      const tsCandidates = extractTypeScriptSchemasFromSource(source, { filePath: relPath });

      for (const candidate of tsCandidates) {
        discovered.push({
          category: candidate.category,
          source: "typescript",
          filePath: relPath,
          symbolName: candidate.symbolName,
          schema: candidate.schema,
          fieldCount: countSchemaFields(candidate.schema),
          inferredDescriptions: candidate.inferredDescriptions,
        });
      }
    }
  }

  // 4. Prisma schema
  for (const absPath of allFiles) {
    const relPath = relative(rootDir, absPath).replace(/\\/gu, "/");

    if (relPath !== "prisma/schema.prisma" && !relPath.endsWith("/prisma/schema.prisma")) {
      continue;
    }

    let source: string;

    try {
      source = readFileSync(absPath, "utf8");
    } catch {
      continue;
    }

    const firstLine = source.split(/\r?\n/u, 1)[0] ?? "";

    if (firstLine.includes("@pcific-generated")) continue;

    const prismaCandidates = extractPrismaSchemasFromSource(source, {
      model: options.model,
    });

    for (const candidate of prismaCandidates) {
      discovered.push({
        category: candidate.category,
        source: "prisma",
        filePath: relPath,
        symbolName: candidate.symbolName,
        schema: candidate.schema,
        fieldCount: countSchemaFields(candidate.schema),
        inferredDescriptions: candidate.inferredDescriptions,
      });
    }
  }

  // Deduplicate by category (case-insensitive), preferring earlier sources (json-schema > zod > typescript > prisma)
  const deduped: DiscoveredSchema[] = [];
  const seenCategories = new Set<string>();

  for (const entry of discovered) {
    const key = entry.category.toLowerCase();

    if (seenCategories.has(key)) continue;

    seenCategories.add(key);
    deduped.push(entry);
  }

  if (options.category && deduped.length === 1) {
    deduped[0] = { ...deduped[0], category: options.category };
  }

  return { schemas: deduped, warnings };
}

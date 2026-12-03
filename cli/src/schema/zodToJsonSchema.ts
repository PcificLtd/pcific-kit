import {
  cleanJsDocComment,
  ensureDescriptions,
  findMatchingDelimiter,
  inferCategoryName,
  isListingHint,
  isStringValue,
  maybeAnnotateMoney,
  parseStringLiteral,
  skipStringLiteral,
  splitTopLevel,
  type JsonSchemaObject,
  type ParsedSchemaCandidate,
} from "./helpers.js";

interface ZodFieldResult {
  schema: JsonSchemaObject;
  optional: boolean;
}

interface TopLevelZodDecl {
  name: string;
  exported: boolean;
  expr: string;
  doc?: string;
}

interface StrippedLeadingComments {
  rest: string;
  doc?: string;
}

interface ChainedCall {
  method: string;
  args: string;
}

interface ParsedChainedCalls {
  base: string;
  calls: ChainedCall[];
}

function stripLeadingComments(input: string): StrippedLeadingComments {
  let index = 0;
  let lastDoc: string | undefined;

  while (index < input.length) {
    while (index < input.length && /\s/u.test(input[index])) {
      index += 1;
    }

    if (input[index] === "/" && input[index + 1] === "*") {
      const end = input.indexOf("*/", index + 2);

      if (end === -1) break;

      const comment = input.slice(index, end + 2);

      if (comment.startsWith("/**")) {
        lastDoc = cleanJsDocComment(comment);
      }

      index = end + 2;
      continue;
    }

    if (input[index] === "/" && input[index + 1] === "/") {
      const nl = input.indexOf("\n", index + 2);
      const end = nl === -1 ? input.length : nl;
      const line = input.slice(index + 2, end).trim();

      if (line.length > 0 && !lastDoc) {
        lastDoc = line;
      }

      index = nl === -1 ? input.length : nl + 1;
      continue;
    }

    break;
  }

  return { rest: input.slice(index), doc: lastDoc };
}

function parseChainedCalls(expr: string): ParsedChainedCalls {
  const trimmed = expr.trim();
  const calls: ChainedCall[] = [];

  // Parse the root expression (e.g. z.object({...}), z.string(), Identifier)
  let index = 0;

  while (index < trimmed.length) {
    const ch = trimmed[index];

    if (ch === "'" || ch === '"' || ch === "`") {
      index = skipStringLiteral(trimmed, index);
      continue;
    }

    if (ch === "(") {
      const close = findMatchingDelimiter(trimmed, index, "(", ")");

      if (close === -1) break;

      index = close + 1;
      break;
    }

    if (ch === "." && index > 0) {
      // Allow `z.string`, `z.object`, etc. before the first `(`
      const prefix = trimmed.slice(0, index).trim();

      if (prefix !== "z" && prefix !== "zod") {
        break;
      }
    }

    index += 1;
  }

  const base = trimmed.slice(0, index).trim();

  while (index < trimmed.length) {
    while (index < trimmed.length && /\s/u.test(trimmed[index])) {
      index += 1;
    }

    if (trimmed[index] !== ".") break;

    index += 1;
    const methodStart = index;

    while (index < trimmed.length && /[A-Za-z0-9_$]/u.test(trimmed[index])) {
      index += 1;
    }

    const method = trimmed.slice(methodStart, index);

    while (index < trimmed.length && /\s/u.test(trimmed[index])) {
      index += 1;
    }

    if (trimmed[index] !== "(") break;

    const close = findMatchingDelimiter(trimmed, index, "(", ")");

    if (close === -1) break;

    calls.push({ method, args: trimmed.slice(index + 1, close).trim() });
    index = close + 1;
  }

  return { base, calls };
}

function extractCallArg(callExpr: string, prefixPattern: RegExp): string | null {
  const match = prefixPattern.exec(callExpr);

  if (!match) return null;

  const openIndex = match.index + match[0].length - 1;
  const closeIndex = findMatchingDelimiter(callExpr, openIndex, "(", ")");

  if (closeIndex === -1) return null;

  return callExpr.slice(openIndex + 1, closeIndex).trim();
}

function parseArrayOfStrings(raw: string): string[] | null {
  const trimmed = raw.trim();

  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return null;

  const inner = trimmed.slice(1, -1).trim();

  if (inner.length === 0) return [];

  const values: string[] = [];

  for (const part of splitTopLevel(inner, ",")) {
    const clean = stripLeadingComments(part).rest.trim();

    if (clean.length === 0) continue;

    const parsed = parseStringLiteral(clean);

    if (parsed === null) return null;

    values.push(parsed);
  }

  return values;
}

function parseFirstNumberArg(args: string): number | null {
  const first = splitTopLevel(args, ",")[0]?.trim();

  if (!first) return null;

  const num = Number(first);

  return Number.isFinite(num) ? num : null;
}

function parseZodObjectBody(
  body: string,
  symbols: Map<string, ZodFieldResult>,
): JsonSchemaObject {
  const properties: Record<string, JsonSchemaObject> = {};
  const required: string[] = [];

  const entries = splitTopLevel(body, ",");

  for (const rawEntry of entries) {
    const { rest, doc } = stripLeadingComments(rawEntry);
    const trimmed = rest.trim();

    if (trimmed.length === 0) continue;

    // Split key : value at top-level colon
    let colonIndex = -1;
    let index = 0;

    while (index < trimmed.length) {
      const ch = trimmed[index];

      if (ch === "'" || ch === '"' || ch === "`") {
        index = skipStringLiteral(trimmed, index);
        continue;
      }

      if (ch === ":") {
        colonIndex = index;
        break;
      }

      index += 1;
    }

    if (colonIndex === -1) continue;

    const rawKey = trimmed.slice(0, colonIndex).trim();
    const key = parseStringLiteral(rawKey) ?? rawKey;
    const valueExpr = trimmed.slice(colonIndex + 1).trim();

    if (key.length === 0 || valueExpr.length === 0) continue;

    const parsed = parseZodExpression(valueExpr, symbols);
    let propSchema = parsed.schema;

    if (!propSchema.description && doc) {
      propSchema = { ...propSchema, description: doc };
    }

    propSchema = maybeAnnotateMoney(propSchema);
    properties[key] = propSchema;

    if (!parsed.optional) {
      required.push(key);
    }
  }

  const obj: JsonSchemaObject = {
    type: "object",
    properties,
  };

  if (required.length > 0) {
    obj.required = required;
  }

  return maybeAnnotateMoney(obj);
}

function makeNullable(schema: JsonSchemaObject): JsonSchemaObject {
  if (isStringValue(schema.type)) {
    return { ...schema, type: [schema.type, "null"] };
  }

  if (Array.isArray(schema.type)) {
    return schema.type.includes("null")
      ? schema
      : { ...schema, type: [...schema.type, "null"] };
  }

  return schema;
}

export function parseZodExpression(
  expr: string,
  symbols: Map<string, ZodFieldResult> = new Map(),
): ZodFieldResult {
  const { rest, doc } = stripLeadingComments(expr);
  const { base, calls } = parseChainedCalls(rest);

  let schema: JsonSchemaObject = { type: "string" };
  let optional = false;

  if (/^(?:z|zod)\.string\s*\(/u.test(base)) {
    schema = { type: "string" };
  } else if (/^(?:z|zod)\.number\s*\(/u.test(base)) {
    schema = { type: "number" };
  } else if (/^(?:z|zod)\.boolean\s*\(/u.test(base)) {
    schema = { type: "boolean" };
  } else if (/^(?:z|zod)\.date\s*\(/u.test(base)) {
    schema = { type: "string", format: "date-time" };
  } else if (/^(?:z|zod)\.enum\s*\(/u.test(base)) {
    const arg = extractCallArg(base, /^(?:z|zod)\.enum\s*\(/u);
    const values = arg ? parseArrayOfStrings(arg) : null;
    schema = values && values.length > 0 ? { type: "string", enum: values } : { type: "string" };
  } else if (/^(?:z|zod)\.literal\s*\(/u.test(base)) {
    const arg = extractCallArg(base, /^(?:z|zod)\.literal\s*\(/u);
    const str = arg ? parseStringLiteral(arg) : null;

    if (str !== null) {
      schema = { type: "string", const: str };
    } else if (arg === "true" || arg === "false") {
      schema = { type: "boolean", const: arg === "true" };
    } else if (arg && Number.isFinite(Number(arg))) {
      schema = { type: "number", const: Number(arg) };
    } else {
      schema = { type: "string" };
    }
  } else if (/^(?:z|zod)\.array\s*\(/u.test(base)) {
    const arg = extractCallArg(base, /^(?:z|zod)\.array\s*\(/u);
    const inner = arg ? parseZodExpression(arg, symbols).schema : { type: "string" };
    schema = { type: "array", items: inner };
  } else if (/^(?:z|zod)\.(?:object|strictObject|looseObject)\s*\(/u.test(base)) {
    const arg = extractCallArg(base, /^(?:z|zod)\.(?:object|strictObject|looseObject)\s*\(/u);

    if (arg && arg.startsWith("{") && arg.endsWith("}")) {
      schema = parseZodObjectBody(arg.slice(1, -1), symbols);

      if (/^(?:z|zod)\.strictObject\s*\(/u.test(base)) {
        schema.additionalProperties = false;
      }
    } else {
      schema = { type: "object", properties: {} };
    }
  } else if (/^(?:z|zod)\.union\s*\(/u.test(base)) {
    const arg = extractCallArg(base, /^(?:z|zod)\.union\s*\(/u);

    if (arg && arg.startsWith("[") && arg.endsWith("]")) {
      const branches = splitTopLevel(arg.slice(1, -1), ",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
        .map((part) => parseZodExpression(part, symbols).schema);

      const allStringConsts =
        branches.length > 0 &&
        branches.every((branch) => branch.type === "string" && isStringValue(branch.const));

      if (allStringConsts) {
        schema = {
          type: "string",
          enum: branches.map((branch) => String(branch.const)),
        };
      } else if (branches.length > 0) {
        schema = { anyOf: branches };
      }
    }
  } else if (/^(?:z|zod)\.record\s*\(/u.test(base)) {
    schema = { type: "object" };
  } else if (symbols.has(base)) {
    const resolved = symbols.get(base)!;
    schema = structuredClone(resolved.schema);
    optional = resolved.optional;
  }

  for (const call of calls) {
    switch (call.method) {
      case "int":
        if (schema.type === "number") schema.type = "integer";
        break;
      case "optional":
        optional = true;
        break;
      case "default":
        optional = true;
        break;
      case "nullable":
        schema = makeNullable(schema);
        break;
      case "nullish":
        optional = true;
        schema = makeNullable(schema);
        break;
      case "describe": {
        const text = parseStringLiteral(call.args);

        if (text !== null && text.trim().length > 0) {
          schema.description = text.trim();
        }

        break;
      }

      case "min": {
        const value = parseFirstNumberArg(call.args);

        if (value !== null) {
          if (schema.type === "string") schema.minLength = value;
          else if (schema.type === "number" || schema.type === "integer") schema.minimum = value;
          else if (schema.type === "array") schema.minItems = value;
        }

        break;
      }

      case "max": {
        const value = parseFirstNumberArg(call.args);

        if (value !== null) {
          if (schema.type === "string") schema.maxLength = value;
          else if (schema.type === "number" || schema.type === "integer") schema.maximum = value;
          else if (schema.type === "array") schema.maxItems = value;
        }

        break;
      }

      case "positive":
        if (schema.type === "number" || schema.type === "integer") schema.minimum = 0;
        break;
      case "nonnegative":
        if (schema.type === "number" || schema.type === "integer") schema.minimum = 0;
        break;
      case "email":
        if (schema.type === "string") schema.format = "email";
        break;
      case "url":
        if (schema.type === "string") schema.format = "uri";
        break;
      case "uuid":
        if (schema.type === "string") schema.format = "uuid";
        break;
      case "strict":
        if (schema.type === "object") schema.additionalProperties = false;
        break;
      case "array":
        schema = { type: "array", items: schema };
        break;
      default:
        break;
    }
  }

  if (!schema.description && doc) {
    schema.description = doc;
  }

  return { schema, optional };
}

function extractTopLevelZodDeclarations(source: string): TopLevelZodDecl[] {
  const decls: TopLevelZodDecl[] = [];
  const pattern = /(?:(\/\*\*[\s\S]*?\*\/)\s*)?(export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=\s*(?=(?:z|zod)\.)/gu;

  let match: RegExpExecArray | null;

  while ((match = pattern.exec(source)) !== null) {
    const doc = match[1] ? cleanJsDocComment(match[1]) : undefined;
    const exported = Boolean(match[2]);
    const name = match[3];
    const exprStart = match.index + match[0].length;

    // Walk forward to find end of the chained expression
    let index = exprStart;

    while (index < source.length) {
      const ch = source[index];

      if (ch === "'" || ch === '"' || ch === "`") {
        index = skipStringLiteral(source, index);
        continue;
      }

      if (ch === "(") {
        const close = findMatchingDelimiter(source, index, "(", ")");

        if (close === -1) break;

        index = close + 1;
        continue;
      }

      if (ch === "{") {
        const close = findMatchingDelimiter(source, index, "{", "}");

        if (close === -1) break;

        index = close + 1;
        continue;
      }

      if (ch === "[") {
        const close = findMatchingDelimiter(source, index, "[", "]");

        if (close === -1) break;

        index = close + 1;
        continue;
      }

      if (ch === ";") {
        break;
      }

      if (ch === "\n") {
        const nextSlice = source.slice(index + 1).trimStart();

        if (!nextSlice.startsWith(".")) {
          break;
        }
      }

      index += 1;
    }

    const expr = source.slice(exprStart, index).trim();

    if (expr.length > 0) {
      decls.push({ name, exported, expr, doc });
    }

    pattern.lastIndex = Math.max(pattern.lastIndex, index);
  }

  return decls;
}

export function extractZodSchemasFromSource(
  source: string,
  options: { filePath?: string; includeAll?: boolean } = {},
): ParsedSchemaCandidate[] {
  const decls = extractTopLevelZodDeclarations(source);
  const symbols = new Map<string, ZodFieldResult>();
  const results: ParsedSchemaCandidate[] = [];
  const fileMatchesHint = options.filePath ? isListingHint(options.filePath) : false;

  for (const decl of decls) {
    const parsed = parseZodExpression(decl.expr, symbols);

    if (decl.doc && !parsed.schema.description) {
      parsed.schema.description = decl.doc;
    }

    symbols.set(decl.name, parsed);

    const isObject =
      parsed.schema.type === "object" &&
      parsed.schema.properties &&
      Object.keys(parsed.schema.properties).length > 0;

    if (!isObject) continue;

    const shouldInclude =
      options.includeAll ||
      (decl.exported && (isListingHint(decl.name) || fileMatchesHint)) ||
      (!decl.exported && isListingHint(decl.name) && fileMatchesHint);

    if (!shouldInclude) continue;

    const category = inferCategoryName(decl.name);
    const { schema, inferredDescriptions } = ensureDescriptions(parsed.schema, category);

    results.push({
      symbolName: decl.name,
      category,
      schema,
      inferredDescriptions,
    });
  }

  return results;
}

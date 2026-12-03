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

interface TsTypeAlias {
  name: string;
  exported: boolean;
  kind: "interface" | "type";
  body: string;
  doc?: string;
}

interface TsTypeParseResult {
  schema: JsonSchemaObject;
  optionalFromUnion: boolean;
}

function parseTsTypeExpression(
  rawType: string,
  resolvedTypes: Map<string, JsonSchemaObject>,
): TsTypeParseResult {
  const trimmed = rawType.trim();

  if (trimmed.startsWith("(") && trimmed.endsWith(")")) {
    const matchEnd = findMatchingDelimiter(trimmed, 0, "(", ")");

    if (matchEnd === trimmed.length - 1) {
      return parseTsTypeExpression(trimmed.slice(1, -1), resolvedTypes);
    }
  }

  // Union types: split top-level `|`
  const unionParts = splitTopLevel(trimmed, "|")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (unionParts.length > 1) {
    let hasUndefined = false;
    let hasNull = false;
    const concrete: string[] = [];

    for (const part of unionParts) {
      if (part === "undefined") {
        hasUndefined = true;
      } else if (part === "null") {
        hasNull = true;
      } else {
        concrete.push(part);
      }
    }

    if (concrete.length === 1) {
      const inner = parseTsTypeExpression(concrete[0], resolvedTypes);
      let schema = inner.schema;

      if (hasNull && isStringValue(schema.type)) {
        schema = { ...schema, type: [schema.type, "null"] };
      }

      return { schema, optionalFromUnion: hasUndefined || inner.optionalFromUnion };
    }

    const literalStrings: string[] = [];
    let allStringLiterals = concrete.length > 0;

    for (const part of concrete) {
      const literal = parseStringLiteral(part);

      if (literal === null) {
        allStringLiterals = false;
        break;
      }

      literalStrings.push(literal);
    }

    if (allStringLiterals) {
      const schema: JsonSchemaObject = {
        type: hasNull ? ["string", "null"] : "string",
        enum: literalStrings,
      };

      return { schema, optionalFromUnion: hasUndefined };
    }

    const literalNumbers: number[] = [];
    let allNumberLiterals = concrete.length > 0;

    for (const part of concrete) {
      if (!/^-?\d+(?:\.\d+)?$/u.test(part)) {
        allNumberLiterals = false;
        break;
      }

      literalNumbers.push(Number(part));
    }

    if (allNumberLiterals) {
      return {
        schema: { type: "number", enum: literalNumbers },
        optionalFromUnion: hasUndefined,
      };
    }

    const branches = concrete.map((part) => parseTsTypeExpression(part, resolvedTypes).schema);

    if (hasNull) {
      branches.push({ type: "null" });
    }

    return {
      schema: { anyOf: branches },
      optionalFromUnion: hasUndefined,
    };
  }

  // Array shorthand: `T[]` or `readonly T[]`
  const withoutReadonly = trimmed.startsWith("readonly ")
    ? trimmed.slice("readonly ".length).trim()
    : trimmed;

  if (withoutReadonly.endsWith("[]")) {
    const innerType = withoutReadonly.slice(0, -2).trim();
    const items = parseTsTypeExpression(innerType, resolvedTypes).schema;

    return { schema: { type: "array", items }, optionalFromUnion: false };
  }

  // `Array<T>` or `ReadonlyArray<T>`
  const arrayMatch = /^(?:Readonly)?Array<([\s\S]+)>$/u.exec(withoutReadonly);

  if (arrayMatch) {
    const items = parseTsTypeExpression(arrayMatch[1], resolvedTypes).schema;

    return { schema: { type: "array", items }, optionalFromUnion: false };
  }

  // Inline object literal: `{ ... }`
  if (withoutReadonly.startsWith("{") && withoutReadonly.endsWith("}")) {
    const obj = parseTsObjectBody(withoutReadonly.slice(1, -1), resolvedTypes);

    return { schema: obj, optionalFromUnion: false };
  }

  // `Record<K, V>`
  if (/^Record<[\s\S]+>$/u.test(withoutReadonly)) {
    return { schema: { type: "object" }, optionalFromUnion: false };
  }

  // String literal
  const singleStringLiteral = parseStringLiteral(withoutReadonly);

  if (singleStringLiteral !== null) {
    return { schema: { type: "string", const: singleStringLiteral }, optionalFromUnion: false };
  }

  // Primitives
  switch (withoutReadonly) {
    case "string":
      return { schema: { type: "string" }, optionalFromUnion: false };
    case "number":
      return { schema: { type: "number" }, optionalFromUnion: false };
    case "bigint":
      return { schema: { type: "integer" }, optionalFromUnion: false };
    case "boolean":
      return { schema: { type: "boolean" }, optionalFromUnion: false };
    case "Date":
      return { schema: { type: "string", format: "date-time" }, optionalFromUnion: false };
    case "null":
      return { schema: { type: "null" }, optionalFromUnion: false };
    default:
      break;
  }

  if (resolvedTypes.has(withoutReadonly)) {
    return {
      schema: structuredClone(resolvedTypes.get(withoutReadonly)!),
      optionalFromUnion: false,
    };
  }

  return { schema: { type: "string" }, optionalFromUnion: false };
}

function parseTsObjectBody(
  body: string,
  resolvedTypes: Map<string, JsonSchemaObject>,
): JsonSchemaObject {
  const properties: Record<string, JsonSchemaObject> = {};
  const required: string[] = [];

  let index = 0;

  while (index < body.length) {
    let doc: string | undefined;

    // Skip whitespace and capture doc comments
    while (index < body.length) {
      while (index < body.length && /[\s;,]/u.test(body[index])) {
        index += 1;
      }

      if (body[index] === "/" && body[index + 1] === "*") {
        const end = body.indexOf("*/", index + 2);

        if (end === -1) {
          index = body.length;
          break;
        }

        const rawComment = body.slice(index, end + 2);

        if (rawComment.startsWith("/**")) {
          doc = cleanJsDocComment(rawComment);
        }

        index = end + 2;
        continue;
      }

      if (body[index] === "/" && body[index + 1] === "/") {
        const nl = body.indexOf("\n", index + 2);
        const end = nl === -1 ? body.length : nl;
        const text = body.slice(index + 2, end).trim();

        if (text.length > 0 && !doc) {
          doc = text;
        }

        index = nl === -1 ? body.length : nl + 1;
        continue;
      }

      break;
    }

    if (index >= body.length) break;

    // Skip optional `readonly` modifier
    if (body.slice(index).startsWith("readonly ")) {
      index += "readonly ".length;
    }

    // Read property name (identifier or quoted string)
    let propName = "";

    if (body[index] === "'" || body[index] === '"') {
      const endQuote = skipStringLiteral(body, index);
      propName = parseStringLiteral(body.slice(index, endQuote)) ?? "";
      index = endQuote;
    } else if (body[index] === "[") {
      // Index signature like `[key: string]: unknown;` — skip to next `;` or newline
      const closeBracket = findMatchingDelimiter(body, index, "[", "]");

      if (closeBracket === -1) break;

      index = closeBracket + 1;
      const sep = findMemberEnd(body, index);
      index = sep + 1;
      continue;
    } else {
      const nameStart = index;

      while (index < body.length && /[A-Za-z0-9_$]/u.test(body[index])) {
        index += 1;
      }

      propName = body.slice(nameStart, index);
    }

    if (propName.length === 0) {
      index += 1;
      continue;
    }

    while (index < body.length && /\s/u.test(body[index])) {
      index += 1;
    }

    let optional = false;

    if (body[index] === "?") {
      optional = true;
      index += 1;
    }

    while (index < body.length && /\s/u.test(body[index])) {
      index += 1;
    }

    if (body[index] !== ":") {
      // Method signature or unrecognised syntax; skip to end of member
      const sep = findMemberEnd(body, index);
      index = sep + 1;
      continue;
    }

    index += 1;
    const typeStart = index;
    const typeEnd = findMemberEnd(body, typeStart);
    const typeExpr = body.slice(typeStart, typeEnd).trim();
    index = typeEnd + 1;

    if (typeExpr.length === 0) continue;

    const { schema: propSchemaRaw, optionalFromUnion } = parseTsTypeExpression(
      typeExpr,
      resolvedTypes,
    );

    let propSchema = propSchemaRaw;

    if (doc && !propSchema.description) {
      propSchema = { ...propSchema, description: doc };
    }

    propSchema = maybeAnnotateMoney(propSchema);
    properties[propName] = propSchema;

    if (!optional && !optionalFromUnion) {
      required.push(propName);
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

function findMemberEnd(body: string, start: number): number {
  let index = start;
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let angleDepth = 0;

  while (index < body.length) {
    const ch = body[index];

    if (ch === "'" || ch === '"' || ch === "`") {
      index = skipStringLiteral(body, index);
      continue;
    }

    if (ch === "/" && body[index + 1] === "/") {
      const nl = body.indexOf("\n", index + 2);

      if (braceDepth === 0 && parenDepth === 0 && bracketDepth === 0 && angleDepth === 0) {
        return index;
      }

      index = nl === -1 ? body.length : nl + 1;
      continue;
    }

    if (ch === "/" && body[index + 1] === "*") {
      const end = body.indexOf("*/", index + 2);
      index = end === -1 ? body.length : end + 2;
      continue;
    }

    if (ch === "{") braceDepth += 1;
    else if (ch === "}") braceDepth -= 1;
    else if (ch === "(") parenDepth += 1;
    else if (ch === ")") parenDepth -= 1;
    else if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth -= 1;
    else if (ch === "<") angleDepth += 1;
    else if (ch === ">" && body[index - 1] !== "=") angleDepth = Math.max(0, angleDepth - 1);
    else if (
      (ch === ";" || ch === "\n") &&
      braceDepth === 0 &&
      parenDepth === 0 &&
      bracketDepth === 0 &&
      angleDepth === 0
    ) {
      // If it's a newline, check whether the next non-space token continues a union/intersection
      if (ch === "\n") {
        const after = body.slice(index + 1).trimStart();

        if (after.startsWith("|") || after.startsWith("&")) {
          index += 1;
          continue;
        }
      }

      return index;
    }

    index += 1;
  }

  return body.length;
}

function extractTsDeclarations(source: string): TsTypeAlias[] {
  const declarations: TsTypeAlias[] = [];

  const pattern =
    /(?:(\/\*\*[\s\S]*?\*\/)\s*)?(export\s+)?(?:(interface)\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:\s+extends\s+[^{]+)?\s*\{|(type)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*)/gu;

  let match: RegExpExecArray | null;

  while ((match = pattern.exec(source)) !== null) {
    const doc = match[1] ? cleanJsDocComment(match[1]) : undefined;
    const exported = Boolean(match[2]);

    if (match[3] === "interface") {
      const name = match[4];
      const openBrace = match.index + match[0].length - 1;
      const closeBrace = findMatchingDelimiter(source, openBrace, "{", "}");

      if (closeBrace === -1) continue;

      declarations.push({
        name,
        exported,
        kind: "interface",
        body: source.slice(openBrace, closeBrace + 1),
        doc,
      });

      pattern.lastIndex = closeBrace + 1;
    } else if (match[5] === "type") {
      const name = match[6];
      const rhsStart = match.index + match[0].length;
      let index = rhsStart;

      while (index < source.length && /\s/u.test(source[index])) {
        index += 1;
      }

      if (source[index] === "{") {
        const closeBrace = findMatchingDelimiter(source, index, "{", "}");

        if (closeBrace === -1) continue;

        declarations.push({
          name,
          exported,
          kind: "type",
          body: source.slice(index, closeBrace + 1),
          doc,
        });
        pattern.lastIndex = closeBrace + 1;
      } else {
        const end = findMemberEnd(source, index);
        declarations.push({
          name,
          exported,
          kind: "type",
          body: source.slice(index, end).trim(),
          doc,
        });
        pattern.lastIndex = Math.min(source.length, end + 1);
      }
    }
  }

  return declarations;
}

export function extractTypeScriptSchemasFromSource(
  source: string,
  options: { filePath?: string; includeAll?: boolean } = {},
): ParsedSchemaCandidate[] {
  const decls = extractTsDeclarations(source);
  const resolvedTypes = new Map<string, JsonSchemaObject>();
  const results: ParsedSchemaCandidate[] = [];
  const fileMatchesHint = options.filePath ? isListingHint(options.filePath) : false;

  // First pass: resolve helper type aliases (enums, unions, nested types)
  for (const decl of decls) {
    const parsed = parseTsTypeExpression(decl.body, resolvedTypes).schema;

    if (decl.doc && !parsed.description) {
      parsed.description = decl.doc;
    }

    resolvedTypes.set(decl.name, parsed);
  }

  // Second pass: re-parse object declarations with full symbol table so forward references work
  for (const decl of decls) {
    if (!decl.body.trim().startsWith("{")) continue;

    const parsed = parseTsTypeExpression(decl.body, resolvedTypes).schema;

    if (decl.doc && !parsed.description) {
      parsed.description = decl.doc;
    }

    resolvedTypes.set(decl.name, parsed);

    const hasProperties =
      parsed.type === "object" &&
      parsed.properties &&
      Object.keys(parsed.properties).length > 0;

    if (!hasProperties) continue;

    const shouldInclude =
      options.includeAll ||
      (decl.exported && (isListingHint(decl.name) || fileMatchesHint)) ||
      (!decl.exported && isListingHint(decl.name) && fileMatchesHint);

    if (!shouldInclude) continue;

    const category = inferCategoryName(decl.name);
    const { schema, inferredDescriptions } = ensureDescriptions(parsed, category);

    results.push({
      symbolName: decl.name,
      category,
      schema,
      inferredDescriptions,
    });
  }

  return results;
}

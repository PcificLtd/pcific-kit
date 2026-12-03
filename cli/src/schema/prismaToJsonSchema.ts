import {
  ensureDescriptions,
  findMatchingDelimiter,
  inferCategoryName,
  isListingHint,
  type JsonSchemaObject,
  type ParsedSchemaCandidate,
} from "./helpers.js";

const DEFAULT_INTERNAL_FIELDS = new Set([
  "id",
  "createdAt",
  "updatedAt",
  "deletedAt",
  "created_at",
  "updated_at",
  "deleted_at",
]);

interface PrismaBlock {
  kind: "model" | "enum";
  name: string;
  body: string;
  doc?: string;
}

function extractPrismaBlocks(source: string): PrismaBlock[] {
  const blocks: PrismaBlock[] = [];
  const lines = source.split(/\r?\n/u);
  let pendingDoc: string[] = [];
  let offset = 0;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const line = lines[lineIdx];
    const trimmed = line.trim();

    if (trimmed.startsWith("///")) {
      pendingDoc.push(trimmed.slice(3).trim());
      offset += line.length + 1;
      continue;
    }

    const match = /^(model|enum)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/u.exec(trimmed);

    if (match) {
      const openBrace = source.indexOf("{", offset);
      const closeBrace = findMatchingDelimiter(source, openBrace, "{", "}");

      if (closeBrace !== -1) {
        blocks.push({
          kind: match[1] === "enum" ? "enum" : "model",
          name: match[2],
          body: source.slice(openBrace + 1, closeBrace),
          doc: pendingDoc.length > 0 ? pendingDoc.join(" ") : undefined,
        });

        // Advance lineIdx past closeBrace
        const beforeClose = source.slice(offset, closeBrace + 1);
        const newlines = (beforeClose.match(/\n/gu) ?? []).length;
        lineIdx += newlines;
        offset = closeBrace + 2;
        pendingDoc = [];
        continue;
      }
    }

    if (trimmed.length > 0 && !trimmed.startsWith("//")) {
      pendingDoc = [];
    }

    offset += line.length + 1;
  }

  return blocks;
}

function parsePrismaEnumValues(body: string): string[] {
  const values: string[] = [];

  for (const rawLine of body.split(/\r?\n/u)) {
    const trimmed = rawLine.trim();

    if (
      trimmed.length === 0 ||
      trimmed.startsWith("//") ||
      trimmed.startsWith("@@")
    ) {
      continue;
    }

    const token = trimmed.split(/\s+/u)[0];

    if (token && /^[A-Za-z_][A-Za-z0-9_]*$/u.test(token)) {
      values.push(token);
    }
  }

  return values;
}

function mapPrismaScalarType(
  rawType: string,
  enums: Map<string, string[]>,
): JsonSchemaObject | null {
  if (enums.has(rawType)) {
    return { type: "string", enum: enums.get(rawType)! };
  }

  switch (rawType) {
    case "String":
      return { type: "string" };
    case "Int":
    case "BigInt":
      return { type: "integer" };
    case "Float":
    case "Decimal":
      return { type: "number" };
    case "Boolean":
      return { type: "boolean" };
    case "DateTime":
      return { type: "string", format: "date-time" };
    case "Json":
      return { type: "object" };
    case "Bytes":
      return { type: "string" };
    default:
      return null;
  }
}

export function extractPrismaSchemasFromSource(
  source: string,
  options: { model?: string; includeAll?: boolean; includeInternal?: boolean } = {},
): ParsedSchemaCandidate[] {
  const blocks = extractPrismaBlocks(source);
  const enums = new Map<string, string[]>();
  const modelNames = new Set<string>();

  for (const block of blocks) {
    if (block.kind === "enum") {
      enums.set(block.name, parsePrismaEnumValues(block.body));
    } else {
      modelNames.add(block.name);
    }
  }

  const allModels = blocks.filter((block) => block.kind === "model");

  let selectedModels = allModels.filter((model) => {
    if (options.model) {
      return model.name.toLowerCase() === options.model.toLowerCase();
    }

    if (options.includeAll) return true;

    return isListingHint(model.name);
  });

  if (selectedModels.length === 0 && options.includeAll && !options.model) {
    selectedModels = allModels;
  }

  const results: ParsedSchemaCandidate[] = [];

  for (const model of selectedModels) {
    const properties: Record<string, JsonSchemaObject> = {};
    const required: string[] = [];
    let pendingDoc: string[] = [];

    for (const rawLine of model.body.split(/\r?\n/u)) {
      const trimmed = rawLine.trim();

      if (trimmed.length === 0) continue;

      if (trimmed.startsWith("///")) {
        pendingDoc.push(trimmed.slice(3).trim());
        continue;
      }

      if (trimmed.startsWith("//") || trimmed.startsWith("@@")) {
        pendingDoc = [];
        continue;
      }

      // Remove trailing inline comment
      const commentIdx = trimmed.indexOf("//");
      const codePart = commentIdx === -1 ? trimmed : trimmed.slice(0, commentIdx).trim();

      const inlineComment =
        commentIdx !== -1 && trimmed.slice(commentIdx).startsWith("///")
          ? trimmed.slice(commentIdx + 3).trim()
          : undefined;

      const fieldMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z_][A-Za-z0-9_]*)(\[\]|\?)?(.*)$/u.exec(
        codePart,
      );

      if (!fieldMatch) {
        pendingDoc = [];
        continue;
      }

      const [, fieldName, baseType, modifier, restAttrs] = fieldMatch;

      const docText =
        pendingDoc.length > 0
          ? pendingDoc.join(" ")
          : inlineComment && inlineComment.length > 0
            ? inlineComment
            : undefined;

      pendingDoc = [];

      // Skip Prisma relations
      if (restAttrs.includes("@relation") || modelNames.has(baseType)) {
        continue;
      }

      // Skip internal/housekeeping columns unless opted in
      if (
        !options.includeInternal &&
        (DEFAULT_INTERNAL_FIELDS.has(fieldName) ||
          restAttrs.includes("@id") ||
          restAttrs.includes("@updatedAt"))
      ) {
        continue;
      }

      const mapped = mapPrismaScalarType(baseType, enums);

      if (!mapped) continue;

      let fieldSchema: JsonSchemaObject =
        modifier === "[]" ? { type: "array", items: mapped } : mapped;

      if (docText) {
        fieldSchema = { ...fieldSchema, description: docText };
      }

      properties[fieldName] = fieldSchema;

      const isOptional = modifier === "?" || restAttrs.includes("@default(");

      if (!isOptional) {
        required.push(fieldName);
      }
    }

    if (Object.keys(properties).length === 0) continue;

    const category = inferCategoryName(model.name);

    const rootSchema: JsonSchemaObject = {
      type: "object",
      properties,
    };

    if (model.doc) {
      rootSchema.description = model.doc;
    }

    if (required.length > 0) {
      rootSchema.required = required;
    }

    const { schema, inferredDescriptions } = ensureDescriptions(rootSchema, category);

    results.push({
      symbolName: model.name,
      category,
      schema,
      inferredDescriptions,
    });
  }

  return results;
}

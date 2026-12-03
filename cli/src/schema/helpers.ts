import { parseDotEnv, readMergedEnv } from "../api/run.js";

export type JsonSchemaValue =
  | string
  | number
  | boolean
  | null
  | JsonSchemaValue[]
  | { [key: string]: JsonSchemaValue };

export type JsonObject = { [key: string]: JsonSchemaValue };

export function isStringValue(value: JsonSchemaValue | string | string[] | undefined): value is string {
  return typeof value === "string";
}

export function isJsonObjectValue(value: JsonSchemaValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseJsonText(text: string): JsonSchemaValue {
  // SAFETY: JSON.parse returns only JSON primitives, arrays, or plain objects matching JsonSchemaValue.
  return JSON.parse(text) as JsonSchemaValue;
}

export interface JsonSchemaObject {
  $schema?: string;
  type?: string | string[];
  description?: string;
  properties?: Record<string, JsonSchemaObject>;
  required?: string[];
  items?: JsonSchemaObject;
  enum?: JsonSchemaValue[];
  const?: JsonSchemaValue;
  format?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  pattern?: string;
  additionalProperties?: boolean | JsonSchemaObject;
  anyOf?: JsonSchemaObject[];
  "x-pcific-money"?: boolean;
  "x-pcific-ask-seller"?: boolean;
  "x-pcific-keywords"?: string[];
}

export interface EnsureDescriptionsResult {
  schema: JsonSchemaObject;
  inferredDescriptions: string[];
}

export type SchemaSourceKind = "json-schema" | "zod" | "typescript" | "prisma";

export interface DiscoveredSchema {
  category: string;
  source: SchemaSourceKind;
  filePath: string;
  symbolName: string;
  schema: JsonSchemaObject;
  fieldCount: number;
  inferredDescriptions: string[];
}

export interface ParsedSchemaCandidate {
  symbolName: string;
  category: string;
  schema: JsonSchemaObject;
  inferredDescriptions: string[];
}

export const JSON_SCHEMA_DRAFT = "https://json-schema.org/draft/2020-12/schema";

export type EnvRecord = Record<string, string>;

const UNIT_MAP = new Map<string, string>([
  ["pence", "in pence"],
  ["cents", "in cents"],
  ["gbp", "in GBP"],
  ["usd", "in USD"],
  ["eur", "in EUR"],
  ["gb", "in GB"],
  ["mb", "in MB"],
  ["tb", "in TB"],
  ["km", "in km"],
  ["mi", "in miles"],
  ["cm", "in cm"],
  ["mm", "in mm"],
  ["kg", "in kg"],
  ["grams", "in grams"],
  ["oz", "in oz"],
  ["lbs", "in lbs"],
  ["pct", "as a percentage"],
  ["percent", "as a percentage"],
  ["ms", "in milliseconds"],
  ["secs", "in seconds"],
  ["seconds", "in seconds"],
  ["mins", "in minutes"],
  ["hours", "in hours"],
  ["days", "in days"],
  ["years", "in years"],
]);

const KNOWN_FIELD_DESCRIPTIONS = new Map<string, string>([
  ["title", "Title of the item"],
  ["name", "Name of the item"],
  ["description", "Description of the item"],
  ["brand", "Brand of the item"],
  ["make", "Make of the item"],
  ["model", "Model of the item"],
  ["condition", "Condition of the item"],
  ["colour", "Colour of the item"],
  ["color", "Color of the item"],
  ["size", "Size of the item"],
  ["sku", "Stock keeping unit identifier for the item"],
  ["ean", "EAN barcode number for the item"],
  ["upc", "UPC barcode number for the item"],
  ["imei", "IMEI number of the device"],
  ["serial", "Serial number of the item"],
  ["currency", "Three-letter ISO currency code"],
  ["amount", "Price amount in the smallest currency unit"],
  ["price", "Asking price of the item"],
  ["mileage", "Mileage recorded on the item"],
  ["year", "Manufacture year of the item"],
  ["quantity", "Available quantity of the item"],
  ["location", "Location of the item"],
  ["postcode", "Postal code where the item is located"],
  ["notes", "Additional seller notes about the item"],
  ["tags", "Tags describing the item"],
  ["images", "Photo URLs or identifiers for the item"],
]);

const ACRONYMS = new Set(["gb", "mb", "tb", "gbp", "usd", "eur", "sku", "ean", "upc", "imei", "vin", "url", "id", "vat", "uk", "eu", "us", "ram", "cpu", "gpu", "ssd", "hdd", "led", "oled", "sim", "nfc", "gps", "usb", "hdmi"]);

export function splitIdentifierWords(name: string): string[] {
  const spaced = name
    .replace(/([a-z0-9])([A-Z])/gu, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/gu, "$1 $2")
    .replace(/[_\-./]+/gu, " ")
    .trim();

  if (spaced.length === 0) return [];

  return spaced.split(/\s+/u).filter((part) => part.length > 0);
}

export function inferFieldDescription(fieldName: string): string {
  const lower = fieldName.toLowerCase();
  const known = KNOWN_FIELD_DESCRIPTIONS.get(lower);

  if (known) {
    return known;
  }

  const words = splitIdentifierWords(fieldName);

  if (words.length === 0) {
    return "Field value for the item";
  }

  const lastLower = words[words.length - 1].toLowerCase();
  const unitText = UNIT_MAP.get(lastLower);

  if (words.length >= 2 && unitText) {
    const head = words
      .slice(0, -1)
      .map((word, index) => formatWord(word, index === 0))
      .join(" ");

    return `${head} ${unitText}`;
  }

  if (words.length === 1) {
    return `${formatWord(words[0], true)} of the item`;
  }

  return words.map((word, index) => formatWord(word, index === 0)).join(" ");
}

function formatWord(word: string, capitalize: boolean): string {
  const lower = word.toLowerCase();

  if (ACRONYMS.has(lower)) {
    return lower.toUpperCase();
  }

  if (capitalize) {
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }

  return lower;
}

export function inferCategoryName(symbolOrFileName: string): string {
  const stripped = symbolOrFileName
    .replace(/\.pcific\.schema\.json$/iu, "")
    .replace(/\.schema\.json$/iu, "")
    .replace(/\.json$/iu, "")
    .replace(/\.(ts|tsx|js|mjs|cjs|prisma)$/iu, "")
    .replace(/(?:Listing|Product|Item)?Schema$/u, "")
    .replace(/(?:Listing|Product|Item)Input$/u, "")
    .trim();

  const base = stripped.length > 0 ? stripped : symbolOrFileName;
  const words = splitIdentifierWords(base);

  if (words.length === 0) return "Listings";

  return words
    .map((word) => {
      const lower = word.toLowerCase();

      if (ACRONYMS.has(lower)) return lower.toUpperCase();

      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

export function inferCategoryDescription(category: string): string {
  return `Listing fields for ${category}`;
}

export function isListingHint(name: string): boolean {
  return /(listing|product|item|catalogue|catalog|inventory|offer|vehicle|phone|watch|sneaker|garment|book|device|category)/iu.test(
    name,
  );
}

/**
 * Adds `"x-pcific-money": true` ONLY when the object strictly matches
 * the PCIFIC API server's money rule: integer `amount`, string `currency`
 * (optional 3-letter uppercase enum/const), both listed in `required`.
 */
export function maybeAnnotateMoney(schema: JsonSchemaObject): JsonSchemaObject {
  if (schema["x-pcific-money"] !== undefined) return schema;

  if (schema.type !== "object" || !schema.properties) return schema;

  const amount = schema.properties.amount;
  const currency = schema.properties.currency;

  if (!amount || !currency) return schema;

  const required = Array.isArray(schema.required) ? schema.required : [];

  if (!required.includes("amount") || !required.includes("currency")) {
    return schema;
  }

  if (amount.type !== "integer" || currency.type !== "string") {
    return schema;
  }

  if (Array.isArray(currency.enum)) {
    const validCodes = currency.enum.every(
      (value) => isStringValue(value) && /^[A-Z]{3}$/u.test(value),
    );

    if (!validCodes) return schema;
  }

  if (currency.const !== undefined) {
    if (!isStringValue(currency.const) || !/^[A-Z]{3}$/u.test(currency.const)) {
      return schema;
    }
  }

  return {
    ...schema,
    "x-pcific-money": true,
  };
}

export function countSchemaFields(schema: JsonSchemaObject): number {
  let count = 0;

  function walk(node: JsonSchemaObject): void {
    if (node.properties) {
      for (const prop of Object.values(node.properties)) {
        count += 1;
        walk(prop);
      }
    }

    if (node.items) {
      walk(node.items);
    }

    if (Array.isArray(node.anyOf)) {
      for (const branch of node.anyOf) {
        walk(branch);
      }
    }
  }

  walk(schema);

  return count;
}

/**
 * Ensures every property at every depth has a non-empty plain-words description
 * and tracks every auto-generated description path without renaming any field.
 */
export function ensureDescriptions(
  schema: JsonSchemaObject,
  category: string,
): EnsureDescriptionsResult {
  const inferredDescriptions: string[] = [];

  function walkObject(node: JsonSchemaObject, pointerPrefix: string, isRoot: boolean): JsonSchemaObject {
    const copy: JsonSchemaObject = { ...node };

    if (isRoot) {
      if (!copy.$schema) copy.$schema = JSON_SCHEMA_DRAFT;

      if (!copy.type) copy.type = "object";

      if (!isStringValue(copy.description) || copy.description.trim().length === 0) {
        copy.description = inferCategoryDescription(category);
        inferredDescriptions.push("/description");
      }
    }

    if (copy.properties) {
      const nextProps: Record<string, JsonSchemaObject> = {};

      for (const [fieldName, rawProp] of Object.entries(copy.properties)) {
        const escaped = fieldName.replace(/~/gu, "~0").replace(/\//gu, "~1");
        const propPointer = `${pointerPrefix}/properties/${escaped}`;
        let prop = walkObject(rawProp, propPointer, false);

        if (!isStringValue(prop.description) || prop.description.trim().length === 0) {
          prop = {
            ...prop,
            description: inferFieldDescription(fieldName),
          };
          inferredDescriptions.push(propPointer);
        }

        prop = maybeAnnotateMoney(prop);
        nextProps[fieldName] = prop;
      }

      copy.properties = nextProps;
    }

    if (copy.items) {
      copy.items = walkObject(copy.items, `${pointerPrefix}/items`, false);
    }

    if (Array.isArray(copy.anyOf)) {
      copy.anyOf = copy.anyOf.map((branch, index) =>
        walkObject(branch, `${pointerPrefix}/anyOf/${index}`, false),
      );
    }

    return copy;
  }

  const normalized = walkObject(schema, "", true);

  return { schema: normalized, inferredDescriptions };
}

export function cleanJsDocComment(raw: string): string {
  const lines = raw
    .replace(/^\/\*\*?/u, "")
    .replace(/\*\/$/u, "")
    .split(/\r?\n/u)
    .map((line) => line.replace(/^\s*\*?\s?/u, "").trim())
    .filter((line) => line.length > 0 && !line.startsWith("@"));

  return lines.join(" ").replace(/\s+/gu, " ").trim();
}

export function parseEnvFile(content: string): Map<string, string> {
  return parseDotEnv(content);
}

export function loadLocalEnv(
  cwd: string,
  env?: Record<string, string | undefined>,
): Map<string, string> {
  return readMergedEnv(cwd, env);
}

export function findMatchingDelimiter(source: string, openIndex: number, openChar: string, closeChar: string): number {
  let depth = 0;
  let index = openIndex;

  while (index < source.length) {
    const ch = source[index];

    if (ch === "'" || ch === '"' || ch === "`") {
      index = skipStringLiteral(source, index);
      continue;
    }

    if (ch === "/" && source[index + 1] === "/") {
      const nl = source.indexOf("\n", index + 2);
      index = nl === -1 ? source.length : nl + 1;
      continue;
    }

    if (ch === "/" && source[index + 1] === "*") {
      const end = source.indexOf("*/", index + 2);
      index = end === -1 ? source.length : end + 2;
      continue;
    }

    if (ch === openChar) {
      depth += 1;
    } else if (ch === closeChar) {
      depth -= 1;

      if (depth === 0) return index;
    }

    index += 1;
  }

  return -1;
}

export function skipStringLiteral(source: string, start: number): number {
  const quote = source[start];
  let index = start + 1;

  while (index < source.length) {
    const ch = source[index];

    if (ch === "\\") {
      index += 2;
      continue;
    }

    if (quote === "`" && ch === "$" && source[index + 1] === "{") {
      const endExpr = findMatchingDelimiter(source, index + 1, "{", "}");

      if (endExpr === -1) return source.length;

      index = endExpr + 1;
      continue;
    }

    if (ch === quote) {
      return index + 1;
    }

    index += 1;
  }

  return source.length;
}

export function parseStringLiteral(raw: string): string | null {
  const trimmed = raw.trim();

  if (trimmed.length < 2) return null;

  const quote = trimmed[0];

  if ((quote !== '"' && quote !== "'" && quote !== "`") || trimmed[trimmed.length - 1] !== quote) {
    return null;
  }

  let out = "";
  let index = 1;

  while (index < trimmed.length - 1) {
    const ch = trimmed[index];

    if (ch === "\\" && index + 1 < trimmed.length - 1) {
      const next = trimmed[index + 1];

      if (next === "n") out += "\n";
      else if (next === "r") out += "\r";
      else if (next === "t") out += "\t";
      else out += next;

      index += 2;
      continue;
    }

    out += ch;
    index += 1;
  }

  return out;
}

export function splitTopLevel(input: string, separator: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let angleDepth = 0;
  let index = 0;

  while (index < input.length) {
    const ch = input[index];

    if (ch === "'" || ch === '"' || ch === "`") {
      index = skipStringLiteral(input, index);
      continue;
    }

    if (ch === "/" && input[index + 1] === "/") {
      const nl = input.indexOf("\n", index + 2);
      index = nl === -1 ? input.length : nl + 1;
      continue;
    }

    if (ch === "/" && input[index + 1] === "*") {
      const end = input.indexOf("*/", index + 2);
      index = end === -1 ? input.length : end + 2;
      continue;
    }

    if (ch === "{") braceDepth += 1;
    else if (ch === "}") braceDepth -= 1;
    else if (ch === "(") parenDepth += 1;
    else if (ch === ")") parenDepth -= 1;
    else if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth -= 1;
    else if (ch === "<") angleDepth += 1;
    else if (ch === ">" && input[index - 1] !== "=") angleDepth = Math.max(0, angleDepth - 1);
    else if (
      ch === separator &&
      braceDepth === 0 &&
      parenDepth === 0 &&
      bracketDepth === 0 &&
      angleDepth === 0
    ) {
      parts.push(input.slice(start, index));
      start = index + 1;
    }

    index += 1;
  }

  parts.push(input.slice(start));

  return parts;
}

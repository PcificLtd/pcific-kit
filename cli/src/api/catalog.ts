import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type ApiJsonValue =
  | string
  | number
  | boolean
  | null
  | ApiJsonValue[]
  | { [key: string]: ApiJsonValue };

export type ApiJsonObject = { [key: string]: ApiJsonValue };

export type HttpMethod = "GET" | "POST" | "PUT" | "DELETE" | "PATCH";

export interface JsonSchema {
  type?: string | string[];
  description?: string;
  enum?: ApiJsonValue[];
  const?: ApiJsonValue;
  default?: ApiJsonValue;
  example?: ApiJsonValue;
  examples?: ApiJsonValue[];
  format?: string;
  properties?: { [key: string]: JsonSchema };
  required?: string[];
  items?: JsonSchema;
  additionalProperties?: boolean | JsonSchema;
  oneOf?: JsonSchema[];
  anyOf?: JsonSchema[];
  allOf?: JsonSchema[];
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  $ref?: string;
  $circularRef?: string;
}

export interface OpenApiParameter {
  name: string;
  in: "path" | "query" | "header" | "cookie";
  required: boolean;
  description: string;
  schema?: JsonSchema;
}

export interface OpenApiOperation {
  operationId: string;
  method: HttpMethod;
  path: string;
  summary: string;
  description: string;
  tags: string[];
  parameters: OpenApiParameter[];
  requestBodyContentTypes: string[];
  requestBodyRequired: boolean;
  requestBodySchema?: JsonSchema;
  exampleBody?: ApiJsonValue;
  idempotent: boolean;
  bodyPropertyNames: string[];
}

export interface OpenApiCatalog {
  title: string;
  version: string;
  serverUrl: string;
  specPath: string;
  tags: string[];
  operations: OpenApiOperation[];
  byOperationId: Map<string, OpenApiOperation>;
  byMethodPath: Map<string, OpenApiOperation>;
}

export interface LoadOpenApiCatalogOptions {
  openapiPath?: string;
  spec?: ApiJsonObject;
}

export interface OpenApiSearchResult {
  operation: OpenApiOperation;
  score: number;
  matchedIn: string[];
}

const HTTP_METHODS: readonly { lower: Lowercase<HttpMethod>; upper: HttpMethod }[] = [
  { lower: "get", upper: "GET" },
  { lower: "post", upper: "POST" },
  { lower: "put", upper: "PUT" },
  { lower: "delete", upper: "DELETE" },
  { lower: "patch", upper: "PATCH" },
];

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function isJsonObject(value: ApiJsonValue | undefined): value is ApiJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isJsonString(value: ApiJsonValue | undefined): value is string {
  return typeof value === "string";
}

export function isJsonNumber(value: ApiJsonValue | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isJsonBoolean(value: ApiJsonValue | undefined): value is boolean {
  return typeof value === "boolean";
}

function isStringArray(value: ApiJsonValue | undefined): value is string[] {
  return Array.isArray(value) && value.every((entry) => isJsonString(entry));
}

function decodePointerSegment(segment: string): string {
  return segment.replace(/~1/g, "/").replace(/~0/g, "~");
}

function lookupLocalRef(spec: ApiJsonObject, ref: string): ApiJsonValue | undefined {
  if (!ref.startsWith("#/")) {
    return undefined;
  }

  const parts = ref.slice(2).split("/").map(decodePointerSegment);
  let current: ApiJsonValue | undefined = spec;

  for (const part of parts) {
    if (!isJsonObject(current) || !(part in current)) {
      return undefined;
    }

    current = current[part];
  }

  return current;
}

function applyKnownSchemaFields(
  spec: ApiJsonObject,
  raw: ApiJsonObject,
  seen: Set<string>,
  depth: number,
): JsonSchema {
  const out: JsonSchema = {};

  if (isJsonString(raw.type) || isStringArray(raw.type)) {
    out.type = raw.type;
  }

  if (isJsonString(raw.description)) {
    out.description = raw.description;
  }

  if (Array.isArray(raw.enum)) {
    out.enum = raw.enum;
  }

  if (raw.const !== undefined) {
    out.const = raw.const;
  }

  if (raw.default !== undefined) {
    out.default = raw.default;
  }

  if (raw.example !== undefined) {
    out.example = raw.example;
  }

  if (Array.isArray(raw.examples)) {
    out.examples = raw.examples;
  }

  if (isJsonString(raw.format)) {
    out.format = raw.format;
  }

  if (isStringArray(raw.required)) {
    out.required = raw.required;
  }

  if (isJsonNumber(raw.minLength)) {
    out.minLength = raw.minLength;
  }

  if (isJsonNumber(raw.maxLength)) {
    out.maxLength = raw.maxLength;
  }

  if (isJsonNumber(raw.minimum)) {
    out.minimum = raw.minimum;
  }

  if (isJsonNumber(raw.maximum)) {
    out.maximum = raw.maximum;
  }

  if (isJsonNumber(raw.minItems)) {
    out.minItems = raw.minItems;
  }

  if (isJsonNumber(raw.maxItems)) {
    out.maxItems = raw.maxItems;
  }

  if (isJsonObject(raw.properties)) {
    const resolvedProps: { [key: string]: JsonSchema } = {};

    for (const [propName, propSchema] of Object.entries(raw.properties)) {
      const resolvedProp = resolveJsonSchemaRef(spec, propSchema, seen, depth + 1);

      if (resolvedProp) {
        resolvedProps[propName] = resolvedProp;
      }
    }

    out.properties = resolvedProps;
  }

  if (isJsonObject(raw.items)) {
    out.items = resolveJsonSchemaRef(spec, raw.items, seen, depth + 1);
  }

  if (isJsonBoolean(raw.additionalProperties)) {
    out.additionalProperties = raw.additionalProperties;
  } else if (isJsonObject(raw.additionalProperties)) {
    out.additionalProperties = resolveJsonSchemaRef(spec, raw.additionalProperties, seen, depth + 1);
  }

  if (Array.isArray(raw.oneOf)) {
    out.oneOf = raw.oneOf
      .map((entry) => resolveJsonSchemaRef(spec, entry, seen, depth + 1))
      .filter((entry): entry is JsonSchema => entry !== undefined);
  }

  if (Array.isArray(raw.anyOf)) {
    out.anyOf = raw.anyOf
      .map((entry) => resolveJsonSchemaRef(spec, entry, seen, depth + 1))
      .filter((entry): entry is JsonSchema => entry !== undefined);
  }

  if (Array.isArray(raw.allOf)) {
    out.allOf = raw.allOf
      .map((entry) => resolveJsonSchemaRef(spec, entry, seen, depth + 1))
      .filter((entry): entry is JsonSchema => entry !== undefined);
  }

  if (Array.isArray(out.allOf) && out.allOf.length > 0 && !out.properties) {
    const mergedProps: { [key: string]: JsonSchema } = {};
    const mergedRequired = new Set<string>(out.required ?? []);

    for (const branch of out.allOf) {
      if (branch.properties) {
        Object.assign(mergedProps, branch.properties);
      }

      if (branch.required) {
        for (const req of branch.required) {
          mergedRequired.add(req);
        }
      }
    }

    if (Object.keys(mergedProps).length > 0) {
      out.type = out.type ?? "object";
      out.properties = mergedProps;

      if (mergedRequired.size > 0) {
        out.required = [...mergedRequired];
      }
    }
  }

  return out;
}

export function resolveJsonSchemaRef(
  spec: ApiJsonObject,
  schema: ApiJsonValue | undefined,
  seen: Set<string> = new Set(),
  depth = 0,
): JsonSchema | undefined {
  if (!isJsonObject(schema)) {
    return undefined;
  }

  if (depth > 24) {
    return { type: "object", description: "Nested schema truncated for display." };
  }

  if (isJsonString(schema.$ref)) {
    const ref = schema.$ref;

    if (seen.has(ref)) {
      return {
        type: "object",
        $circularRef: ref,
        description: isJsonString(schema.description)
          ? schema.description
          : `Circular reference to ${ref}.`,
      };
    }

    const target = lookupLocalRef(spec, ref);

    if (!isJsonObject(target)) {
      const unresolved: JsonSchema = { type: "object", $ref: ref };

      if (isJsonString(schema.description)) {
        unresolved.description = schema.description;
      }

      return unresolved;
    }

    const nextSeen = new Set(seen);
    nextSeen.add(ref);
    const resolvedTarget = resolveJsonSchemaRef(spec, target, nextSeen, depth + 1) ?? {};
    const siblings = applyKnownSchemaFields(spec, schema, nextSeen, depth + 1);

    return {
      ...resolvedTarget,
      ...siblings,
    };
  }

  return applyKnownSchemaFields(spec, schema, seen, depth);
}

function resolveParameter(
  spec: ApiJsonObject,
  raw: ApiJsonValue | undefined,
): OpenApiParameter | undefined {
  if (!isJsonObject(raw)) {
    return undefined;
  }

  let param = raw;

  if (isJsonString(raw.$ref)) {
    const lookedUp = lookupLocalRef(spec, raw.$ref);

    if (!isJsonObject(lookedUp)) {
      return undefined;
    }

    param = { ...lookedUp, ...raw };
  }

  const name = isJsonString(param.name) ? param.name : "";
  const location = param.in;

  if (
    !name ||
    (location !== "path" && location !== "query" && location !== "header" && location !== "cookie")
  ) {
    return undefined;
  }

  return {
    name,
    in: location,
    required: location === "path" ? true : Boolean(param.required),
    description: isJsonString(param.description) ? param.description : "",
    schema: resolveJsonSchemaRef(spec, param.schema),
  };
}

function collectPropertyNames(schema: JsonSchema | undefined, into: Set<string>, depth = 0): void {
  if (!schema || depth > 5) {
    return;
  }

  if (schema.properties) {
    for (const [key, propSchema] of Object.entries(schema.properties)) {
      into.add(key);
      collectPropertyNames(propSchema, into, depth + 1);
    }
  }

  if (schema.items) {
    collectPropertyNames(schema.items, into, depth + 1);
  }

  for (const branchKey of ["oneOf", "anyOf", "allOf"] as const) {
    const branches = schema[branchKey];

    if (Array.isArray(branches)) {
      for (const branch of branches) {
        collectPropertyNames(branch, into, depth + 1);
      }
    }
  }
}

function primarySchemaType(schema: JsonSchema): string | undefined {
  if (isJsonString(schema.type)) {
    return schema.type;
  }

  if (Array.isArray(schema.type)) {
    return schema.type.find((t) => t !== "null") ?? schema.type[0];
  }

  if (schema.properties) {
    return "object";
  }

  if (schema.items) {
    return "array";
  }

  return undefined;
}

function buildExampleValue(schema: JsonSchema | undefined, depth = 0): ApiJsonValue | undefined {
  if (!schema || depth > 4 || schema.$circularRef) {
    return undefined;
  }

  if (schema.example !== undefined) {
    return schema.example;
  }

  if (Array.isArray(schema.examples) && schema.examples.length > 0) {
    return schema.examples[0];
  }

  if (schema.const !== undefined) {
    return schema.const;
  }

  if (schema.default !== undefined) {
    return schema.default;
  }

  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return schema.enum[0];
  }

  if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    return buildExampleValue(schema.oneOf[0], depth + 1);
  }

  if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
    return buildExampleValue(schema.anyOf[0], depth + 1);
  }

  const type = primarySchemaType(schema);

  if (type === "object") {
    const out: ApiJsonObject = {};
    const props = schema.properties ?? {};
    const requiredSet = new Set(schema.required ?? []);
    const keys = Object.keys(props);

    const orderedKeys = [
      ...keys.filter((k) => requiredSet.has(k)),
      ...keys.filter((k) => !requiredSet.has(k)),
    ];

    const selectedKeys =
      requiredSet.size > 0
        ? orderedKeys.slice(0, Math.max(requiredSet.size, 4))
        : orderedKeys.slice(0, 4);

    for (const key of selectedKeys) {
      const value = buildExampleValue(props[key], depth + 1);

      if (value !== undefined) {
        out[key] = value;
      }
    }

    return out;
  }

  if (type === "array") {
    const itemExample = buildExampleValue(schema.items, depth + 1);

    return itemExample !== undefined ? [itemExample] : [];
  }

  if (type === "boolean") {
    return true;
  }

  if (type === "integer" || type === "number") {
    if (isJsonNumber(schema.minimum)) {
      return schema.minimum;
    }

    return type === "integer" ? 1 : 0.5;
  }

  if (type === "string") {
    if (schema.format === "uri" || schema.format === "url") {
      return "https://example.com";
    }

    if (schema.format === "date") {
      return "2026-01-01";
    }

    if (schema.format === "date-time") {
      return "2026-01-01T00:00:00Z";
    }

    return "example";
  }

  if (type === "null") {
    return null;
  }

  return undefined;
}

export function resolveOpenApiSpecPath(overridePath?: string): string {
  const candidates = [
    overridePath,
    path.resolve(__dirname, "../templates/openapi.json"),
    path.resolve(__dirname, "../../templates/openapi.json"),
    path.resolve(__dirname, "../../../openapi/openapi.json"),
    path.resolve(__dirname, "../../openapi/openapi.json"),
    path.resolve(process.cwd(), "packages/pcific-kit/openapi/openapi.json"),
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Could not find PCIFIC OpenAPI spec. Checked: ${candidates.join(", ")}. Pass openapiPath or rebuild templates.`,
  );
}

export function loadOpenApiCatalog(options: LoadOpenApiCatalogOptions = {}): OpenApiCatalog {
  let specPath = options.openapiPath ?? "<inline>";
  let spec: ApiJsonObject;

  if (options.spec) {
    spec = options.spec;
  } else {
    specPath = resolveOpenApiSpecPath(options.openapiPath);
    const raw = readFileSync(specPath, "utf8");
    // SAFETY: JSON.parse returns JSON values matching ApiJsonValue.
    const parsed = JSON.parse(raw) as ApiJsonValue;

    if (!isJsonObject(parsed)) {
      throw new Error(`Invalid OpenAPI document at ${specPath}: expected a JSON object.`);
    }

    spec = parsed;
  }

  const info = isJsonObject(spec.info) ? spec.info : {};
  const title = isJsonString(info.title) ? info.title : "PCIFIC API";
  const version = isJsonString(info.version) ? info.version : "1";
  const servers = Array.isArray(spec.servers) ? spec.servers : [];
  let serverUrl = "https://business.pcific.ai";

  for (const entry of servers) {
    if (isJsonObject(entry) && isJsonString(entry.url)) {
      serverUrl = entry.url;
      break;
    }
  }

  const paths = isJsonObject(spec.paths) ? spec.paths : {};
  const operations: OpenApiOperation[] = [];
  const byOperationId = new Map<string, OpenApiOperation>();
  const byMethodPath = new Map<string, OpenApiOperation>();
  const tagSet = new Set<string>();

  for (const [routePath, pathItem] of Object.entries(paths)) {
    if (!isJsonObject(pathItem)) {
      continue;
    }

    const pathLevelParams = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];

    for (const methodEntry of HTTP_METHODS) {
      const rawOp = pathItem[methodEntry.lower];

      if (!isJsonObject(rawOp)) {
        continue;
      }

      const method = methodEntry.upper;

      const operationId =
        isJsonString(rawOp.operationId) && rawOp.operationId.trim()
          ? rawOp.operationId.trim()
          : `${methodEntry.lower}-${routePath.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

      const rawParams = [
        ...pathLevelParams,
        ...(Array.isArray(rawOp.parameters) ? rawOp.parameters : []),
      ];

      const paramMap = new Map<string, OpenApiParameter>();

      for (const rawParam of rawParams) {
        const resolved = resolveParameter(spec, rawParam);

        if (resolved) {
          paramMap.set(`${resolved.in}:${resolved.name}`, resolved);
        }
      }

      const parameters = [...paramMap.values()];

      let requestBodyObj: ApiJsonObject | undefined;

      if (isJsonObject(rawOp.requestBody)) {
        if (isJsonString(rawOp.requestBody.$ref)) {
          const lookedUp = lookupLocalRef(spec, rawOp.requestBody.$ref);

          if (isJsonObject(lookedUp)) {
            requestBodyObj = lookedUp;
          }
        } else {
          requestBodyObj = rawOp.requestBody;
        }
      }

      const content =
        requestBodyObj && isJsonObject(requestBodyObj.content) ? requestBodyObj.content : undefined;

      const requestBodyContentTypes = content ? Object.keys(content) : [];
      const requestBodyRequired = Boolean(requestBodyObj?.required);

      let requestBodySchema: JsonSchema | undefined;

      if (content) {
        const firstType = requestBodyContentTypes[0];
        const jsonEntry = content["application/json"];
        const fallbackEntry = firstType ? content[firstType] : undefined;

        const preferredContent = isJsonObject(jsonEntry)
          ? jsonEntry
          : isJsonObject(fallbackEntry)
            ? fallbackEntry
            : undefined;

        if (preferredContent && isJsonObject(preferredContent.schema)) {
          requestBodySchema = resolveJsonSchemaRef(spec, preferredContent.schema);
        }
      }

      const bodyPropertyNameSet = new Set<string>();
      collectPropertyNames(requestBodySchema, bodyPropertyNameSet);

      const tags = Array.isArray(rawOp.tags)
        ? rawOp.tags.filter((t): t is string => isJsonString(t))
        : [];

      for (const tag of tags) {
        tagSet.add(tag);
      }

      const hasIdempotencyHeader = parameters.some(
        (p) => p.in === "header" && p.name.toLowerCase() === "idempotency-key",
      );

      const idempotent = hasIdempotencyHeader || method !== "GET";

      const operation: OpenApiOperation = {
        operationId,
        method,
        path: routePath,
        summary: isJsonString(rawOp.summary) ? rawOp.summary : "",
        description: isJsonString(rawOp.description) ? rawOp.description : "",
        tags,
        parameters,
        requestBodyContentTypes,
        requestBodyRequired,
        requestBodySchema,
        exampleBody: requestBodySchema ? buildExampleValue(requestBodySchema) : undefined,
        idempotent,
        bodyPropertyNames: [...bodyPropertyNameSet],
      };

      operations.push(operation);
      byOperationId.set(operationId.toLowerCase(), operation);
      byMethodPath.set(`${method} ${routePath.toLowerCase()}`, operation);
    }
  }

  return {
    title,
    version,
    serverUrl,
    specPath,
    tags: [...tagSet],
    operations,
    byOperationId,
    byMethodPath,
  };
}

export function findOperation(
  catalog: OpenApiCatalog,
  idOrMethodPath: string,
): OpenApiOperation | undefined {
  const trimmed = idOrMethodPath.trim();

  if (!trimmed) {
    return undefined;
  }

  const direct = catalog.byOperationId.get(trimmed.toLowerCase());

  if (direct) {
    return direct;
  }

  const methodPathMatch = /^(GET|POST|PUT|DELETE|PATCH)\s+(.+)$/i.exec(trimmed);

  if (methodPathMatch) {
    const method = methodPathMatch[1]!.toUpperCase();
    let routePath = methodPathMatch[2]!.trim().toLowerCase();

    if (!routePath.startsWith("/")) {
      routePath = `/${routePath}`;
    }

    const exact = catalog.byMethodPath.get(`${method} ${routePath}`);

    if (exact) {
      return exact;
    }

    if (!routePath.startsWith("/api/v1/") && !routePath.startsWith("/api/")) {
      const prefixed = catalog.byMethodPath.get(`${method} /api/v1${routePath}`);

      if (prefixed) {
        return prefixed;
      }
    }
  }

  const normalizedPath = trimmed.startsWith("/")
    ? trimmed.toLowerCase()
    : `/${trimmed.toLowerCase()}`;

  const pathMatches = catalog.operations.filter(
    (op) =>
      op.path.toLowerCase() === normalizedPath ||
      op.path.toLowerCase() === `/api/v1${normalizedPath}`,
  );

  if (pathMatches.length === 1) {
    return pathMatches[0];
  }

  return undefined;
}

function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

export function searchOperations(
  catalog: OpenApiCatalog,
  query: string,
  limit = 10,
): OpenApiSearchResult[] {
  const trimmed = query.trim();
  const maxResults = Math.max(1, limit);

  if (!trimmed) {
    return catalog.operations.slice(0, maxResults).map((operation) => ({
      operation,
      score: 1,
      matchedIn: [],
    }));
  }

  const normalizedQuery = trimmed.toLowerCase();
  const tokens = tokenize(trimmed);

  if (tokens.length === 0) {
    return [];
  }

  const results: OpenApiSearchResult[] = [];

  for (const op of catalog.operations) {
    const idLower = op.operationId.toLowerCase();
    const idTokens = tokenize(op.operationId);
    const pathLower = op.path.toLowerCase();
    const pathTokens = tokenize(op.path);
    const summaryLower = op.summary.toLowerCase();
    const descLower = op.description.toLowerCase();
    const tagsLower = op.tags.map((t) => t.toLowerCase());
    const bodyPropsLower = op.bodyPropertyNames.map((p) => p.toLowerCase());

    let score = 0;
    const matchedInSet = new Set<string>();
    let matchedTokenCount = 0;

    if (idLower === normalizedQuery) {
      score += 120;
      matchedInSet.add("operationId");
    } else if (idLower.includes(normalizedQuery)) {
      score += 55;
      matchedInSet.add("operationId");
    }

    const hyphenPhrase = tokens.join("-");

    if (tokens.length > 1 && idLower.includes(hyphenPhrase)) {
      score += 50;
      matchedInSet.add("operationId");
    }

    if (tokens.length > 1 && pathLower.includes(tokens.join("/"))) {
      score += 45;
      matchedInSet.add("path");
    }

    if (tokens.length > 1 && pathLower.includes(hyphenPhrase)) {
      score += 45;
      matchedInSet.add("path");
    }

    if (tokens.length > 1 && summaryLower.includes(normalizedQuery)) {
      score += 30;
      matchedInSet.add("summary");
    }

    if (
      tokens.length > 1 &&
      tagsLower.some((tag) => tag === normalizedQuery || tag.includes(normalizedQuery))
    ) {
      score += 28;
      matchedInSet.add("tags");
    }

    for (const token of tokens) {
      let tokenMatched = false;

      if (idTokens.includes(token)) {
        score += 24;
        matchedInSet.add("operationId");
        tokenMatched = true;
      } else if (idLower.includes(token)) {
        score += 14;
        matchedInSet.add("operationId");
        tokenMatched = true;
      }

      if (pathTokens.includes(token)) {
        score += 20;
        matchedInSet.add("path");
        tokenMatched = true;
      } else if (pathLower.includes(token)) {
        score += 11;
        matchedInSet.add("path");
        tokenMatched = true;
      }

      if (tagsLower.some((tag) => tokenize(tag).includes(token))) {
        score += 12;
        matchedInSet.add("tags");
        tokenMatched = true;
      }

      if (summaryLower.includes(token)) {
        score += 9;
        matchedInSet.add("summary");
        tokenMatched = true;
      }

      if (bodyPropsLower.some((prop) => prop === token || prop.includes(token))) {
        score += 8;
        matchedInSet.add("body");
        tokenMatched = true;
      }

      if (descLower.includes(token)) {
        score += 4;
        matchedInSet.add("description");
        tokenMatched = true;
      }

      if (tokenMatched) {
        matchedTokenCount += 1;
      }
    }

    if (score === 0) {
      continue;
    }

    if (matchedTokenCount === tokens.length) {
      score += 35 * tokens.length;
    } else if (tokens.length > 1) {
      score = Math.round(score * (matchedTokenCount / tokens.length));
    }

    results.push({
      operation: op,
      score,
      matchedIn: [...matchedInSet],
    });
  }

  results.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }

    return a.operation.operationId.localeCompare(b.operation.operationId);
  });

  return results.slice(0, maxResults);
}

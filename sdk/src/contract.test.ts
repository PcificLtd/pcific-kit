import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPcificClient, type JsonObject, type JsonValue } from "./index.js";
import { isJsonObject, parseJsonValue } from "./json.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const KIT_ROOT = path.resolve(__dirname, "../..");

const README_PATH = path.join(KIT_ROOT, "README.md");

const OPENAPI_PATH = path.join(KIT_ROOT, "openapi/openapi.json");

interface OpenApiSchema {
  type?: string | string[];
  properties?: Record<string, OpenApiSchema>;
  additionalProperties?: boolean | OpenApiSchema;
  items?: OpenApiSchema;
}

interface OpenApiOperation {
  parameters?: Array<{ name: string; in: string }>;
  requestBody?: {
    content?: Record<string, { schema?: OpenApiSchema }>;
  };
}

interface OpenApiSpec {
  paths: Record<string, Record<string, OpenApiOperation>>;
}

function isSchemaObject(value: boolean | OpenApiSchema | undefined): value is OpenApiSchema {
  return typeof value === "object" && value !== null;
}

function loadOpenApiSpec(): OpenApiSpec {
  // SAFETY: packages/pcific-kit/openapi/openapi.json is PCIFIC's generated OpenAPI 3.1 contract document.
  return JSON.parse(fs.readFileSync(OPENAPI_PATH, "utf8")) as OpenApiSpec;
}

function matchPathTemplate(spec: OpenApiSpec, pathname: string): string | null {
  if (spec.paths[pathname]) return pathname;

  for (const template of Object.keys(spec.paths)) {
    const regexStr = `^${template.replaceAll(/\{[^}]+\}/gu, "[^/]+")}$`;

    if (new RegExp(regexStr, "u").test(pathname)) {
      return template;
    }
  }

  return null;
}

function validateJsonFieldsAgainstSchema(
  value: JsonValue,
  schema: OpenApiSchema | undefined,
  location: string,
  violations: string[],
): void {
  if (!schema || !isJsonObject(value)) {
    return;
  }

  if (schema.additionalProperties === true || isSchemaObject(schema.additionalProperties)) {
    return;
  }

  if (!schema.properties) {
    return;
  }

  const allowed = new Set(Object.keys(schema.properties));

  for (const [key, nestedValue] of Object.entries(value)) {
    if (!allowed.has(key)) {
      violations.push(`Unknown field ${location}.${key}`);
      continue;
    }

    validateJsonFieldsAgainstSchema(nestedValue, schema.properties[key], `${location}.${key}`, violations);
  }
}

describe("README quickstart contract check", () => {
  it("typechecks the README 10-line quickstart cleanly against @pcific/sdk with zero invalid fields", () => {
    const readme = fs.readFileSync(README_PATH, "utf8");
    const match = /```ts\n([\s\S]*?)```/u.exec(readme);
    expect(match).not.toBeNull();
    const snippet = match![1]!;

    // Must not contain the invalid `role: "buyer"` property on MessageCheckSender
    expect(snippet).not.toContain('role: "buyer"');

    // Typecheck the extracted snippet against src/index.ts using TypeScript compiler API
    const virtualFile = path.join(__dirname, "__readme_quickstart_check__.ts");
    const rewritten = snippet.replace('"@pcific/sdk"', '"./index.js"');

    const compilerOptions: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    };

    const host = ts.createCompilerHost(compilerOptions);
    const originalGetSourceFile = host.getSourceFile.bind(host);
    const originalFileExists = host.fileExists.bind(host);

    host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
      if (path.resolve(fileName) === path.resolve(virtualFile)) {
        return ts.createSourceFile(fileName, `${rewritten}\nexport {};\n`, languageVersion);
      }

      return originalGetSourceFile(fileName, languageVersion, onError, shouldCreate);
    };

    host.fileExists = (fileName) => {
      if (path.resolve(fileName) === path.resolve(virtualFile)) return true;

      return originalFileExists(fileName);
    };

    const program = ts.createProgram([virtualFile], compilerOptions, host);

    const diagnostics = ts
      .getPreEmitDiagnostics(program)
      .filter((d) => d.file && path.resolve(d.file.fileName) === path.resolve(virtualFile));

    const formatted = diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
    expect(formatted).toEqual([]);
  });
});

describe("Offline OpenAPI contract server", () => {
  const spec = loadOpenApiSpec();
  const violations: string[] = [];
  const recordedCalls: string[] = [];
  let server: http.Server;
  let baseUrl = "";

  beforeAll(async () => {
    server = http.createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const method = (req.method ?? "GET").toLowerCase();
      recordedCalls.push(`${method.toUpperCase()} ${url.pathname}`);

      const chunks: Buffer[] = [];

      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }

      const rawBody = Buffer.concat(chunks);
      const template = matchPathTemplate(spec, url.pathname);

      if (!template) {
        violations.push(`Unmatched path: ${method.toUpperCase()} ${url.pathname}`);
      } else {
        const op = spec.paths[template]?.[method];

        if (!op) {
          violations.push(`Method ${method.toUpperCase()} not defined in OpenAPI for ${template}`);
        } else {
          const allowedQuery = new Set(
            (op.parameters ?? []).filter((p) => p.in === "query").map((p) => p.name),
          );

          for (const key of url.searchParams.keys()) {
            if (!allowedQuery.has(key)) {
              violations.push(`Unknown query param "${key}" on ${method.toUpperCase()} ${template}`);
            }
          }

          const contentType = req.headers["content-type"] ?? "";

          if (contentType.includes("application/json") && rawBody.length > 0) {
            const parsed = parseJsonValue(rawBody.toString("utf8"));
            const jsonSchema = op.requestBody?.content?.["application/json"]?.schema;
            validateJsonFieldsAgainstSchema(parsed, jsonSchema, `${method.toUpperCase()} ${template}`, violations);
          }
        }
      }

      if (method === "delete") {
        res.writeHead(204);
        res.end();

        return;
      }

      if (url.pathname.endsWith("/pdf")) {
        res.writeHead(200, { "content-type": "application/pdf" });
        res.end(Buffer.from("%PDF-1.4"));

        return;
      }

      if (req.headers.accept === "text/event-stream") {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end('event: done\ndata: {"id":"id-1","runId":"id-1","reviewId":"id-1","status":"done"}\n\n');

        return;
      }

      const payload: JsonObject = {
        id: "id-1",
        runId: "id-1",
        reviewId: "id-1",
        status: "done",
        verdict: "allow",
        maskedText: "Hello",
        catalogue: { enabled: true, status: "ready", version: 1, entryCount: 1, lastUpdatedAt: null },
        categories: [],
        endpoints: [],
        deletedEndpoints: [],
        eventTypes: [],
        images: [{ id: "img-1", width: 100, height: 100, preview: "p", listing: { url: "u", format: "webp" }, expiresAt: "2026-12-02T00:00:00Z", fileName: "a.jpg" }],
        keys: [],
      };

      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(payload));
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });

    // SAFETY: server is listening on a TCP loopback port, so server.address() returns an AddressInfo object.
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("validates every SDK namespace request against packages/pcific-kit/openapi/openapi.json", async () => {
    const client = createPcificClient({
      apiKey: "pcific_test_contract",
      baseUrl,
      testAiStub: true,
    });

    await client.images.upload([{ data: new Uint8Array([0xff, 0xd8, 0xff]), filename: "a.jpg", contentType: "image/jpeg" }]);
    await client.images.get("img-1");
    await client.images.delete("img-1");

    await client.orbit.createListing({ notes: "iPhone 13 128GB", category: "Phones" });
    await client.orbit.getListing("run-1");
    await client.orbit.answerQuestions("run-1", [{ id: "q1", answer: "128GB" }]);
    await client.orbit.retry("run-1");
    await client.orbit.cancel("run-1");
    await client.orbit.publish("run-1");
    await client.orbit.check("run-1");
    await client.orbit.submitEdits("run-1", { title: "iPhone 13" });
    await client.orbit.chat("run-1", { message: "Shorten title" });
    await client.orbit.reportOutcome("run-1", { event: "published" });
    await client.orbit.getSettings();
    await client.orbit.updateSettings({ pricing: true });

    await client.safeguard.createReview({ category: "Phones", listing: { title: "iPhone 13" } });
    await client.safeguard.getReview("rev-1");
    await client.safeguard.answerQuestions("rev-1", [{ id: "q1", answer: "Yes" }]);
    await client.safeguard.retry("rev-1");
    await client.safeguard.getSettings();
    await client.safeguard.updateSettings({ enabled: true });

    await client.askPcific.ask({ question: "Return policy?" });
    await client.askPcific.getSettings();
    await client.askPcific.updateSettings({ enabled: true });

    await client.pixelTrace.createCapture({ listingId: "l-1" });
    await client.pixelTrace.getCapture("cap-1");
    await client.pixelTrace.completeCapture("cap-1", { listingUrl: "https://shop.example/1" });
    await client.pixelTrace.retractCapture("cap-1");
    await client.pixelTrace.checkPhoto({ data: new Uint8Array([0xff, 0xd8, 0xff]), contentType: "image/jpeg" });
    await client.pixelTrace.getCertificate("PCF-IMG-AAA-BBB");
    await client.pixelTrace.getJwks();

    await client.messageCheck.check({
      conversationId: "conv_8812",
      text: "Can you send me your WhatsApp number?",
      sender: { id: "buyer_42" },
    });
    await client.messageCheck.present({ conversationId: "conv_8812", messages: [{ id: "m1", text: "Hi" }] });
    await client.messageCheck.verifyReceiptOnline({ receipt: "mcr1.x", text: "Hi" });
    await client.messageCheck.getPolicy();
    await client.messageCheck.updatePolicy({ shadowMode: true });
    await client.messageCheck.listFlags({ verdict: "block", limit: 10 });
    await client.messageCheck.reviewFlag("flag-1", "correct");

    await client.disputePack.pushListing({ listingRef: "sku-1", listing: { title: "iPhone 13" } });
    await client.disputePack.captureListing({ listingRef: "sku-1", url: "https://shop.example/1" });
    await client.disputePack.recordSale({
      listingRef: "sku-1",
      buyerId: "b1",
      orderId: "o1",
      soldAt: "2026-12-01T00:00:00Z",
      price: { amount: 25000, currency: "GBP" },
    });
    await client.disputePack.recordMessage({
      listingRef: "sku-1",
      buyerId: "b1",
      role: "buyer",
      messageId: "m1",
      sentAt: "2026-12-01T00:05:00Z",
      text: "Hello",
    });
    await client.disputePack.recordTracking({ orderId: "o1", carrier: "DPD", trackingNumber: "TRK-1" });
    await client.disputePack.createDispute({
      listingRef: "sku-1",
      buyerId: "b1",
      orderId: "o1",
      disputeId: "d1",
      reason: "item_not_as_described",
    });
    await client.disputePack.getDispute("dp-1", { version: 1 });
    await client.disputePack.getDisputePdf("dp-1", { version: 1 });
    await client.disputePack.releaseDispute("dp-1", { sections: "default", delivery: "pdf" });

    await client.embed.createSession({ origin: "https://shop.example", tools: ["orbit"] });
    await client.embed.getBranding();
    await client.embed.updateBranding({ theme: { mode: "light" } });

    await client.account.getKey();
    await client.account.getMe();
    await client.account.getUsage({ keyKind: "test" });
    await client.account.listMarketplaces();
    await client.account.getSettings();
    await client.account.updateSettings({ aiNotice: "" });

    await client.webhooks.list();
    await client.webhooks.create({ url: "https://shop.example/wh", test: true, events: ["orbit.finished"] });
    await client.webhooks.get("wh-1");
    await client.webhooks.update("wh-1", { url: "https://shop.example/wh", test: true, events: ["orbit.finished"] });
    await client.webhooks.delete("wh-1");

    await client.catalogue.getStatus();
    await client.catalogue.getDraft();
    await client.catalogue.putCategory("Phones", { type: "object", properties: { title: { type: "string", description: "Title" } } }, { parent: "Electronics" });
    await client.catalogue.deleteCategory("Phones");
    await client.catalogue.publish({ about: "Used phones" });

    expect(recordedCalls.length).toBeGreaterThanOrEqual(55);
    expect(violations).toEqual([]);
  });
});

const liveContractKey = process.env.PCIFIC_CONTRACT_TEST_KEY;

const liveContractBaseUrl = process.env.PCIFIC_CONTRACT_BASE_URL;

describe.runIf(Boolean(liveContractKey && liveContractBaseUrl))(
  "Live staging/test server contract suite (X-PCIFIC-Test-AI: stub)",
  () => {
    const client = createPcificClient({
      apiKey: liveContractKey ?? "pcific_test_placeholder",
      baseUrl: liveContractBaseUrl ?? "https://business.pcific.ai",
      testAiStub: true,
    });

    it("exercises account, catalogue, webhooks, and stubbed AI endpoints against live server", async () => {
      const key = await client.account.getKey();
      expect(key).toBeDefined();

      const me = await client.account.getMe();
      expect(me).toBeDefined();

      const status = await client.catalogue.getStatus();
      expect(status.catalogue).toBeDefined();

      const webhooks = await client.webhooks.list();
      expect(Array.isArray(webhooks.endpoints)).toBe(true);

      const jwks = await client.pixelTrace.getJwks();
      expect(Array.isArray(jwks.keys)).toBe(true);

      const check = await client.messageCheck.check({
        conversationId: "sdk_contract_test",
        text: "Is this item still available?",
        sender: { id: "buyer_contract_1" },
      });

      expect(check.verdict.length).toBeGreaterThan(0);
    });
  },
);

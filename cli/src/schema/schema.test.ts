import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { discoverSchemas } from "./discover.js";
import { extractPrismaSchemasFromSource } from "./prismaToJsonSchema.js";
import { runSchemaCommand } from "./push.js";
import { extractTypeScriptSchemasFromSource } from "./tsToJsonSchema.js";
import { extractZodSchemasFromSource } from "./zodToJsonSchema.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "pcific-schema-test-"));
  tempDirs.push(dir);

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("zodToJsonSchema", () => {
  it("converts Zod object schemas, preserves exact field names, tracks inferred descriptions, and annotates valid money fields", () => {
    const source = `
      import { z } from "zod";

      const MoneySchema = z.object({
        amount: z.number().int().min(0).describe("Price in pence"),
        currency: z.enum(["GBP", "EUR"]).describe("Currency code"),
      });

      /** Used mobile phones and smartphones */
      export const PhoneListingSchema = z.object({
        /** Marketing title shown to buyers */
        title: z.string().min(3).max(120),
        brand: z.string(),
        askingPricePence: z.number().int().min(100),
        price: MoneySchema.describe("Asking price"),
        condition: z.enum(["new", "like-new", "used"]).describe("Physical condition"),
        unlocked: z.boolean().optional(),
        tags: z.array(z.string()).nullable().optional(),
        imeiNumber: z.string().describe("Device IMEI").optional(),
      });
    `;

    const candidates = extractZodSchemasFromSource(source, { filePath: "src/phoneListing.ts" });
    expect(candidates).toHaveLength(1);

    const phone = candidates[0];
    expect(phone.category).toBe("Phone");
    expect(phone.schema.type).toBe("object");
    expect(phone.schema.description).toBe("Used mobile phones and smartphones");
    expect(phone.schema.required).toEqual(["title", "brand", "askingPricePence", "price", "condition"]);

    const props = phone.schema.properties!;
    // Exact customer field names preserved (never lowercased or renamed)
    expect(Object.keys(props)).toEqual([
      "title",
      "brand",
      "askingPricePence",
      "price",
      "condition",
      "unlocked",
      "tags",
      "imeiNumber",
    ]);

    expect(props.title.description).toBe("Marketing title shown to buyers");
    expect(props.title.minLength).toBe(3);
    expect(props.title.maxLength).toBe(120);

    expect(props.brand.description).toBe("Brand of the item");
    expect(props.askingPricePence.type).toBe("integer");
    expect(props.askingPricePence.minimum).toBe(100);
    expect(props.askingPricePence.description).toBe("Asking price in pence");

    expect(props.price["x-pcific-money"]).toBe(true);
    expect(props.price.properties?.amount.type).toBe("integer");
    expect(props.price.properties?.currency.enum).toEqual(["GBP", "EUR"]);

    expect(props.condition.enum).toEqual(["new", "like-new", "used"]);
    expect(props.tags.type).toEqual(["array", "null"]);

    expect(phone.inferredDescriptions).toContain("/properties/brand");
    expect(phone.inferredDescriptions).toContain("/properties/askingPricePence");
    expect(phone.inferredDescriptions).not.toContain("/properties/title");
    expect(phone.inferredDescriptions).not.toContain("/properties/condition");
  });
});

describe("tsToJsonSchema", () => {
  it("converts TypeScript interfaces and type aliases with JSDoc, optional flags, literal unions, arrays, and nested objects", () => {
    const source = `
      type ListingCondition = "new" | "used" | "refurbished";

      /** Watches listed in the shop */
      export interface WatchProduct {
        /** Display name of the watch */
        title: string;
        caseDiameterMm: number;
        condition: ListingCondition;
        boxIncluded?: boolean;
        photoUrls: string[];
        specs: {
          /** Movement calibre name */
          calibre: string;
          waterResistant?: boolean;
        };
      }
    `;

    const candidates = extractTypeScriptSchemasFromSource(source, { filePath: "src/types.ts" });
    expect(candidates).toHaveLength(1);

    const watch = candidates[0];
    expect(watch.category).toBe("Watch Product");
    expect(watch.schema.description).toBe("Watches listed in the shop");
    expect(watch.schema.required).toEqual(["title", "caseDiameterMm", "condition", "photoUrls", "specs"]);

    const props = watch.schema.properties!;
    expect(props.title.description).toBe("Display name of the watch");
    expect(props.caseDiameterMm.type).toBe("number");
    expect(props.caseDiameterMm.description).toBe("Case diameter in mm");
    expect(props.condition.enum).toEqual(["new", "used", "refurbished"]);
    expect(props.photoUrls.type).toBe("array");
    expect(props.photoUrls.items?.type).toBe("string");
    expect(props.specs.properties?.calibre.description).toBe("Movement calibre name");
    expect(props.specs.required).toEqual(["calibre"]);
  });
});

describe("prismaToJsonSchema", () => {
  it("extracts Prisma models with /// comments, enums, scalar mappings, and skips relations and internal timestamps", () => {
    const prisma = `
      enum ItemCondition {
        NEW
        USED
        FOR_PARTS
      }

      model User {
        id String @id @default(cuid())
        email String
        listings ProductListing[]
      }

      /// Second-hand bicycles listed by sellers
      model ProductListing {
        id          String        @id @default(cuid())
        /// Headline shown in search results
        title       String
        /// Frame size in centimetres
        frameSizeCm Int
        weightKg    Float?
        priceGbp    Decimal
        condition   ItemCondition
        featured    Boolean       @default(false)
        listedAt    DateTime
        tags        String[]
        sellerId    String
        seller      User          @relation(fields: [sellerId], references: [id])
        createdAt   DateTime      @default(now())
        updatedAt   DateTime      @updatedAt
      }
    `;

    const candidates = extractPrismaSchemasFromSource(prisma);
    expect(candidates).toHaveLength(1);

    const listing = candidates[0];
    expect(listing.symbolName).toBe("ProductListing");
    expect(listing.schema.description).toBe("Second-hand bicycles listed by sellers");

    const props = listing.schema.properties!;
    expect(props.id).toBeUndefined();
    expect(props.createdAt).toBeUndefined();
    expect(props.updatedAt).toBeUndefined();
    expect(props.seller).toBeUndefined();

    expect(props.title.description).toBe("Headline shown in search results");
    expect(props.frameSizeCm.type).toBe("integer");
    expect(props.weightKg.type).toBe("number");
    expect(props.priceGbp.type).toBe("number");
    expect(props.condition.enum).toEqual(["NEW", "USED", "FOR_PARTS"]);
    expect(props.listedAt.format).toBe("date-time");
    expect(props.tags.type).toBe("array");
    expect(listing.schema.required).toContain("title");
    expect(listing.schema.required).not.toContain("weightKg");
    expect(listing.schema.required).not.toContain("featured");
  });
});

describe("discoverSchemas", () => {
  it("discovers schemas from JSON Schema, Zod, TypeScript, and Prisma while ignoring node_modules", () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, "pcific", "schemas"), { recursive: true });
    mkdirSync(join(dir, "src"), { recursive: true });
    mkdirSync(join(dir, "prisma"), { recursive: true });
    mkdirSync(join(dir, "node_modules", "fake-pkg"), { recursive: true });

    writeFileSync(
      join(dir, "pcific", "schemas", "phones.json"),
      JSON.stringify({
        type: "object",
        description: "Phones category",
        properties: {
          modelName: { type: "string" },
        },
      }),
    );

    writeFileSync(
      join(dir, "src", "sneakerListing.ts"),
      `import { z } from "zod";
       export const SneakerListingSchema = z.object({
         brand: z.string().describe("Sneaker brand"),
         ukSize: z.number().describe("UK shoe size"),
       });`,
    );

    writeFileSync(
      join(dir, "prisma", "schema.prisma"),
      `model BookItem {
        id String @id
        /// ISBN-13 identifier
        isbn String
      }`,
    );

    // Must be ignored
    writeFileSync(
      join(dir, "node_modules", "fake-pkg", "ignoredListing.ts"),
      `export interface IgnoredListing { title: string; }`,
    );

    const result = discoverSchemas({ cwd: dir });
    const categories = result.schemas.map((entry) => entry.category);

    expect(categories).toContain("Phones");
    expect(categories).toContain("Sneaker");
    expect(categories).toContain("Book Item");
    expect(categories).not.toContain("Ignored Listing");
  });

  it("ignores @pcific-generated Copy-mode SDK files like CreateListingInput", () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, "src", "lib", "pcific"), { recursive: true });
    mkdirSync(join(dir, "src", "schemas"), { recursive: true });

    writeFileSync(
      join(dir, "src", "lib", "pcific", "client.ts"),
      `// @pcific-generated 2026-12-03 mode=copy
       export interface CreateListingInput {
         notes?: string;
         category?: string;
       }`,
    );

    writeFileSync(
      join(dir, "src", "schemas", "phoneListing.ts"),
      `import { z } from "zod";
       export const PhoneListingSchema = z.object({
         title: z.string().describe("Phone model"),
       });`,
    );

    const result = discoverSchemas({ cwd: dir });
    expect(result.schemas).toHaveLength(1);
    expect(result.schemas[0]?.category).toBe("Phone");
  });
});

describe("runSchemaCommand", () => {
  it("runs discover and push --dry-run without network calls", async () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, "schemas"), { recursive: true });
    writeFileSync(
      join(dir, "schemas", "cameras.json"),
      JSON.stringify({
        type: "object",
        description: "Digital and film cameras",
        properties: {
          shutterCount: { type: "integer" },
        },
      }),
    );

    const out: string[] = [];

    const code = await runSchemaCommand(["discover", "--json"], {
      cwd: dir,
      stdout: (line) => out.push(line),
    });

    expect(code).toBe(0);
    const parsed = JSON.parse(out.join("\n"));
    expect(parsed.schemas).toHaveLength(1);
    expect(parsed.schemas[0].category).toBe("Cameras");
    expect(parsed.schemas[0].inferredDescriptions).toContain("/properties/shutterCount");
  });

  it("refuses pcific_live_ keys on push", async () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, "schemas"), { recursive: true });
    writeFileSync(
      join(dir, "schemas", "cameras.json"),
      JSON.stringify({
        type: "object",
        description: "Cameras",
        properties: { title: { type: "string", description: "Camera title" } },
      }),
    );

    const errors: string[] = [];

    const code = await runSchemaCommand(["push"], {
      cwd: dir,
      env: { PCIFIC_TEST_KEY: "pcific_live_secret123" },
      stderr: (line) => errors.push(line),
    });

    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("pcific_live_");
  });

  it("uploads categories to draft, shows server comparison, and publishes when --publish is set", async () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, "schemas"), { recursive: true });
    writeFileSync(
      join(dir, "schemas", "phones.json"),
      JSON.stringify({
        type: "object",
        description: "Mobile phones",
        properties: {
          title: { type: "string", description: "Listing headline" },
        },
      }),
    );

    const calls: Array<{ method: string; url: string; headers: Headers; body?: string }> = [];

    const mockFetch: typeof globalThis.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);
      const body = init?.body ? String(init.body) : undefined;
      calls.push({ method, url, headers, body });

      if (method === "GET" && url.includes("/api/v1/schema-draft")) {
        return new Response(
          JSON.stringify({
            categories: [{ category: "Phones", parent: "Electronics", fieldCount: 1 }],
            comparison: {
              publishedVersion: 1,
              message: "Compared with published version 1.",
              added: ["Phones"],
              changed: [],
              notInDraft: [],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (method === "PUT" && url.includes("/api/v1/schema-draft/categories/Phones")) {
        return new Response(
          JSON.stringify({
            category: "Phones",
            parent: "Electronics",
            fieldCount: 1,
            warnings: [],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (method === "POST" && url.includes("/api/v1/schema-versions")) {
        return new Response(
          JSON.stringify({
            version: 2,
            categories: [{ category: "Phones", parent: "Electronics", fieldCount: 1 }],
            warnings: [],
            about: "Used phones shop",
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        );
      }

      return new Response(JSON.stringify({ error: "unexpected" }), { status: 404 });
    };

    const out: string[] = [];

    const code = await runSchemaCommand(
      ["push", "--parent", "Electronics", "--publish", "--about", "Used phones shop"],
      {
        cwd: dir,
        baseUrl: "https://business.pcific.ai",
        env: {
          PCIFIC_TEST_KEY: "pcific_test_abc123",
          PCIFIC_MARKETPLACE_ID: "shop-42",
        },
        fetch: mockFetch,
        stdout: (line) => out.push(line),
      },
    );

    expect(code).toBe(0);
    expect(calls.map((c) => c.method)).toEqual(["GET", "PUT", "GET", "POST"]);

    const putCall = calls[1];
    expect(putCall.url).toContain("/api/v1/schema-draft/categories/Phones");
    expect(putCall.url).toContain("parent=Electronics");
    expect(putCall.url).toContain("marketplaceId=shop-42");
    expect(putCall.headers.get("authorization")).toBe("Bearer pcific_test_abc123");
    expect(putCall.headers.get("x-pcific-marketplace-id")).toBeNull();
    expect(putCall.headers.get("idempotency-key")).toBeTruthy();

    const publishCall = calls[3];
    expect(publishCall.headers.get("idempotency-key")).toBeTruthy();
    expect(JSON.parse(publishCall.body!)).toEqual({ about: "Used phones shop" });

    const output = out.join("\n");
    expect(output).toContain('Uploaded "Phones" (parent: Electronics)');
    expect(output).toContain("added: Phones");
    expect(output).toContain("Published schema version 2.");
  });

  it("formats structured PCIFIC API validation problems cleanly", async () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, "schemas"), { recursive: true });
    writeFileSync(
      join(dir, "schemas", "phones.json"),
      JSON.stringify({
        type: "object",
        description: "Mobile phones",
        properties: { title: { type: "string", description: "Listing title" } },
      }),
    );

    const mockFetch: typeof globalThis.fetch = async (input, init) => {
      const method = init?.method ?? "GET";

      if (method === "GET") {
        return new Response(JSON.stringify({ categories: [] }), { status: 200 });
      }

      return new Response(
        JSON.stringify({
          code: "SCHEMA_INVALID",
          error: "The file is not a schema PCIFIC can use.",
          tryThis: "Fix each listed problem and upload again.",
          problems: [
            {
              path: "/properties/price",
              problem: "This price field is not written the way prices must be.",
              tryThis: "Use amount and currency.",
            },
          ],
        }),
        { status: 422, headers: { "content-type": "application/json" } },
      );
    };

    const errors: string[] = [];

    const code = await runSchemaCommand(["push"], {
      cwd: dir,
      env: { PCIFIC_TEST_KEY: "pcific_test_abc123" },
      fetch: mockFetch,
      stderr: (line) => errors.push(line),
    });

    expect(code).toBe(1);
    const msg = errors.join("\n");
    expect(msg).toContain("SCHEMA_INVALID (HTTP 422)");
    expect(msg).toContain("Fix each listed problem");
    expect(msg).toContain("/properties/price");
    expect(msg).toContain("Next:");
  });

  it("refuses pcific_live_ keys even on push --dry-run and redacts leaked secrets", async () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, "schemas"), { recursive: true });
    writeFileSync(
      join(dir, "schemas", "cameras.json"),
      JSON.stringify({
        type: "object",
        description: "Cameras",
        properties: { title: { type: "string", description: "Camera title" } },
      }),
    );

    const jsonOut: string[] = [];

    const code = await runSchemaCommand(["push", "--dry-run", "--json"], {
      cwd: dir,
      env: { PCIFIC_TEST_KEY: "pcific_live_your_secret_dryrun" },
      stdout: (line) => jsonOut.push(line),
    });

    expect(code).toBe(1);
    const raw = jsonOut.join("\n");
    expect(raw).not.toContain("your_secret_dryrun");
    // SAFETY: runSchemaCommand --json emits structured error JSON.
    const payload = JSON.parse(raw) as { ok: boolean; code: string; error: string; tryThis: string };
    expect(payload.ok).toBe(false);
    expect(payload.code).toBe("LIVE_KEY_REFUSED");
    expect(payload.tryThis).toBeTruthy();
  });

  it("rejects unknown flags and missing flag values with structured errors and supports WritableStream + PCIFIC_BASE_URL from .env.local", async () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, "schemas"), { recursive: true });
    writeFileSync(
      join(dir, "schemas", "phones.json"),
      JSON.stringify({
        type: "object",
        description: "Phones",
        properties: { title: { type: "string", description: "Title" } },
      }),
    );
    writeFileSync(
      join(dir, ".env.local"),
      "PCIFIC_TEST_KEY=pcific_test_your_local_key # comment\nPCIFIC_BASE_URL=https://custom.pcific.test # override\n",
    );

    const unknownOut: string[] = [];
    expect(
      await runSchemaCommand(["push", "--unknown-flag", "--json"], {
        cwd: dir,
        stdout: (line) => unknownOut.push(line),
      }),
    ).toBe(1);

    // SAFETY: runSchemaCommand --json emits structured error JSON.
    const unknownPayload = JSON.parse(unknownOut.join("\n")) as {
      ok: boolean;
      code: string;
      tryThis: string;
    };

    expect(unknownPayload.ok).toBe(false);
    expect(unknownPayload.code).toBe("UNKNOWN_FLAG");
    expect(unknownPayload.tryThis).toBeTruthy();

    const missingErr: string[] = [];
    expect(
      await runSchemaCommand(["push", "--file", "--publish"], {
        cwd: dir,
        stderr: (line) => missingErr.push(line),
      }),
    ).toBe(1);
    expect(missingErr.join("\n")).toContain("Missing value for --file");
    expect(missingErr.join("\n")).toContain("Next:");

    // WritableStream stdout/stderr and PCIFIC_BASE_URL from .env.local
    const stdoutStream = new PassThrough();
    const stderrStream = new PassThrough();
    const errChunks: string[] = [];
    stderrStream.on("data", (c: Buffer) => errChunks.push(c.toString("utf8")));

    const seenUrls: string[] = [];

    const failCode = await runSchemaCommand(["push"], {
      cwd: dir,
      env: {},
      stdout: stdoutStream,
      stderr: stderrStream,
      fetch: async (input) => {
        seenUrls.push(String(input));

        return new Response(
          JSON.stringify({
            code: "FORBIDDEN",
            error: "Rejected key pcific_test_your_leaked_in_body and whsec_leaked_secret",
            tryThis: "Check key permissions.",
          }),
          { status: 403 },
        );
      },
    });

    expect(failCode).toBe(1);
    expect(seenUrls[0]).toBe("https://custom.pcific.test/api/v1/schema-draft");
    const streamErrText = errChunks.join("");
    expect(streamErrText).not.toContain("your_leaked_in_body");
    expect(streamErrText).not.toContain("whsec_leaked_secret");
    expect(streamErrText).toContain("Next:");
  });
});

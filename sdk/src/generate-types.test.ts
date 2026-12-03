import { describe, expect, it } from "vitest";
import { buildOpenApi } from "../../../../src/features/tools/openApi.js";
import { generateTypesFromOpenApi } from "../../../../scripts/generate-sdk-types.js";

describe("generateTypesFromOpenApi", () => {
  it("exports all components.schemas and PcificPaths for every /api/v1/* path", () => {
    const spec = buildOpenApi();
    const output = generateTypesFromOpenApi(spec);

    expect(output).toContain("export type WebhookEvent =");
    expect(output).toContain("export type ToolError =");
    expect(output).toContain("export type Error =");
    expect(output).toContain("export type OrbitWorking =");
    expect(output).toContain("export type SafeguardDone =");
    expect(output).toContain("export interface PcificPaths {");
    expect(output).toContain('"/api/v1/listings":');
    expect(output).toContain('"/api/v1/safeguard/reviews":');
    expect(output).toContain('"/api/v1/ask-pcific":');
    expect(output).toContain('"/api/v1/message-check":');
    expect(output).toContain('"/api/v1/pixel-trace/captures":');
    expect(output).toContain('"/api/v1/dispute-pack/sales":');
    expect(output).toContain('"/api/v1/embed-sessions":');
    expect(output).toContain('"/api/v1/marketplace/settings":');
  });

  it("renders nullable types, enums, arrays, refs, and additionalProperties cleanly", () => {
    const minimal = {
      paths: {
        "/api/v1/demo": {
          post: {
            parameters: [{ name: "marketplaceId", in: "query", required: false, schema: { type: "string" } }],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["kind"],
                    properties: {
                      kind: { type: "string", enum: ["a", "b"] },
                      note: { type: ["string", "null"] },
                      meta: { type: "object", additionalProperties: true },
                    },
                  },
                },
              },
            },
            responses: {
              "200": {
                description: "ok",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/DemoItem" },
                  },
                },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          DemoItem: {
            type: "object",
            required: ["id"],
            properties: {
              id: { type: "string" },
              tags: { type: "array", items: { type: "string" } },
            },
          },
        },
      },
    };

    const output = generateTypesFromOpenApi(minimal);
    expect(output).toContain("export type DemoItem =");
    expect(output).toContain('"a" | "b"');
    expect(output).toContain("string | null");
    expect(output).toContain("JsonObject");
    expect(output).toContain("response: DemoItem");
  });
});

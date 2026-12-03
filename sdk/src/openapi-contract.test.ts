import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("OpenAPI spec and generated TypeScript types", () => {
  it("bundles a valid OpenAPI 3.1 document covering all six tools", () => {
    const raw = readFileSync(resolve(import.meta.dirname, "../../openapi/openapi.json"), "utf8");
    const spec = JSON.parse(raw) as { openapi: string; paths: Record<string, unknown> };

    expect(spec.openapi).toMatch(/^3\.1/);
    expect(spec.paths).toHaveProperty("/api/v1/listings");
    expect(spec.paths).toHaveProperty("/api/v1/safeguard/reviews");
    expect(spec.paths).toHaveProperty("/api/v1/ask-pcific");
    expect(spec.paths).toHaveProperty("/api/v1/pixel-trace/captures");
    expect(spec.paths).toHaveProperty("/api/v1/message-check");
    expect(spec.paths).toHaveProperty("/api/v1/dispute-pack/sales");
  });

  it("exports generated schema types and PcificPaths matching the OpenAPI contract", () => {
    const generated = readFileSync(resolve(import.meta.dirname, "./generated-types.ts"), "utf8");

    expect(generated).toContain("export type WebhookEvent =");
    expect(generated).toContain("export type OrbitWorking =");
    expect(generated).toContain("export type SafeguardDone =");
    expect(generated).toContain("export interface PcificPaths {");
    expect(generated).toContain('"/api/v1/listings":');
    expect(generated).toContain('"/api/v1/dispute-pack/sales":');
    expect(generated).toContain('"/api/v1/message-check":');
  });
});

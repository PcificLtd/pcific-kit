import { describe, expect, it, vi } from "vitest";
import type { JsonObject } from "./json.js";
import {
  clearJwksCache,
  parseMessageCheckReceipt,
  signRequest,
  verifyMessageCheckReceipt,
  verifyPixelTraceManifest,
  verifyWebhookSignature,
  type JsonWebKeySet,
} from "./verify.js";

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  return copy.buffer;
}

function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

async function hmacHex(secret: string, message: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const sig = await crypto.subtle.sign("HMAC", key, toArrayBuffer(message));

  return Buffer.from(sig).toString("hex");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));

  return Buffer.from(digest).toString("hex");
}

async function generateEd25519Key(kid: string) {
  const kp = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", kp.publicKey);

  return {
    privateKey: kp.privateKey,
    jwk: {
      kty: "OKP" as const,
      crv: "Ed25519" as const,
      x: jwk.x!,
      kid,
      use: "sig" as const,
      alg: "EdDSA" as const,
    },
  };
}

async function signJws(
  privateKey: CryptoKey,
  kid: string,
  payload: JsonObject,
): Promise<string> {
  const header = toBase64Url(new TextEncoder().encode(JSON.stringify({ alg: "EdDSA", typ: "JWT", kid })));
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signingInput = `${header}.${body}`;
  const sig = await crypto.subtle.sign("Ed25519", privateKey, new TextEncoder().encode(signingInput));

  return `${signingInput}.${toBase64Url(new Uint8Array(sig))}`;
}

describe("signRequest", () => {
  it("computes PCIFIC-Signature matching PCIFIC request signing for JSON POST with query", async () => {
    const secret = "req_secret_123";
    const body = new TextEncoder().encode('{"hello":"world"}');

    const header = await signRequest({
      method: "post",
      url: "https://business.pcific.ai/api/v1/dispute-pack/sales?marketplaceId=shop-1",
      bodyBytes: body,
      secret,
      timestamp: 1700000000,
    });

    const expectedPayload = new TextEncoder().encode(
      '1700000000.POST./api/v1/dispute-pack/sales?marketplaceId=shop-1.{"hello":"world"}',
    );

    const expectedHex = await hmacHex(secret, expectedPayload);
    expect(header).toBe(`t=1700000000,v1=${expectedHex}`);
  });

  it("omits ? when there is no query and handles empty GET body", async () => {
    const secret = "req_secret_abc";

    const header = await signRequest({
      method: "GET",
      url: "https://business.pcific.ai/api/v1/key",
      secret,
      timestamp: 1700000123,
    });

    const expectedPayload = new TextEncoder().encode("1700000123.GET./api/v1/key.");
    const expectedHex = await hmacHex(secret, expectedPayload);
    expect(header).toBe(`t=1700000123,v1=${expectedHex}`);
  });

  it("signs exact arbitrary binary bytes (such as multipart form-data)", async () => {
    const secret = "bin_secret";
    const binaryBody = new Uint8Array([0x00, 0xff, 0x10, 0x89, 0x50, 0x4e, 0x47]);

    const header = await signRequest({
      method: "POST",
      url: "https://business.pcific.ai/api/v1/images",
      bodyBytes: binaryBody,
      secret,
      timestamp: 1700000500,
    });

    const prefix = new TextEncoder().encode("1700000500.POST./api/v1/images.");
    const combined = new Uint8Array(prefix.length + binaryBody.length);
    combined.set(prefix, 0);
    combined.set(binaryBody, prefix.length);
    const expectedHex = await hmacHex(secret, combined);
    expect(header).toBe(`t=1700000500,v1=${expectedHex}`);
  });
});

describe("verifyWebhookSignature", () => {
  it("accepts a valid PCIFIC-Signature matching PCIFIC webhook signing", async () => {
    const secret = "whsec_live_secret";
    const rawBody = '{"id":"evt-1","type":"orbit.finished","data":{"id":"run-1"}}';
    const ts = 1700000000;
    const hex = await hmacHex(secret, new TextEncoder().encode(`${ts}.${rawBody}`));

    const res = await verifyWebhookSignature({
      rawBody,
      signatureHeader: `t=${ts},v1=${hex}`,
      secret,
      now: ts + 60,
    });

    expect(res).toEqual({ valid: true, timestamp: ts });
  });

  it("accepts rawBody as Uint8Array", async () => {
    const secret = "whsec_bytes";
    const rawBody = new TextEncoder().encode('{"ok":true}');
    const ts = 1700000000;
    const prefix = new TextEncoder().encode(`${ts}.`);
    const combined = new Uint8Array(prefix.length + rawBody.length);
    combined.set(prefix, 0);
    combined.set(rawBody, prefix.length);
    const hex = await hmacHex(secret, combined);

    const res = await verifyWebhookSignature({
      rawBody,
      signatureHeader: `t=${ts},v1=${hex}`,
      secret,
      now: ts,
    });

    expect(res.valid).toBe(true);
  });

  it("rejects wrong secret, tampered body, expired timestamp, and duplicate parts", async () => {
    const secret = "whsec_test";
    const rawBody = '{"id":"evt-2"}';
    const ts = 1700000000;
    const hex = await hmacHex(secret, new TextEncoder().encode(`${ts}.${rawBody}`));

    const wrongSecret = await verifyWebhookSignature({
      rawBody,
      signatureHeader: `t=${ts},v1=${hex}`,
      secret: "other_secret",
      now: ts,
    });

    expect(wrongSecret.valid).toBe(false);

    const tampered = await verifyWebhookSignature({
      rawBody: '{"id":"evt-3"}',
      signatureHeader: `t=${ts},v1=${hex}`,
      secret,
      now: ts,
    });

    expect(tampered.valid).toBe(false);

    const expired = await verifyWebhookSignature({
      rawBody,
      signatureHeader: `t=${ts},v1=${hex}`,
      secret,
      now: ts + 301,
    });

    expect(expired.valid).toBe(false);

    if (!expired.valid) {
      expect(expired.reason).toBe("timestamp_out_of_range");
    }

    const duplicate = await verifyWebhookSignature({
      rawBody,
      signatureHeader: `t=${ts},t=${ts},v1=${hex}`,
      secret,
      now: ts,
    });

    expect(duplicate.valid).toBe(false);
  });
});

describe("verifyPixelTraceManifest", () => {
  it("verifies a signed production manifest against inline JWKS", async () => {
    const key = await generateEd25519Key("pixel-trace-2026-10-22");

    const manifest = JSON.stringify({
      test: false,
      code: "PCF-IMG-K7M2QX-R4TN9B",
      group: "group-1",
      listingId: "listing-1",
      sealedAt: "2026-10-22T12:00:00Z",
      photos: [{ id: "p1", position: 0, sha256: "abc", trust: "strong" }],
    });

    const sig = toBase64Url(
      new Uint8Array(await crypto.subtle.sign("Ed25519", key.privateKey, new TextEncoder().encode(manifest))),
    );

    const res = await verifyPixelTraceManifest({
      manifest,
      signature: sig,
      keyId: key.jwk.kid,
      jwks: { keys: [key.jwk] },
    });

    expect(res.valid).toBe(true);

    if (res.valid) {
      expect(res.keyId).toBe("pixel-trace-2026-10-22");
      expect(res.manifest.code).toBe("PCF-IMG-K7M2QX-R4TN9B");
    }
  });

  it("caches JWKS fetches and refreshes once when encountering a rotated unknown kid", async () => {
    clearJwksCache();
    const key1 = await generateEd25519Key("pixel-trace-2026-10-01");
    const key2 = await generateEd25519Key("pixel-trace-2026-11-01");

    let fetchCount = 0;

    const mockFetch = vi.fn(async () => {
      fetchCount += 1;

      const jwks: JsonWebKeySet =
        fetchCount === 1 ? { keys: [key1.jwk] } : { keys: [key2.jwk, key1.jwk] };

      return new Response(JSON.stringify(jwks), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const manifest1 = JSON.stringify({ test: false, code: "PCF-IMG-AAA-BBB", photos: [] });

    const sig1 = toBase64Url(
      new Uint8Array(await crypto.subtle.sign("Ed25519", key1.privateKey, new TextEncoder().encode(manifest1))),
    );

    const url = "https://business.pcific.ai/api/v1/pixel-trace/jwks.json";

    const r1 = await verifyPixelTraceManifest({
      manifest: manifest1,
      signature: sig1,
      keyId: key1.jwk.kid,
      jwksUrl: url,
      fetch: mockFetch,
    });

    expect(r1.valid).toBe(true);
    expect(fetchCount).toBe(1);

    // Second verify with same kid uses cache
    const r2 = await verifyPixelTraceManifest({
      manifest: manifest1,
      signature: sig1,
      keyId: key1.jwk.kid,
      jwksUrl: url,
      fetch: mockFetch,
    });

    expect(r2.valid).toBe(true);
    expect(fetchCount).toBe(1);

    // Third verify with newly rotated kid triggers a single refresh and succeeds
    const manifest2 = JSON.stringify({ test: false, code: "PCF-IMG-CCC-DDD", photos: [] });

    const sig2 = toBase64Url(
      new Uint8Array(await crypto.subtle.sign("Ed25519", key2.privateKey, new TextEncoder().encode(manifest2))),
    );

    const r3 = await verifyPixelTraceManifest({
      manifest: manifest2,
      signature: sig2,
      keyId: key2.jwk.kid,
      jwksUrl: url,
      fetch: mockFetch,
    });

    expect(r3.valid).toBe(true);
    expect(fetchCount).toBe(2);
  });

  it("rejects test keys and test manifests unless allowTest is true", async () => {
    const testKey = await generateEd25519Key("test-2026-10-22");
    const manifest = JSON.stringify({ test: true, code: "PCF-IMG-TEST", photos: [] });

    const sig = toBase64Url(
      new Uint8Array(await crypto.subtle.sign("Ed25519", testKey.privateKey, new TextEncoder().encode(manifest))),
    );

    const prodResult = await verifyPixelTraceManifest({
      manifest,
      signature: sig,
      keyId: testKey.jwk.kid,
      jwks: { keys: [testKey.jwk] },
    });

    expect(prodResult.valid).toBe(false);

    const testResult = await verifyPixelTraceManifest({
      manifest,
      signature: sig,
      keyId: testKey.jwk.kid,
      jwks: { keys: [testKey.jwk] },
      allowTest: true,
    });

    expect(testResult.valid).toBe(true);
  });
});

describe("verifyMessageCheckReceipt & parseMessageCheckReceipt", () => {
  it("parses PCIFIC mcr1 receipts and explicitly signals online verification is required", async () => {
    const mcr1 =
      "mcr1.mask_warn.1.1795900000.5f0c2a4e7d1b4c399a521e8b7c6d3f20.0123456789abcdef0123456789abcdef.fedcba9876543210fedcba9876543210";

    const parsed = parseMessageCheckReceipt(mcr1);
    expect(parsed).toEqual({
      format: "mcr1",
      verdict: "mask_warn",
      enforce: true,
      shadow: false,
      expires: 1795900000,
      expiresAt: new Date(1795900000 * 1000).toISOString(),
      checkId: "5f0c2a4e-7d1b-4c39-9a52-1e8b7c6d3f20",
    });

    const result = await verifyMessageCheckReceipt({
      receipt: mcr1,
      text: "Call me on 07700 900123",
      maskedText: "Call me on [phone hidden]",
      now: 1795899900,
    });

    expect(result.valid).toBe(false);

    if (!result.valid) {
      expect(result.reason).toBe("mcr1_requires_online_verification");
    }
  });

  it("verifies Ed25519 JWS receipts offline with JWKS caching, rotation refresh, and claim bindings", async () => {
    clearJwksCache();
    const key1 = await generateEd25519Key("mc-2026-10-01");
    const key2 = await generateEd25519Key("mc-2026-11-01");

    const text = "Call me on 07700 900123";
    const maskedText = "Call me on [phone hidden]";
    const now = 1795899900;

    const jws = await signJws(key2.privateKey, key2.jwk.kid, {
      checkId: "5f0c2a4e-7d1b-4c39-9a52-1e8b7c6d3f20",
      verdict: "mask_warn",
      enforce: true,
      exp: now + 300,
      textSha256: await sha256Hex(text),
      maskedTextSha256: await sha256Hex(maskedText),
      conversationId: "conv_8812",
      senderId: "user_41",
    });

    let calls = 0;

    const mockFetch = vi.fn(async () => {
      calls += 1;
      const jwks: JsonWebKeySet = calls === 1 ? { keys: [key1.jwk] } : { keys: [key2.jwk] };

      return new Response(JSON.stringify(jwks), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const ok = await verifyMessageCheckReceipt({
      receipt: jws,
      text,
      maskedText,
      conversationId: "conv_8812",
      senderId: "user_41",
      jwksUrl: "https://business.pcific.ai/.well-known/jwks.json",
      fetch: mockFetch,
      now,
    });

    expect(ok.valid).toBe(true);
    expect(calls).toBe(2); // Initial fetch missed kid -> auto-refreshed once!

    if (ok.valid) {
      expect(ok.verdict).toBe("mask_warn");
      expect(ok.enforce).toBe(true);
      expect(ok.checkId).toBe("5f0c2a4e-7d1b-4c39-9a52-1e8b7c6d3f20");
    }

    // Tampered text fails
    const badText = await verifyMessageCheckReceipt({
      receipt: jws,
      text: "Different text",
      maskedText,
      conversationId: "conv_8812",
      senderId: "user_41",
      jwks: { keys: [key2.jwk] },
      now,
    });

    expect(badText.valid).toBe(false);

    if (!badText.valid) {
      expect(badText.reason).toBe("text_mismatch");
    }

    // Missing maskedText for enforced mask_warn fails
    const missingMasked = await verifyMessageCheckReceipt({
      receipt: jws,
      text,
      conversationId: "conv_8812",
      senderId: "user_41",
      jwks: { keys: [key2.jwk] },
      now,
    });

    expect(missingMasked.valid).toBe(false);

    if (!missingMasked.valid) {
      expect(missingMasked.reason).toBe("masked_text_required");
    }

    // Expired receipt fails
    const expired = await verifyMessageCheckReceipt({
      receipt: jws,
      text,
      maskedText,
      conversationId: "conv_8812",
      senderId: "user_41",
      jwks: { keys: [key2.jwk] },
      now: now + 301,
    });

    expect(expired.valid).toBe(false);

    if (!expired.valid) {
      expect(expired.reason).toBe("expired");
    }
  });
});

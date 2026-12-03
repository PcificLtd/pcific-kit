import { describe, expect, it } from "vitest";
import {
  PcificApiError,
  PcificStreamError,
  toEndUserMessage,
} from "./index.js";

describe("toEndUserMessage", () => {
  const knownCodes = [
    "ORBIT_PHOTOS_DONT_MATCH",
    "ORBIT_NO_CATEGORY",
    "ORBIT_UNFINISHED",
    "RATE_LIMITED",
    "PIXEL_TRACE_TOO_MANY_REQUESTS",
    "PHOTO_UPLOAD_BUSINESS_BUSY",
    "SAFEGUARD_POLL_TIMEOUT",
    "OUT_OF_CREDITS",
    "TEST_DAILY_CAP_REACHED",
    "SPEND_LIMIT_REACHED",
    "TIMEOUT",
  ];

  it.each(knownCodes)("maps PCIFIC error code %s to safe end-user copy", (code) => {
    const err = new PcificApiError({
      status: 429,
      code,
      error: `Upstream failure at https://business.pcific.ai/api/v1/listings {"raw":"json","status":429}`,
      tryThis: "Check your dashboard at https://business.pcific.ai",
    });

    const msg = toEndUserMessage(err);
    expect(msg.length).toBeGreaterThan(10);
    expect(msg).not.toContain("business.pcific.ai");
    expect(msg).not.toContain("429");
    expect(msg).not.toContain("{");
    expect(msg).not.toContain(code);
  });

  it("handles PcificStreamError, TimeoutError, AbortError, and network TypeError safely", () => {
    const streamErr = new PcificStreamError("Stream exploded at https://business.pcific.ai", {
      code: "SAFEGUARD_POLL_TIMEOUT",
    });

    const timeoutErr = new DOMException("The operation timed out.", "TimeoutError");
    const abortErr = new DOMException("The operation was aborted.", "AbortError");
    const networkErr = new TypeError("fetch failed: https://business.pcific.ai/api/v1/listings");

    for (const err of [streamErr, timeoutErr, abortErr, networkErr]) {
      const msg = toEndUserMessage(err);
      expect(msg.length).toBeGreaterThan(10);
      expect(msg).not.toContain("business.pcific.ai");
      expect(msg).not.toContain("fetch failed");
    }

    expect(toEndUserMessage(timeoutErr)).not.toBe(toEndUserMessage(networkErr));
  });

  it("respects caller overrides and custom fallback without leaking raw error text", () => {
    const err = new PcificApiError({
      status: 422,
      code: "ORBIT_PHOTOS_DONT_MATCH",
      error: "Internal detail 422 https://business.pcific.ai",
      tryThis: "Fix it",
    });

    expect(
      toEndUserMessage(err, { ORBIT_PHOTOS_DONT_MATCH: "Please upload photos of just one watch." }),
    ).toBe("Please upload photos of just one watch.");

    const unknownErr = new Error('HTTP 500 {"error":"boom"} https://business.pcific.ai');
    const msg = toEndUserMessage(unknownErr, undefined, "Please try again in a few seconds.");
    expect(msg).toBe("Please try again in a few seconds.");
    expect(msg).not.toContain("500");
    expect(msg).not.toContain("business.pcific.ai");
  });
});

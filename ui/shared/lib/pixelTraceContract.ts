import * as z from "zod/mini";

/** The most photos one group can have (PCIFIC API server). */
export const PIXEL_TRACE_MAX_PHOTOS = 12;

/** The letters a certificate code starts with unless the marketplace chose its own. Reserved for PCIFIC. */
export const PIXEL_TRACE_DEFAULT_PREFIX = "PCF";

/** A certificate code: the marketplace's letters, IMG, then two random groups. PCF-IMG-ABCDEF-234567. */
export const PIXEL_TRACE_CODE = /^[A-Z]{2,5}-IMG-[A-Z2-9]{6}-[A-Z2-9]{6}$/;

/** The headers a camera photo upload carries (PCIFIC API server). */
export const SHOT_HEADER = "x-pixel-trace-shot";

export const SHOT_CODE_HEADER = "x-pixel-trace-shot-code";

export const SIGNATURE_HEADER = "x-pixel-trace-signature";

/** The demo page's own secret for watching its group (PCIFIC API server). */
export const VIEWER_HEADER = "x-pixel-trace-viewer";

/** The texts the phone signs with its key, exactly as the server rebuilds them. */
export const signingText = {
  shot: (captureId: string, shotId: string) => `pixel-trace-shot:${captureId}:${shotId}`,
  photo: (captureId: string, shotId: string, shotCode: string, photoSha256: string, evidenceSha256: string) =>
    `pixel-trace-photo:${captureId}:${shotId}:${shotCode}:${photoSha256}:${evidenceSha256}`,
  confirm: (captureId: string, photoIds: string[]) => `pixel-trace-confirm:${captureId}:${photoIds.join(",")}`,
};

export const trustSchema = z.enum(["strong", "normal", "weak"]);

export type Trust = z.infer<typeof trustSchema>;

/** One check on how a photo was taken, in plain words. */
export const checkSchema = z.object({
  check: z.string(),
  outcome: z.enum(["pass", "fail", "unknown"]),
  detail: z.string(),
});

export type Check = z.infer<typeof checkSchema>;

export const matchLevelSchema = z.enum(["same_photo", "likely_same", "possibly_related", "no_match"]);

export type MatchLevel = z.infer<typeof matchLevelSchema>;

export const matchSchema = z.object({
  level: matchLevelSchema,
  distance: z.number(),
  code: z.string(),
  photoId: z.uuid(),
  marketplaceName: z.nullish(z.string()),
  listingUrl: z.nullish(z.string()),
  /** A link to the earlier photo's preview, while its files are kept. */
  preview: z.optional(z.string()),
});

export type Match = z.infer<typeof matchSchema>;

/** The photo as the seller's phone sees it. */
export const cameraPhotoSchema = z.object({
  id: z.uuid(),
  shotId: z.uuid(),
  position: z.number(),
  trust: trustSchema,
  checks: z.array(checkSchema),
  preview: z.nullable(z.string()),
});

export type CameraPhoto = z.infer<typeof cameraPhotoSchema>;

export const captureStatusSchema = z.enum(["capturing", "ready", "completed", "retracted"]);

/** The group as the seller's phone sees it. */
export const cameraStateSchema = z.object({
  id: z.uuid(),
  status: captureStatusSchema,
  code: z.string(),
  marketplace: z.string(),
  listingTitle: z.nullable(z.string()),
  demo: z.boolean(),
  minPhotos: z.number(),
  maxPhotos: z.number(),
  /** The longest side, in pixels, of the photos this marketplace wants. */
  photoSize: z.number(),
  expiresAt: z.nullable(z.string()),
  /** Shown on this phone, so the seller can carry on in another browser by typing it there. */
  moveCode: z.nullable(z.string()),
  photos: z.array(cameraPhotoSchema),
});

export type CameraState = z.infer<typeof cameraStateSchema>;

export const confirmedSchema = z.object({
  id: z.uuid(),
  status: captureStatusSchema,
  code: z.string(),
  photoCount: z.number(),
});

export type Confirmed = z.infer<typeof confirmedSchema>;

const foundSchema = z.object({ level: matchLevelSchema, message: z.string(), found: z.array(matchSchema) });

/** The group as the marketplace, or the demo page, sees it. */
export const captureViewSchema = z.object({
  id: z.uuid(),
  status: captureStatusSchema,
  code: z.string(),
  listingId: z.string(),
  listingTitle: z.nullable(z.string()),
  demo: z.boolean(),
  createdAt: z.string(),
  expiresAt: z.nullable(z.string()),
  sealedAt: z.nullable(z.string()),
  publishedAt: z.nullable(z.string()),
  certificateUrl: z.nullable(z.string()),
  /** An image for the listing page, linked to certificateUrl. */
  badgeUrl: z.nullish(z.string()),
  camera: z.object({ opened: z.boolean(), refusedOpens: z.number() }),
  trust: z.object({ strong: z.number(), normal: z.number(), weak: z.number() }),
  photos: z.array(z.object({
    id: z.uuid(),
    position: z.number(),
    width: z.number(),
    height: z.number(),
    bytes: z.number(),
    sha256: z.string(),
    trust: trustSchema,
    checks: z.array(checkSchema),
    matches: z.nullable(foundSchema),
    files: z.object({ preview: z.nullable(z.string()), photo: z.nullable(z.string()) }),
  })),
  manifest: z.nullable(z.unknown()),
  signature: z.nullable(z.string()),
  keyId: z.nullable(z.string()),
});

export type CaptureView = z.infer<typeof captureViewSchema>;

/** A demo group, just started (PCIFIC API server). */
export const demoCreatedSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  cameraUrl: z.string(),
  viewer: z.string(),
  expiresAt: z.string(),
});

export type DemoCreated = z.infer<typeof demoCreatedSchema>;

export const checkResultSchema = z.object({
  level: matchLevelSchema,
  message: z.string(),
  matches: z.array(matchSchema),
  searched: z.string(),
});

export type CheckResult = z.infer<typeof checkResultSchema>;

/** A published group's public record (PCIFIC API server). */
export const certificateSchema = z.object({
  code: z.string(),
  status: z.enum(["completed", "retracted"]),
  message: z.optional(z.string()),
  demo: z.optional(z.boolean()),
  /** Made with a marketplace's test key while it set PixelTrace up: not a real listing. */
  test: z.optional(z.boolean()),
  marketplace: z.nullish(z.string()),
  listingUrl: z.nullish(z.string()),
  listingTitle: z.nullish(z.string()),
  sealedAt: z.nullish(z.string()),
  publishedAt: z.nullish(z.string()),
  photos: z.optional(z.array(z.object({
    id: z.uuid(),
    position: z.number(),
    sha256: z.string(),
    trust: trustSchema,
    checks: z.array(checkSchema),
    match: z.nullable(matchLevelSchema),
    preview: z.nullable(z.string()),
  }))),
  /** The signed record of the photos, the signature over it and the id of the key that made it. */
  manifest: z.nullish(z.string()),
  signature: z.nullish(z.string()),
  keyId: z.nullish(z.string()),
  about: z.optional(z.string()),
});

export type Certificate = z.infer<typeof certificateSchema>;

export type CertificateLookup =
  | { status: "found"; certificate: Certificate }
  | { status: "invalid"; code: string }
  | { status: "missing"; code: string };

/** What a trust level means, for people. */
export const TRUST_WORDS: Record<Trust, string> = {
  strong: "A historical high trust level; browser evidence alone cannot receive this level.",
  normal: "Submitted browser evidence with no failed checks and at most one unavailable check.",
  weak: "Some signs of a live photo were missing or did not add up.",
};

/** What a match level means, for people. */
export const MATCH_WORDS: Record<MatchLevel, string> = {
  same_photo: "Same photo as one published before",
  likely_same: "Very likely the same photo, edited",
  possibly_related: "Looks like a photo published before",
  no_match: "No earlier photo matches",
};

# PCIFIC PixelTrace (Quick reference)

Record submitted photo evidence taken with the PixelTrace camera, and flag copies of those photos in your own shop.

## Endpoint cheat sheet

Required fields have no `?`; optional fields end with `?`.

- `POST /api/v1/pixel-trace/captures` - Start a photo group for one listing.
  Request (JSON: { listingId: string, listingTitle?: string, listingRef?: string | null })
  Response (201 JSON: { id: string, status: string, code: string, cameraUrl: string, expiresAt: string, captureMinutes: integer, minPhotos: integer, maxPhotos: integer })
- `GET /api/v1/pixel-trace/captures/{captureId}` - Read the group from your backend every few seconds until status is ready, then publish it.
  Response (200 JSON: { id: string, status: "capturing" | "ready" | "completed" | "retracted", code: string, listingId: string, listingTitle: string | null, test: boolean, demo: boolean, createdAt: string, expiresAt: string | null, sealedAt: string | null, publishedAt: string | null, certificateUrl: string | null, badgeUrl: string | null, manifest: string | null, signature: string | null, keyId: string | null, camera: object, trust: object, photos: object[] })
- `POST /api/v1/pixel-trace/captures/{captureId}/test-photos` - Test keys only: add one photo to a test group from your backend, with no phone, to build and test your integration.
  Request (image/jpeg | image/png | image/webp: <raw image bytes>)
  Response (201 JSON: { id: string, shotId: string, position: integer, trust: string, checks: object[], preview: string | null })
- `POST /api/v1/pixel-trace/captures/{captureId}/test-confirm` - Test keys only: confirm a test group in place of the seller, so you can publish it.
  Request (JSON: { photoIds?: string[] })
  Response (200 JSON: { id: string, status: string, code: string, listingId: string, listingTitle: string | null, test: boolean, demo: boolean, createdAt: string, expiresAt: string | null, sealedAt: string | null, publishedAt: string | null, certificateUrl: string | null, badgeUrl: string | null, manifest: string | null, signature: string | null, keyId: string | null, camera: object, trust: object, photos: object[] })
- `POST /api/v1/pixel-trace/captures/{captureId}/complete` - Publish a confirmed group once the listing goes live.
  Request (JSON: { marketplaceName?: string, listingUrl?: string })
  Response (200 JSON: { id: string, status: string, code: string, listingId: string, listingTitle: string | null, test: boolean, demo: boolean, createdAt: string, expiresAt: string | null, sealedAt: string | null, publishedAt: string | null, certificateUrl: string | null, badgeUrl: string | null, manifest: string | null, signature: string | null, keyId: string | null, camera: object, trust: object, photos: object[] })
- `POST /api/v1/pixel-trace/captures/{captureId}/retract` - Cancel a capturing group or take back a ready or published group, for example when the listing is removed.
  Response (200 JSON: { id: string, status: string, code: string, listingId: string, listingTitle: string | null, test: boolean, demo: boolean, createdAt: string, expiresAt: string | null, sealedAt: string | null, publishedAt: string | null, certificateUrl: string | null, badgeUrl: string | null, manifest: string | null, signature: string | null, keyId: string | null, camera: object, trust: object, photos: object[], refunded: boolean, refundReason: string })
- `POST /api/v1/pixel-trace/check` - Has this photo, or an edited copy of it (shrunk, cropped, turned, brightened), been published before?
  Request (image/jpeg | image/png | image/webp: <raw image bytes>)
  Response (200 JSON: { level: string, message: string, matches: object[], searched: string })
- `GET /api/v1/pixel-trace/settings` - Your PixelTrace settings.
  Response (200 JSON: { enabled: boolean, keepPhotos: boolean, previewFormat: string, previewSize: integer, minPhotos: integer, publicLevels: string[], codePrefix: string, photoSize: integer, openWithinMinutes: integer, captureMinutes: integer })
- `PUT /api/v1/pixel-trace/settings` - Change your settings.
  Request (JSON: { enabled?: boolean, keepPhotos?: boolean, previewFormat?: string, previewSize?: integer, minPhotos?: integer, publicLevels?: string[], codePrefix?: string, photoSize?: integer, openWithinMinutes?: integer, captureMinutes?: integer })
  Response (200 JSON: { enabled: boolean, keepPhotos: boolean, previewFormat: string, previewSize: integer, minPhotos: integer, publicLevels: string[], codePrefix: string, photoSize: integer, openWithinMinutes: integer, captureMinutes: integer, warnings: string[] })
- `GET /api/v1/pixel-trace/certificates/{code}` - A published group's public record, for anyone with its code, in any letter case.
  Response (200 JSON: { code: string, status: string, test: boolean, message?: string, demo?: boolean, marketplace?: string | null, listingUrl?: string | null, listingTitle?: string | null, sealedAt?: string, publishedAt?: string, manifest?: string, signature?: string, keyId?: string, about?: string, photos?: object[] })
- `GET /api/v1/pixel-trace/certificates/{code}/badge.svg` - A badge for the listing page: "PixelTrace submitted evidence" and the code, as an SVG image 248 by 44 pixels.
  Response (200 image/svg+xml: <SVG markup>)
- `GET /api/v1/pixel-trace/jwks.json` - The public keys that check every kept group's signed manifest, also at /.well-known/jwks.json.
  Response (200 JSON: { keys: object[] })

Full guide and troubleshooting: https://business.pcific.ai/docs/pixel-trace.txt

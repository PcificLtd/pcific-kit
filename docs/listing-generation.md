# Orbit listing generation (Quick reference)

Photos and a few words in, a finished listing in your own fields out.

## Endpoint cheat sheet

Required fields have no `?`; optional fields end with `?`.

- `POST /api/v1/images` - Upload up to 12 photos (JPEG, PNG or WebP), 15 MB each and 60 MB in all, for Orbit listings and Safeguard reviews.
  Request (multipart/form-data: { photos: file[] })
  Response (200 JSON: { images: object[], problems?: object[] })
- `GET /api/v1/images/{id}` - One photo, with fresh links.
  Response (200 JSON: { id: string, width: integer, height: integer, preview: string, listing: object, expiresAt: string })
- `DELETE /api/v1/images/{id}` - Delete a photo and its copies now.
  Response (204 No body)
- `POST /api/v1/listings` - Start an Orbit listing from the seller's notes, details and photos, written into your own listing fields.
  Request (JSON: { notes?: string | null, details?: object | null, images?: string[] | null, category?: string | null, price?: boolean | null, safeguard?: boolean | null, faq?: boolean | null, modelTier?: string | null, listingRef?: string | null, editChat?: boolean | null })
  Response (200 text/event-stream: <SSE stream> ; 202 JSON: { id: string, status: string, runId: string, processing: boolean, deadlineAt: string | null, parts: object, publishReady: boolean, tryThis: string, warnings: string[], item?: object, pcific?: object, testAiStub?: boolean })
- `GET /api/v1/listings/{id}` - Where the listing is.
  Response (200 JSON | text/event-stream: { status: "working" | "questions" | "listing" | "failed" | "cancelled", id: string, runId: string, processing: boolean, deadlineAt: string | null, parts: object, publishReady: boolean, tryThis?: string, expiresAt?: string, questions?: object[], warnings?: string[], item?: object, pcific?: object, error?: object, retry?: string, listingRef?: string, version?: integer, versions?: object[], published?: boolean, liveVersion?: integer | null, editChat?: boolean, proposal?: object, testAiStub?: boolean })
- `POST /api/v1/listings/{id}/answers` - Send the seller's answers to Orbit's questions.
  Request (JSON: { answers: object[] })
  Response (202 JSON: { id: string, status: string, runId: string, processing: boolean, deadlineAt: string | null, parts: object, publishReady: boolean, tryThis: string, warnings: string[], item?: object, pcific?: object, testAiStub?: boolean })
- `POST /api/v1/listings/{id}/retry` - Try a failed listing again, from where its last stretch of work started (the request, or the seller's answers).
  Response (202 JSON: { id: string, status: string, runId: string, processing: boolean, deadlineAt: string | null, parts: object, publishReady: boolean, tryThis: string, warnings: string[], item?: object, pcific?: object, testAiStub?: boolean })
- `POST /api/v1/listings/{id}/cancel` - Stop a listing that is working, waiting for answers or failed, together with its Safeguard review, and delete its photos unless something else still uses them.
  Response (200 JSON: { id: string, status: string, runId: string, testAiStub?: boolean })
- `POST /api/v1/listings/{id}/outcome` - What the seller did with a finished listing.
  Request (JSON: { event: string, changes?: object[], finalListing?: object | null })
  Response (200 JSON: { recorded: boolean, testAiStub?: boolean })
- `POST /api/v1/listings/{id}/publish` - Publish the newest version of a finished listing.
  Response (200 JSON: { id: string, runId: string, published: boolean, liveVersion: integer | null, version: object, tryThis: string, rechecks: object, testAiStub?: boolean })
- `POST /api/v1/listings/{id}/check` - Check now: Safeguard reviews the newest version without publishing it.
  Response (200 JSON: { id: string, runId: string, published: boolean, liveVersion: integer | null, version: object, tryThis: string, rechecks: object, testAiStub?: boolean })
- `POST /api/v1/listings/{id}/edits` - Save the whole listing as it is now as a new version, at once.
  Request (JSON: { item: object })
  Response (200 JSON: { id: string, runId: string, published: boolean, liveVersion: integer | null, version: object, tryThis: string, testAiStub?: boolean })
- `POST /api/v1/listings/{id}/chat` - The seller's edit chat, for a listing started with editChat: true.
  Request (JSON: { message?: string, accept?: boolean })
  Response (200 JSON: { id: string, runId: string, tryThis: string, reply?: string, changes?: object, version?: object, testAiStub?: boolean })
- `GET /api/v1/orbit/settings` - Orbit's settings.
  Response (200 JSON: { enabled?: boolean, about?: string | null, listingStyle?: string | null, voice?: string | null, imageFormat?: string, imageSize?: integer, previewSize?: integer, pricing?: boolean, currency?: string, notesMinLength?: integer | null, notesMaxLength?: integer | null })
- `PUT /api/v1/orbit/settings` - Change the settings sent; the rest stay.
  Request (JSON: { enabled?: boolean, about?: string | null, listingStyle?: string | null, voice?: string | null, imageFormat?: string, imageSize?: integer, previewSize?: integer, pricing?: boolean, currency?: string, notesMinLength?: integer | null, notesMaxLength?: integer | null })
  Response (200 JSON: { warnings: string[], enabled?: boolean, about?: string | null, listingStyle?: string | null, voice?: string | null, imageFormat?: string, imageSize?: integer, previewSize?: integer, pricing?: boolean, currency?: string, notesMinLength?: integer | null, notesMaxLength?: integer | null })

Full guide and troubleshooting: https://business.pcific.ai/docs/listing-generation.txt

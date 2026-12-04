# Safeguard listing check (Quick reference)

Score a listing from 0 to 10 the way a careful buyer would, see exactly what to fix, and ask the seller for what is missing.

## Endpoint cheat sheet

Required fields have no `?`; optional fields end with `?`.

- `POST /api/v1/safeguard/reviews` - Review a listing the way a careful buyer would, score it from 0 to 10, and optionally write a buyer FAQ or suggest new wording.
  Request (JSON: { category?: string | null, listing?: object | null, images?: string[] | null, requirePhotos?: boolean | null, sellerNotes?: string | null, orbitRunId?: string | null, review?: boolean | null, faq?: boolean | null, rewrite?: boolean | string[] | null, modelTier?: string | null, listingRef?: string | null })
  Response (200 text/event-stream: <SSE stream> ; 202 JSON: { id: string, status: string, reviewId: string, tryThis: string, warnings: string[], testAiStub?: boolean })
- `GET /api/v1/safeguard/reviews/{id}` - Read the review: working, done or failed.
  Response (200 JSON | text/event-stream: { status: "working" | "done" | "failed", id: string, reviewId: string, modelTier?: object, score?: integer, passed?: boolean, minimumScore?: integer, verdict?: object, banned?: object, review?: object, questions?: string[], sellerQuestions?: object[], sources?: object[], faq?: object[], rewrite?: object[], rewriteSkippedReason?: string, changes?: object[], listing?: object, pcific?: object, expiresAt?: string, tryThis?: string, error?: object, retry?: string, release?: string, warnings?: string[], testAiStub?: boolean })
- `POST /api/v1/safeguard/reviews/{id}/answers` - Send the seller's answers; the listing is updated and reviewed again.
  Request (JSON: { answers: object[] })
  Response (202 JSON: { id: string, status: string, reviewId: string, tryThis: string, warnings: string[], testAiStub?: boolean })
- `POST /api/v1/safeguard/reviews/{id}/retry` - Do a failed review again, from the same listing and answers.
  Response (202 JSON: { id: string, status: string, reviewId: string, tryThis: string, warnings: string[], testAiStub?: boolean })
- `GET /api/v1/safeguard/settings` - Safeguard's settings.
  Response (200 JSON: { enabled?: boolean, minimumScore?: integer, webSearch?: boolean, bannedItems?: string[], instructions?: string | null, voice?: string | null, orbitDefault?: boolean, verdicts?: object[], categoryVerdictStarts?: object, liveEdits?: string })
- `PUT /api/v1/safeguard/settings` - Change the settings sent; the rest stay.
  Request (JSON: { enabled?: boolean, minimumScore?: integer, webSearch?: boolean, bannedItems?: string[], instructions?: string | null, voice?: string | null, orbitDefault?: boolean, verdicts?: object[] | null, categoryVerdictStarts?: object | null, liveEdits?: string })
  Response (200 JSON: { warnings: string[], enabled?: boolean, minimumScore?: integer, webSearch?: boolean, bannedItems?: string[], instructions?: string | null, voice?: string | null, orbitDefault?: boolean, verdicts?: object[], categoryVerdictStarts?: object, liveEdits?: string })

Full guide and troubleshooting: https://business.pcific.ai/docs/safeguard.txt

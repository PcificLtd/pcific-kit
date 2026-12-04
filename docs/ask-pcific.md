# Ask PCIFIC (Quick reference)

Give customers AI answers with checked sources and optional word-for-word quotes.

## Endpoint cheat sheet

Required fields have no `?`; optional fields end with `?`.

- `POST /api/v1/ask-pcific` - Answer a customer's question from your documents, the item and, when allowed, the web.
  Request (JSON: { question: string, quotes?: boolean, modelTier?: string | null, conversationId?: string | null, listingRef?: string | null, buyer?: object | null, item?: object | null })
  Response (200 JSON | text/event-stream: { conversationId: string | null, status: "answered" | "not_covered", answer: string, blocks: object[], sources: object[], quoteAvailable: boolean, supportLink: string | null, aiNotice: string | null, modelTier: object, release: string, warnings: string[], testAiStub?: boolean })
- `GET /api/v1/ask-pcific/settings` - Ask PCIFIC's settings.
  Response (200 JSON: { enabled?: boolean, webSearch?: boolean, reviewMode?: string, fallbackMessage?: string | null, supportLink?: string | null, voice?: string | null, keepChats?: boolean, testAiStub?: boolean })
- `PUT /api/v1/ask-pcific/settings` - Change the settings sent; the rest stay.
  Request (JSON: { enabled?: boolean, webSearch?: boolean, reviewMode?: string, fallbackMessage?: string | null, supportLink?: string | null, voice?: string | null, keepChats?: boolean })
  Response (200 JSON: { warnings: string[], enabled?: boolean, webSearch?: boolean, reviewMode?: string, fallbackMessage?: string | null, supportLink?: string | null, voice?: string | null, keepChats?: boolean, testAiStub?: boolean })
- `GET /api/v1/ask-pcific/item-source` - Where Ask PCIFIC looks items up, never the header's value.
  Response (200 JSON: { url: string | null, headerName: string | null, testAiStub?: boolean })
- `PUT /api/v1/ask-pcific/item-source` - Set the address Ask PCIFIC reads an item from by its id.
  Request (JSON: { url: string, headerName?: string, headerValue?: string })
  Response (200 JSON: { url: string, headerName: string | null, testAiStub?: boolean })
- `DELETE /api/v1/ask-pcific/item-source` - Stop looking items up.
  Response (200 JSON: { url: string | null, headerName: string | null, testAiStub?: boolean })
- `POST /api/v1/ask-pcific/item-source/test` - Look one item up, to check the address works.
  Request (JSON: { id: string | integer, buyer?: object | null })
  Response (200 JSON: { id: string, item: object, testAiStub?: boolean })
- `GET /api/v1/ask-pcific/unanswered` - Questions nothing covered, newest first, so you know which documents to add.
  Query: ?limit=<integer>
  Response (200 JSON: { questions: object[], testAiStub?: boolean })
- `GET /api/v1/documents` - Every document Ask PCIFIC answers from, and how much room is left.
  Response (200 JSON: { documents: object[], limits: object })
- `POST /api/v1/documents` - Add a document as pasted text, a web page PCIFIC checks for changes daily, or an uploaded file.
  Request (JSON: { title?: string, text?: string, tags?: string[], url?: string } | multipart/form-data: { file: file, title?: string, tags?: string[] })
  Response (201 JSON: { id: string, title: string, tags: string[], source: string, url: string | null, fileName: string | null, status: string, published: boolean, liveVersion: object | null, waitingVersion: object | null, lastCheck: object | null, lastChangedAt: string | null, createdAt: string, updatedAt: string, warnings: string[] })
- `GET /api/v1/documents/{id}` - One document with its sections and versions.
  Response (200 JSON: { id: string, title: string, tags: string[], source: string, url: string | null, fileName: string | null, status: string, published: boolean, liveVersion: object | null, waitingVersion: object | null, lastCheck: object | null, lastChangedAt: string | null, createdAt: string, updatedAt: string, sections: object[], versions: object[] })
- `DELETE /api/v1/documents/{id}` - Delete a document and every version of it.
  Response (200 JSON: { deleted: boolean })
- `PUT /api/v1/documents/{id}/content` - Replace a document's content.
  Request (JSON: { title?: string, text?: string, tags?: string[], url?: string } | multipart/form-data: { file: file, title?: string, tags?: string[] })
  Response (200 JSON: { id: string, title: string, tags: string[], source: string, url: string | null, fileName: string | null, status: string, published: boolean, liveVersion: object | null, waitingVersion: object | null, lastCheck: object | null, lastChangedAt: string | null, createdAt: string, updatedAt: string, changed: boolean, warnings: string[] })
- `PUT /api/v1/documents/{id}/tags` - Set document tags without changing its source, text or approval status.
  Request (JSON: { tags: string[] })
  Response (200 JSON: { id: string, title: string, tags: string[], source: string, url: string | null, fileName: string | null, status: string, published: boolean, liveVersion: object | null, waitingVersion: object | null, lastCheck: object | null, lastChangedAt: string | null, createdAt: string, updatedAt: string })
- `POST /api/v1/documents/{id}/refresh` - Check a website document now instead of waiting for the daily check.
  Response (200 JSON: { id: string, title: string, tags: string[], source: string, url: string | null, fileName: string | null, status: string, published: boolean, liveVersion: object | null, waitingVersion: object | null, lastCheck: object | null, lastChangedAt: string | null, createdAt: string, updatedAt: string, changed: boolean })
- `POST /api/v1/documents/{id}/unpublish` - Stop using a document in answers, keeping its id and every saved version.
  Response (200 JSON: { id: string, title: string, tags: string[], source: string, url: string | null, fileName: string | null, status: string, published: boolean, liveVersion: object | null, waitingVersion: object | null, lastCheck: object | null, lastChangedAt: string | null, createdAt: string, updatedAt: string })
- `POST /api/v1/documents/{id}/publish` - Publish again with the same id and last approved text.
  Response (200 JSON: { id: string, title: string, tags: string[], source: string, url: string | null, fileName: string | null, status: string, published: boolean, liveVersion: object | null, waitingVersion: object | null, lastCheck: object | null, lastChangedAt: string | null, createdAt: string, updatedAt: string })
- `GET /api/v1/documents/{id}/versions/{versionId}` - One version's full text and sections.
  Response (200 JSON: { id: string, status: string, createdAt: string, approvedAt: string | null, approvedBy: object | null, markdown: string, sections: object[] })
- `POST /api/v1/documents/{id}/versions/{versionId}` - Dashboard only.
  Request (JSON: { decision: string })
  Response (200 JSON: { id: string, title: string, tags: string[], source: string, url: string | null, fileName: string | null, status: string, published: boolean, liveVersion: object | null, waitingVersion: object | null, lastCheck: object | null, lastChangedAt: string | null, createdAt: string, updatedAt: string })

Full guide and troubleshooting: https://business.pcific.ai/docs/ask-pcific.txt

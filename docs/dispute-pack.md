# Dispute Pack (Quick reference)

For a single shop or a platform: keep listing, sale, message and tracking evidence from the dashboard with no code or through the API, and build one sourced PDF and JSON report for each buyer dispute.

## Endpoint cheat sheet

Required fields have no `?`; optional fields end with `?`.

- `GET /api/v1/dispute-pack/settings` - This shop's Dispute Pack settings: switched on or off, message mode, default seller sections and delivery, automation rules and retention.
  Response (200 JSON: { on: boolean, messageMode: "all" | "snapshot_only", defaultSections: string[], defaultDelivery: "link" | "pdf", rules: object[], retention: object, sections: string[] })
- `PUT /api/v1/dispute-pack/settings` - Change this shop's Dispute Pack settings.
  Request (JSON: { on: boolean, messageMode: "all" | "snapshot_only", defaultSections: string[], defaultDelivery: "link" | "pdf", rules: object[], retention?: object, sections?: string[] })
  Response (200 JSON: { on: boolean, messageMode: "all" | "snapshot_only", defaultSections: string[], defaultDelivery: "link" | "pdf", rules: object[], retention: object, sections: string[] })
- `GET /api/v1/dispute-pack/emails` - This shop's email settings: whether PCIFIC sends emails for you, your design, what the emails say, the address they come from and the price per email.
  Response (200 JSON: { pcificSends: boolean, teamReady: boolean, teamAddresses: string[], sellerRelease: boolean, brand: object, pendingTeamAddresses: object[], from: string, domain: object | null, placeholders: object, defaults: object, customised: object, warnings: string[], price: object, templates?: object })
- `PUT /api/v1/dispute-pack/emails` - Change this shop's email settings.
  Request (JSON: { pcificSends: boolean, teamReady: boolean, teamAddresses: string[], sellerRelease: boolean, brand: object, templates?: object, pendingTeamAddresses?: any, customised?: any, warnings?: any, from?: any, domain?: any, placeholders?: any, defaults?: any, price?: any })
  Response (200 JSON: { pcificSends: boolean, teamReady: boolean, teamAddresses: string[], sellerRelease: boolean, brand: object, pendingTeamAddresses: object[], from: string, domain: object | null, placeholders: object, defaults: object, customised: object, warnings: string[], price: object, templates?: object })
- `POST /api/v1/dispute-pack/emails/preview` - Draw one email with an example dispute, exactly as it would be sent, from your saved settings or from settings you send.
  Request (JSON: { email: string, reason?: string, delivery?: "link" | "pdf", settings?: object })
  Response (200 JSON: { subject: string, html: string, text: string, from: string, replyTo: string | null, warnings: string[] })
- `POST /api/v1/dispute-pack/listings` - Send a listing as you hold it, with its photos as files.
  Request (multipart/form-data: { listingRef: string, listing: string, occurredAt?: string, photos?: file[] })
  Response (200/201 JSON: { status: string, listing: object, snapshot: object, photos: object[] })
- `GET /api/v1/dispute-pack/listings` - A listing's full history by your own listing id: every evidence record in time order and its disputes.
  Query: ?listingRef=<string> (required)
  Response (200 JSON: { listing: object, evidence: object[], disputes: object[] })
- `POST /api/v1/dispute-pack/listings/capture` - Send a link instead of the listing: PCIFIC opens the listing's public page itself and keeps what the page says as a listing version, at the time you give.
  Request (JSON: { listingRef: string, url: string, occurredAt?: string })
  Response (200/201 JSON: { status: string, listing: object, snapshot: object, photos: object[], photosSkipped: object[] })
- `POST /api/v1/dispute-pack/listings/batch` - Send your existing live listings in one go on your first day, so a dispute about a listing made before you connected still has the listing as it was.
  Request (JSON: { listings: object[] })
  Response (200 JSON: { stored: integer, unchanged: integer, listings: object[] })
- `POST /api/v1/dispute-pack/import` - Bring in the history you held before connecting Dispute Pack: past versions of each listing with their own dates, past sales, buyer and seller messages, and courier tracking, so...
  Request (JSON: { lookbackMonths: 3 | 6 | 12 | 18, listings: object[] })
  Response (200 JSON: { lookbackMonths: integer, earliestAllowed: string, receivedAt: string, stored: integer, unchanged: integer, listings: object[] })
- `GET /api/v1/dispute-pack/listings/{listingCode}` - A listing's full history by PCIFIC's listing code: every evidence record in time order and its disputes.
  Response (200 JSON: { listing: object, evidence: object[], disputes: object[] })
- `POST /api/v1/dispute-pack/sales` - Record a sale.
  Request (JSON: { listingRef: string, buyerId: string, orderId: string, soldAt: string, price?: object, amount?: number, currency?: string })
  Response (201 JSON: { listing: object, sale: object, snapshot: object | null, warning: object | null })
- `POST /api/v1/dispute-pack/messages` - Store one buyer or seller message, one conversation per buyer per listing.
  Request (JSON: { listingRef: string, buyerId: string, role: "buyer" | "seller", messageId: string, sentAt: string, text?: string, message?: string, attachments?: object[] })
  Response (200/201 JSON: { listing: object, message: object })
- `POST /api/v1/dispute-pack/tracking` - Store tracking details and scan events exactly as given.
  Request (JSON: { orderId: string, carrier: string, trackingNumber: string, listingRef?: string, events?: object[], deliveredAt?: string | null })
  Response (200/201 JSON: { listing: object, tracking: object })
- `POST /api/v1/dispute-pack/disputes` - Start a dispute when your buyer presses dispute.
  Request (JSON: { listingRef: string, buyerId: string, orderId: string, disputeId: string, reason: string, note?: string, sellerEmail?: string })
  Response (201 JSON: { id: string, dispute: object, report: object, warning: object | null, message?: string })
- `GET /api/v1/dispute-pack/disputes` - This shop's disputes, newest first, a page at a time: send nextCursor back as ?cursor= for the next page.
  Query: ?status=<string>, ?limit=<integer>, ?cursor=<string>
  Response (200 JSON: { disputes: object[], nextCursor: string | null })
- `GET /api/v1/dispute-pack/disputes/{id}` - A dispute and its report as JSON, every version listed and every seller release.
  Query: ?version=<integer>
  Response (200 JSON: { id: string, dispute: object, warning: object | null, report: object, versions: object[], releases: object[], emails: object[] })
- `GET /api/v1/dispute-pack/disputes/{id}/pdf` - The report as a PDF for dispute evidence: A4 portrait, 12 pt text or larger, up to 4.5 MB, ending with every cited record's hash and signature.
  Query: ?version=<integer>
  Response (200 application/pdf: <PDF bytes>)
- `POST /api/v1/dispute-pack/disputes/{id}/regenerate` - Write the report again as a new version.
  Response (201 JSON: { report: object })
- `POST /api/v1/dispute-pack/disputes/{id}/close` - Close the dispute.
  Request (JSON: { outcome?: string })
  Response (200 JSON: { dispute: object })
- `POST /api/v1/dispute-pack/disputes/{id}/release` - Release the report, or chosen sections, to the seller as a secure link that expires after 14 days or as a PDF.
  Request (JSON: { sections: string | string[], delivery: "link" | "pdf", version?: integer, sellerEmail?: string, sendEmail?: boolean })
  Response (201 JSON: { release: object })
- `GET /api/v1/dispute-pack/releases/{releaseId}/pdf` - The released PDF, holding only the released sections, to attach to your own email to the seller.
  Response (200 application/pdf: <PDF bytes>)
- `POST /api/v1/dispute-pack/releases/{releaseId}/revoke` - Revoke a release, a link or a PDF one.
  Response (200 JSON: { release: object })

Full guide and troubleshooting: https://business.pcific.ai/docs/dispute-pack.txt

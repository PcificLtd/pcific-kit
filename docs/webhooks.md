# Webhooks (Quick reference)

Receive signed notifications when work finishes. Setup, events, signature checks, delivery logs, retries and polling recovery.

## Endpoint cheat sheet

Required fields have no `?`; optional fields end with `?`.

- `GET /api/v1/webhooks` - List this shop's endpoints and supported event names.
  Response (200 JSON: { endpoints: object[], deletedEndpoints: object[], eventTypes: string[] })
- `POST /api/v1/webhooks` - Add a signed webhook endpoint for this shop.
  Request (JSON: { url: string, test: boolean, events: string[] })
  Response (201 JSON: { endpoint: object, firstCreated: boolean, secret: string })
- `GET /api/v1/webhooks/stream` - Stream live test-mode webhook envelopes over Server-Sent Events (text/event-stream) for local development.
  Query: ?since=<string>
  Response (200 text/event-stream: <SSE stream>)
- `GET /api/v1/webhooks/{id}` - Read one of this shop's endpoints, in the same shape as an item in the list, plus deletedAt.
  Response (200 JSON: { id: string, url: string, test: boolean, events: string[], createdAt: string, deletedAt: string | null })
- `PUT /api/v1/webhooks/{id}` - Edit the URL and event subscriptions.
  Request (JSON: { url: string, test: boolean, events: string[] })
  Response (200 JSON: { endpoint: object })
- `DELETE /api/v1/webhooks/{id}` - Remove the endpoint and cancel pending deliveries.
  Response (204 No body)
- `POST /api/v1/webhooks/{id}/rotate-secret` - Replace the signing secret and show the new one once.
  Response (200 JSON: { secret: string })
- `POST /api/v1/webhooks/{id}/test` - Queue webhook.test to this endpoint only.
  Response (202 JSON: { eventId: string, message: string })
- `POST /api/v1/webhooks/{id}/deliveries/{deliveryId}/resend` - Send one delivery's event again to this endpoint's current address: the same event, its id included, with a fresh timestamp and signature from the current secret.
  Response (202 JSON: { deliveryId: string, resentFrom: string, eventId: string, message: string })
- `GET /api/v1/webhooks/{id}/deliveries` - Read the newest 100 delivery outcomes for this shop's endpoint, including helpful failure messages.
  Response (200 JSON: { deliveries: object[] })

Full guide and troubleshooting: https://business.pcific.ai/docs/webhooks.txt

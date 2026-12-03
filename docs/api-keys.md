# API keys and permissions (Quick reference)

Test keys and live keys, what each permission opens, how long a key lasts, optional request signing, and how to check a key.

## Endpoint cheat sheet

Required fields have no `?`; optional fields end with `?`.

- `GET /api/v1/key` - Which key this is, what it may do and, for a test key, how much of today's cap is left.
  Response (200 JSON: { id: string, name: string, kind: string, prefix: string, can: string[], marketplace: object | null, expiresAt: string | null, dailyCap: object | null })
- `GET /api/v1/me` - Identify this key and its business without any extra permission.
  Response (200 JSON: { id: string, name: string, kind: string, prefix: string, marketplace: object | null, expiresAt: string | null, dailyCap: object | null, business: object, scopes: string[] })
- `POST /api/key-link` - Link a test key to a script without showing the key in its output.
  Request (JSON: { suggestedName: string, destination: string, scopes?: string[], shop?: string | null, mode?: string } | { action: "poll" | "wait" | "collect" | "cancel", id: string, waitSeconds?: integer })
  Response (200 JSON | text/plain: { status: string, expiresAt: string } ; 201 JSON: { id: string, suggestedName: string, destination: string, status: string, startedAt: string, expiresAt: string, confirmationCode: string, pollToken: string, approvalUrl: string, scopes: string[] | null, shop: string | null, claimed: boolean, shopNote?: string })

Full guide and troubleshooting: https://business.pcific.ai/docs/api-keys.txt

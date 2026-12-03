# Message Check (Quick reference)

Check each chat message before it is sent, flag contact details and requests to pay elsewhere without blocking honest chat, and choose what happens to each.

## Endpoint cheat sheet

Required fields have no `?`; optional fields end with `?`.

- `POST /api/v1/message-check` - Check one chat message before it is delivered, and get what to do with it: allow, mask_warn, confirm or block.
  Request (JSON: { text?: string, message?: string, conversationId?: string, sender?: object, context?: object, confirmToken?: string, metadata?: object })
  Response (200 JSON: { id: string | null, checkId: string, verdict: string, shadow: boolean, enforce: boolean, categories: object[], maskSpans: object[], maskedText: string, readerWarning: object | null, senderWarning: object | null, reason: string, decidedBy: string, sentAnyway: boolean, newAccount: boolean | null, model: object | null, warnings: string[], confirmToken?: string, confirmExpiresAt?: string, receipt?: string, receiptExpiresAt?: string, metadata?: object })
- `POST /api/v1/message-check/present` - Where to mask and whether to warn, for messages you are about to show.
  Request (JSON: { messages: object[], conversationId?: string })
  Response (200 JSON: { shadow: boolean, enforce: boolean, readerWarning: object | null, messages: object[] })
- `POST /api/v1/message-check/receipts/verify` - Verify a signed receipt from POST /api/v1/message-check (or from <pcific-chat>) before saving a message on your server.
  Request (JSON: { receipt: string, text?: string, message?: string, conversationId?: string, senderId?: string, maskedText?: string })
  Response (200 JSON: { valid: boolean, verdict: string, enforce: boolean, shadow: boolean, expiresAt: string, maskedTextChecked: boolean, checkId: string })
- `GET /api/v1/message-check/policy` - Read this business's Message Check policy, or the defaults if it was never saved.
  Response (200 JSON: { policy: object, defaults: object, presets: object, updatedAt: string | null })
- `PUT /api/v1/message-check/policy` - Replace the policy.
  Request (JSON: { shadowMode?: boolean, checkoutPaymentMethods?: string[], rules?: object, conditions?: object, warnings?: object, exceptions?: object, customRules?: object[], strictness?: string, thresholds?: object, alerts?: object, shopName?: string })
  Response (200 JSON: { policy: object, defaults: object, presets: object, updatedAt: string | null })
- `GET /api/v1/message-check/flags` - The review list: flagged messages from the last 90 days, newest first, with details hidden.
  Query: ?verdict=<string>, ?review=<string>, ?limit=<integer>, ?before=<string>
  Response (200 JSON: { flags: object[], next: string | null, retentionDays: integer })
- `PUT /api/v1/message-check/flags/{id}/review` - Mark a flag as the right call (correct) or the wrong call (wrong), or clear it with null.
  Request (JSON: { review: string | null })
  Response (200 JSON: { id: string, review: string | null })

Full guide and troubleshooting: https://business.pcific.ai/docs/message-check.txt

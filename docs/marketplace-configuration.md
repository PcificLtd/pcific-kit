# Shop configuration (Quick reference)

Your shops, and the settings that shape every tool for each shop: shared settings, and one set of settings for each tool.

## Endpoint cheat sheet

Required fields have no `?`; optional fields end with `?`.

- `GET /api/v1/marketplaces` - Your business's shops, oldest first.
  Response (200 JSON: { marketplaces: object[], shopLimit: integer })
- `POST /api/v1/marketplaces` - Add a shop, from scratch or as a one-time copy of chosen parts of one of your shops.
  Request (JSON: { name: string, copyFrom?: string, copy?: string[] })
  Response (201 JSON: { id: string, name: string, createdAt: string, copiedFrom: string | null, copied: string[], warnings: string[] })
- `GET /api/v1/marketplaces/{id}` - One of your shops.
  Response (200 JSON: { id: string, name: string, createdAt: string })
- `PUT /api/v1/marketplaces/{id}` - Rename a shop.
  Request (JSON: { name: string })
  Response (200 JSON: { id: string, name: string, createdAt: string })
- `DELETE /api/v1/marketplaces/{id}` - Delete a shop and everything that is only its own: its settings, listing fields, documents, photos, listings, reviews and spending limits.
  Response (200 JSON: { deleted: boolean, id: string, name: string, cancelledKeys: integer })
- `GET /api/v1/marketplace/settings` - The shop's settings every tool shares: the name they use for your shop, the language Orbit and Safeguard write in, your voice, and the AI notice sent with Ask PCIFIC's answers.
  Response (200 JSON: { name: string, language: string | null, voice: string, aiNotice: string | null, aiNoticeIsStandard: boolean })
- `PUT /api/v1/marketplace/settings` - Change the shop's shared settings.
  Request (JSON: { expected?: object, name?: string | null, language?: string | null, voice?: string | null, aiNotice?: string | null })
  Response (200 JSON: { name: string, language: string | null, voice: string, aiNotice: string | null, aiNoticeIsStandard: boolean, warnings: string[] })
- `GET /api/v1/spend-limits` - The shop's daily, weekly and monthly credit limits, and what each window has spent.
  Response (200 JSON: { limits: object, windows: object[] })
- `PUT /api/v1/spend-limits` - Set any of the shop's daily, weekly and monthly credit limits; null clears one.
  Request (JSON: { daily?: string | integer | null, weekly?: string | integer | null, monthly?: string | integer | null, limits?: object })
  Response (200 JSON: { limits: object, windows: object[] })

Full guide and troubleshooting: https://business.pcific.ai/docs/marketplace-configuration.txt

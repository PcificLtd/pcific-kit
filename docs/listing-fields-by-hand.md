# Set up your listing fields (Quick reference)

Describe what a listing looks like in your shop, one file per category, and publish it as a numbered version.

## Endpoint cheat sheet

Required fields have no `?`; optional fields end with `?`.

- `GET /api/v1/catalogue/status` - How big your catalogue of listing categories is and how fresh: the newest published version of your listing fields.
  Response (200 JSON: { catalogue: object, message: string })
- `PUT /api/v1/schema-draft/categories/{category}` - Upload one category's JSON Schema file into the working copy, stored byte for byte.
  Query: ?parent=<string>
  Request (JSON: { ... })
  Response (200 JSON: { category: string, parent: string | null, fieldCount: integer, warnings: object[] })
- `GET /api/v1/schema-draft/categories/{category}` - Read one saved draft category's schema file, exactly as it was sent.
  Response (200 application/schema+json: <JSON Schema object>)
- `DELETE /api/v1/schema-draft/categories/{category}` - Remove a category from the working copy.
  Response (204 No body)
- `GET /api/v1/schema-draft` - The working copy's saved categories and changes since the latest published version.
  Response (200 JSON: { categories: object[], comparison: object })
- `GET /api/v1/schema-draft/export` - Export the draft with every category, parent and exact saved file text, up to 16 MiB of saved files and category names.
  Response (200 JSON: { categories: object[] })
- `POST /api/v1/schema-versions/{version}/republish` - Publish an earlier version again as a new version.
  Response (201 JSON: { version: integer, publishedAt: string, categories: object[] })
- `POST /api/v1/schema-versions` - Publish the working copy as the next numbered version.
  Request (JSON: { about?: string | null })
  Response (201 JSON: { version: integer, categories: object[], warnings: object[], about?: string })
- `GET /api/v1/schema-versions` - Every published version, newest first, and the newest version's categories.
  Response (200 JSON: { versions: object[], newestCategories: object[] })
- `GET /api/v1/schema-versions/{version}` - One version's categories.
  Response (200 JSON: { version: integer, publishedAt: string, categories: object[] })
- `GET /api/v1/schema-versions/{version}/categories/{category}` - One category's schema file in a version, exactly as it was sent.
  Response (200 application/schema+json: <JSON Schema object>)

Full guide and troubleshooting: https://business.pcific.ai/docs/listing-fields-by-hand.txt

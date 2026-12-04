# pcific

Zero-dependency open-source CLI for [PCIFIC Business](https://business.pcific.ai). Connect a project in one command, copy clean owned code into your repo (default) or install `@pcific/sdk`, search and edit all 192 API operations, push listing schemas, inspect usage and logs, test signed webhooks locally, and run a local test-key-only MCP server for coding agents.

## Quickstart

```bash
npx pcific init
```

- **Copy mode (default):** writes clean, readable, zero-dependency files directly into your repo (TypeScript, JavaScript, or Python) and adds nothing to `package.json`. Refresh managed files anytime with `npx pcific sync`.
- **Package mode:** installs `@pcific/sdk` and generates a thin starter client and optional PCIFIC Kit embed-session route.

## Commands

### Setup, authentication, and verification

- `pcific init [--mode copy|package] [--yes] [--plain] [--json]` — Link a test key via browser approval into `.env` (never printed), protect `.gitignore`, scaffold client + typed PCIFIC Kit loader + starter route + `PCIFIC.md`, and run a live health check.
- `pcific login [--reauth] [--shop <name>] [--plain] [--json]` — Sign in through your browser and link a test key straight into `.env` without scaffolding or modifying code files.
- `pcific logout [--plain] [--json]` — Remove local `PCIFIC_TEST_KEY` and `PCIFIC_MARKETPLACE_ID` from `.env` (and point to `/dashboard/keys` to revoke on the server).
- `pcific whoami [--plain] [--json]` — Show the active business, shop, key name and prefix, permissions, and daily test cap from `/api/v1/me`.
- `pcific sync [--apply]` — Check `/changelog.txt?since=<date>` and refresh managed Copy-mode files without touching your own code.
- `pcific doctor [--json]` — Verify `.env`, `.gitignore`, API key identity and scopes, daily test cap, and catalogue schema status.
- `pcific go-live [--no-open] [--json]` — Run production preflight checks, open `/dashboard/keys` so the business owner creates the live key themselves, and print copy-ready production environment variables.

### Universal OpenAPI CLI (all 192 public operations)

- `pcific search "<query>" [--limit N] [--json]` — Search all 192 PCIFIC API operations offline in milliseconds.
- `pcific api list [--tag <tag>] [--json]` — List every public PCIFIC API operation.
- `pcific api describe <operationId> [--json]` — Show HTTP method, path, parameters, body fields, and an example command.
- `pcific api <operationId> [--param k=v] [--query k=v] [--data '<json>'|@file.json] [--dry-run] [--json]` — Preview locally (`--dry-run`) or execute any read/write operation (shop settings, tool settings, Message Check policy, embed branding, spend limits, documents, webhooks, shops) with automatic `Idempotency-Key` headers.

### Schemas, inspection, webhooks, and coding agents

- `pcific schema discover` / `pcific schema push [--file <path>] [--publish] [--about "..."] [--dry-run]` — Discover Zod, TypeScript, Prisma, or JSON Schema product models, diff against your shop's draft, upload, and publish a version.
- `pcific usage [--json]` — Show credit balance, monthly tool totals, spend limits, and daily test cap.
- `pcific stats [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--json]` — Show analytics and monitoring summary.
- `pcific logs [--limit N] [--id <requestId>] [--json]` — List recent requests or inspect one request by ID.
- `pcific docs [slug] [--quick] [--changelog --since YYYY-MM-DD]` — Read `/llms.txt`, plain-text docs, quick cheat sheets, or `/changelog.txt` without an API key.
- `pcific webhooks listen --forward <url>` / `pcific webhooks trigger <event> --forward <url>` / `pcific webhooks list` — Test signed `PCIFIC-Signature` webhooks locally across all 13 event types.
- `pcific mcp` — Start a local stdio MCP server strictly limited to test keys.

## Security guarantees

- CLI and MCP commands operate on **test keys only** (`PCIFIC_TEST_KEY`) and refuse live keys (`pcific_live_...`).
- Test keys written during `pcific init` and `pcific login` use atomic `0600` file writes and are never printed to stdout or stderr.
- Live keys stay on `/dashboard/keys` for the business owner to place directly into their production hosting provider.

## License

MIT

---
name: pcific
description: Connect, configure, test, and verify PCIFIC Business integrations (Safeguard, Orbit, Ask PCIFIC, PixelTrace, Message Check, Dispute Pack) using the zero-dependency `pcific` CLI. Use when integrating PCIFIC into a shop or platform, discovering or calling PCIFIC OpenAPI operations, pushing listing schemas, inspecting logs or usage, testing webhooks locally, or preparing to go live.
---

# PCIFIC CLI Skill

Use the `pcific` CLI (`npx pcific ...`) to work with PCIFIC Business from any coding agent (Claude Code, Cursor, Codex, Antigravity) without guessing endpoints or handling secret keys in chat.

## Core Safety Rules

1. **Test keys only**: Never ask the user to paste a live key (`pcific_live_...`) into chat, terminal commands, or local `.env`. The `pcific` CLI refuses `pcific_live_...` keys everywhere.
2. **Link test keys without pasting secrets**: Run `npx pcific init` so the human approves a scoped test key in their browser and the CLI writes `PCIFIC_TEST_KEY` (and `PCIFIC_MARKETPLACE_ID` when scoped to one shop) directly into `.env`.
3. **Always preview writes first**: Run `npx pcific api <operationId> ... --dry-run` before sending a write request. `--dry-run` is a local CLI preview only and never sends `?dryRun=1` to the server.
4. **Never repeat query parameters**: PCIFIC rejects repeated query parameters with `400 QUERY_PARAMETER_REPEATED`. Pass each `--query key=value` once.
5. **Production key selection**: In application code, store `PCIFIC_TEST_KEY` and `PCIFIC_LIVE_KEY` separately and select between them using `PCIFIC_MODE` (`test` or `live`, defaulting to `test` outside production).
6. **Live key handoff**: When the integration is ready for production, run `npx pcific go-live`. It runs preflight checks with the test key and opens `https://business.pcific.ai/dashboard/keys` so the human owner creates and copies the live key straight into their hosting provider's secret manager.

## Fast Workflow

### 1. Initialize, add UI components, and verify setup

```bash
npx pcific init
npx pcific add safeguard orbit
npx pcific login
npx pcific whoami
npx pcific doctor --smoke
npx pcific smoke
```

- `init` links a test key into `.env` without printing it, scaffolds client code (defaulting to **package mode** for Node/TypeScript/JavaScript and **copy mode** for Python), never overwrites hand-written files lacking `@pcific-generated` unless `--force` is passed, and supports `--setup-agent` to configure Cursor / Claude Code MCP automatically.
- `add <safeguard|orbit|ask|pixel-trace|trust|chat|emails|all>` copies only the selected Svelte 5 / Astro components, required primitives, and a ready-to-render `PcificFrame` host + tool wrapper (installing `qrcode` only when `pixel-trace` or `orbit` is added), generates typed React wrappers around `<pcific-*>` for Next.js / React / Remix repos, or copies transactional email templates (`emails`).
- `login` links a test key into `.env` through the browser without scaffolding files (use `--reauth` to rotate or switch shops); `whoami` inspects the active account and key from `/api/v1/me`; `logout` clears local test keys from `.env`.
- `doctor` checks `.env`, `.gitignore`, test key validity, usage allowance, and published listing schema readiness (`doctor --smoke` also runs the smoke suite).
- `smoke` discovers active scopes from `GET /api/v1/key` and runs one free `X-PCIFIC-Test-AI: stub` check per permitted tool (including PixelTrace create + retract cleanup), reporting latency and `tryThis` guidance on failure. Filter with `--tools message-check,safeguard`.

### 2. Discover any of the 142 public API operations locally (zero network calls)

```bash
npx pcific search "safeguard settings"
npx pcific search "embed branding" --limit 5
npx pcific search "spend limits"
npx pcific search "message check policy"
npx pcific api list --tag Safeguard
```

Non-TTY callers automatically receive compact JSON to save context tokens. Pass `--plain` for plain text or `--json` to force compact JSON.

### 3. Inspect an operation's exact contract before calling it

```bash
npx pcific api describe put-safeguard-settings
npx pcific api describe put-message-check-policy
```

`describe` resolves OpenAPI `$ref` schemas locally and prints path parameters, query parameters, required/optional JSON body fields, descriptions, and an example command.

### 4. Preview and execute API calls with your test key

```bash
# Local preview only (no network call, Authorization redacted)
npx pcific api put-safeguard-settings \
  --data '{"minimumScore":7,"webSearch":true}' \
  --dry-run

# Execute against PCIFIC with automatic Idempotency-Key on writes
npx pcific api put-safeguard-settings \
  --data '{"minimumScore":7,"webSearch":true}'

# Path and query parameters
npx pcific api get-webhook --param id=<webhook-id>
npx pcific api list-request-logs --query limit=10
```

- `--data` accepts inline JSON, `@path/to/payload.json`, or `-` for stdin.
- Non-GET calls automatically send a fresh `Idempotency-Key` header (override with `--idempotency-key <key>`).
- When `PCIFIC_MARKETPLACE_ID` is set (or `--marketplace-id <id>` is passed), `?marketplaceId=<id>` is appended automatically on operations that accept a `marketplaceId` query parameter (unless already provided via `--query`).
- On non-2xx responses, the CLI surfaces PCIFIC's `code`, `error`, `tryThis`, `problems`, and `requestId`.

### 5. Push and publish listing schemas

```bash
npx pcific schema push --publish
```

Orbit and Safeguard require a published listing schema version describing your shop's categories and fields.

### 6. Check usage, analytics, logs, and plain-text docs

```bash
# Credit balance, per-tool prices, spend limits, and daily test cap
npx pcific usage

# Combined /api/v1/analytics + /api/v1/monitoring/summary
npx pcific stats --from 2026-01-01 --to 2026-01-31

# Request logs (requires a test key with the explicit `logs` scope)
npx pcific logs --limit 20
npx pcific logs --id <requestId>

# Plain-text documentation (no API key required)
npx pcific docs                       # /llms.txt index
npx pcific docs safeguard             # /docs/safeguard.txt
npx pcific docs safeguard --quick     # compact JSON cheat sheet
npx pcific docs --changelog --since 2026-01-01
```

### 7. Test webhooks live or locally, run the offline mock server, and configure MCP

```bash
# Stream real test-mode webhooks over SSE (/api/v1/webhooks/stream), sign locally, and forward to your app
# Pass --local to stay offline and use local trigger posts only
npx pcific webhooks listen --forward http://127.0.0.1:3000/api/webhooks/pcific

# Trigger a single signed test webhook event against your local receiver
npx pcific webhooks trigger safeguard.review_finished --forward http://127.0.0.1:3000/api/webhooks/pcific

# Run a zero-dependency offline mock server for CI & local tests (honors [PCIFIC_TEST_*] markers + SSE)
npx pcific mock --port 4321

# Merge test-key-only PCIFIC MCP config into .cursor/mcp.json / .mcp.json and agent docs
npx pcific mcp install --dry-run
npx pcific mcp install

# Start the local PCIFIC MCP server for agent tool access (supports stub: true on all test tools)
npx pcific mcp
```

### 8. Prepare for production go-live

```bash
npx pcific go-live
```

`go-live` verifies:
1. Your test key and shop identity via `GET /api/v1/key`.
2. Whether a listing schema version is published via `GET /api/v1/catalogue/status`.
3. Whether webhook endpoints are configured via `GET /api/v1/webhooks`.
4. Local hygiene (`.gitignore` excludes `.env`, no live key in local `.env`, and codebase references `PCIFIC_MODE` and `PCIFIC_LIVE_KEY`).

It then opens `https://business.pcific.ai/dashboard/keys` (skip with `--no-open`) and prints copy-ready environment variables (`PCIFIC_MODE=live`, `PCIFIC_LIVE_KEY=<paste from dashboard>`, `PCIFIC_MARKETPLACE_ID=<id>`) and secret commands for Vercel, Cloudflare Workers (`wrangler secret put`), Fly.io, and Railway.

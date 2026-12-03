# pcific-kit

The open-source developer kit for [PCIFIC Business](https://business.pcific.ai): the zero-dependency CLI (`pcific`), zero-dependency TypeScript SDK (`@pcific/sdk`), open-source Agent Skill (`skills/pcific/SKILL.md`), copyable Svelte 5 shop UI templates, OpenAPI 3.1 contract, compact endpoint cheat sheets, and runnable examples for all six PCIFIC tools.

PCIFIC helps online shops automate listing creation (**Orbit**), review listing quality (**Safeguard**), answer buyer questions with checked sources (**Ask PCIFIC**), capture and verify live photos (**PixelTrace**), guard buyer-seller chat (**Message Check**), and compile evidence reports for chargebacks (**Dispute Pack**).

## Quickstart (one command, zero installed packages by default)

Run `npx pcific init` inside your shop's repository to link a test key into `.env` without copy-pasting secrets, verify the connection, and choose between copying zero-dependency typed source files directly into your repo (default) or installing `@pcific/sdk`:

```bash
npx pcific init
```

You can also search, preview, and edit any of the 142 PCIFIC API operations, push listing schemas, inspect logs, test signed webhooks locally, or start a local test-key-only MCP server for coding agents:

```bash
npx pcific search "safeguard settings"
npx pcific api put-safeguard-settings --data '{"bannedItems":["weapons"]}' --dry-run
npx pcific schema push --publish
npx pcific doctor
npx pcific mcp
npx pcific go-live
```

## Install `@pcific/sdk` directly

```bash
npm install @pcific/sdk
```

## 10-line quickstart

Always select the test or live key explicitly with `PCIFIC_MODE` (defaulting to `"test"` outside production so local development never hits live quotas by accident):

```ts
import { createPcificClient } from "@pcific/sdk";

// Automatically uses PCIFIC_MODE (defaulting to "test" outside production)
// and warns if PCIFIC_LIVE_KEY is active locally.
const pcific = createPcificClient({
  marketplaceId: process.env.PCIFIC_MARKETPLACE_ID,
});

const check = await pcific.messageCheck.check({
  conversationId: "conv_8812",
  text: "Can you send me your WhatsApp number so we can pay off-site?",
  sender: { id: "buyer_42", role: "buyer" },
});
console.log(check.verdict, check.maskedText);
```

Set `PCIFIC_TEST_KEY=pcific_test_...` locally (free within the daily test allowance of 200 AI requests per shop per UTC day). Only set `PCIFIC_MODE=live` and `PCIFIC_LIVE_KEY=pcific_live_...` on your production server.

## What is in this repository

- **`cli/`**: `pcific`, a zero-dependency Node.js CLI (`npx pcific init`, `login`, `logout`, `whoami`, `sync`, `doctor`, `search`, `api`, `schema push`, `usage`, `stats`, `logs`, `docs`, `mcp`, `webhooks`, `go-live`) for humans and coding agents.
- **`sdk/`**: `@pcific/sdk`, a zero-dependency TypeScript client for Node.js 22+ and modern runtimes, with typed endpoints, Server-Sent Events (SSE) streaming helpers, PCIFIC Kit web-component types (`@pcific/sdk/kit`), and webhook/receipt verification (`@pcific/sdk/verify`).
- **`skills/`**: Open-source Agent Skill (`skills/pcific/SKILL.md`) teaching coding agents how to use `pcific` safely on test keys.
- **`ui/`**: Copyable Svelte 5 components, CSS modules, WCAG AA contrast theme helpers (`theme.ts`), inline-styled email templates (`emails.ts`), and the `<pcific-*>` custom-element embed script (`embed/kit.ts`). Every import is plain relative so you can copy files straight into your app.
- **`openapi/`**: Canonical OpenAPI 3.1 specification (`openapi.json`) built from PCIFIC's route definitions.
- **`docs/`**: Compact Markdown/plain-text endpoint cheat sheets for all six tools plus API keys, shop configuration, listing fields, and webhooks (also live at `https://business.pcific.ai/docs/<slug>/quick.txt`).
- **`examples/`**: End-to-end examples wiring all six tools (`examples/all-six-tools/`) and an Astro + Svelte 5 shop route (`examples/astro-svelte/`).

## Documentation

Full guides, error codes, and live plain-text docs: [https://business.pcific.ai/docs](https://business.pcific.ai/docs)

## License

MIT. See [LICENSE](./LICENSE).

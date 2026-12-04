# Changelog

All notable changes to `pcific-kit`, `@pcific/sdk`, and `pcific` are documented in this file.

## 0.3.0

- Upgraded `@pcific/sdk` to `0.3.0`: added `@pcific/sdk/handlers` framework-agnostic route handlers, typed error and resilience helpers (safe 429 retry and timeouts), webhook and catalogue helpers, expanded TypeScript types, and offline OpenAPI 3.1 + README contract tests.
- Upgraded `pcific` CLI to `0.3.0`: added `pcific add` (supporting `ui/shared/`, `ui/svelte/`, `ui/react/`, and `emails`), `pcific mock`, `pcific smoke`, `pcific mcp install`, live test webhook streaming, improved `init`, `sync`, `doctor`, and `go-live` checks, plus the Next.js App Router example in `examples/nextjs-app/` and updated `skills/pcific/SKILL.md`.
- Synced `openapi/openapi.json`, `sdk/src/generated-types.ts`, and endpoint quick guides (`docs/ask-pcific.md`, `docs/listing-generation.md`, `docs/safeguard.md`, `docs/webhooks.md`) with live SSE streaming, test AI stubs (`X-PCIFIC-Test-AI`), live test webhook stream (`GET /api/v1/webhooks/stream`), and Prompt Harness endpoints.
- Added macOS Zsh npm publish helper script (`scripts/publish-npm.zsh`).

## 0.2.0

- Added the zero-dependency `pcific` CLI in `cli/` (`npx pcific init`, `login`, `logout`, `whoami`, `sync`, `doctor`, `search`, `api`, `schema push`, `usage`, `stats`, `logs`, `docs`, `mcp`, `webhooks`, `go-live`) supporting Copy mode (zero installed packages, TypeScript/JavaScript/Python) and Package mode (`@pcific/sdk`), strictly restricted to test keys.
- Added `@pcific/sdk/kit` typed web-component loader and custom-element declarations for all six `<pcific-*>` tags and their custom events.
- Added the open-source Agent Skill in `skills/pcific/SKILL.md` for coding agents.
- Added copyable React 18/19 shop UI templates for all six tools (`safeguard`, `orbit`, `ask`, `pixel-trace`, `trust`, `chat`), all 16 UI primitives, and `QrCode.tsx` under `ui/react/`.
- Reorganised `ui/` cleanly into `ui/shared/` (framework-agnostic styles, theming, emails, API helpers, and `<pcific-*>` custom elements), `ui/svelte/`, and `ui/react/`.
- Added a React shop integration example in `examples/react/`.
- Added automated TypeScript typecheck and Vitest test jobs in CI for `sdk/`, `cli/`, `ui/react/`, and `ui/svelte/`.

## 0.1.0

Initial public release of `pcific-kit`:

- Added `@pcific/sdk` in `sdk/` with zero runtime dependencies, explicit `PCIFIC_MODE` key helpers, SSE stream support, and offline signature/receipt verification.
- Exported copyable Svelte 5 shop UI templates in `ui/` covering all six UIs (`safeguard`, `orbit`, `ask`, `pixel-trace`, `trust`, `chat`), 16 UI primitives, `theme.ts`, `emails.ts`, and the `<pcific-*>` embed kit (`embed/kit.ts`) with clean relative imports.
- Published the canonical OpenAPI 3.1 contract in `openapi/`.
- Generated compact endpoint cheat sheets in `docs/` for all six tools plus API keys, shop configuration, listing fields, and webhooks.
- Added runnable integration examples in `examples/all-six-tools/` and `examples/astro-svelte/`.

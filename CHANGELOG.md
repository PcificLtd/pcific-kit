# Changelog

All notable changes to `pcific-kit`, `@pcific/sdk`, and `pcific` are documented in this file.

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

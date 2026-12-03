# Changelog

All notable changes to `pcific-kit` and `@pcific/sdk` are documented in this file.

## 0.1.0

Initial public release of `pcific-kit`:

- Added `@pcific/sdk` in `sdk/` with zero runtime dependencies, explicit `PCIFIC_MODE` key helpers, SSE stream support, and offline signature/receipt verification.
- Exported copyable Svelte 5 shop UI templates in `ui/` covering all six UIs (`safeguard`, `orbit`, `ask`, `pixel-trace`, `trust`, `chat`), 16 UI primitives, `theme.ts`, `emails.ts`, and the `<pcific-*>` embed kit (`embed/kit.ts`) with clean relative imports.
- Published the canonical OpenAPI 3.1 contract in `openapi/`.
- Generated compact endpoint cheat sheets in `docs/` for all six tools plus API keys, shop configuration, listing fields, and webhooks.
- Added runnable integration examples in `examples/all-six-tools/` and `examples/astro-svelte/`.

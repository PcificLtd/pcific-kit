# Next.js App Router + PCIFIC Starter

Minimal Next.js App Router (TypeScript) shop integration showing:

1. **Lazy server client** (`src/lib/pcific.ts`) using `@pcific/sdk` (`createPcificClient()` automatically switches between `PCIFIC_TEST_KEY` and `PCIFIC_LIVE_KEY` via `PCIFIC_MODE`).
2. **Origin-checked embed session route** (`src/app/api/pcific/embed-session/route.ts`).
3. **Signed webhook receiver** (`src/app/api/webhooks/pcific/route.ts`) using `verifyWebhookSignature` from `@pcific/sdk`.
4. **Typed React component wrapper** (`src/components/pcific/PcificSafeguard.tsx`) around `<pcific-safeguard>` using `@pcific/sdk/kit`.

## Quick start

```bash
npm install

# 1. Link a test API key into .env (never paste live keys locally)
npx pcific init

# 2. Verify all permitted tools with free synthetic stub requests
npx pcific smoke

# 3. Optional: add more React components (orbit, ask, pixel-trace, trust, chat, emails)
npx pcific add orbit ask

# 4. Run the Next.js app
npm run dev
```

## Offline CI / local testing without network calls

```bash
# Terminal 1: start the offline OpenAPI-backed mock server
npx pcific mock --port 4321

# Terminal 2: point Next.js at the local mock server
PCIFIC_BASE_URL=http://127.0.0.1:4321 PCIFIC_TEST_KEY=pcific_test_local_mock npm run dev
```

## Test webhooks locally

```bash
npx pcific webhooks listen --forward http://127.0.0.1:3000/api/webhooks/pcific
```

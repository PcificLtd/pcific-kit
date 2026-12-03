# PCIFIC UI Templates

Clean, copyable Svelte 5 and React components, shared CSS modules, theme helpers, transactional email layouts, and the framework-agnostic custom-element embed script for all six shop-facing PCIFIC UIs. Every import uses plain relative paths so you can copy files straight into your own app.

## Layout

- **`shared/`**: Framework-agnostic code shared by both Svelte 5 and React: `theme.ts` (WCAG AA contrast resolution and `--pt-*` CSS custom properties), `emails.ts` (5 inline-styled HTML layouts), `embed/` (`<pcific-*>` custom elements that work in any framework or plain HTML), `frame/` (`api.ts`, `recorded.ts`, `tools/shared.ts`, and all 4 stylesheets), and `lib/` (PixelTrace client, contract, and live signals).
- **`svelte/`**: Copyable Svelte 5 components for all 6 tools (`svelte/frame/tools/`), 16 UI primitives (`svelte/frame/ui/`), `svelte/frame/host.svelte`, `svelte/lib/QrCode.svelte`, and motion helpers (`svelte/lib/motion.ts`).
- **`react/`**: Copyable React 18/19 components for all 6 tools (`react/frame/tools/`), all 16 UI primitives (`react/frame/ui.tsx`), `react/frame/host.tsx`, and `react/lib/QrCode.tsx`.

## The 6 shop UIs

1. **Safeguard** (`safeguard`, `<pcific-safeguard>`): `svelte/frame/tools/Safeguard.svelte` or `react/frame/tools/Safeguard.tsx`. Runs listing checks, shows the score ring, verdict pill, fix cards, and seller follow-up questions.
2. **Orbit** (`orbit`, `<pcific-orbit>`): `svelte/frame/tools/Orbit.svelte` or `react/frame/tools/Orbit.tsx`. Guides a seller from photos and notes through follow-up questions to a filled listing draft, optional FAQ, and price guidance.
3. **Ask PCIFIC** (`ask`, `<pcific-ask>`): `svelte/frame/tools/Ask.svelte` or `react/frame/tools/Ask.tsx`. Streams buyer answers beside a listing or from a corner launcher, complete with quoted sources and page links.
4. **PixelTrace** (`pixel-trace`, `<pcific-pixel-trace>`): `svelte/frame/tools/PixelTrace.svelte` + `PhoneCapture.svelte`, or `react/frame/tools/PixelTrace.tsx`. Displays the QR code for phone capture, tracks live photo arrival, and attaches verified photos.
5. **Trust strip** (`trust`, `<pcific-trust>`): `svelte/frame/tools/Trust.svelte` or `react/frame/tools/Trust.tsx`. Compact listing badge showing Safeguard review status and PixelTrace photo verification.
6. **Chat / Message Check** (`chat`, `<pcific-chat>`): `svelte/frame/tools/MessageCheck.svelte` or `react/frame/tools/MessageCheck.tsx`. Buyer-seller chat panel that checks messages before saving and handles server-verified receipts.

## Copying or styling components

### Svelte 5 / Astro

1. Copy `shared/` and `svelte/frame/` + `svelte/lib/` into your Svelte 5 or Astro project (keeping `shared/` and `svelte/` as siblings so relative imports stay valid).
2. Install the Svelte peer packages: `svelte`, `zod`, `classnames`, `@lucide/svelte`, and `qrcode` (only needed for `PhoneCapture.svelte` / `QrCode.svelte`).

### React (Next.js, Vite, Remix, etc.)

1. Copy `shared/` and `react/frame/` + `react/lib/` into your React project (keeping `shared/` and `react/` as siblings so relative imports stay valid).
2. Install the React peer packages: `react`, `react-dom`, `zod`, `classnames`, `lucide-react`, `motion` (imported as `motion/react`), and `qrcode` (only needed for `PixelTrace.tsx` / `QrCode.tsx`).

### Theming and live sessions (both frameworks)

- Call `resolveTheme(...)` and `themeVariables(...)` from `shared/theme.ts` to apply your shop's colours, corner radius, and font via `--pt-*` CSS custom properties, or override the classes in `shared/frame/frame.css`, `shared/frame/ui.module.css`, and `shared/frame/tools/tools.module.css` directly.
- Create short-lived embed sessions on your server with `POST /api/v1/embed-sessions` (using `@pcific/sdk`) and pass the session token to `liveApi()` in `shared/frame/api.ts` or the `session` attribute on a `<pcific-*>` tag from `shared/embed/kit.ts`.
- Five inline-styled HTML email layouts live in `shared/emails.ts` (`claim-photos`, `photos-verified`, `listing-live`, `listing-needs-work`, `buyer-answer`) using `{{placeholders}}` that your server fills before sending.

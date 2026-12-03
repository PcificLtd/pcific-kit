# PCIFIC UI Templates

Clean, copyable Svelte 5 components, CSS modules, theme helpers, transactional email layouts, and the custom-element embed script for all six shop-facing PCIFIC UIs. Every internal portal path alias has been rewritten to plain relative imports so you can copy any folder straight into your own Svelte 5 or Astro app.

## The 6 shop UIs

1. **Safeguard** (`safeguard`, `<pcific-safeguard>`): `frame/tools/Safeguard.svelte` and `frame/tools/CheckingSteps.svelte`. Runs listing checks, shows the score ring, verdict pill, fix cards, and seller follow-up questions.
2. **Orbit** (`orbit`, `<pcific-orbit>`): `frame/tools/Orbit.svelte`. Guides a seller from photos and notes through follow-up questions to a filled listing draft, optional FAQ, and price guidance.
3. **Ask PCIFIC** (`ask`, `<pcific-ask>`): `frame/tools/Ask.svelte`. Streams buyer answers beside a listing or from a corner launcher, complete with quoted sources and page links.
4. **PixelTrace** (`pixel-trace`, `<pcific-pixel-trace>`): `frame/tools/PixelTrace.svelte` and `frame/tools/PhoneCapture.svelte`. Displays the QR code for phone capture, tracks live photo arrival, and attaches verified photos.
5. **Trust strip** (`trust`, `<pcific-trust>`): `frame/tools/Trust.svelte`. Compact listing badge showing Safeguard review status and PixelTrace photo verification.
6. **Chat / Message Check** (`chat`, `<pcific-chat>`): `frame/tools/MessageCheck.svelte` and `frame/tools/messageCheckHelpers.ts`. Buyer-seller chat panel that checks messages before saving and handles server-verified receipts.

## Shared primitives, styling, emails, and embed kit

- **Primitives (`frame/ui/`)**: 16 reusable Svelte 5 building blocks (`Accordion`, `Actions`, `Card`, `Field`, `FrameButton`, `Lead`, `Photos`, `Pill`, `ProblemNote`, `Reveal`, `ScoreRing`, `Shimmer`, `Spinner`, `Stage`, `StepMark`, `Steps`) styled by `frame/ui.module.css`.
- **Theming (`theme.ts`)**: Theme schema, light/dark resolution, automatic WCAG AA contrast adjustments, and CSS custom property (`--pt-*`) generation.
- **Email templates (`emails.ts`)**: Five table-based, inline-styled HTML layouts (`claim-photos`, `photos-verified`, `listing-live`, `listing-needs-work`, `buyer-answer`) using `{{placeholders}}` that your server fills before sending.
- **Embed tag (`embed/kit.ts`)**: Defines `<pcific-safeguard>`, `<pcific-orbit>`, `<pcific-ask>`, `<pcific-pixel-trace>`, `<pcific-trust>`, and `<pcific-chat>` with `embed/fields.ts`, `embed/protocol.ts`, and `embed/template-kit.css`.

## Copying or styling components

1. Copy `theme.ts`, `lib/`, `frame/ui/`, `frame/ui.module.css`, and the tool component you want from `frame/tools/` into your Svelte 5 or Astro project.
2. Install the peer packages used by the Svelte components: `svelte`, `zod`, `classnames`, `@lucide/svelte`, and `qrcode` (only needed for `PhoneCapture.svelte` / `lib/QrCode.svelte`).
3. Call `resolveTheme(...)` and `themeVariables(...)` from `theme.ts` to apply your shop's colours, corner radius, and font via `--pt-*` CSS custom properties, or override the classes in `frame/frame.css`, `frame/ui.module.css`, and `frame/tools/tools.module.css` directly.
4. Create short-lived embed sessions on your server with `POST /api/v1/embed-sessions` (using `@pcific/sdk`) and pass the session token to `liveApi()` in `frame/api.ts` or the `session` attribute on a `<pcific-*>` tag.

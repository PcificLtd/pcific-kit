# Astro + Svelte 5 Shop Integration Example

Shows the two pieces a shop needs to embed or copy PCIFIC UIs into an Astro + Svelte 5 site:

1. A server endpoint that creates a short-lived embed session (`POST /api/v1/embed-sessions`) using your server-side API key (never expose `PCIFIC_TEST_KEY` or `PCIFIC_LIVE_KEY` to the browser).
2. A Svelte 5 page component that either mounts the `<pcific-safeguard>` custom element from `ui/shared/embed/kit.ts` or imports the copied `ui/svelte/frame/tools/Safeguard.svelte` component directly.

## 1. Astro server route (`src/pages/api/pcific/session.ts`)

```ts
import type { APIRoute } from "astro";
import { createPcificClient } from "@pcific/sdk";

export const POST: APIRoute = async ({ request }) => {
  const isProd = process.env.NODE_ENV === "production";
  const mode = process.env.PCIFIC_MODE ?? (isProd ? "live" : "test");
  const apiKey = mode === "live" ? process.env.PCIFIC_LIVE_KEY! : process.env.PCIFIC_TEST_KEY!;

  const pcific = createPcificClient({
    apiKey,
    marketplaceId: process.env.PCIFIC_MARKETPLACE_ID,
  });

  // Restrict the session to the exact shop origin and tool.
  const origin = new URL(request.url).origin;
  const session = await pcific.embedSessions.create({
    tool: "safeguard",
    origin,
  });

  return new Response(JSON.stringify({ session: session.token }), {
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
};
```

## 2. Svelte 5 listing form with `<pcific-safeguard>` (`src/components/ListingForm.svelte`)

```svelte
<script lang="ts">
  import { onMount } from "svelte";

  let session = $state("");
  let verdict = $state("");
  let score = $state("");

  onMount(async () => {
    // Load the self-contained embed kit (or host ui/shared/embed/kit.ts in your app).
    await import("https://business.pcific.ai/static/templates/kit.js");
    const response = await fetch("/api/pcific/session", { method: "POST" });
    const data = await response.json();
    session = data.session;
  });
</script>

<form id="listing-form">
  <label>
    Title
    <input id="title" name="title" type="text" required />
  </label>

  <label>
    Description
    <textarea id="description" name="description" rows="4" required></textarea>
  </label>

  <input id="safeguard-verdict" type="hidden" bind:value={verdict} />
  <input id="safeguard-score" type="hidden" bind:value={score} />

  {#if session}
    <pcific-safeguard
      {session}
      form="#listing-form"
      read="title:#title, description:#description"
      fill="safeguardVerdict:#safeguard-verdict, safeguardScore:#safeguard-score"
    ></pcific-safeguard>
  {/if}
</form>
```

## 3. Copying Svelte components directly instead of using an iframe

If you want full layout control in your own Svelte 5 tree, copy `ui/shared/` and `ui/svelte/frame/` + `ui/svelte/lib/` as sibling folders (for example `src/components/pcific/shared/` and `src/components/pcific/svelte/`), then import the tool file you need (for example `Safeguard.svelte`). Every import inside `ui/` uses plain relative paths with no private portal dependencies.

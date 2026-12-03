# React Shop Integration Example

Shows the two pieces a shop needs to embed or copy PCIFIC UIs into a React app (Next.js, Vite, Remix, or similar):

1. A server endpoint that creates a short-lived embed session (`POST /api/v1/embed-sessions`) using your server-side API key (never expose `PCIFIC_TEST_KEY` or `PCIFIC_LIVE_KEY` to the browser).
2. A React component that either mounts the `<pcific-safeguard>` custom element from `ui/shared/embed/kit.ts` or imports the copied `ui/react/frame/tools/Safeguard.tsx` component directly.

## 1. Server route (`app/api/pcific/session/route.ts` in Next.js)

```ts
import { NextResponse } from "next/server";
import { createPcificClient } from "@pcific/sdk";

export async function POST(request: Request) {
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

  return NextResponse.json(
    { session: session.token },
    { headers: { "cache-control": "no-store" } },
  );
}
```

## 2. React listing form with `<pcific-safeguard>` (`components/ListingForm.tsx`)

```tsx
"use client";

import { createElement, useEffect, useState } from "react";

export function ListingForm() {
  const [session, setSession] = useState("");
  const [verdict, setVerdict] = useState("");
  const [score, setScore] = useState("");

  useEffect(() => {
    let active = true;

    async function load() {
      // Load the self-contained embed kit (or host ui/shared/embed/kit.ts in your app).
      const script = document.createElement("script");
      script.type = "module";
      script.src = "https://business.pcific.ai/static/templates/kit.js";
      document.head.appendChild(script);

      const response = await fetch("/api/pcific/session", { method: "POST" });
      const data = (await response.json()) as { session: string };
      if (active) setSession(data.session);
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <form id="listing-form">
      <label>
        Title
        <input id="title" name="title" type="text" required />
      </label>

      <label>
        Description
        <textarea id="description" name="description" rows={4} required />
      </label>

      <input id="safeguard-verdict" type="hidden" value={verdict} onChange={(e) => setVerdict(e.target.value)} />
      <input id="safeguard-score" type="hidden" value={score} onChange={(e) => setScore(e.target.value)} />

      {session
        ? createElement("pcific-safeguard", {
            session,
            form: "#listing-form",
            read: "title:#title, description:#description",
            fill: "safeguardVerdict:#safeguard-verdict, safeguardScore:#safeguard-score",
          })
        : null}
    </form>
  );
}
```

## 3. Copying React components directly instead of using an iframe

If you want full layout control in your own React tree, copy `ui/shared/` and `ui/react/frame/` + `ui/react/lib/` as sibling folders (for example `src/components/pcific/shared/` and `src/components/pcific/react/`), then import the tool you need (such as `Safeguard` from `./pcific/react/frame/tools/Safeguard`). Every import uses plain relative paths with no private portal dependencies.

Peer packages required by the React components:

```bash
npm install react react-dom zod classnames lucide-react motion qrcode
```

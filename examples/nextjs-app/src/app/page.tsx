"use client";

import { useEffect, useState } from "react";
import { PcificSafeguard } from "@/components/pcific/PcificSafeguard";

interface EmbedSessionResponse {
  token?: string;
  session?: string;
}

export default function HomePage() {
  const [session, setSession] = useState("");
  const [status, setStatus] = useState("Minting embed session...");

  useEffect(() => {
    let active = true;

    fetch("/api/pcific/embed-session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tools: ["safeguard"] }),
    })
      .then((res) => {
        // SAFETY: /api/pcific/embed-session returns JSON matching EmbedSessionResponse.
        return res.json() as Promise<EmbedSessionResponse>;
      })
      .then((data) => {
        if (!active) return;
        const token = data.token ?? data.session ?? "";
        setSession(token);
        setStatus(token ? "Ready" : "Could not load session token");
      })
      .catch(() => {
        if (active) setStatus("Failed to request /api/pcific/embed-session");
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <main>
      <h1>PCIFIC Safeguard Starter</h1>
      <p>Status: {status}</p>

      <form id="listing-form" style={{ display: "grid", gap: "0.75rem", marginBottom: "1.5rem" }}>
        <label>
          Title
          <input id="title" name="title" type="text" required style={{ display: "block", width: "100%" }} />
        </label>
        <label>
          Description
          <textarea id="description" name="description" rows={4} required style={{ display: "block", width: "100%" }} />
        </label>
        <input id="safeguard-verdict" type="hidden" />
        <input id="safeguard-score" type="hidden" />
      </form>

      {session ? (
        <PcificSafeguard
          session={session}
          form="#listing-form"
          read="title:#title, description:#description"
          fill="safeguardVerdict:#safeguard-verdict, safeguardScore:#safeguard-score"
          onState={(detail) => setStatus(detail.label)}
        />
      ) : null}
    </main>
  );
}

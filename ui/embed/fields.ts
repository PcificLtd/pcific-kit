/**
 * The shop fields each tool reads and fills, shared by the tiny host script
 * and the studio that prints its snippet. Orbit fills the shop's own listing
 * fields, whatever they are called, so its fill list is open.
 */
export const FIELDS = {
  safeguard: { read: ["title", "description", "price", "condition", "category", "photos"], fill: ["safeguardVerdict", "safeguardScore", "safeguardSummary"] },
  orbit: { read: ["notes", "category"], fill: [] },
  "pixel-trace": { read: ["reference"], fill: ["photos", "pixelTraceCode"] },
  // Ask never reads the page: a buyer could edit it. It sends only the item's id (item-id).
  ask: { read: [], fill: [] },
  trust: { read: ["safeguardVerdict", "safeguardScore", "pixelTraceCode"], fill: [] },
  // Chat loads and saves messages through the shop's messages-url and send-url.
  chat: { read: [], fill: [] },
} satisfies Record<string, { read: string[]; fill: string[] }>;

export type EmbedTool = keyof typeof FIELDS;

export const EMBED_TOOLS: EmbedTool[] = ["safeguard", "orbit", "pixel-trace", "ask", "trust", "chat"];

/** Orbit's draft can fill any of the shop's own fields: a name of letters, digits, dots, dashes and underscores. */
export const OPEN_FILL = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;

export const FIELD_LIMITS = { title: 200, description: 10000, notes: 5000, price: 40, condition: 200, category: 200, reference: 120, safeguardVerdict: 100, safeguardScore: 10, pixelTraceCode: 100 } satisfies Record<string, number>;

export const SUPPORTED_FONTS = ["business", "inherit", "Inter", "Work Sans", "Georgia", "Arial", "Verdana", "Times New Roman", "Courier New", "system-ui", "sans-serif", "serif", "monospace"] as const;

/**
 * How a shop's embedded tools look. A shop's theme is any subset of these
 * settings; whatever it leaves out comes from PCIFIC Business's own look.
 * The same rules run in the tool frames, the template studio and the
 * dashboard's branding page, so what a shop previews is what its buyers see.
 *
 * The Rust server keeps the theme exactly as saved (PCIFIC API server).
 * Readability is checked here, when the theme is shown: any text colour that
 * falls below WCAG AA contrast on its background is swapped for a readable
 * one, and the swap is reported so the shop can see what changed.
 */

import * as z from "zod/mini";
import { SUPPORTED_FONTS } from "./embed/fields";

export { SUPPORTED_FONTS } from "./embed/fields";

export type Mode = "auto" | "light" | "dark";

export type Corner = "bottom-right" | "bottom-left" | "top-right" | "top-left";

export type Theme = {
  mode?: Mode;
  accent?: string;
  background?: string;
  surface?: string;
  text?: string;
  mutedText?: string;
  border?: string;
  radius?: number;
  /** "business" (PCIFIC's own typefaces), "inherit" (a supported font from the shop page) or a supported family. */
  font?: string;
  density?: "comfortable" | "compact";
  launcher?: { corner?: Corner; offset?: number; label?: string };
};

export type Palette = { accent: string; background: string; surface: string; text: string; mutedText: string; border: string };

/** PCIFIC Business's own look, from src/styles/globals.css. */
export const BUSINESS: Record<"light" | "dark", Palette> = {
  light: { accent: "#141412", background: "#f4f3ef", surface: "#eae9e4", text: "#141412", mutedText: "#5f5e59", border: "#d6d4ce" },
  dark: { accent: "#e3e1da", background: "#141412", surface: "#1d1d1b", text: "#f2f1ed", mutedText: "#a3a29c", border: "#2e2e2a" },
};

export const DEFAULT_RADIUS = 14;

export const COLOUR_FIELDS = ["accent", "background", "surface", "text", "mutedText", "border"] as const;

export const COLOUR_LABELS: Record<(typeof COLOUR_FIELDS)[number], string> = {
  accent: "Buttons and highlights",
  background: "Background",
  surface: "Cards",
  text: "Text",
  mutedText: "Secondary text",
  border: "Lines",
};

const HEX = /^#[0-9a-f]{6}$/i;

export function isHexColour(value: string | undefined): value is string {
  return value !== undefined && HEX.test(value);
}

function channels(hex: string): [number, number, number] {
  const at = (start: number) => parseInt(hex.slice(start, start + 2), 16);

  return [at(1), at(3), at(5)];
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((value) => {
    const c = value / 255;

    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);

  return (light + 0.05) / (dark + 0.05);
}

/** Black or white, whichever reads better on this colour. */
export function readableOn(hex: string): string {
  return contrast(hex, "#000000") >= contrast(hex, "#ffffff") ? "#000000" : "#ffffff";
}

/** Mixes b into a by amount (0 keeps a, 1 is b). */
export function mix(a: string, b: string, amount: number): string {
  const [x, y] = [channels(a), channels(b)];

  return `#${x.map((value, index) => Math.round(value + (y[index] - value) * amount).toString(16).padStart(2, "0")).join("")}`;
}

/** WCAG AA for normal text. */
export const READABLE = 4.5;

export type Fix = { field: "text" | "mutedText" | "accent"; from: string; to: string; why: string };

export type ResolvedTheme = Palette & {
  scheme: "light" | "dark";
  onAccent: string;
  radius: number;
  font: string;
  compact: boolean;
  /** Colours changed so text stays readable. */
  fixes: Fix[];
};

/** The scheme a theme shows in: its own mode, else the visitor's setting. */
export function schemeFor(mode: Mode | undefined, prefersDark: boolean): "light" | "dark" {
  return mode === "light" || mode === "dark" ? mode : prefersDark ? "dark" : "light";
}

/**
 * The colours a theme actually shows with. A colour the shop chose is used
 * as it is, unless text would be hard to read on it: then text becomes the
 * nearest readable colour and the change is listed in fixes.
 */
export function resolveTheme(theme: Theme, prefersDark: boolean): ResolvedTheme {
  const scheme = schemeFor(theme.mode, prefersDark);
  const base = BUSINESS[scheme];

  const pick = (field: keyof Palette) => {
    const chosen = theme[field];

    return isHexColour(chosen) ? chosen.toLowerCase() : base[field];
  };

  const palette: Palette = { accent: pick("accent"), background: pick("background"), surface: pick("surface"), text: pick("text"), mutedText: pick("mutedText"), border: pick("border") };
  const fixes: Fix[] = [];

  // A shop that sets only its background gets text and cards to match it.
  if (isHexColour(theme.background) && !isHexColour(theme.text)) palette.text = readableOn(palette.background) === "#000000" ? "#141412" : "#f2f1ed";

  if (isHexColour(theme.background) && !isHexColour(theme.surface)) palette.surface = mix(palette.background, palette.text, 0.05);

  if (isHexColour(theme.background) && !isHexColour(theme.border)) palette.border = mix(palette.background, palette.text, 0.14);

  if (isHexColour(theme.background) && !isHexColour(theme.mutedText)) palette.mutedText = mix(palette.text, palette.background, 0.35);

  for (const [field, on] of [["text", "surface"], ["text", "background"], ["mutedText", "surface"], ["mutedText", "background"]] as const) {
    if (contrast(palette[field], palette[on]) >= READABLE) continue;
    const target = readableOn(palette[on]);
    let fixed = palette[field];

    for (let step = 1; step <= 20 && contrast(fixed, palette[on]) < READABLE; step += 1) fixed = mix(palette[field], target, step / 20);
    fixes.push({ field, from: palette[field], to: fixed, why: `${field === "text" ? "Text" : "Secondary text"} was hard to read on the ${on === "surface" ? "card" : "background"} colour.` });
    palette[field] = fixed;
  }

  // Buttons carry their own label colour, so only an accent that disappears into the page is moved.
  if (contrast(palette.accent, palette.background) < 1.4) {
    const fixed = mix(palette.accent, readableOn(palette.background), 0.45);
    fixes.push({ field: "accent", from: palette.accent, to: fixed, why: "Buttons blended into the background." });
    palette.accent = fixed;
  }

  const radius = theme.radius !== undefined && theme.radius >= 0 && theme.radius <= 32 ? theme.radius : DEFAULT_RADIUS;
  const font = theme.font === "inherit" ? "inherit" : !theme.font || theme.font === "business" ? "business" : theme.font;

  return { ...palette, scheme, onAccent: readableOn(palette.accent), radius, font, compact: theme.density === "compact", fixes };
}


const BUSINESS_FONT = `"Hanken Grotesk Variable", system-ui, sans-serif`;

const BUSINESS_HEADING = `"Schibsted Grotesk Variable", system-ui, sans-serif`;

/** The CSS custom properties every tool's styles read. */
export function themeVariables(resolved: ResolvedTheme, inheritedFont = "system-ui, sans-serif") {
  const selected = resolved.font === "inherit" ? inheritedFont.split(",").map((family) => family.trim().replaceAll('"', "").replaceAll("'", "")).find((family) => SUPPORTED_FONTS.some((supported) => supported === family && !["business", "inherit"].includes(family))) ?? "system-ui" : resolved.font;
  const family = selected === "Inter" || selected === "Work Sans" ? `${selected} Variable` : selected;
  const body = selected === "business" ? BUSINESS_FONT : ["system-ui", "sans-serif", "serif", "monospace"].includes(family) ? family : `"${family}", ${BUSINESS_FONT}`;

  return {
    "--pt-accent": resolved.accent,
    "--pt-on-accent": resolved.onAccent,
    "--pt-accent-soft": mix(resolved.background, resolved.accent, 0.12),
    "--pt-bg": resolved.background,
    "--pt-surface": resolved.surface,
    "--pt-surface-raised": mix(resolved.surface, resolved.text, 0.04),
    "--pt-text": resolved.text,
    "--pt-muted": resolved.mutedText,
    "--pt-border": resolved.border,
    "--pt-radius": `${resolved.radius}px`,
    "--pt-radius-small": `${Math.max(0, Math.round(resolved.radius * 0.6))}px`,
    "--pt-font": body,
    "--pt-heading": resolved.font === "business" ? BUSINESS_HEADING : body,
    "--pt-space": resolved.compact ? "12px" : "18px",
    "--pt-good": resolved.scheme === "dark" ? "#5fd08f" : "#0d6e3f",
    "--pt-warn": resolved.scheme === "dark" ? "#f0b75a" : "#844c00",
    "--pt-bad": resolved.scheme === "dark" ? "#ff8a7a" : "#b42318",
  };
}

/** A setting PCIFIC cannot show is dropped, never refused, so one bad value cannot hide a tool. */
function lenient<T extends z.ZodMiniType>(schema: T) {
  return z.catch(z.optional(schema), undefined);
}

const hexColour = z.pipe(z.string().check(z.regex(HEX)), z.transform((value) => value.toLowerCase()));

/** A theme from anywhere outside this code: a tag attribute, a saved branding answer, a pasted value. */
export const themeSchema = z.catch(
  z.object({
    mode: lenient(z.enum(["auto", "light", "dark"])),
    accent: lenient(hexColour),
    background: lenient(hexColour),
    surface: lenient(hexColour),
    text: lenient(hexColour),
    mutedText: lenient(hexColour),
    border: lenient(hexColour),
    radius: lenient(z.int().check(z.minimum(0), z.maximum(32))),
    font: lenient(z.enum(SUPPORTED_FONTS)),
    density: lenient(z.enum(["comfortable", "compact"])),
    launcher: lenient(z.object({
      corner: lenient(z.enum(["bottom-right", "bottom-left", "top-right", "top-left"])),
      offset: lenient(z.pipe(z.number().check(z.minimum(0), z.maximum(200)), z.transform(Math.round))),
      label: lenient(z.pipe(z.pipe(z.string(), z.transform((value) => value.trim())), z.string().check(z.minLength(1), z.maxLength(40)))),
    })),
  }),
  {},
);

/** Later themes win, setting by setting. */
export function mergeThemes(...themes: Theme[]): Theme {
  const merged: Theme = {};

  for (const theme of themes) {
    for (const [field, value] of Object.entries(theme)) {
      if (value !== undefined && field !== "launcher") Object.assign(merged, { [field]: value });
    }

    if (theme.launcher) merged.launcher = { ...merged.launcher, ...theme.launcher };
  }

  return merged;
}

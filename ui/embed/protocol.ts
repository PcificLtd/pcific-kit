/**
 * The messages between the PCIFIC tag on a shop's page (kit.ts) and the tool
 * frame from this website. Each side parses what it receives with these
 * schemas and drops anything else, so a stray message from another script
 * on the shop's page can do nothing.
 *
 * Written with zod's small build, because the tag script runs on every page
 * of a shop that uses it and has to stay tiny.
 */

import "../lib/zodConfig";
import * as z from "zod/mini";
import { SUPPORTED_FONTS } from "./fields";

const colour = z.string().check(z.regex(/^#[0-9a-f]{6}$/i));

/** A tag's theme is checked before a frame opens or its styles change. */
export const tagThemeSchema = z.strictObject({
  accent: z.optional(colour), background: z.optional(colour), surface: z.optional(colour), text: z.optional(colour), mutedText: z.optional(colour), border: z.optional(colour),
  mode: z.optional(z.enum(["auto", "light", "dark"])),
  radius: z.optional(z.int().check(z.minimum(0), z.maximum(32))),
  font: z.optional(z.enum(SUPPORTED_FONTS)),
  density: z.optional(z.enum(["comfortable", "compact"])),
  launcher: z.optional(z.strictObject({
    corner: z.optional(z.enum(["bottom-right", "bottom-left", "top-right", "top-left"])),
    offset: z.optional(z.int().check(z.minimum(0), z.maximum(200))),
    label: z.optional(z.pipe(z.pipe(z.string(), z.transform((value) => value.trim())), z.string().check(z.minLength(1), z.maxLength(40)))),
  })),
});

export type TagTheme = z.infer<typeof tagThemeSchema>;

const value = z.union([z.string(), z.array(z.string())]);

export const valuesSchema = z.record(z.string(), value);

export type EmbedValues = z.infer<typeof valuesSchema>;

const text = (max: number) => z.string().check(z.maxLength(max));

/**
 * The longest embed session token PCIFIC makes. A plain token is 68
 * characters; on True ZDR for Message Check the chat's sender and
 * conversation are sealed into it, up to about 5,300 characters (worked out
 * at MAX_SESSION_CHARS in the PCIFIC API server, whose test keeps the two equal).
 */
export const MAX_SESSION_CHARS = 6_000;

/** What a page can switch on for Orbit's flow, by tag attribute. Left out follows the shop's settings. */
export const orbitOptionsSchema = z.object({
  pixelTrace: z.optional(z.boolean()),
  safeguard: z.optional(z.boolean()),
  faq: z.optional(z.boolean()),
  price: z.optional(z.boolean()),
  editChat: z.optional(z.boolean()),
});

export type OrbitOptions = z.infer<typeof orbitOptionsSchema>;

const option = z.object({ id: z.string(), label: z.string() });

/**
 * One message as the shop's messages-url shows it to the person viewing the
 * page. text is what that viewer may see: their own messages as written,
 * everyone else's as the shop saved them for display (maskedText when a
 * detail was hidden), so no other person's contact or card details ever
 * reach this browser. warn and label mark a message the reader is warned about.
 */
export const chatMessageSchema = z.object({
  id: text(200),
  text: text(10000),
  senderId: text(200),
  senderName: z.optional(text(120)),
  createdAt: z.optional(text(80)),
  warn: z.optional(z.boolean()),
  label: z.optional(z.nullable(text(200))),
});

export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const chatMessagesResponseSchema = z.union([
  z.array(chatMessageSchema),
  z.object({ messages: z.array(chatMessageSchema) }),
]);

export const chatSaveResponseSchema = z.union([
  z.object({ message: chatMessageSchema }),
  chatMessageSchema,
]);

export const chatShopErrorSchema = z.object({ error: text(400) });

export const SESSION_TOKEN_PATTERN = /^pes_[0-9a-f]{64,}$/;

export const chatSessionResponseSchema = z.object({
  session: z.string().check(z.maxLength(MAX_SESSION_CHARS), z.regex(SESSION_TOKEN_PATTERN)),
});

export const chatSendPayloadSchema = z.object({
  text: text(5000),
  maskedText: text(10000),
  verdict: text(40),
  enforce: z.boolean(),
  checkId: text(200),
  receipt: z.nullable(text(300)),
});

export type ChatSendPayload = z.infer<typeof chatSendPayloadSchema>;

export const parentMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("pcific:init"),
    /** The theme from the tag's attributes. The frame parses it. */
    theme: z.unknown(),
    /** A logo from the tag (the studio's preview): a PNG data address or an https address. Empty uses the saved one. */
    logo: text(1_000_000),
    /** An embed session from the shop's server. Empty shows recorded answers. */
    session: text(MAX_SESSION_CHARS),
    title: text(80),
    orbit: orbitOptionsSchema,
    /** The tag opened as a launcher panel rather than inline. */
    launcher: z.boolean(),
    /** The template studio drives the tool with its simulation bar. */
    simulate: z.boolean(),
    /** The shop page's own font, for font: inherit. */
    inheritedFont: text(300),
    /** The listing the page is about, by id only. PCIFIC reads the listing itself from the business. */
    item: z.object({ id: z.optional(text(128)) }),
    /** Chat tag configuration when using <pcific-chat>. */
    chat: z.optional(z.object({
      hasMessagesUrl: z.boolean(),
      hasSendUrl: z.boolean(),
      hasSessionUrl: z.optional(z.boolean()),
      pollSeconds: z.int().check(z.minimum(0), z.maximum(300)),
    })),
  }),
  z.object({ type: z.literal("pcific:theme"), theme: z.unknown(), logo: text(1_000_000) }),
  z.object({ type: z.literal("pcific:reply"), id: z.int(), values: z.optional(z.record(z.string(), z.string())), error: z.optional(z.string()) }),
  z.object({ type: z.literal("pcific:chat-reply"), id: z.int(), messages: z.optional(z.array(chatMessageSchema)), saved: z.optional(chatMessageSchema), session: z.optional(text(MAX_SESSION_CHARS)), error: z.optional(text(500)) }),
  z.object({ type: z.literal("pcific:chat-push"), message: chatMessageSchema }),
  z.object({ type: z.literal("pcific:chat-refresh") }),
  z.object({ type: z.literal("pcific:simulate"), action: text(80) }),
  z.object({ type: z.literal("pcific:opened") }),
]);

export type ParentMessage = z.infer<typeof parentMessageSchema>;

export type InitMessage = Extract<ParentMessage, { type: "pcific:init" }>;

/** The tool moved to another step, for the studio's simulation bar and the page's own listeners. */
export const stateMessageSchema = z.object({ type: z.literal("pcific:state"), state: z.string(), label: z.string(), link: z.optional(text(2000)) });

/** The steps the studio can jump to, and the parts it can play. */
export const capabilitiesMessageSchema = z.object({ type: z.literal("pcific:capabilities"), states: z.array(option), acts: z.array(option) });

export const toolMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.enum(["pcific:ready", "pcific:connected", "pcific:close"]) }),
  z.object({ type: z.literal("pcific:resize"), height: z.number() }),
  z.object({ type: z.literal("pcific:read"), id: z.int() }),
  z.object({ type: z.literal("pcific:fill"), id: z.int(), values: valuesSchema }),
  z.object({ type: z.literal("pcific:chat-load"), id: z.int() }),
  z.object({ type: z.literal("pcific:chat-send"), id: z.int(), payload: chatSendPayloadSchema }),
  z.object({ type: z.literal("pcific:chat-session"), id: z.int() }),
  z.object({ type: z.literal("pcific:chat-blocked"), verdict: text(40) }),
  /** What went wrong, for the shop's developer. The buyer sees a neutral line in the frame instead. */
  z.object({ type: z.literal("pcific:problem"), message: text(1000) }),
  stateMessageSchema,
  capabilitiesMessageSchema,
  /** The shop's look, so the launcher button outside the frame matches it. */
  z.object({ type: z.literal("pcific:look"), accent: z.string(), onAccent: z.string(), label: z.string(), corner: z.string(), offset: z.number() }),
]);

export type ToolMessage = z.infer<typeof toolMessageSchema>;

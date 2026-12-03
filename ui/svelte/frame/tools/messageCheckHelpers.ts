import type { ChatMessage } from "../../../shared/embed/protocol";
import { Refusal } from "../../../shared/frame/api";
import { CHAT_DEMO_INITIAL } from "../../../shared/frame/recorded";

export type DisplayMessage = {
  id: string;
  senderId: string;
  senderName?: string;
  text: string;
  displayText: string;
  warn: boolean;
  label: string | null;
  createdAt?: string;
};

export type ReaderWarning = { title: string; body: string; label: string };

export type SenderWarning = { title: string; body: string };

export type PendingConfirm = {
  text: string;
  token: string;
  expiresAt: string;
  warning: SenderWarning;
};

export type TextToken = { text: string; hidden: boolean };

const HIDDEN_TOKEN_SPLIT = /(\[(?:phone|email|link|handle|card|bank details|address) hidden\])/g;

const HIDDEN_TOKEN_MATCH = /^\[(?:phone|email|link|handle|card|bank details|address) hidden\]$/;

export function warnedKey(conversationId: string | null): string {
  return `pcific:mc:warned:${conversationId || "default"}`;
}

export function hasShownWarning(conversationId: string | null): boolean {
  try {
    return window.sessionStorage.getItem(warnedKey(conversationId)) === "1";
  } catch {
    return false;
  }
}

export function markWarningShown(conversationId: string | null): void {
  try {
    window.sessionStorage.setItem(warnedKey(conversationId), "1");
  } catch {
    // Sandboxed storage may be unavailable; in-memory state still prevents repeats.
  }
}

export function formatTime(raw?: string): string | null {
  if (!raw) return null;

  if (/^\d{1,2}:\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);

  if (Number.isNaN(parsed.getTime())) return raw;

  return parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function fingerprint(messages: ChatMessage[]): string {
  return messages
    .map((message) => `${message.id}:${message.senderId}:${message.warn ? 1 : 0}:${message.label ?? ""}:${message.text.length}:${message.text}`)
    .join("\n");
}

/** The detail behind a failure, for the shop's developer. Never shown to the buyer. */
export function problemDetail(failure: Error): string {
  if (failure instanceof Refusal) return `${failure.message} ${failure.tryThis}`;

  return failure.message || "Something went wrong in <pcific-chat>. Check the browser console and your messages-url and send-url, then try again.";
}

/** The frame draws its own shield beside a label, so a warning sign the shop typed at the start is not shown twice. */
export function withoutWarningSign(label: string | null): string | null {
  return label === null ? null : label.replace(/^\s*\u26A0\uFE0F?\s*/u, "") || null;
}

/**
 * How the viewer sees a message from messages-url. Their own messages are as
 * they wrote them and never carry the reader's warning; anyone else's carry
 * the warning the shop saved, with the shop's own label as the fallback.
 */
export function toDisplay(message: ChatMessage, viewerId: string, fallbackLabel: string | null): DisplayMessage {
  const mine = message.senderId === viewerId;
  const warn = !mine && Boolean(message.warn);

  return {
    id: message.id,
    senderId: message.senderId,
    senderName: message.senderName,
    text: message.text,
    displayText: message.text,
    warn,
    label: warn ? withoutWarningSign(message.label ?? fallbackLabel) : null,
    createdAt: message.createdAt,
  };
}

export function splitHiddenTokens(text: string): TextToken[] {
  return text.split(HIDDEN_TOKEN_SPLIT).map((part) => (
    HIDDEN_TOKEN_MATCH.test(part)
      ? { text: part.slice(1, -1), hidden: true }
      : { text: part, hidden: false }
  ));
}

export function toDemoDisplay(orderPlaced = false): DisplayMessage[] {
  return CHAT_DEMO_INITIAL.map((message) => ({
    id: message.id,
    senderId: message.senderId,
    senderName: message.senderName,
    text: message.text,
    displayText: orderPlaced ? message.text : message.maskedText,
    warn: orderPlaced ? false : Boolean(message.warn),
    label: orderPlaced ? null : (message.label ?? null),
    createdAt: message.createdAt,
  }));
}

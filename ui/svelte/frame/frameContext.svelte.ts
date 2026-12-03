/**
 * Shared frame context, parent-window bridge, simulation registry, and
 * lightweight press-scale action for Svelte 5 shop embed frames.
 */

import { getContext, setContext } from "svelte";
import { shouldAnimate } from "../lib/motion";
import type { ChatMessage, ChatSendPayload, EmbedValues, InitMessage, ToolMessage } from "../../shared/embed/protocol";
import type { ResolvedTheme } from "../../shared/theme";
import { Refusal, type Api } from "../../shared/frame/api";

export type Capability = { id: string; label: string };

export type ChatSessionInfo = {
  conversationId: string | null;
  senderId: string;
  orderPlaced: boolean;
  /** The shop's reader warning, shown once per conversation when a message from someone else is warned. Null when switched off. */
  readerWarning: { title: string; body: string; label: string } | null;
};

export class FormProblem extends Error {}

/** What a buyer sees when the chat cannot reach the shop or PCIFIC. The detail goes to the developer through pcific:problem. */
export const CHAT_UNAVAILABLE = new Refusal("Messages can't be sent right now.", "Try again in a moment.", "CHAT_UNAVAILABLE", 0);

/** What a buyer sees when a shop without session-url has an expired or ended embed session. Their draft stays in place. */
export const CHAT_RELOAD_TO_RECONNECT = new Refusal("Messages can't be sent right now.", "Reload the page to reconnect, then send your message again.", "CHAT_RELOAD_REQUIRED", 0);

export type FrameApi = {
  init: InitMessage;
  /** Live calls with the shop's session. Null shows recorded answers. */
  api: Api | null;
  theme: ResolvedTheme;
  /** Locked chat session facts from PCIFIC when running <pcific-chat> live. */
  chatSession: ChatSessionInfo | null;
  /** The shop's fields the tag names, read now. */
  read: () => Promise<Record<string, string>>;
  /** Puts results into the shop's fields. */
  fill: (values: EmbedValues) => Promise<void>;
  /** Loads messages from the shop's messages-url via kit.js. */
  chatLoad: () => Promise<ChatMessage[]>;
  /** Saves an approved message to the shop's send-url via kit.js. */
  chatSend: (payload: ChatSendPayload) => Promise<ChatMessage | null>;
  /** Tells the page a message was blocked so it can listen if desired. */
  chatBlocked: (verdict: string) => void;
  /** Sends what went wrong to the page's pcific:problem listeners, for the shop's developer. */
  problem: (message: string) => void;
  /** Subscribes to live pushed messages from element.pushMessage(). */
  onChatPush: (handler: (message: ChatMessage) => void) => () => void;
  /** Subscribes to explicit refresh requests from element.refresh(). */
  onChatRefresh: (handler: () => void) => () => void;
  /** Tells the page (and the studio) which step the tool is on. */
  state: (id: string, label: string, link?: string) => void;
  close: () => void;
};

export const FRAME_CONTEXT_KEY = Symbol("pcific:frame");

export function setFrameContext(frame: FrameApi): void {
  setContext(FRAME_CONTEXT_KEY, frame);
}

/** What a tool reads inside a frame. host.svelte provides it; a test can pass it via Svelte mount context. */
export function getFrame(): FrameApi {
  const frame = getContext<FrameApi | undefined>(FRAME_CONTEXT_KEY);

  if (!frame) throw new Error("getFrame is used outside a tool frame. Use it only inside a tool started with mountTool in mountFrame.ts.");

  return frame;
}

let hostOrigin = "";

export function setHostOrigin(origin: string): void {
  hostOrigin = origin;
}

export function getHostOrigin(): string {
  return hostOrigin;
}

export function postToParent(message: ToolMessage): void {
  if (hostOrigin) window.parent.postMessage(message, hostOrigin);
}

export type SimulationHandler = (action: string) => void;

const simulationHandlers = new Set<SimulationHandler>();

export function dispatchSimulation(action: string): void {
  for (const handler of simulationHandlers) handler(action);
}

/**
 * Lets the template studio play this tool: lists the steps it can jump to and
 * the parts it can act out, and runs them when asked. Recorded answers only.
 */
export function useSimulation(
  getStates: () => Capability[],
  getActs: () => Capability[],
  handler: SimulationHandler,
): void {
  let sent = "";

  $effect(() => {
    const states = getStates();
    const acts = getActs();
    const key = JSON.stringify([states, acts]);

    if (sent === key) return;
    sent = key;
    postToParent({ type: "pcific:capabilities", states, acts });
  });

  $effect(() => {
    simulationHandlers.add(handler);

    return () => {
      simulationHandlers.delete(handler);
    };
  });
}

export type TapScaleParams = {
  scale?: number;
  systemOnly?: boolean;
};

/**
 * Svelte action reproducing `motion`'s `whileTap={{ scale }}` with spring-like
 * settle and automatic OS reduced-motion support.
 */
export function tapScale(node: HTMLElement, params: TapScaleParams = {}) {
  let current = params;
  let active = false;

  const setPressed = (pressed: boolean) => {
    if (pressed === active) return;
    active = pressed;

    if (!shouldAnimate(current.systemOnly ?? true)) {
      node.style.transform = "";

      return;
    }

    if (pressed && node instanceof HTMLButtonElement && node.disabled) {
      active = false;

      return;
    }

    const scale = current.scale ?? 0.97;
    node.style.transition = pressed
      ? "transform 90ms cubic-bezier(0.2, 0.8, 0.2, 1)"
      : "transform 220ms cubic-bezier(0.16, 1, 0.3, 1)";
    node.style.transform = pressed ? `scale(${scale})` : "";
  };

  const down = () => setPressed(true);
  const up = () => setPressed(false);

  node.addEventListener("pointerdown", down);
  node.addEventListener("pointerup", up);
  node.addEventListener("pointercancel", up);
  node.addEventListener("pointerleave", up);

  return {
    update(next: TapScaleParams) {
      current = next;
    },
    destroy() {
      node.removeEventListener("pointerdown", down);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", up);
      node.removeEventListener("pointerleave", up);
      node.style.transform = "";
      node.style.transition = "";
    },
  };
}

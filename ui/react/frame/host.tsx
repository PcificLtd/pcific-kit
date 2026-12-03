/**
 * Everything a tool frame shares: the handshake with the PCIFIC tag on the
 * shop's page, the shop's look, the frame's own height, reading and filling
 * the shop's form, and the template studio's simulation bar.
 *
 * The frame trusts only messages from the page that holds it. It learns that
 * page's address from the browser, never from the page, and sends it with
 * every live call so the Rust server can hold the session to it.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { X } from "lucide-react";
import { z } from "zod";
import { parentMessageSchema, type ChatMessage, type ChatSendPayload, type EmbedValues, type InitMessage, type ToolMessage } from "../../shared/embed/protocol";
import { mergeThemes, resolveTheme, themeSchema, themeVariables, type ResolvedTheme, type Theme } from "../../shared/theme";
import { asRefusal, isSessionRefused, liveApi, Refusal, type Api } from "../../shared/frame/api";
import { ProblemNote, Spinner } from "./ui";
import "../../shared/frame/frame.css";
import css from "../../shared/frame/host.module.css";

export type Capability = { id: string; label: string };

type Pending = { resolve: (values: Record<string, string>) => void; reject: (error: Error) => void; timer: number };

type ChatPending = {
  resolve: (reply: { messages?: ChatMessage[]; saved?: ChatMessage; session?: string }) => void;
  reject: (error: Error) => void;
  timer: number;
};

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

/** What a tool reads with useFrame. Shell provides it; a test can provide its own FrameApi. */
export const FrameContext = createContext<FrameApi | null>(null);

export function useFrame(): FrameApi {
  const frame = useContext(FrameContext);

  if (!frame) throw new Error("useFrame is used outside a tool frame. Use it only inside a tool started with mountTool in host.tsx.");

  return frame;
}

type SimulationHandler = (action: string) => void;

const simulationHandlers = new Set<SimulationHandler>();

/**
 * Lets the template studio play this tool: lists the steps it can jump to and
 * the parts it can act out, and runs them when asked. Recorded answers only.
 */
export function useSimulation(states: Capability[], acts: Capability[], handler: SimulationHandler) {
  const latest = useRef(handler);
  latest.current = handler;
  const key = JSON.stringify([states, acts]);
  const sent = useRef("");

  // Sent again only when the list itself changes.
  useEffect(() => {
    if (sent.current === key) return;
    sent.current = key;
    post({ type: "pcific:capabilities", states, acts });
  });

  useEffect(() => {
    const run: SimulationHandler = (action) => latest.current(action);
    simulationHandlers.add(run);

    return () => {
      simulationHandlers.delete(run);
    };
  }, []);
}

let hostOrigin = "";

function post(message: ToolMessage) {
  if (hostOrigin) window.parent.postMessage(message, hostOrigin);
}

const brandingSchema = z.object({
  theme: z.unknown(),
  logo: z.string().nullable(),
  chat: z.object({
    conversationId: z.string().nullable(),
    senderId: z.string(),
    orderPlaced: z.boolean(),
    readerWarning: z.object({ title: z.string(), body: z.string(), label: z.string() }).nullable(),
  }).nullish(),
});

function usePrefersDark(): boolean {
  const [dark, setDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);

  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const change = () => setDark(query.matches);
    query.addEventListener("change", change);

    return () => query.removeEventListener("change", change);
  }, []);

  return dark;
}

type ShellProps = {
  init: InitMessage;
  tool: string;
  toolName: string;
  children: ReactNode;
  tagTheme: Theme;
  tagLogo: string;
};

function Shell({ init, tool, toolName, children, tagTheme, tagLogo }: ShellProps) {
  const prefersDark = usePrefersDark();
  const [saved, setSaved] = useState<{ theme: Theme; logo: string; chat: ChatSessionInfo | null } | null>(init.session ? null : { theme: {}, logo: "", chat: null });
  const [problem, setProblem] = useState<Refusal | null>(null);
  const [attempt, setAttempt] = useState(0);
  const pending = useRef(new Map<number, Pending>());
  const chatPending = useRef(new Map<number, ChatPending>());
  const chatPushHandlers = useRef(new Set<(message: ChatMessage) => void>());
  const chatRefreshHandlers = useRef(new Set<() => void>());
  const nextId = useRef(0);
  const root = useRef<HTMLDivElement>(null);

  const chatRequest = useCallback((message: { type: "pcific:chat-load" } | { type: "pcific:chat-send"; payload: ChatSendPayload } | { type: "pcific:chat-session" }) => {
    const id = (nextId.current += 1);

    return new Promise<{ messages?: ChatMessage[]; saved?: ChatMessage; session?: string }>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        chatPending.current.delete(id);
        reject(new FormProblem("Your shop's chat endpoint did not answer in time. Try again in a moment."));
      }, 15000);

      chatPending.current.set(id, { resolve, reject, timer });
      post(message.type === "pcific:chat-load" ? { type: "pcific:chat-load", id } : message.type === "pcific:chat-session" ? { type: "pcific:chat-session", id } : { type: "pcific:chat-send", id, payload: message.payload });
    });
  }, []);

  const refreshSession = useCallback(async () => {
    const reply = await chatRequest({ type: "pcific:chat-session" });

    if (!reply.session) throw new FormProblem("Your session-url did not return a session token. Check session-url returns {\"session\": \"...\"}, then try again.");

    return reply.session;
  }, [chatRequest]);

  const api = useMemo(
    () => (init.session ? liveApi(init.session, hostOrigin, tool === "chat" && init.chat?.hasSessionUrl ? refreshSession : undefined) : null),
    [init.session, tool, init.chat?.hasSessionUrl, refreshSession],
  );

  // A live tool shows the shop's saved look, so a change in the dashboard reaches every page at once.
  useEffect(() => {
    if (!api) return;
    const controller = new AbortController();
    setProblem(null);
    api.json("GET", "embed/branding", brandingSchema, undefined, controller.signal).then(
      (branding) => setSaved({ theme: themeSchema.parse(branding.theme), logo: branding.logo ?? "", chat: branding.chat ?? null }),
      (failure) => {
        if (controller.signal.aborted) return;
        const refusal = asRefusal(failure instanceof Error ? failure : new Error(), `${toolName} could not open.`);

        // A buyer in the chat cannot fix the shop's session or keys, so they see a neutral line and the developer gets the detail.
        if (tool === "chat") {
          const detail = failure instanceof Refusal ? `${failure.message} ${failure.tryThis}` : failure instanceof Error && failure.message ? failure.message : `${refusal.message} ${refusal.tryThis}`;
          post({ type: "pcific:problem", message: detail.slice(0, 1000) });
          setProblem(isSessionRefused(failure) && !init.chat?.hasSessionUrl ? CHAT_RELOAD_TO_RECONNECT : CHAT_UNAVAILABLE);
        } else {
          setProblem(refusal);
        }
      },
    );

    return () => controller.abort();
  }, [api, attempt, tool, toolName]);

  const theme = useMemo(() => resolveTheme(mergeThemes(saved?.theme ?? {}, tagTheme), prefersDark), [saved, tagTheme, prefersDark]);
  const logo = tagLogo || saved?.logo || "";
  const launcher = mergeThemes(saved?.theme ?? {}, tagTheme).launcher;

  useEffect(() => {
    const style = document.documentElement.style;

    for (const [name, value] of Object.entries(themeVariables(theme, init.inheritedFont))) style.setProperty(name, value);
    document.documentElement.style.colorScheme = theme.scheme;
    document.documentElement.dataset.launcher = String(init.launcher);
    post({ type: "pcific:look", accent: theme.accent, onAccent: theme.onAccent, label: launcher?.label || "Ask a question", corner: launcher?.corner || "", offset: launcher?.offset ?? 24 });
  }, [theme, init.inheritedFont, init.launcher, launcher?.label, launcher?.corner, launcher?.offset]);

  // The tag sizes the frame to fit, so the shop's page never shows a scroll bar or a gap.
  useEffect(() => {
    const element = root.current;

    if (!element) return;
    const observer = new ResizeObserver(() => post({ type: "pcific:resize", height: element.getBoundingClientRect().height }));
    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== hostOrigin) return;
      const parsed = parentMessageSchema.safeParse(event.data);

      if (!parsed.success) return;

      if (parsed.data.type === "pcific:reply") {
        const reply = parsed.data;
        const waiting = pending.current.get(reply.id);

        if (!waiting) return;
        window.clearTimeout(waiting.timer);
        pending.current.delete(reply.id);

        if (reply.error) waiting.reject(new FormProblem(reply.error));
        else waiting.resolve(reply.values ?? {});
      } else if (parsed.data.type === "pcific:chat-reply") {
        const reply = parsed.data;
        const waiting = chatPending.current.get(reply.id);

        if (!waiting) return;
        window.clearTimeout(waiting.timer);
        chatPending.current.delete(reply.id);

        if (reply.error) waiting.reject(new FormProblem(reply.error));
        else waiting.resolve({ messages: reply.messages, saved: reply.saved, session: reply.session });
      } else if (parsed.data.type === "pcific:chat-push") {
        for (const handler of chatPushHandlers.current) handler(parsed.data.message);
      } else if (parsed.data.type === "pcific:chat-refresh") {
        for (const handler of chatRefreshHandlers.current) handler();
      }
    };

    window.addEventListener("message", receive);

    return () => window.removeEventListener("message", receive);
  }, []);

  const ask = useCallback((type: "read" | "fill", values?: EmbedValues) => {
    const id = (nextId.current += 1);

    return new Promise<Record<string, string>>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        pending.current.delete(id);
        reject(new FormProblem("The shop's page did not answer. Reload the page, then try again."));
      }, 10000);

      pending.current.set(id, { resolve, reject, timer });
      post(type === "fill" ? { type: "pcific:fill", id, values: values ?? {} } : { type: "pcific:read", id });
    });
  }, []);

  const chatSession = saved?.chat ?? null;

  const frame = useMemo<FrameApi>(() => ({
    init,
    api,
    theme,
    chatSession,
    read: () => ask("read"),
    fill: async (values) => {
      await ask("fill", values);
    },
    chatLoad: async () => (await chatRequest({ type: "pcific:chat-load" })).messages ?? [],
    chatSend: async (payload) => (await chatRequest({ type: "pcific:chat-send", payload })).saved ?? null,
    chatBlocked: (verdict) => post({ type: "pcific:chat-blocked", verdict }),
    problem: (message) => post({ type: "pcific:problem", message: message.slice(0, 1000) }),
    onChatPush: (handler) => {
      chatPushHandlers.current.add(handler);

      return () => {
        chatPushHandlers.current.delete(handler);
      };
    },
    onChatRefresh: (handler) => {
      chatRefreshHandlers.current.add(handler);

      return () => {
        chatRefreshHandlers.current.delete(handler);
      };
    },
    state: (id, label, link) => {
      document.documentElement.dataset.state = id;
      post({ type: "pcific:state", state: id, label, link });
    },
    close: () => post({ type: "pcific:close" }),
  }), [init, api, theme, chatSession, ask, chatRequest]);

  // In a launcher panel, Escape closes the panel even while focus is inside the tool.
  useEffect(() => {
    if (!init.launcher) return;

    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") post({ type: "pcific:close" });
    };

    window.addEventListener("keydown", escape);

    return () => window.removeEventListener("keydown", escape);
  }, [init.launcher]);

  const title = init.title || toolName;
  const badge = api ? null : init.simulate ? "Preview" : "Recorded answers";

  return (
    <MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 380, damping: 34, mass: 0.9 }}>
      <FrameContext.Provider value={frame}>
        <div ref={root} className={css.frame} data-tool={tool} data-scheme={theme.scheme}>
          <header className={css.header}>
            {logo ? <img className={css.logo} src={logo} alt="" /> : null}
            <h1 className={css.title}>{title}</h1>
            {badge ? <span className={css.badge} title="Answers are recorded examples, not real checks.">{badge}</span> : null}
            {init.launcher ? (
              <button type="button" className={css.close} onClick={frame.close} aria-label={`Close ${title}`}>
                <X aria-hidden="true" size={18} />
              </button>
            ) : null}
          </header>
          <AnimatePresence mode="wait" initial={false}>
            {problem ? (
              <motion.div key="problem" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <ProblemNote problem={problem} onRetry={() => setAttempt((count) => count + 1)} />
              </motion.div>
            ) : saved ? (
              <motion.div key="tool" className={css.body} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                {children}
              </motion.div>
            ) : (
              <motion.div key="loading" className={css.loading} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <Spinner label={`Opening ${toolName}`} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </FrameContext.Provider>
    </MotionConfig>
  );
}

function Connected({ init, tool, toolName, Tool }: { init: InitMessage; tool: string; toolName: string; Tool: () => ReactNode }) {
  const [tagTheme, setTagTheme] = useState<Theme>(() => themeSchema.parse(init.theme));
  const [tagLogo, setTagLogo] = useState(init.logo);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== hostOrigin) return;
      const parsed = parentMessageSchema.safeParse(event.data);

      if (!parsed.success) return;

      if (parsed.data.type === "pcific:theme") {
        setTagTheme(themeSchema.parse(parsed.data.theme));
        setTagLogo(parsed.data.logo);
      } else if (parsed.data.type === "pcific:simulate" && init.simulate) {
        for (const handler of simulationHandlers) handler(parsed.data.action);
      }
    };

    window.addEventListener("message", receive);

    return () => window.removeEventListener("message", receive);
  }, [init.simulate]);

  return (
    <Shell init={init} tool={tool} toolName={toolName} tagTheme={tagTheme} tagLogo={tagLogo}>
      <Tool />
    </Shell>
  );
}

/**
 * Starts a tool frame. It waits for the tag on the page that holds it, then
 * draws the tool. Any page may hold a frame; without a live session it only
 * shows recorded answers.
 */
export function mountTool(tool: string, toolName: string, Tool: () => ReactNode) {
  const container = document.getElementById("tool");

  if (!container || window.parent === window) return;

  const connect = (event: MessageEvent) => {
    if (event.source !== window.parent) return;
    const parsed = parentMessageSchema.safeParse(event.data);

    if (!parsed.success || parsed.data.type !== "pcific:init") return;
    window.removeEventListener("message", connect);
    hostOrigin = event.origin;
    createRoot(container).render(<Connected init={parsed.data} tool={tool} toolName={toolName} Tool={Tool} />);
    post({ type: "pcific:connected" });
  };

  window.addEventListener("message", connect);
  // This first message carries nothing about the shop, so it may go to whichever page holds the frame.
  window.parent.postMessage({ type: "pcific:ready" }, "*");
}

<script lang="ts">
  import type { Component } from "svelte";
  import { untrack } from "svelte";
  import { X } from "@lucide/svelte";
  import * as z from "zod/mini";
  import { SPRINGS, motionFade } from "../lib/motion";
  import {
    parentMessageSchema,
    type ChatMessage,
    type ChatSendPayload,
    type EmbedValues,
    type InitMessage,
  } from "../../shared/embed/protocol";
  import { mergeThemes, resolveTheme, themeSchema, themeVariables, type Theme } from "../../shared/theme";
  import { asRefusal, isSessionRefused, liveApi, Refusal } from "../../shared/frame/api";
  import {
    CHAT_RELOAD_TO_RECONNECT,
    CHAT_UNAVAILABLE,
    FormProblem,
    dispatchSimulation,
    getHostOrigin,
    postToParent,
    setFrameContext,
    type ChatSessionInfo,
    type FrameApi,
  } from "./frameContext.svelte";
  import { ProblemNote, Spinner } from "./ui/index";
  import css from "../../shared/frame/host.module.css";

  type Pending = {
    resolve: (values: Record<string, string>) => void;
    reject: (error: Error) => void;
    timer: number;
  };

  type ChatPending = {
    resolve: (reply: { messages?: ChatMessage[]; saved?: ChatMessage; session?: string }) => void;
    reject: (error: Error) => void;
    timer: number;
  };

  const brandingSchema = z.object({
    theme: z.unknown(),
    logo: z.nullable(z.string()),
    chat: z.nullish(
      z.object({
        conversationId: z.nullable(z.string()),
        senderId: z.string(),
        orderPlaced: z.boolean(),
        readerWarning: z.nullable(z.object({ title: z.string(), body: z.string(), label: z.string() })),
      }),
    ),
  });

  let {
    init,
    tool,
    toolName,
    Tool,
  }: {
    init: InitMessage;
    tool: string;
    toolName: string;
    Tool: Component;
  } = $props();

  const initialTheme = untrack(() => themeSchema.parse(init.theme));
  const initialLogo = untrack(() => init.logo);
  const initialHasSession = untrack(() => Boolean(init.session));

  let tagTheme = $state<Theme>(initialTheme);
  let tagLogo = $state<string>(initialLogo);
  let prefersDark = $state(
    typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)").matches : false,
  );
  let saved = $state<{ theme: Theme; logo: string; chat: ChatSessionInfo | null } | null>(
    initialHasSession ? null : { theme: {}, logo: "", chat: null },
  );
  let problem = $state<Refusal | null>(null);
  let attempt = $state(0);
  let root = $state<HTMLDivElement | null>(null);

  const pending = new Map<number, Pending>();
  const chatPending = new Map<number, ChatPending>();
  const chatPushHandlers = new Set<(message: ChatMessage) => void>();
  const chatRefreshHandlers = new Set<() => void>();
  let nextId = 0;

  function chatRequest(
    message:
      | { type: "pcific:chat-load" }
      | { type: "pcific:chat-send"; payload: ChatSendPayload }
      | { type: "pcific:chat-session" },
  ) {
    const id = (nextId += 1);

    return new Promise<{ messages?: ChatMessage[]; saved?: ChatMessage; session?: string }>(
      (resolve, reject) => {
        const timer = window.setTimeout(() => {
          chatPending.delete(id);
          reject(new FormProblem("Your shop's chat endpoint did not answer in time. Try again in a moment."));
        }, 15000);

        chatPending.set(id, { resolve, reject, timer });
        postToParent(
          message.type === "pcific:chat-load"
            ? { type: "pcific:chat-load", id }
            : message.type === "pcific:chat-session"
              ? { type: "pcific:chat-session", id }
              : { type: "pcific:chat-send", id, payload: message.payload },
        );
      },
    );
  }

  async function refreshSession(): Promise<string> {
    const reply = await chatRequest({ type: "pcific:chat-session" });

    if (!reply.session) {
      throw new FormProblem(
        'Your session-url did not return a session token. Check session-url returns {"session": "..."}, then try again.',
      );
    }

    return reply.session;
  }

  function ask(type: "read" | "fill", values?: EmbedValues): Promise<Record<string, string>> {
    const id = (nextId += 1);

    return new Promise<Record<string, string>>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        pending.delete(id);
        reject(new FormProblem("The shop's page did not answer. Reload the page, then try again."));
      }, 10000);

      pending.set(id, { resolve, reject, timer });
      postToParent(
        type === "fill" ? { type: "pcific:fill", id, values: values ?? {} } : { type: "pcific:read", id },
      );
    });
  }

  let api = $derived(
    init.session
      ? liveApi(
          init.session,
          getHostOrigin(),
          tool === "chat" && init.chat?.hasSessionUrl ? refreshSession : undefined,
        )
      : null,
  );

  let mergedTheme = $derived(mergeThemes(saved?.theme ?? {}, tagTheme));
  let theme = $derived(resolveTheme(mergedTheme, prefersDark));
  let logo = $derived(tagLogo || saved?.logo || "");
  let launcher = $derived(mergedTheme.launcher);
  let chatSession = $derived(saved?.chat ?? null);

  const frame: FrameApi = {
    get init() {
      return init;
    },
    get api() {
      return api;
    },
    get theme() {
      return theme;
    },
    get chatSession() {
      return chatSession;
    },
    read: () => ask("read"),
    fill: async (values) => {
      await ask("fill", values);
    },
    chatLoad: async () => (await chatRequest({ type: "pcific:chat-load" })).messages ?? [],
    chatSend: async (payload) => (await chatRequest({ type: "pcific:chat-send", payload })).saved ?? null,
    chatBlocked: (verdict) => postToParent({ type: "pcific:chat-blocked", verdict }),
    problem: (message) => postToParent({ type: "pcific:problem", message: message.slice(0, 1000) }),
    onChatPush: (handler) => {
      chatPushHandlers.add(handler);

      return () => {
        chatPushHandlers.delete(handler);
      };
    },
    onChatRefresh: (handler) => {
      chatRefreshHandlers.add(handler);

      return () => {
        chatRefreshHandlers.delete(handler);
      };
    },
    state: (id, label, link) => {
      document.documentElement.dataset.state = id;
      postToParent({ type: "pcific:state", state: id, label, link });
    },
    close: () => postToParent({ type: "pcific:close" }),
  };

  setFrameContext(frame);

  // Follow OS colour scheme preference.
  $effect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const change = () => {
      prefersDark = query.matches;
    };

    query.addEventListener("change", change);

    return () => query.removeEventListener("change", change);
  });

  // A live tool shows the shop's saved look, so a change in the dashboard reaches every page at once.
  $effect(() => {
    const currentApi = api;
    const _retryTick = attempt;
    void _retryTick;

    if (!currentApi) return;
    const controller = new AbortController();
    problem = null;

    currentApi.json("GET", "embed/branding", brandingSchema, undefined, controller.signal).then(
      (branding) => {
        saved = {
          theme: themeSchema.parse(branding.theme),
          logo: branding.logo ?? "",
          chat: branding.chat ?? null,
        };
      },
      (failure) => {
        if (controller.signal.aborted) return;
        const refusal = asRefusal(
          failure instanceof Error ? failure : new Error(),
          `${toolName} could not open.`,
        );

        // A buyer in the chat cannot fix the shop's session or keys, so they see a neutral line and the developer gets the detail.
        if (tool === "chat") {
          const detail =
            failure instanceof Refusal
              ? `${failure.message} ${failure.tryThis}`
              : failure instanceof Error && failure.message
                ? failure.message
                : `${refusal.message} ${refusal.tryThis}`;
          postToParent({ type: "pcific:problem", message: detail.slice(0, 1000) });
          problem =
            isSessionRefused(failure) && !init.chat?.hasSessionUrl
              ? CHAT_RELOAD_TO_RECONNECT
              : CHAT_UNAVAILABLE;
        } else {
          problem = refusal;
        }
      },
    );

    return () => controller.abort();
  });

  // Apply resolved theme variables to documentElement and announce look to launcher button.
  $effect(() => {
    const style = document.documentElement.style;

    for (const [name, value] of Object.entries(themeVariables(theme, init.inheritedFont))) {
      style.setProperty(name, value);
    }

    document.documentElement.style.colorScheme = theme.scheme;
    document.documentElement.dataset.launcher = String(init.launcher);
    postToParent({
      type: "pcific:look",
      accent: theme.accent,
      onAccent: theme.onAccent,
      label: launcher?.label || "Ask a question",
      corner: launcher?.corner || "",
      offset: launcher?.offset ?? 24,
    });
  });

  // The tag sizes the frame to fit, so the shop's page never shows a scroll bar or a gap.
  $effect(() => {
    const element = root;

    if (!element) return;
    const observer = new ResizeObserver(() =>
      postToParent({ type: "pcific:resize", height: element.getBoundingClientRect().height }),
    );
    observer.observe(element);

    return () => observer.disconnect();
  });

  // Receive parent messages (theme updates, simulation actions, form replies, chat replies/pushes).
  $effect(() => {
    const canSimulate = init.simulate;

    const receive = (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== getHostOrigin()) return;
      const parsed = parentMessageSchema.safeParse(event.data);

      if (!parsed.success) return;

      if (parsed.data.type === "pcific:theme") {
        tagTheme = themeSchema.parse(parsed.data.theme);
        tagLogo = parsed.data.logo;
      } else if (parsed.data.type === "pcific:simulate" && canSimulate) {
        dispatchSimulation(parsed.data.action);
      } else if (parsed.data.type === "pcific:reply") {
        const reply = parsed.data;
        const waiting = pending.get(reply.id);

        if (!waiting) return;
        window.clearTimeout(waiting.timer);
        pending.delete(reply.id);

        if (reply.error) waiting.reject(new FormProblem(reply.error));
        else waiting.resolve(reply.values ?? {});
      } else if (parsed.data.type === "pcific:chat-reply") {
        const reply = parsed.data;
        const waiting = chatPending.get(reply.id);

        if (!waiting) return;
        window.clearTimeout(waiting.timer);
        chatPending.delete(reply.id);

        if (reply.error) waiting.reject(new FormProblem(reply.error));
        else waiting.resolve({ messages: reply.messages, saved: reply.saved, session: reply.session });
      } else if (parsed.data.type === "pcific:chat-push") {
        for (const handler of chatPushHandlers) handler(parsed.data.message);
      } else if (parsed.data.type === "pcific:chat-refresh") {
        for (const handler of chatRefreshHandlers) handler();
      }
    };

    window.addEventListener("message", receive);

    return () => window.removeEventListener("message", receive);
  });

  // In a launcher panel, Escape closes the panel even while focus is inside the tool.
  $effect(() => {
    if (!init.launcher) return;

    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") postToParent({ type: "pcific:close" });
    };

    window.addEventListener("keydown", escape);

    return () => window.removeEventListener("keydown", escape);
  });

  let title = $derived(init.title || toolName);
  let badge = $derived(api ? null : init.simulate ? "Preview" : "Recorded answers");
  let phase = $derived(problem ? "problem" : saved ? "tool" : "loading");
</script>

<div bind:this={root} class={css.frame} data-tool={tool} data-scheme={theme.scheme}>
  <header class={css.header}>
    {#if logo}
      <img class={css.logo} src={logo} alt="" />
    {/if}
    <h1 class={css.title}>{title}</h1>
    {#if badge}
      <span class={css.badge} title="Answers are recorded examples, not real checks.">{badge}</span>
    {/if}
    {#if init.launcher}
      <button type="button" class={css.close} onclick={frame.close} aria-label="Close {title}">
        <X aria-hidden="true" size={18} />
      </button>
    {/if}
  </header>

  <div style="display: grid; min-width: 0;">
    {#key phase}
      {#if problem}
        <div
          style="grid-area: 1 / 1; min-width: 0;"
          transition:motionFade={{ spring: SPRINGS.frame, opacity: 0, systemOnly: true }}
        >
          <ProblemNote {problem} onRetry={() => { attempt += 1; }} />
        </div>
      {:else if saved}
        <div
          class={css.body}
          style="grid-area: 1 / 1; min-width: 0;"
          in:motionFade={{ spring: SPRINGS.frame, y: 6, opacity: 0, systemOnly: true }}
        >
          <Tool />
        </div>
      {:else}
        <div
          class={css.loading}
          style="grid-area: 1 / 1; min-width: 0;"
          transition:motionFade={{ spring: SPRINGS.frame, opacity: 0, systemOnly: true }}
        >
          <Spinner label="Opening {toolName}" />
        </div>
      {/if}
    {/key}
  </div>
</div>

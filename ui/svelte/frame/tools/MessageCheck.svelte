<script module lang="ts">
  export { toDisplay } from "./messageCheckHelpers";
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { AlertTriangle, ArrowUp, CheckCircle2, ShieldAlert, X } from "@lucide/svelte";
  import * as z from "zod/mini";
  import { SPRINGS, motionFade } from "../../lib/motion";
  import type { ChatMessage } from "../../../shared/embed/protocol";
  import { isSessionRefused, pause, Refusal } from "../../../shared/frame/api";
  import {
    CHAT_RELOAD_TO_RECONNECT,
    CHAT_UNAVAILABLE,
    getFrame,
    useSimulation,
  } from "../frameContext.svelte";
  import {
    CHAT_DEMO_PROMPTS,
    CHAT_DEMO_READER_WARNING,
    CHAT_DEMO_SENDER,
  } from "../../../shared/frame/recorded";
  import { Button, ProblemNote, Spinner } from "../ui/index";
  import {
    fingerprint,
    formatTime,
    hasShownWarning,
    markWarningShown,
    problemDetail,
    splitHiddenTokens,
    toDemoDisplay,
    toDisplay,
    type DisplayMessage,
    type PendingConfirm,
    type ReaderWarning,
    type SenderWarning,
  } from "./messageCheckHelpers";
  import css from "../../../shared/frame/tools/tools.module.css";

  const warningSchema = z.object({ title: z.string(), body: z.string() });

  const checkResponseSchema = z.object({
    checkId: z.string(),
    verdict: z.enum(["allow", "mask_warn", "confirm", "block"]),
    shadow: z.boolean(),
    enforce: z.boolean(),
    maskedText: z.string(),
    senderWarning: z.nullable(warningSchema),
    confirmToken: z.optional(z.string()),
    confirmExpiresAt: z.optional(z.string()),
    receipt: z.optional(z.string()),
  });

  const MAX_MESSAGE_CHARS = 5000;

  const CHAT_LOAD_FAILED = new Refusal(
    "Messages can't be loaded right now.",
    "Try again in a moment.",
    "CHAT_LOAD_FAILED",
    0,
  );

  const STATES = [
    { id: "ready", label: "Conversation protected" },
    { id: "masked", label: "Contact detail hidden" },
    { id: "confirm", label: "Confirm before sending" },
    { id: "blocked", label: "Off-platform message blocked" },
    { id: "delivered", label: "Message approved and saved" },
  ];

  const ACTS = [
    { id: "normal", label: "Send a normal question" },
    { id: "masked", label: "Send an email (masked)" },
    { id: "confirm", label: "Ask to pay outside checkout (confirm)" },
    { id: "blocked", label: "Try to bypass checkout (blocked)" },
  ];

  const frame = getFrame();

  let isLive = $derived(frame.api !== null);
  let currentSenderId = $derived(frame.chatSession?.senderId ?? CHAT_DEMO_SENDER);
  let conversationId = $derived(frame.chatSession?.conversationId ?? "demo_conv");
  let readerWarning = $derived(frame.chatSession?.readerWarning ?? null);

  const initialLive = untrack(() => frame.api !== null);

  let messages = $state<DisplayMessage[]>(initialLive ? [] : toDemoDisplay(false));
  let loading = $state(initialLive);
  let draft = $state("");
  let sending = $state(false);
  let blockedWarning = $state<SenderWarning | null>(null);
  let sentNotice = $state<SenderWarning | null>(null);
  let confirming = $state<PendingConfirm | null>(null);
  let readerPopup = $state<ReaderWarning | null>(null);
  let problem = $state<Refusal | null>(null);
  let step = $state<{ id: string; label: string }>({ id: "ready", label: "Conversation protected" });

  let warned = false;
  let lastFingerprint = "";
  let rawMessages: ChatMessage[] = [];
  let logRef = $state<HTMLDivElement | null>(null);
  let inputRef = $state<HTMLTextAreaElement | null>(null);
  let loadRequest = 0;
  let loadingInFlight = false;

  $effect(() => {
    frame.state(step.id, step.label);
  });

  $effect(() => {
    void messages.length;
    void confirming;
    void blockedWarning;
    const box = logRef;

    if (box) {
      box.scrollTo({
        top: box.scrollHeight,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    }
  });

  function showReaderWarningOnce(warning: ReaderWarning | null) {
    if (!warning || warned) return;

    if (isLive && hasShownWarning(conversationId)) {
      warned = true;

      return;
    }

    warned = true;

    if (isLive) markWarningShown(conversationId);
    readerPopup = warning;
  }

  function showLive(raw: ChatMessage[]): DisplayMessage[] {
    const shown = raw.map((item) => toDisplay(item, currentSenderId, readerWarning?.label ?? null));

    if (shown.some((item) => item.warn)) showReaderWarningOnce(readerWarning);

    return shown;
  }

  async function loadLive(initial: boolean) {
    if (!frame.api) return;

    if (!frame.init.chat?.hasMessagesUrl) {
      loading = false;

      return;
    }

    // Only the latest load may change the screen: an older poll that answers
    // late, or one that started before a message was sent, is dropped.
    const request = (loadRequest += 1);
    loadingInFlight = true;

    if (initial) loading = true;

    try {
      const raw = await frame.chatLoad();

      if (request !== loadRequest) return;
      const nextPrint = fingerprint(raw);

      if (!initial && nextPrint === lastFingerprint) return;
      lastFingerprint = nextPrint;
      rawMessages = raw;
      const shown = showLive(raw);
      messages = shown;
      problem = null;
      step = shown.some((item) => item.warn)
        ? { id: "masked", label: "Contact detail hidden" }
        : { id: "ready", label: "Conversation protected" };
    } catch (failure) {
      if (request !== loadRequest) return;
      frame.problem(problemDetail(failure instanceof Error ? failure : new Error()));

      if (initial) problem = CHAT_LOAD_FAILED;
    } finally {
      if (request === loadRequest) {
        loadingInFlight = false;

        if (initial) loading = false;
      }
    }
  }

  $effect(() => {
    if (!isLive) return;
    void loadLive(true);

    // A load still running when the frame closes is dropped.
    return () => {
      loadRequest += 1;
      loadingInFlight = false;
    };
  });

  $effect(() => {
    if (!isLive || !frame.init.chat?.hasMessagesUrl) return;
    const seconds = frame.init.chat.pollSeconds;

    if (!seconds || seconds <= 0) return;

    // A tick waits while a message is being sent or the last load is still running.
    const timer = window.setInterval(() => {
      if (!sending && !loadingInFlight) void loadLive(false);
    }, seconds * 1000);

    return () => window.clearInterval(timer);
  });

  $effect(() => {
    if (!isLive) return;

    const stopPush = frame.onChatPush((incoming) => {
      if (rawMessages.some((item) => item.id === incoming.id)) return;
      const next = [...rawMessages, incoming];
      rawMessages = next;
      lastFingerprint = fingerprint(next);
      messages = showLive(next);
    });

    const stopRefresh = frame.onChatRefresh(() => {
      void loadLive(false);
    });

    return () => {
      stopPush();
      stopRefresh();
    };
  });

  async function sendMessage(textToSend: string, confirmToken?: string) {
    const trimmed = textToSend.trim();

    if (!trimmed) return;

    if (trimmed.length > MAX_MESSAGE_CHARS) {
      blockedWarning = {
        title: "Message too long",
        body: `Shorten your message to ${MAX_MESSAGE_CHARS} characters or fewer, then send it again.`,
      };

      return;
    }

    sending = true;
    problem = null;
    blockedWarning = null;
    sentNotice = null;

    try {
      if (!frame.api) {
        await pause(450);

        if (trimmed === CHAT_DEMO_PROMPTS.blocked || /skip checkout|pay.*directly/i.test(trimmed)) {
          draft = trimmed;
          confirming = null;
          blockedWarning = {
            title: "Your message was not sent",
            body: "This message was not sent because it asks to pay outside Threadloop. Edit the message to take that out, then send it again.",
          };
          step = { id: "blocked", label: "Off-platform message blocked" };
          frame.chatBlocked("block");

          return;
        }

        if (
          !confirmToken &&
          (trimmed === CHAT_DEMO_PROMPTS.confirm || /friends and family|bank transfer|paypal/i.test(trimmed))
        ) {
          draft = trimmed;
          confirming = {
            text: trimmed,
            token: "demo-confirm-token",
            expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
            warning: {
              title: "Paying outside Threadloop removes protection",
              body: "Orders paid outside Threadloop are not covered by buyer protection. Edit your message, or choose Send anyway.",
            },
          };
          step = { id: "confirm", label: "Confirm before sending" };

          return;
        }

        const masked =
          trimmed === CHAT_DEMO_PROMPTS.masked ||
          /\S+@\S+\.\S+/.test(trimmed) ||
          /(?:\+44|07)\s*[\d\s-]{8,}/.test(trimmed);

        messages = [
          ...messages,
          {
            id: `demo-${Date.now()}`,
            senderId: currentSenderId,
            senderName: "You",
            text: trimmed,
            // The sender sees their own message as written; the reader would see it masked.
            displayText: trimmed,
            warn: false,
            label: null,
            createdAt: "Now",
          },
        ];
        draft = "";
        confirming = null;

        if (masked) {
          sentNotice = {
            title: "Contact details were hidden",
            body: "Keep chatting on Threadloop. Contact details are revealed automatically after purchase.",
          };
          step = { id: "masked", label: "Contact detail hidden" };
        } else {
          step = { id: "delivered", label: "Message approved and saved" };
        }

        return;
      }

      if (!frame.init.chat?.hasSendUrl) {
        frame.problem(
          'The send-url attribute is missing. Add send-url="/your-chat-save-endpoint" to the <pcific-chat> tag so approved messages can be saved.',
        );
        problem = CHAT_UNAVAILABLE;

        return;
      }

      const recentMessages = rawMessages.slice(-5).map((item) => ({
        text: item.text.length > 1000 ? item.text.slice(-1000) : item.text,
        fromSender: item.senderId === currentSenderId,
      }));

      const checked = await frame.api.json("POST", "message-check", checkResponseSchema, {
        message: trimmed,
        context: recentMessages.length ? { recentMessages } : undefined,
        confirmToken,
      });

      if (checked.enforce && checked.verdict === "block") {
        draft = trimmed;
        confirming = null;
        blockedWarning = checked.senderWarning ?? {
          title: "Your message was not sent",
          body: "Edit the message to remove contact details or off-platform payment requests, then send it again.",
        };
        step = { id: "blocked", label: "Off-platform message blocked" };
        frame.chatBlocked("block");

        return;
      }

      if (checked.enforce && checked.verdict === "confirm" && checked.confirmToken) {
        draft = trimmed;
        confirming = {
          text: trimmed,
          token: checked.confirmToken,
          expiresAt: checked.confirmExpiresAt ?? new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          warning: checked.senderWarning ?? {
            title: "Check before sending",
            body: "This message may ask to move outside the shop. Edit it or choose Send anyway.",
          },
        };
        step = { id: "confirm", label: "Confirm before sending" };

        return;
      }

      const saved = await frame.chatSend({
        text: trimmed,
        maskedText: checked.maskedText,
        verdict: checked.verdict,
        enforce: checked.enforce,
        checkId: checked.checkId,
        receipt: checked.receipt ?? null,
      });

      const deliveredRaw: ChatMessage = saved ?? {
        id: checked.checkId,
        text: trimmed,
        senderId: currentSenderId,
        senderName: "You",
        createdAt: new Date().toISOString(),
      };

      // A load that started before this message was saved would hide it, so it is dropped.
      loadRequest += 1;
      loadingInFlight = false;
      loading = false;

      const already = rawMessages.some((item) => item.id === deliveredRaw.id);
      const nextRaw = already ? rawMessages : [...rawMessages, deliveredRaw];
      rawMessages = nextRaw;
      lastFingerprint = fingerprint(nextRaw);

      const warn = checked.enforce && checked.verdict !== "allow";

      // The sender sees their own message as they wrote it; only the reader sees it masked.
      if (!messages.some((item) => item.id === deliveredRaw.id)) {
        messages = [
          ...messages,
          { ...toDisplay(deliveredRaw, currentSenderId, null), displayText: trimmed },
        ];
      }

      draft = "";
      confirming = null;

      if (checked.enforce && checked.senderWarning) sentNotice = checked.senderWarning;
      step = warn
        ? { id: "masked", label: "Contact detail hidden" }
        : { id: "delivered", label: "Message approved and saved" };
    } catch (failure) {
      // The buyer cannot fix the shop's keys, session or server, so they see a neutral line; the developer gets the detail.
      // When a shop has no session-url and the session ended or expired, keep the buyer's draft and ask them to reload.
      frame.problem(problemDetail(failure instanceof Error ? failure : new Error()));
      problem =
        isSessionRefused(failure) && !frame.init.chat?.hasSessionUrl
          ? CHAT_RELOAD_TO_RECONNECT
          : CHAT_UNAVAILABLE;
    } finally {
      sending = false;
    }
  }

  function confirmSendAnyway() {
    if (!confirming) return;

    if (Date.now() >= new Date(confirming.expiresAt).getTime()) {
      confirming = null;
      blockedWarning = {
        title: "Confirmation expired",
        body: "More than 10 minutes passed. Press Send again to check the message freshly.",
      };

      return;
    }

    void sendMessage(confirming.text, confirming.token);
  }

  useSimulation(
    () => STATES,
    () => ACTS,
    (action) => {
      if (action === "reset" || action === "state:ready") {
        messages = toDemoDisplay(false);
        draft = "";
        blockedWarning = null;
        sentNotice = null;
        confirming = null;
        readerPopup = null;
        problem = null;
        warned = false;
        step = { id: "ready", label: "Conversation protected" };
      } else if (action === "state:masked") {
        messages = toDemoDisplay(false);
        readerPopup = CHAT_DEMO_READER_WARNING;
        confirming = null;
        blockedWarning = null;
        step = { id: "masked", label: "Contact detail hidden" };
      } else if (action === "state:confirm" || action === "act:confirm") {
        readerPopup = null;
        void sendMessage(CHAT_DEMO_PROMPTS.confirm);
      } else if (action === "state:blocked" || action === "act:blocked") {
        readerPopup = null;
        void sendMessage(CHAT_DEMO_PROMPTS.blocked);
      } else if (action === "state:delivered" || action === "act:normal") {
        readerPopup = null;
        void sendMessage(CHAT_DEMO_PROMPTS.normal);
      } else if (action === "act:masked") {
        readerPopup = null;
        void sendMessage(CHAT_DEMO_PROMPTS.masked);
      }
    },
  );

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();

    if (!sending) void sendMessage(draft);
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();

      if (!sending) void sendMessage(draft);
    }
  }

  function onDraftChange(value: string) {
    draft = value;

    if (confirming && value.trim() !== confirming.text) confirming = null;

    if (blockedWarning) blockedWarning = null;
  }
</script>

<div class={css.chat}>
  {#if readerPopup}
    <div
      class={css.chatPopup}
      role="dialog"
      aria-label={readerPopup.title}
      transition:motionFade={{ spring: SPRINGS.frame, y: -6, opacity: 0, systemOnly: true }}
    >
      <ShieldAlert size={18} aria-hidden="true" />
      <div class={css.chatPopupCopy}>
        <strong>{readerPopup.title}</strong>
        <p>{readerPopup.body}</p>
      </div>
      <button
        type="button"
        class={css.chatDismiss}
        onclick={() => {
          readerPopup = null;
        }}
        aria-label="Dismiss safety notice"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  {/if}

  {#if problem}
    <ProblemNote
      {problem}
      onRetry={problem === CHAT_LOAD_FAILED ? () => void loadLive(true) : undefined}
    />
  {/if}

  <div class={css.chatLog} bind:this={logRef} aria-live="polite" aria-label="Conversation">
    {#if loading}
      <div class={css.chatEmpty}>
        <Spinner label="Loading messages" />
      </div>
    {:else if messages.length === 0}
      <p class={css.chatEmpty}>No messages yet. Say hello to start the conversation.</p>
    {:else}
      {#each messages as message (message.id)}
        {@const mine = message.senderId === currentSenderId}
        {@const time = formatTime(message.createdAt)}
        <article
          class={mine ? css.chatBubbleMine : css.chatBubbleTheirs}
          data-sender={mine ? "self" : "other"}
        >
          {#if message.senderName || time}
            <header class={css.chatMeta}>
              {#if message.senderName}
                <span>{message.senderName}</span>
              {/if}
              {#if time}
                <time>{time}</time>
              {/if}
            </header>
          {/if}
          <p class={css.chatText}>
            {#each splitHiddenTokens(message.displayText) as part, index (index)}
              {#if part.hidden}
                <span class={css.hiddenChip}>{part.text}</span>
              {:else}
                <span>{part.text}</span>
              {/if}
            {/each}
          </p>
          {#if message.warn && message.label}
            <p class={css.chatWarnTag}>
              <ShieldAlert size={13} aria-hidden="true" />
              <span>{message.label}</span>
            </p>
          {/if}
        </article>
      {/each}
    {/if}
  </div>

  {#if confirming}
    <div
      class={css.chatConfirm}
      role="alert"
      transition:motionFade={{ spring: SPRINGS.frame, y: 6, opacity: 0, systemOnly: true }}
    >
      <div class={css.chatBannerHead}>
        <AlertTriangle size={16} aria-hidden="true" />
        <strong>{confirming.warning.title}</strong>
      </div>
      <p>{confirming.warning.body}</p>
      <div class={css.chatBannerActions}>
        <Button
          variant="secondary"
          onclick={() => {
            confirming = null;
            inputRef?.focus();
          }}
          disabled={sending}
        >
          Edit message
        </Button>
        <Button onclick={confirmSendAnyway} disabled={sending}>
          Send anyway
        </Button>
      </div>
    </div>
  {/if}

  {#if blockedWarning}
    <div
      class={css.chatBlocked}
      role="alert"
      transition:motionFade={{ spring: SPRINGS.frame, y: 6, opacity: 0, systemOnly: true }}
    >
      <div class={css.chatBannerHead}>
        <ShieldAlert size={16} aria-hidden="true" />
        <strong>{blockedWarning.title}</strong>
      </div>
      <p>{blockedWarning.body}</p>
    </div>
  {/if}

  {#if sentNotice}
    <div
      class={css.chatNotice}
      role="status"
      transition:motionFade={{ spring: SPRINGS.frame, y: 6, opacity: 0, systemOnly: true }}
    >
      <CheckCircle2 size={16} aria-hidden="true" />
      <div>
        <strong>{sentNotice.title}</strong>
        <p>{sentNotice.body}</p>
      </div>
      <button
        type="button"
        class={css.chatDismiss}
        onclick={() => {
          sentNotice = null;
        }}
        aria-label="Dismiss notice"
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  {/if}

  <form class={css.composer} onsubmit={handleSubmit}>
    <textarea
      bind:this={inputRef}
      rows={1}
      value={draft}
      oninput={(event) => onDraftChange(event.currentTarget.value)}
      onkeydown={handleKeyDown}
      placeholder="Write a message"
      aria-label="Message"
      disabled={sending}
    ></textarea>
    <button
      type="submit"
      class={css.send}
      disabled={sending || !draft.trim()}
      aria-label="Send message"
    >
      <ArrowUp size={18} aria-hidden="true" />
    </button>
  </form>
</div>

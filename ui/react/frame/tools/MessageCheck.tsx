/**
 * Drop-in buyer-to-seller chat with Message Check wired in (<pcific-chat>).
 *
 * The shop keeps its own message database and hands the tag two URLs on its
 * own site (messages-url and send-url). kit.js calls those URLs with the
 * user's existing login cookie; this frame checks each outgoing message with
 * PCIFIC, handles blocking, masking and send-anyway confirmation, and hands
 * approved messages plus their signed receipts back to send-url.
 *
 * messages-url already returns what this viewer may see: their own messages
 * as written and everyone else's as the shop saved them for display. The
 * frame shows that text as given and never receives, or sends anywhere, the
 * raw contact or card details in someone else's message.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowUp, CheckCircle2, ShieldAlert, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { z } from "zod";
import type { ChatMessage } from "../../../shared/embed/protocol";
import { isSessionRefused, pause, Refusal } from "../../../shared/frame/api";
import { CHAT_RELOAD_TO_RECONNECT, CHAT_UNAVAILABLE, useFrame, useSimulation } from "../host";
import { CHAT_DEMO_INITIAL, CHAT_DEMO_PROMPTS, CHAT_DEMO_READER_WARNING, CHAT_DEMO_SENDER } from "../../../shared/frame/recorded";
import { Button, ProblemNote, Spinner } from "../ui";
import css from "../../../shared/frame/tools/tools.module.css";

const warningSchema = z.object({ title: z.string(), body: z.string() });

const checkResponseSchema = z.object({
  checkId: z.string(),
  verdict: z.enum(["allow", "mask_warn", "confirm", "block"]),
  shadow: z.boolean(),
  enforce: z.boolean(),
  maskedText: z.string(),
  senderWarning: warningSchema.nullable(),
  confirmToken: z.string().optional(),
  confirmExpiresAt: z.string().optional(),
  receipt: z.string().optional(),
});

type DisplayMessage = {
  id: string;
  senderId: string;
  senderName?: string;
  text: string;
  displayText: string;
  warn: boolean;
  label: string | null;
  createdAt?: string;
};

type ReaderWarning = { title: string; body: string; label: string };

type SenderWarning = { title: string; body: string };

type PendingConfirm = {
  text: string;
  token: string;
  expiresAt: string;
  warning: SenderWarning;
};

const MAX_MESSAGE_CHARS = 5000;

const CHAT_LOAD_FAILED = new Refusal("Messages can't be loaded right now.", "Try again in a moment.", "CHAT_LOAD_FAILED", 0);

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

function warnedKey(conversationId: string | null): string {
  return `pcific:mc:warned:${conversationId || "default"}`;
}

function hasShownWarning(conversationId: string | null): boolean {
  try {
    return window.sessionStorage.getItem(warnedKey(conversationId)) === "1";
  } catch {
    return false;
  }
}

function markWarningShown(conversationId: string | null) {
  try {
    window.sessionStorage.setItem(warnedKey(conversationId), "1");
  } catch {
    // Sandboxed storage may be unavailable; in-memory state still prevents repeats.
  }
}

function formatTime(raw?: string): string | null {
  if (!raw) return null;

  if (/^\d{1,2}:\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);

  if (Number.isNaN(parsed.getTime())) return raw;

  return parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function fingerprint(messages: ChatMessage[]): string {
  return messages.map((message) => `${message.id}:${message.senderId}:${message.warn ? 1 : 0}:${message.label ?? ""}:${message.text.length}:${message.text}`).join("\n");
}

/** The detail behind a failure, for the shop's developer. Never shown to the buyer. */
function problemDetail(failure: Error): string {
  if (failure instanceof Refusal) return `${failure.message} ${failure.tryThis}`;

  return failure.message || "Something went wrong in <pcific-chat>. Check the browser console and your messages-url and send-url, then try again.";
}

/** The frame draws its own shield beside a label, so a warning sign the shop typed at the start is not shown twice. */
function withoutWarningSign(label: string | null): string | null {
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

function renderHiddenTokens(text: string) {
  const parts = text.split(/(\[(?:phone|email|link|handle|card|bank details|address) hidden\])/g);

  return parts.map((part, index) => (
    /^\[(?:phone|email|link|handle|card|bank details|address) hidden\]$/.test(part)
      ? <span key={index} className={css.hiddenChip}>{part.slice(1, -1)}</span>
      : <span key={index}>{part}</span>
  ));
}

function toDemoDisplay(orderPlaced = false): DisplayMessage[] {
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

export function MessageCheck() {
  const frame = useFrame();
  const isLive = frame.api !== null;
  const currentSenderId = frame.chatSession?.senderId ?? CHAT_DEMO_SENDER;
  const conversationId = frame.chatSession?.conversationId ?? "demo_conv";

  const [messages, setMessages] = useState<DisplayMessage[]>(() => (isLive ? [] : toDemoDisplay(false)));
  const [loading, setLoading] = useState(isLive);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [blockedWarning, setBlockedWarning] = useState<SenderWarning | null>(null);
  const [sentNotice, setSentNotice] = useState<SenderWarning | null>(null);
  const [confirming, setConfirming] = useState<PendingConfirm | null>(null);
  const [readerPopup, setReaderPopup] = useState<ReaderWarning | null>(null);
  const [problem, setProblem] = useState<Refusal | null>(null);
  const [step, setStep] = useState<{ id: string; label: string }>({ id: "ready", label: "Conversation protected" });

  const warnedRef = useRef(false);
  const lastFingerprint = useRef("");
  const rawMessagesRef = useRef<ChatMessage[]>([]);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sendingRef = useRef(false);
  sendingRef.current = sending;
  const loadRequest = useRef(0);
  const loadingRef = useRef(false);

  useEffect(() => {
    frame.state(step.id, step.label);
  }, [frame, step]);

  useEffect(() => {
    const box = logRef.current;

    if (box) box.scrollTo({ top: box.scrollHeight, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [messages.length, confirming, blockedWarning]);

  const showReaderWarningOnce = useCallback((warning: ReaderWarning | null) => {
    if (!warning || warnedRef.current) return;

    if (isLive && hasShownWarning(conversationId)) {
      warnedRef.current = true;

      return;
    }

    warnedRef.current = true;

    if (isLive) markWarningShown(conversationId);
    setReaderPopup(warning);
  }, [conversationId, isLive]);

  const readerWarning = frame.chatSession?.readerWarning ?? null;

  const showLive = useCallback((raw: ChatMessage[]): DisplayMessage[] => {
    const shown = raw.map((item) => toDisplay(item, currentSenderId, readerWarning?.label ?? null));

    if (shown.some((item) => item.warn)) showReaderWarningOnce(readerWarning);

    return shown;
  }, [currentSenderId, readerWarning, showReaderWarningOnce]);

  const loadLive = useCallback(async (initial: boolean) => {
    if (!frame.api) return;

    if (!frame.init.chat?.hasMessagesUrl) {
      setLoading(false);

      return;
    }

    // Only the latest load may change the screen: an older poll that answers
    // late, or one that started before a message was sent, is dropped.
    const request = (loadRequest.current += 1);
    loadingRef.current = true;

    if (initial) setLoading(true);

    try {
      const raw = await frame.chatLoad();

      if (request !== loadRequest.current) return;
      const nextPrint = fingerprint(raw);

      if (!initial && nextPrint === lastFingerprint.current) return;
      lastFingerprint.current = nextPrint;
      rawMessagesRef.current = raw;
      const shown = showLive(raw);
      setMessages(shown);
      setProblem(null);
      setStep(shown.some((item) => item.warn) ? { id: "masked", label: "Contact detail hidden" } : { id: "ready", label: "Conversation protected" });
    } catch (failure) {
      if (request !== loadRequest.current) return;
      frame.problem(problemDetail(failure instanceof Error ? failure : new Error()));

      if (initial) setProblem(CHAT_LOAD_FAILED);
    } finally {
      if (request === loadRequest.current) {
        loadingRef.current = false;

        if (initial) setLoading(false);
      }
    }
  }, [frame, showLive]);

  useEffect(() => {
    if (!isLive) return;
    void loadLive(true);

    // A load still running when the frame closes is dropped.
    return () => {
      loadRequest.current += 1;
      loadingRef.current = false;
    };
  }, [isLive, loadLive]);

  useEffect(() => {
    if (!isLive || !frame.init.chat?.hasMessagesUrl) return;
    const seconds = frame.init.chat.pollSeconds;

    if (!seconds || seconds <= 0) return;

    // A tick waits while a message is being sent or the last load is still running.
    const timer = window.setInterval(() => {
      if (!sendingRef.current && !loadingRef.current) void loadLive(false);
    }, seconds * 1000);

    return () => window.clearInterval(timer);
  }, [isLive, frame.init.chat?.hasMessagesUrl, frame.init.chat?.pollSeconds, loadLive]);

  useEffect(() => {
    if (!isLive) return;

    const stopPush = frame.onChatPush((incoming) => {
      if (rawMessagesRef.current.some((item) => item.id === incoming.id)) return;
      const next = [...rawMessagesRef.current, incoming];
      rawMessagesRef.current = next;
      lastFingerprint.current = fingerprint(next);
      setMessages(showLive(next));
    });

    const stopRefresh = frame.onChatRefresh(() => {
      void loadLive(false);
    });

    return () => {
      stopPush();
      stopRefresh();
    };
  }, [isLive, frame, showLive, loadLive]);

  const sendMessage = useCallback(async (textToSend: string, confirmToken?: string) => {
    const trimmed = textToSend.trim();

    if (!trimmed) return;

    if (trimmed.length > MAX_MESSAGE_CHARS) {
      setBlockedWarning({ title: "Message too long", body: `Shorten your message to ${MAX_MESSAGE_CHARS} characters or fewer, then send it again.` });

      return;
    }

    setSending(true);
    setProblem(null);
    setBlockedWarning(null);
    setSentNotice(null);

    try {
      if (!frame.api) {
        await pause(450);

        if (trimmed === CHAT_DEMO_PROMPTS.blocked || /skip checkout|pay.*directly/i.test(trimmed)) {
          setDraft(trimmed);
          setConfirming(null);
          setBlockedWarning({
            title: "Your message was not sent",
            body: "This message was not sent because it asks to pay outside Threadloop. Edit the message to take that out, then send it again.",
          });
          setStep({ id: "blocked", label: "Off-platform message blocked" });
          frame.chatBlocked("block");

          return;
        }

        if (!confirmToken && (trimmed === CHAT_DEMO_PROMPTS.confirm || /friends and family|bank transfer|paypal/i.test(trimmed))) {
          setDraft(trimmed);
          setConfirming({
            text: trimmed,
            token: "demo-confirm-token",
            expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
            warning: {
              title: "Paying outside Threadloop removes protection",
              body: "Orders paid outside Threadloop are not covered by buyer protection. Edit your message, or choose Send anyway.",
            },
          });
          setStep({ id: "confirm", label: "Confirm before sending" });

          return;
        }

        const masked = trimmed === CHAT_DEMO_PROMPTS.masked || /\S+@\S+\.\S+/.test(trimmed) || /(?:\+44|07)\s*[\d\s-]{8,}/.test(trimmed);

        setMessages((current) => [
          ...current,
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
        ]);
        setDraft("");
        setConfirming(null);

        if (masked) {
          setSentNotice({
            title: "Contact details were hidden",
            body: "Keep chatting on Threadloop. Contact details are revealed automatically after purchase.",
          });
          setStep({ id: "masked", label: "Contact detail hidden" });
        } else {
          setStep({ id: "delivered", label: "Message approved and saved" });
        }

        return;
      }

      if (!frame.init.chat?.hasSendUrl) {
        frame.problem("The send-url attribute is missing. Add send-url=\"/your-chat-save-endpoint\" to the <pcific-chat> tag so approved messages can be saved.");
        setProblem(CHAT_UNAVAILABLE);

        return;
      }

      const recentMessages = rawMessagesRef.current.slice(-5).map((item) => ({
        text: item.text.length > 1000 ? item.text.slice(-1000) : item.text,
        fromSender: item.senderId === currentSenderId,
      }));

      const checked = await frame.api.json("POST", "message-check", checkResponseSchema, {
        message: trimmed,
        context: recentMessages.length ? { recentMessages } : undefined,
        confirmToken,
      });

      if (checked.enforce && checked.verdict === "block") {
        setDraft(trimmed);
        setConfirming(null);
        setBlockedWarning(checked.senderWarning ?? {
          title: "Your message was not sent",
          body: "Edit the message to remove contact details or off-platform payment requests, then send it again.",
        });
        setStep({ id: "blocked", label: "Off-platform message blocked" });
        frame.chatBlocked("block");

        return;
      }

      if (checked.enforce && checked.verdict === "confirm" && checked.confirmToken) {
        setDraft(trimmed);
        setConfirming({
          text: trimmed,
          token: checked.confirmToken,
          expiresAt: checked.confirmExpiresAt ?? new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          warning: checked.senderWarning ?? {
            title: "Check before sending",
            body: "This message may ask to move outside the shop. Edit it or choose Send anyway.",
          },
        });
        setStep({ id: "confirm", label: "Confirm before sending" });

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
      loadRequest.current += 1;
      loadingRef.current = false;
      setLoading(false);

      const already = rawMessagesRef.current.some((item) => item.id === deliveredRaw.id);
      const nextRaw = already ? rawMessagesRef.current : [...rawMessagesRef.current, deliveredRaw];
      rawMessagesRef.current = nextRaw;
      lastFingerprint.current = fingerprint(nextRaw);

      const warn = checked.enforce && checked.verdict !== "allow";

      // The sender sees their own message as they wrote it; only the reader sees it masked.
      setMessages((current) => (
        current.some((item) => item.id === deliveredRaw.id)
          ? current
          : [...current, { ...toDisplay(deliveredRaw, currentSenderId, null), displayText: trimmed }]
      ));

      setDraft("");
      setConfirming(null);

      if (checked.enforce && checked.senderWarning) setSentNotice(checked.senderWarning);
      setStep(warn ? { id: "masked", label: "Contact detail hidden" } : { id: "delivered", label: "Message approved and saved" });
    } catch (failure) {
      // The buyer cannot fix the shop's keys, session or server, so they see a neutral line; the developer gets the detail.
      // When a shop has no session-url and the session ended or expired, keep the buyer's draft and ask them to reload.
      frame.problem(problemDetail(failure instanceof Error ? failure : new Error()));
      setProblem(isSessionRefused(failure) && !frame.init.chat?.hasSessionUrl ? CHAT_RELOAD_TO_RECONNECT : CHAT_UNAVAILABLE);
    } finally {
      setSending(false);
    }
  }, [frame, currentSenderId]);

  const confirmSendAnyway = useCallback(() => {
    if (!confirming) return;

    if (Date.now() >= new Date(confirming.expiresAt).getTime()) {
      setConfirming(null);
      setBlockedWarning({
        title: "Confirmation expired",
        body: "More than 10 minutes passed. Press Send again to check the message freshly.",
      });

      return;
    }

    void sendMessage(confirming.text, confirming.token);
  }, [confirming, sendMessage]);

  useSimulation(STATES, ACTS, (action) => {
    if (action === "reset" || action === "state:ready") {
      setMessages(toDemoDisplay(false));
      setDraft("");
      setBlockedWarning(null);
      setSentNotice(null);
      setConfirming(null);
      setReaderPopup(null);
      setProblem(null);
      warnedRef.current = false;
      setStep({ id: "ready", label: "Conversation protected" });
    } else if (action === "state:masked") {
      setMessages(toDemoDisplay(false));
      setReaderPopup(CHAT_DEMO_READER_WARNING);
      setConfirming(null);
      setBlockedWarning(null);
      setStep({ id: "masked", label: "Contact detail hidden" });
    } else if (action === "state:confirm" || action === "act:confirm") {
      setReaderPopup(null);
      void sendMessage(CHAT_DEMO_PROMPTS.confirm);
    } else if (action === "state:blocked" || action === "act:blocked") {
      setReaderPopup(null);
      void sendMessage(CHAT_DEMO_PROMPTS.blocked);
    } else if (action === "state:delivered" || action === "act:normal") {
      setReaderPopup(null);
      void sendMessage(CHAT_DEMO_PROMPTS.normal);
    } else if (action === "act:masked") {
      setReaderPopup(null);
      void sendMessage(CHAT_DEMO_PROMPTS.masked);
    }
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();

    if (!sending) void sendMessage(draft);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();

      if (!sending) void sendMessage(draft);
    }
  };

  const onDraftChange = (value: string) => {
    setDraft(value);

    if (confirming && value.trim() !== confirming.text) setConfirming(null);

    if (blockedWarning) setBlockedWarning(null);
  };

  return (
    <div className={css.chat}>
      <AnimatePresence>
        {readerPopup ? (
          <motion.div
            key="reader-popup"
            className={css.chatPopup}
            role="dialog"
            aria-label={readerPopup.title}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
          >
            <ShieldAlert size={18} aria-hidden="true" />
            <div className={css.chatPopupCopy}>
              <strong>{readerPopup.title}</strong>
              <p>{readerPopup.body}</p>
            </div>
            <button type="button" className={css.chatDismiss} onClick={() => setReaderPopup(null)} aria-label="Dismiss safety notice">
              <X size={16} aria-hidden="true" />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {problem ? <ProblemNote problem={problem} onRetry={problem === CHAT_LOAD_FAILED ? () => void loadLive(true) : undefined} /> : null}

      <div className={css.chatLog} ref={logRef} aria-live="polite" aria-label="Conversation">
        {loading ? (
          <div className={css.chatEmpty}>
            <Spinner label="Loading messages" />
          </div>
        ) : messages.length === 0 ? (
          <p className={css.chatEmpty}>No messages yet. Say hello to start the conversation.</p>
        ) : (
          messages.map((message) => {
            const mine = message.senderId === currentSenderId;
            const time = formatTime(message.createdAt);

            return (
              <article
                key={message.id}
                className={mine ? css.chatBubbleMine : css.chatBubbleTheirs}
                data-sender={mine ? "self" : "other"}
              >
                {message.senderName || time ? (
                  <header className={css.chatMeta}>
                    {message.senderName ? <span>{message.senderName}</span> : null}
                    {time ? <time>{time}</time> : null}
                  </header>
                ) : null}
                <p className={css.chatText}>{renderHiddenTokens(message.displayText)}</p>
                {message.warn && message.label ? (
                  <p className={css.chatWarnTag}>
                    <ShieldAlert size={13} aria-hidden="true" />
                    <span>{message.label}</span>
                  </p>
                ) : null}
              </article>
            );
          })
        )}
      </div>

      <AnimatePresence>
        {confirming ? (
          <motion.div
            key="confirm"
            className={css.chatConfirm}
            role="alert"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
          >
            <div className={css.chatBannerHead}>
              <AlertTriangle size={16} aria-hidden="true" />
              <strong>{confirming.warning.title}</strong>
            </div>
            <p>{confirming.warning.body}</p>
            <div className={css.chatBannerActions}>
              <Button variant="secondary" onClick={() => { setConfirming(null); inputRef.current?.focus(); }} disabled={sending}>
                Edit message
              </Button>
              <Button onClick={confirmSendAnyway} disabled={sending}>
                Send anyway
              </Button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {blockedWarning ? (
          <motion.div
            key="blocked"
            className={css.chatBlocked}
            role="alert"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
          >
            <div className={css.chatBannerHead}>
              <ShieldAlert size={16} aria-hidden="true" />
              <strong>{blockedWarning.title}</strong>
            </div>
            <p>{blockedWarning.body}</p>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {sentNotice ? (
          <motion.div
            key="sent-notice"
            className={css.chatNotice}
            role="status"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
          >
            <CheckCircle2 size={16} aria-hidden="true" />
            <div>
              <strong>{sentNotice.title}</strong>
              <p>{sentNotice.body}</p>
            </div>
            <button type="button" className={css.chatDismiss} onClick={() => setSentNotice(null)} aria-label="Dismiss notice">
              <X size={15} aria-hidden="true" />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <form className={css.composer} onSubmit={handleSubmit}>
        <textarea
          ref={inputRef}
          rows={1}
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Write a message"
          aria-label="Message"
          disabled={sending}
        />
        <button type="submit" className={css.send} disabled={sending || !draft.trim()} aria-label="Send message">
          <ArrowUp size={18} aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}

/**
 * Ask PCIFIC beside a listing or anywhere on a shop: a buyer asks, and the
 * answer arrives a paragraph at a time from the shop's own documents and
 * the item, with its sources. Follow-up questions carry on the same chat.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, ExternalLink, MessageCircle, RotateCcw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { z } from "zod";
import { useFrame, useSimulation } from "../host";
import { asRefusal, isAbort, pause, Refusal } from "../../../shared/frame/api";
import { ASK_AI_NOTICE, ASK_SUGGESTIONS, recordedAnswer, type AskBlock, type AskSource } from "../../../shared/frame/recorded";
import { Button, ProblemNote, Reveal, Shimmer } from "../ui";
import css from "../../../shared/frame/tools/tools.module.css";

const sourceSchema = z.object({ number: z.number(), type: z.string().nullish(), document: z.string().nullish(), heading: z.string().nullish(), title: z.string().nullish(), url: z.string().nullish() });

const textEvent = z.object({ text: z.string(), sources: z.array(sourceSchema).default([]) });

const quoteEvent = z.object({ text: z.string(), sourceNumber: z.number(), document: z.string().nullish(), heading: z.string().nullish() });

const pageEvent = z.object({ title: z.string(), url: z.string() });

const doneEvent = z.object({ conversationId: z.string().nullable(), status: z.string(), supportLink: z.string().nullish(), aiNotice: z.string().nullish(), sources: z.array(sourceSchema).default([]) });

const errorEvent = z.object({ error: z.string(), tryThis: z.string().optional(), code: z.string().optional() });

type Turn = {
  id: number;
  question: string;
  blocks: AskBlock[];
  sources: AskSource[];
  state: "thinking" | "streaming" | "done" | "failed";
  notCovered: boolean;
  supportLink: string | null;
  notice: string | null;
  problem: Refusal | null;
};

const STATES = [
  { id: "empty", label: "Waiting for a question" },
  { id: "thinking", label: "Finding the answer" },
  { id: "answered", label: "Answered with sources" },
  { id: "not-covered", label: "Nothing covers it" },
  { id: "failed", label: "Could not answer" },
];

const ACTS = [
  { id: "ask", label: `Buyer asks "${ASK_SUGGESTIONS[0]}"` },
  { id: "follow-up", label: `Buyer follows up "${ASK_SUGGESTIONS[1]}"` },
  { id: "unknown", label: "Buyer asks something nothing covers" },
  { id: "new-chat", label: "Start a new chat" },
];

/** A document by its title and section, the item as "This listing", a web page by its title with its link. */
function sourceFrom(source: z.infer<typeof sourceSchema>): AskSource {
  if (source.type === "item") return { number: source.number, label: "This listing" };

  if (source.type === "web") return { number: source.number, label: source.title ?? "A web page", url: source.url ?? undefined };

  return { number: source.number, label: [source.document ?? source.title ?? "The shop's documents", source.heading].filter(Boolean).join(", ") };
}

export function Ask() {
  const frame = useFrame();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const conversation = useRef<string | null>(null);
  const run = useRef<AbortController | null>(null);
  const nextId = useRef(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const last = turns.at(-1);

  useEffect(() => {
    const id = !last ? "empty" : last.state === "failed" ? "failed" : last.state === "thinking" || last.state === "streaming" ? "thinking" : last.notCovered ? "not-covered" : "answered";
    frame.state(id, STATES.find((state) => state.id === id)?.label ?? id);
  }, [last, frame]);

  useEffect(() => () => run.current?.abort(), []);

  // New paragraphs scroll into view inside the conversation only, never moving the shop's page.
  useEffect(() => {
    const box = log.current;

    if (box) box.scrollTo({ top: box.scrollHeight, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [turns]);

  const update = (id: number, change: (turn: Turn) => Turn) => setTurns((current) => current.map((turn) => (turn.id === id ? change(turn) : turn)));

  const ask = useCallback(async (asked: string) => {
    const text = asked.trim();

    if (!text) return;

    if (text.length > 1500) {
      setNotice("That question is over 1,500 characters. Shorten it, then send it again.");

      return;
    }

    setNotice(null);
    run.current?.abort();
    const controller = new AbortController();
    run.current = controller;
    nextId.current += 1;
    const id = nextId.current;
    setTurns((current) => [...current, { id, question: text, blocks: [], sources: [], state: "thinking", notCovered: false, supportLink: null, notice: null, problem: null }]);
    setQuestion("");

    try {
      if (!frame.api) {
        const recorded = recordedAnswer(text);
        await pause(1100, controller.signal);
        update(id, (turn) => ({ ...turn, state: "streaming", sources: recorded.sources, notCovered: recorded.status === "not_covered", supportLink: recorded.supportLink ?? null, notice: ASK_AI_NOTICE }));

        for (const block of recorded.blocks) {
          update(id, (turn) => ({ ...turn, blocks: [...turn.blocks, block] }));
          await pause(850, controller.signal);
        }

        update(id, (turn) => ({ ...turn, state: "done" }));

        return;
      }

      // Only the question and the listing's id leave the page. PCIFIC reads the listing itself from the business.
      const item = frame.init.item.id ? { id: frame.init.item.id } : undefined;
      const sources = new Map<number, AskSource>();

      await frame.api.stream("ask-pcific", { question: text, quotes: true, conversationId: conversation.current ?? undefined, item }, (event, data) => {
        const parsed = (() => {
          try {
            return JSON.parse(data);
          } catch {
            return null;
          }
        })();

        if (event === "text") {
          const block = textEvent.safeParse(parsed);

          if (!block.success) return;

          for (const source of block.data.sources) sources.set(source.number, sourceFrom(source));
          update(id, (turn) => ({ ...turn, state: "streaming", sources: [...sources.values()], blocks: [...turn.blocks, { type: "text", text: block.data.text, sources: block.data.sources.map((source) => source.number) }] }));
        } else if (event === "quote") {
          const block = quoteEvent.safeParse(parsed);

          if (block.success) {
            if (!sources.has(block.data.sourceNumber) && block.data.document) sources.set(block.data.sourceNumber, { number: block.data.sourceNumber, label: [block.data.document, block.data.heading].filter(Boolean).join(", ") });
            update(id, (turn) => ({ ...turn, state: "streaming", sources: [...sources.values()], blocks: [...turn.blocks, { type: "quote", text: block.data.text, source: block.data.sourceNumber }] }));
          }
        } else if (event === "page") {
          const block = pageEvent.safeParse(parsed);

          if (block.success) update(id, (turn) => ({ ...turn, blocks: [...turn.blocks, { type: "page", title: block.data.title, url: block.data.url }] }));
        } else if (event === "done") {
          const done = doneEvent.safeParse(parsed);

          if (!done.success) return;
          conversation.current = done.data.conversationId;

          for (const source of done.data.sources) sources.set(source.number, sourceFrom(source));
          update(id, (turn) => ({ ...turn, state: "done", sources: [...sources.values()], notCovered: done.data.status === "not_covered", supportLink: done.data.supportLink ?? null, notice: done.data.aiNotice ?? null }));
        } else if (event === "error") {
          const failure = errorEvent.safeParse(parsed);
          update(id, (turn) => ({ ...turn, state: "failed", problem: failure.success ? new Refusal(failure.data.error, failure.data.tryThis ?? "Ask again in a moment.", failure.data.code ?? "ERROR", 200) : new Refusal("The answer stopped part way.", "Ask again in a moment.", "ERROR", 200) }));
        }
      }, controller.signal);

      update(id, (turn) => (turn.state === "streaming" || turn.state === "thinking" ? { ...turn, state: "done" } : turn));
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      update(id, (turn) => ({ ...turn, state: "failed", problem: asRefusal(failure instanceof Error ? failure : new Error(), "This question could not be answered.") }));
    }
  }, [frame]);

  const newChat = useCallback(() => {
    run.current?.abort();
    conversation.current = null;
    setTurns([]);
    setNotice(null);
    input.current?.focus();
  }, []);

  useSimulation(STATES, ACTS, (action) => {
    if (action === "act:ask" || action === "play") void ask(ASK_SUGGESTIONS[0]);
    else if (action === "act:follow-up") void ask(ASK_SUGGESTIONS[1]);
    else if (action === "act:unknown") void ask("Do you ship to Japan?");
    else if (action === "act:new-chat" || action === "reset" || action === "state:empty") newChat();
    else if (action === "state:thinking") setTurns([{ id: 0, question: ASK_SUGGESTIONS[0], blocks: [], sources: [], state: "thinking", notCovered: false, supportLink: null, notice: null, problem: null }]);
    else if (action === "state:answered") {
      const recorded = recordedAnswer(ASK_SUGGESTIONS[0]);
      setTurns([{ id: 0, question: ASK_SUGGESTIONS[0], blocks: recorded.blocks, sources: recorded.sources, state: "done", notCovered: false, supportLink: null, notice: ASK_AI_NOTICE, problem: null }]);
    } else if (action === "state:not-covered") {
      const recorded = recordedAnswer("Do you ship to Japan?");
      setTurns([{ id: 0, question: "Do you ship to Japan?", blocks: recorded.blocks, sources: [], state: "done", notCovered: true, supportLink: "#contact", notice: ASK_AI_NOTICE, problem: null }]);
    } else if (action === "state:failed") setTurns([{ id: 0, question: ASK_SUGGESTIONS[0], blocks: [], sources: [], state: "failed", notCovered: false, supportLink: null, notice: null, problem: new Refusal("Ask PCIFIC took too long to answer.", "Ask again in a moment.", "ASK_TIMED_OUT", 504) }]);
  });

  const busy = last?.state === "thinking" || last?.state === "streaming";

  return (
    <div className={css.ask}>
      <div className={css.conversation} ref={log} aria-live="polite" aria-relevant="additions" aria-busy={busy}>
        <AnimatePresence initial={false}>
          {turns.length === 0 ? (
            <motion.div key="welcome" className={css.welcome} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, height: 0 }}>
              <MessageCircle size={22} aria-hidden="true" />
              <p>Ask about this item, delivery, returns or anything else about the shop.</p>
              <div className={css.suggestions}>
                {ASK_SUGGESTIONS.map((suggestion) => (
                  <motion.button key={suggestion} type="button" className={css.suggestion} whileTap={{ scale: 0.97 }} onClick={() => void ask(suggestion)}>
                    {suggestion}
                  </motion.button>
                ))}
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
        {turns.map((turn) => (
          <article key={turn.id} className={css.turn} aria-label={`Answer to: ${turn.question}`}>
            <motion.p className={css.question} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>{turn.question}</motion.p>
            {turn.state === "thinking" ? <Shimmer lines={3} label="Finding the answer" /> : null}
            <div className={css.answer}>
              {turn.blocks.map((block, index) => (
                <Reveal key={index}>
                  {block.type === "text" ? (
                    <p>
                      {block.text}
                      {block.sources.map((number) => <sup key={number} className={css.cite} title={turn.sources.find((source) => source.number === number)?.label}>{number}</sup>)}
                    </p>
                  ) : block.type === "quote" ? (
                    <blockquote className={css.quote}>
                      “{block.text}”
                      <cite>{turn.sources.find((source) => source.number === block.source)?.label}</cite>
                    </blockquote>
                  ) : (
                    <a className={css.pageLink} href={block.url} target="_blank" rel="noreferrer">
                      Read the full {block.title.charAt(0).toLowerCase() + block.title.slice(1)} <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  )}
                </Reveal>
              ))}
            </div>
            {turn.state === "done" && turn.sources.length ? (
              <Reveal>
                <ol className={css.sources} aria-label="Sources">
                  {turn.sources.map((source) => (
                    <li key={source.number}>
                      <span>{source.number}</span>
                      {source.url ? <a href={source.url} target="_blank" rel="noreferrer">{source.label}</a> : source.label}
                    </li>
                  ))}
                </ol>
              </Reveal>
            ) : null}
            {turn.state === "done" && turn.notCovered && turn.supportLink ? (
              <Reveal>
                <a className={css.supportButton} href={turn.supportLink} target="_blank" rel="noreferrer">Contact the shop <ExternalLink size={14} aria-hidden="true" /></a>
              </Reveal>
            ) : null}
            {turn.state === "done" && turn.notice ? <p className={css.aiNotice}>{turn.notice}</p> : null}
            {turn.state === "failed" && turn.problem ? <ProblemNote problem={{ message: turn.problem.message, tryThis: turn.problem.tryThis }} onRetry={() => void ask(turn.question)} retryLabel="Ask again" /> : null}
          </article>
        ))}
      </div>

      {notice ? <p className={css.notice} role="alert">{notice}</p> : null}

      <form className={css.composer} onSubmit={(event) => { event.preventDefault(); void ask(question); }}>
        <label htmlFor="ask-question" className="sr-only">Your question</label>
        <textarea
          id="ask-question"
          ref={input}
          rows={1}
          maxLength={1600}
          placeholder={turns.length ? "Ask a follow-up question" : "Ask a question"}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void ask(question);
            }
          }}
        />
        <motion.button type="submit" className={css.send} disabled={!question.trim() || busy} aria-label="Send question" whileTap={{ scale: 0.92 }}>
          <ArrowUp size={18} aria-hidden="true" />
        </motion.button>
      </form>
      <div className={css.askFooter}>
        <span>Answers come from the shop's own information. English only.</span>
        {turns.length ? <Button variant="ghost" icon={<RotateCcw size={14} aria-hidden="true" />} onClick={newChat}>New chat</Button> : null}
      </div>
    </div>
  );
}

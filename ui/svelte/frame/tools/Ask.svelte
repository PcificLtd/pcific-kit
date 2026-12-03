<script lang="ts">
  import { ArrowUp, ExternalLink, MessageCircle, RotateCcw } from "@lucide/svelte";
  import * as z from "zod/mini";
  import { EASINGS, SPRINGS, motionFade, motionSlideHeight } from "../../lib/motion";
  import { asRefusal, isAbort, pause, Refusal } from "../../../shared/frame/api";
  import { getFrame, tapScale, useSimulation } from "../frameContext.svelte";
  import { ASK_AI_NOTICE, ASK_SUGGESTIONS, recordedAnswer, type AskBlock, type AskSource } from "../../../shared/frame/recorded";
  import { Button, ProblemNote, Reveal, Shimmer } from "../ui/index";
  import css from "../../../shared/frame/tools/tools.module.css";

  const sourceSchema = z.object({
    number: z.number(),
    type: z.nullish(z.string()),
    document: z.nullish(z.string()),
    heading: z.nullish(z.string()),
    title: z.nullish(z.string()),
    url: z.nullish(z.string()),
  });

  const textEvent = z.object({ text: z.string(), sources: z._default(z.array(sourceSchema), []) });

  const quoteEvent = z.object({
    text: z.string(),
    sourceNumber: z.number(),
    document: z.nullish(z.string()),
    heading: z.nullish(z.string()),
  });

  const pageEvent = z.object({ title: z.string(), url: z.string() });

  const doneEvent = z.object({
    conversationId: z.nullable(z.string()),
    status: z.string(),
    supportLink: z.nullish(z.string()),
    aiNotice: z.nullish(z.string()),
    sources: z._default(z.array(sourceSchema), []),
  });

  const errorEvent = z.object({
    error: z.string(),
    tryThis: z.optional(z.string()),
    code: z.optional(z.string()),
  });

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

    if (source.type === "web") {
      return { number: source.number, label: source.title ?? "A web page", url: source.url ?? undefined };
    }

    return {
      number: source.number,
      label: [source.document ?? source.title ?? "The shop's documents", source.heading]
        .filter(Boolean)
        .join(", "),
    };
  }

  const frame = getFrame();

  let turns = $state<Turn[]>([]);
  let question = $state("");
  let notice = $state<string | null>(null);
  let conversation: string | null = null;
  let run: AbortController | null = null;
  let nextId = 0;
  let input = $state<HTMLTextAreaElement | null>(null);
  let log = $state<HTMLDivElement | null>(null);

  let last = $derived(turns.at(-1));
  let busy = $derived(last?.state === "thinking" || last?.state === "streaming");

  $effect(() => {
    const id = !last
      ? "empty"
      : last.state === "failed"
        ? "failed"
        : last.state === "thinking" || last.state === "streaming"
          ? "thinking"
          : last.notCovered
            ? "not-covered"
            : "answered";
    frame.state(id, STATES.find((state) => state.id === id)?.label ?? id);
  });

  $effect(() => {
    return () => {
      run?.abort();
    };
  });

  // New paragraphs scroll into view inside the conversation only, never moving the shop's page.
  $effect(() => {
    void turns;
    const box = log;

    if (box) {
      box.scrollTo({
        top: box.scrollHeight,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    }
  });

  function updateTurn(id: number, change: (turn: Turn) => Turn) {
    turns = turns.map((turn) => (turn.id === id ? change(turn) : turn));
  }

  async function ask(asked: string) {
    const text = asked.trim();

    if (!text) return;

    if (text.length > 1500) {
      notice = "That question is over 1,500 characters. Shorten it, then send it again.";

      return;
    }

    notice = null;
    run?.abort();
    const controller = new AbortController();
    run = controller;
    nextId += 1;
    const id = nextId;
    turns = [
      ...turns,
      {
        id,
        question: text,
        blocks: [],
        sources: [],
        state: "thinking",
        notCovered: false,
        supportLink: null,
        notice: null,
        problem: null,
      },
    ];
    question = "";

    try {
      if (!frame.api) {
        const recorded = recordedAnswer(text);
        await pause(1100, controller.signal);
        updateTurn(id, (turn) => ({
          ...turn,
          state: "streaming",
          sources: recorded.sources,
          notCovered: recorded.status === "not_covered",
          supportLink: recorded.supportLink ?? null,
          notice: ASK_AI_NOTICE,
        }));

        for (const block of recorded.blocks) {
          updateTurn(id, (turn) => ({ ...turn, blocks: [...turn.blocks, block] }));
          await pause(850, controller.signal);
        }

        updateTurn(id, (turn) => ({ ...turn, state: "done" }));

        return;
      }

      // Only the question and the listing's id leave the page. PCIFIC reads the listing itself from the business.
      const item = frame.init.item.id ? { id: frame.init.item.id } : undefined;
      const sources = new Map<number, AskSource>();

      await frame.api.stream(
        "ask-pcific",
        { question: text, quotes: true, conversationId: conversation ?? undefined, item },
        (event, data) => {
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
            updateTurn(id, (turn) => ({
              ...turn,
              state: "streaming",
              sources: [...sources.values()],
              blocks: [
                ...turn.blocks,
                {
                  type: "text",
                  text: block.data.text,
                  sources: block.data.sources.map((source) => source.number),
                },
              ],
            }));
          } else if (event === "quote") {
            const block = quoteEvent.safeParse(parsed);

            if (block.success) {
              if (!sources.has(block.data.sourceNumber) && block.data.document) {
                sources.set(block.data.sourceNumber, {
                  number: block.data.sourceNumber,
                  label: [block.data.document, block.data.heading].filter(Boolean).join(", "),
                });
              }

              updateTurn(id, (turn) => ({
                ...turn,
                state: "streaming",
                sources: [...sources.values()],
                blocks: [...turn.blocks, { type: "quote", text: block.data.text, source: block.data.sourceNumber }],
              }));
            }
          } else if (event === "page") {
            const block = pageEvent.safeParse(parsed);

            if (block.success) {
              updateTurn(id, (turn) => ({
                ...turn,
                blocks: [...turn.blocks, { type: "page", title: block.data.title, url: block.data.url }],
              }));
            }
          } else if (event === "done") {
            const done = doneEvent.safeParse(parsed);

            if (!done.success) return;
            conversation = done.data.conversationId;

            for (const source of done.data.sources) sources.set(source.number, sourceFrom(source));
            updateTurn(id, (turn) => ({
              ...turn,
              state: "done",
              sources: [...sources.values()],
              notCovered: done.data.status === "not_covered",
              supportLink: done.data.supportLink ?? null,
              notice: done.data.aiNotice ?? null,
            }));
          } else if (event === "error") {
            const failure = errorEvent.safeParse(parsed);
            updateTurn(id, (turn) => ({
              ...turn,
              state: "failed",
              problem: failure.success
                ? new Refusal(
                    failure.data.error,
                    failure.data.tryThis ?? "Ask again in a moment.",
                    failure.data.code ?? "ERROR",
                    200,
                  )
                : new Refusal("The answer stopped part way.", "Ask again in a moment.", "ERROR", 200),
            }));
          }
        },
        controller.signal,
      );

      updateTurn(id, (turn) => (turn.state === "streaming" || turn.state === "thinking" ? { ...turn, state: "done" } : turn));
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      updateTurn(id, (turn) => ({
        ...turn,
        state: "failed",
        problem: asRefusal(failure instanceof Error ? failure : new Error(), "This question could not be answered."),
      }));
    }
  }

  function newChat() {
    run?.abort();
    conversation = null;
    turns = [];
    notice = null;
    input?.focus();
  }

  useSimulation(
    () => STATES,
    () => ACTS,
    (action) => {
      if (action === "act:ask" || action === "play") void ask(ASK_SUGGESTIONS[0]);
      else if (action === "act:follow-up") void ask(ASK_SUGGESTIONS[1]);
      else if (action === "act:unknown") void ask("Do you ship to Japan?");
      else if (action === "act:new-chat" || action === "reset" || action === "state:empty") newChat();
      else if (action === "state:thinking") {
        turns = [
          {
            id: 0,
            question: ASK_SUGGESTIONS[0],
            blocks: [],
            sources: [],
            state: "thinking",
            notCovered: false,
            supportLink: null,
            notice: null,
            problem: null,
          },
        ];
      } else if (action === "state:answered") {
        const recorded = recordedAnswer(ASK_SUGGESTIONS[0]);
        turns = [
          {
            id: 0,
            question: ASK_SUGGESTIONS[0],
            blocks: recorded.blocks,
            sources: recorded.sources,
            state: "done",
            notCovered: false,
            supportLink: null,
            notice: ASK_AI_NOTICE,
            problem: null,
          },
        ];
      } else if (action === "state:not-covered") {
        const recorded = recordedAnswer("Do you ship to Japan?");
        turns = [
          {
            id: 0,
            question: "Do you ship to Japan?",
            blocks: recorded.blocks,
            sources: [],
            state: "done",
            notCovered: true,
            supportLink: "#contact",
            notice: ASK_AI_NOTICE,
            problem: null,
          },
        ];
      } else if (action === "state:failed") {
        turns = [
          {
            id: 0,
            question: ASK_SUGGESTIONS[0],
            blocks: [],
            sources: [],
            state: "failed",
            notCovered: false,
            supportLink: null,
            notice: null,
            problem: new Refusal(
              "Ask PCIFIC took too long to answer.",
              "Ask again in a moment.",
              "ASK_TIMED_OUT",
              504,
            ),
          },
        ];
      }
    },
  );
</script>

<div class={css.ask}>
  <div class={css.conversation} bind:this={log} aria-live="polite" aria-relevant="additions" aria-busy={busy}>
    {#if turns.length === 0}
      <div
        class={css.welcome}
        in:motionFade={{ spring: SPRINGS.frame, opacity: 0, systemOnly: true }}
        out:motionSlideHeight={{ duration: 250, easing: EASINGS.frameSmooth, systemOnly: true }}
      >
        <MessageCircle size={22} aria-hidden="true" />
        <p>Ask about this item, delivery, returns or anything else about the shop.</p>
        <div class={css.suggestions}>
          {#each ASK_SUGGESTIONS as suggestion (suggestion)}
            <button
              type="button"
              class={css.suggestion}
              use:tapScale={{ scale: 0.97, systemOnly: true }}
              onclick={() => void ask(suggestion)}
            >
              {suggestion}
            </button>
          {/each}
        </div>
      </div>
    {/if}

    {#each turns as turn (turn.id)}
      <article class={css.turn} aria-label="Answer to: {turn.question}">
        <p
          class={css.question}
          in:motionFade={{ spring: SPRINGS.frame, y: 8, opacity: 0, systemOnly: true }}
        >
          {turn.question}
        </p>
        {#if turn.state === "thinking"}
          <Shimmer lines={3} label="Finding the answer" />
        {/if}
        <div class={css.answer}>
          {#each turn.blocks as block, index (index)}
            <Reveal>
              {#if block.type === "text"}
                <p>
                  {block.text}{#each block.sources as number (number)}<sup
                      class={css.cite}
                      title={turn.sources.find((source) => source.number === number)?.label}
                    >{number}</sup>{/each}
                </p>
              {:else if block.type === "quote"}
                <blockquote class={css.quote}>
                  “{block.text}”
                  <cite>{turn.sources.find((source) => source.number === block.source)?.label}</cite>
                </blockquote>
              {:else}
                <a class={css.pageLink} href={block.url} target="_blank" rel="noreferrer">
                  Read the full {block.title.charAt(0).toLowerCase() + block.title.slice(1)}
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
              {/if}
            </Reveal>
          {/each}
        </div>
        {#if turn.state === "done" && turn.sources.length}
          <Reveal>
            <ol class={css.sources} aria-label="Sources">
              {#each turn.sources as source (source.number)}
                <li>
                  <span>{source.number}</span>
                  {#if source.url}
                    <a href={source.url} target="_blank" rel="noreferrer">{source.label}</a>
                  {:else}
                    {source.label}
                  {/if}
                </li>
              {/each}
            </ol>
          </Reveal>
        {/if}
        {#if turn.state === "done" && turn.notCovered && turn.supportLink}
          <Reveal>
            <a class={css.supportButton} href={turn.supportLink} target="_blank" rel="noreferrer">
              Contact the shop <ExternalLink size={14} aria-hidden="true" />
            </a>
          </Reveal>
        {/if}
        {#if turn.state === "done" && turn.notice}
          <p class={css.aiNotice}>{turn.notice}</p>
        {/if}
        {#if turn.state === "failed" && turn.problem}
          <ProblemNote
            problem={{ message: turn.problem.message, tryThis: turn.problem.tryThis }}
            onRetry={() => void ask(turn.question)}
            retryLabel="Ask again"
          />
        {/if}
      </article>
    {/each}
  </div>

  {#if notice}
    <p class={css.notice} role="alert">{notice}</p>
  {/if}

  <form
    class={css.composer}
    onsubmit={(event) => {
      event.preventDefault();
      void ask(question);
    }}
  >
    <label for="ask-question" class="sr-only">Your question</label>
    <textarea
      id="ask-question"
      bind:this={input}
      rows={1}
      maxlength={1600}
      placeholder={turns.length ? "Ask a follow-up question" : "Ask a question"}
      value={question}
      oninput={(event) => {
        question = event.currentTarget.value;
      }}
      onkeydown={(event) => {
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          void ask(question);
        }
      }}
    ></textarea>
    <button
      type="submit"
      class={css.send}
      disabled={!question.trim() || busy}
      aria-label="Send question"
      use:tapScale={{ scale: 0.92, systemOnly: true }}
    >
      <ArrowUp size={18} aria-hidden="true" />
    </button>
  </form>
  <div class={css.askFooter}>
    <span>Answers come from the shop's own information. English only.</span>
    {#if turns.length}
      <Button variant="ghost" onclick={newChat}>
        {#snippet icon()}
          <RotateCcw size={14} aria-hidden="true" />
        {/snippet}
        New chat
      </Button>
    {/if}
  </div>
</div>

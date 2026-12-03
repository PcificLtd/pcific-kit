<script lang="ts">
  import { CheckCircle2, ShieldCheck } from "@lucide/svelte";
  import * as z from "zod/mini";
  import { SPRINGS, motionFade } from "../../lib/motion";
  import { asRefusal, isAbort, pause, Refusal, refusalSchema } from "../../../shared/frame/api";
  import { FormProblem, getFrame, useSimulation } from "../frameContext.svelte";
  import { FIRST_REVIEW, SECOND_REVIEW, recordedSellerAnswer, type ReviewView } from "../../../shared/frame/recorded";
  import {
    Actions,
    Button,
    Card,
    Field,
    Lead,
    Pill,
    ProblemNote,
    Reveal,
    ScoreRing,
    Stage,
    inputClass,
  } from "../ui/index";
  import CheckingSteps from "./CheckingSteps.svelte";
  import { photosFromField, toneFor, uploadPhotos } from "../../../shared/frame/tools/shared";
  import css from "../../../shared/frame/tools/tools.module.css";

  const reviewSchema = z.object({
    status: z.enum(["working", "done", "failed"]),
    reviewId: z.string(),
    score: z.nullish(z.number()),
    verdict: z.nullish(z.object({ name: z.string(), meaning: z.enum(["pass", "review", "block"]) })),
    review: z.nullish(
      z.object({
        summary: z.string(),
        fixes: z.array(
          z.object({
            field: z.optional(z.string()),
            target: z.optional(z.enum(["field", "photos"])),
            importance: z.string(),
            problem: z.string(),
            fix: z.string(),
          }),
        ),
      }),
    ),
    questions: z.nullish(z.array(z.string())),
    sellerQuestions: z.nullish(
      z.array(z.object({ id: z.string(), question: z.string(), field: z.nullish(z.string()) })),
    ),
    error: z.nullish(refusalSchema),
    tryThis: z.nullish(z.string()),
  });

  const startedSchema = z.object({ reviewId: z.string() });

  type View =
    | { step: "start" }
    | { step: "checking"; round: number }
    | { step: "result"; review: ReviewView; reviewId: string; round: number; scores: number[]; saved: boolean }
    | { step: "failed"; problem: Refusal; reviewId: string | null };

  const STATES = [
    { id: "start", label: "Ready to check" },
    { id: "checking", label: "Checking" },
    { id: "caution", label: "Needs a few details" },
    { id: "pass", label: "Looks good after the seller's answers" },
    { id: "failed", label: "Check failed" },
  ];

  const ACTS = [
    { id: "check", label: "Check the listing" },
    { id: "answer", label: "Seller answers the questions" },
    { id: "save", label: "Save the result to the form" },
  ];

  const frame = getFrame();

  let view = $state<View>({ step: "start" });
  let answers = $state<Record<string, string>>({});
  let busy = $state(false);
  let run: AbortController | null = null;

  $effect(() => {
    const id =
      view.step === "result"
        ? view.review.verdict.meaning === "pass"
          ? "pass"
          : "caution"
        : view.step;
    frame.state(id, STATES.find((state) => state.id === id)?.label ?? id);
  });

  $effect(() => {
    return () => {
      run?.abort();
    };
  });

  /** Reads a live review until it is no longer working. */
  async function follow(reviewId: string, round: number, scores: number[], signal: AbortSignal) {
    if (!frame.api) return;

    for (;;) {
      const review = await frame.api.json("GET", `safeguard/reviews/${reviewId}`, reviewSchema, undefined, signal);

      if (review.status === "failed") {
        view = {
          step: "failed",
          problem: new Refusal(
            review.error?.error ?? "Safeguard could not finish this check.",
            review.error?.tryThis ?? "Try again.",
            review.error?.code ?? "FAILED",
            200,
          ),
          reviewId,
        };

        return;
      }

      if (review.status === "done" && review.score != null && review.verdict) {
        view = {
          step: "result",
          reviewId,
          round,
          scores: [...scores, review.score],
          saved: false,
          review: {
            score: review.score,
            verdict: review.verdict,
            summary: review.review?.summary ?? "",
            fixes: review.review?.fixes ?? [],
            buyerQuestions: review.questions ?? [],
            sellerQuestions: review.sellerQuestions ?? [],
          },
        };
        answers = {};

        return;
      }

      await pause(1500, signal);
    }
  }

  async function start() {
    run?.abort();
    const controller = new AbortController();
    run = controller;
    busy = true;

    try {
      const values = await frame.read();
      view = { step: "checking", round: 1 };

      if (!frame.api) {
        await pause(3600, controller.signal);
        view = {
          step: "result",
          review: FIRST_REVIEW,
          reviewId: "recorded",
          round: 1,
          scores: [FIRST_REVIEW.score],
          saved: false,
        };

        return;
      }

      const photos = await uploadPhotos(frame.api, photosFromField(values.photos), controller.signal);
      const listing = Object.fromEntries(
        Object.entries(values).filter(([key, value]) => !["photos", "category"].includes(key) && value),
      );
      const started = await frame.api.json(
        "POST",
        "safeguard/reviews",
        startedSchema,
        { category: values.category || undefined, listing, images: photos, requirePhotos: photos.length > 0 },
        controller.signal,
      );
      await follow(started.reviewId, 1, [], controller.signal);
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      const problem =
        failure instanceof FormProblem
          ? new Refusal(failure.message, "", "FORM", 0)
          : asRefusal(failure instanceof Error ? failure : new Error(), "Safeguard could not check this listing.");
      view = { step: "failed", problem, reviewId: null };
    } finally {
      busy = false;
    }
  }

  async function sendAnswers(given: Record<string, string>) {
    if (view.step !== "result") return;
    const current = view;
    run?.abort();
    const controller = new AbortController();
    run = controller;
    view = { step: "checking", round: current.round + 1 };

    try {
      if (!frame.api) {
        await pause(3200, controller.signal);
        view = {
          step: "result",
          review: SECOND_REVIEW,
          reviewId: "recorded",
          round: current.round + 1,
          scores: [...current.scores, SECOND_REVIEW.score],
          saved: false,
        };

        return;
      }

      const list: Array<{ id: string; answer: string }> = [];

      for (const [id, answer] of Object.entries(given)) {
        if (answer.trim()) list.push({ id, answer: answer.trim() });
      }

      await frame.api.json(
        "POST",
        `safeguard/reviews/${current.reviewId}/answers`,
        startedSchema,
        { answers: list },
        controller.signal,
      );
      await follow(current.reviewId, current.round + 1, current.scores, controller.signal);
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      view = {
        step: "failed",
        problem: asRefusal(failure instanceof Error ? failure : new Error(), "Safeguard could not check the answers."),
        reviewId: current.reviewId,
      };
    }
  }

  async function retry() {
    if (view.step !== "failed" || !view.reviewId || !frame.api) {
      await start();

      return;
    }

    const reviewId = view.reviewId;
    const controller = new AbortController();
    run = controller;
    view = { step: "checking", round: 1 };

    try {
      await frame.api.json("POST", `safeguard/reviews/${reviewId}/retry`, startedSchema, {}, controller.signal);
      await follow(reviewId, 1, [], controller.signal);
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      view = {
        step: "failed",
        problem: asRefusal(failure instanceof Error ? failure : new Error(), "Safeguard could not try again."),
        reviewId,
      };
    }
  }

  async function save() {
    if (view.step !== "result") return;
    busy = true;

    try {
      await frame.fill({
        safeguardVerdict: view.review.verdict.name,
        safeguardScore: String(view.review.score),
        safeguardSummary: view.review.summary,
      });
      view = { ...view, saved: true };
    } catch (failure) {
      view = {
        step: "failed",
        problem:
          failure instanceof FormProblem
            ? new Refusal(failure.message, "", "FORM", 0)
            : asRefusal(failure instanceof Error ? failure : new Error(), "The result could not be saved to the form."),
        reviewId: view.reviewId,
      };
    } finally {
      busy = false;
    }
  }

  useSimulation(
    () => STATES,
    () => ACTS,
    (action) => {
      if (action === "act:check" || action === "play") void start();
      else if (action === "act:answer" && view.step === "result") {
        void sendAnswers(
          Object.fromEntries(
            view.review.sellerQuestions.map((question) => [question.id, recordedSellerAnswer(question.id)]),
          ),
        );
      } else if (action === "act:save") void save();
      else if (action === "reset" || action === "state:start") {
        run?.abort();
        view = { step: "start" };
      } else if (action === "state:checking") view = { step: "checking", round: 1 };
      else if (action === "state:caution") {
        view = {
          step: "result",
          review: FIRST_REVIEW,
          reviewId: "recorded",
          round: 1,
          scores: [FIRST_REVIEW.score],
          saved: false,
        };
      } else if (action === "state:pass") {
        view = {
          step: "result",
          review: SECOND_REVIEW,
          reviewId: "recorded",
          round: 2,
          scores: [FIRST_REVIEW.score, SECOND_REVIEW.score],
          saved: false,
        };
      } else if (action === "state:failed") {
        view = {
          step: "failed",
          problem: new Refusal(
            "Safeguard reached its time limit before finishing this check.",
            "Try again. Nothing was charged for the unfinished check.",
            "SAFEGUARD_TIMED_OUT",
            504,
          ),
          reviewId: null,
        };
      }
    },
  );

  let stageId = $derived(
    view.step === "checking"
      ? `checking-${view.round}`
      : view.step === "result"
        ? `result-${view.round}`
        : view.step,
  );
  let hasAnyAnswer = $derived(Object.values(answers).some((answer) => answer.trim()));
</script>

<Stage id={stageId}>
  {#if view.step === "start"}
    <Lead>
      Check the listing the way a careful buyer would, before it goes live. You get a score, what to fix and questions to answer.
    </Lead>
    <Actions>
      <Button pending={busy} onclick={() => void start()}>
        {#snippet icon()}
          <ShieldCheck size={18} aria-hidden="true" />
        {/snippet}
        Check this listing
      </Button>
    </Actions>
  {:else if view.step === "checking"}
    <Lead>
      {view.round > 1 ? "Checking the listing again with the seller's answers." : "Safeguard is reading the listing."}
    </Lead>
    <CheckingSteps />
  {:else if view.step === "failed"}
    <ProblemNote
      problem={{ message: view.problem.message, tryThis: view.problem.tryThis }}
      onRetry={() => void retry()}
    />
  {:else}
    {@const review = view.review}
    {@const tone = toneFor(review.verdict.meaning)}
    <div class={css.verdict} role="status">
      <ScoreRing score={review.score} {tone} label="Safeguard score" />
      <div class={css.verdictText}>
        {#if view.reviewId === "recorded"}
          <p>Recorded check{view.round === 1 ? ": Needs a few details" : ""}</p>
        {/if}
        <Pill {tone}>{review.verdict.name}</Pill>
        {#if view.scores.length > 1}
          <span class={css.history}>Up from {view.scores[0]} to {review.score} after the seller's answers</span>
        {/if}
        <p class={css.summary}>{review.summary}</p>
      </div>
    </div>

    {#if review.fixes.length}
      <Reveal delay={0.15}>
        <h2 class={css.heading}>What to fix</h2>
        <ul class={css.list}>
          {#each review.fixes as fix (`${fix.field}-${fix.problem}`)}
            <li>
              <strong>{fix.problem}</strong> {fix.fix}
            </li>
          {/each}
        </ul>
      </Reveal>
    {/if}

    {#if review.sellerQuestions.length}
      <Reveal delay={0.25}>
        <Card>
          <form
            class={css.form}
            onsubmit={(event) => {
              event.preventDefault();
              void sendAnswers(answers);
            }}
          >
            <h2 class={css.heading}>Answer these to raise the score</h2>
            {#each review.sellerQuestions as question (question.id)}
              <Field label={question.question}>
                {#snippet children(id)}
                  <textarea
                    {id}
                    class={inputClass}
                    rows={2}
                    value={answers[question.id] ?? ""}
                    oninput={(event) => {
                      answers = { ...answers, [question.id]: event.currentTarget.value };
                    }}
                  ></textarea>
                {/snippet}
              </Field>
            {/each}
            <Actions>
              <Button type="submit" variant="secondary" disabled={!hasAnyAnswer}>
                Send answers and check again
              </Button>
            </Actions>
          </form>
        </Card>
      </Reveal>
    {/if}

    {#if review.buyerQuestions.length}
      <Reveal delay={0.35}>
        <h2 class={css.heading}>Buyers may still ask</h2>
        <ul class={css.list}>
          {#each review.buyerQuestions as question (question)}
            <li>{question}</li>
          {/each}
        </ul>
      </Reveal>
    {/if}

    <Actions>
      {#if view.saved}
        <p
          class={css.saved}
          role="status"
          in:motionFade={{ spring: SPRINGS.frame, scale: 0.96, opacity: 0, systemOnly: true }}
        >
          <CheckCircle2 size={18} aria-hidden="true" /> Saved to your form. Use your own Save button to publish.
        </p>
      {:else}
        <Button pending={busy} onclick={() => void save()}>Save the result to the listing</Button>
      {/if}
      <Button variant="ghost" onclick={() => void start()}>Check again</Button>
    </Actions>
  {/if}
</Stage>

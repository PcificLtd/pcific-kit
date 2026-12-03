/**
 * Safeguard in a shop's listing form: reads the listing the seller has
 * written, checks it the way a careful buyer would, shows the score, the
 * verdict and what to fix, lets the seller answer its questions and check
 * again (up to three times), and saves the verdict into the shop's fields.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import { z } from "zod";
import { FormProblem, useFrame, useSimulation } from "../host";
import { asRefusal, isAbort, pause, Refusal, refusalSchema } from "../../../shared/frame/api";
import { FIRST_REVIEW, SECOND_REVIEW, recordedSellerAnswer, type ReviewView } from "../../../shared/frame/recorded";
import { Actions, Button, Card, Field, inputClass, Lead, Pill, ProblemNote, Reveal, ScoreRing, Stage, Steps, type StepItem } from "../ui";
import { photosFromField, toneFor, uploadPhotos } from "../../../shared/frame/tools/shared";
import css from "../../../shared/frame/tools/tools.module.css";

const reviewSchema = z.object({
  status: z.enum(["working", "done", "failed"]),
  reviewId: z.string(),
  score: z.number().nullish(),
  verdict: z.object({ name: z.string(), meaning: z.enum(["pass", "review", "block"]) }).nullish(),
  review: z.object({ summary: z.string(), fixes: z.array(z.object({ field: z.string().optional(), target: z.enum(["field", "photos"]).optional(), importance: z.string(), problem: z.string(), fix: z.string() })) }).nullish(),
  questions: z.array(z.string()).nullish(),
  sellerQuestions: z.array(z.object({ id: z.string(), question: z.string(), field: z.string().nullish() })).nullish(),
  error: z.optional(z.nullable(refusalSchema)),
  tryThis: z.string().nullish(),
});

const startedSchema = z.object({ reviewId: z.string() });

type View =
  | { step: "start" }
  | { step: "checking"; round: number }
  | { step: "result"; review: ReviewView; reviewId: string; round: number; scores: number[]; saved: boolean }
  | { step: "failed"; problem: Refusal; reviewId: string | null };

const CHECKING = ["Reading the listing", "Looking at the photos", "Thinking like a careful buyer", "Writing the verdict"];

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

function CheckingSteps() {
  const [at, setAt] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setAt((current) => Math.min(CHECKING.length - 1, current + 1)), 900);

    return () => window.clearInterval(timer);
  }, []);

  const steps: StepItem[] = CHECKING.map((label, index) => ({ id: label, label, status: index < at ? "done" : index === at ? "active" : "waiting" }));

  return <Steps steps={steps} label="Safeguard's progress" />;
}

export function Safeguard() {
  const frame = useFrame();
  const [view, setView] = useState<View>({ step: "start" });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const run = useRef<AbortController | null>(null);

  useEffect(() => {
    const id = view.step === "result" ? (view.review.verdict.meaning === "pass" ? "pass" : "caution") : view.step;
    frame.state(id, STATES.find((state) => state.id === id)?.label ?? id);
  }, [view, frame]);

  useEffect(() => () => run.current?.abort(), []);

  /** Reads a live review until it is no longer working. */
  const follow = useCallback(async (reviewId: string, round: number, scores: number[], signal: AbortSignal) => {
    if (!frame.api) return;

    for (;;) {
      const review = await frame.api.json("GET", `safeguard/reviews/${reviewId}`, reviewSchema, undefined, signal);

      if (review.status === "failed") {
        setView({ step: "failed", problem: new Refusal(review.error?.error ?? "Safeguard could not finish this check.", review.error?.tryThis ?? "Try again.", review.error?.code ?? "FAILED", 200), reviewId });

        return;
      }

      if (review.status === "done" && review.score != null && review.verdict) {
        setView({
          step: "result",
          reviewId,
          round,
          scores: [...scores, review.score],
          saved: false,
          review: { score: review.score, verdict: review.verdict, summary: review.review?.summary ?? "", fixes: review.review?.fixes ?? [], buyerQuestions: review.questions ?? [], sellerQuestions: review.sellerQuestions ?? [] },
        });
        setAnswers({});

        return;
      }

      await pause(1500, signal);
    }
  }, [frame.api]);

  const start = useCallback(async () => {
    run.current?.abort();
    const controller = new AbortController();
    run.current = controller;
    setBusy(true);

    try {
      const values = await frame.read();
      setView({ step: "checking", round: 1 });

      if (!frame.api) {
        await pause(3600, controller.signal);
        setView({ step: "result", review: FIRST_REVIEW, reviewId: "recorded", round: 1, scores: [FIRST_REVIEW.score], saved: false });

        return;
      }

      const photos = await uploadPhotos(frame.api, photosFromField(values.photos), controller.signal);
      const listing = Object.fromEntries(Object.entries(values).filter(([key, value]) => !["photos", "category"].includes(key) && value));
      const started = await frame.api.json("POST", "safeguard/reviews", startedSchema, { category: values.category || undefined, listing, images: photos, requirePhotos: photos.length > 0 }, controller.signal);
      await follow(started.reviewId, 1, [], controller.signal);
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      const problem = failure instanceof FormProblem ? new Refusal(failure.message, "", "FORM", 0) : asRefusal(failure instanceof Error ? failure : new Error(), "Safeguard could not check this listing.");
      setView({ step: "failed", problem, reviewId: null });
    } finally {
      setBusy(false);
    }
  }, [frame, follow]);

  const sendAnswers = useCallback(async (given: Record<string, string>) => {
    if (view.step !== "result") return;
    const current = view;
    run.current?.abort();
    const controller = new AbortController();
    run.current = controller;
    setView({ step: "checking", round: current.round + 1 });

    try {
      if (!frame.api) {
        await pause(3200, controller.signal);
        setView({ step: "result", review: SECOND_REVIEW, reviewId: "recorded", round: current.round + 1, scores: [...current.scores, SECOND_REVIEW.score], saved: false });

        return;
      }

      const list = Object.entries(given).filter(([, answer]) => answer.trim()).map(([id, answer]) => ({ id, answer: answer.trim() }));
      await frame.api.json("POST", `safeguard/reviews/${current.reviewId}/answers`, startedSchema, { answers: list }, controller.signal);
      await follow(current.reviewId, current.round + 1, current.scores, controller.signal);
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      setView({ step: "failed", problem: asRefusal(failure instanceof Error ? failure : new Error(), "Safeguard could not check the answers."), reviewId: current.reviewId });
    }
  }, [view, frame.api, follow]);

  const retry = useCallback(async () => {
    if (view.step !== "failed" || !view.reviewId || !frame.api) {
      await start();

      return;
    }

    const reviewId = view.reviewId;
    const controller = new AbortController();
    run.current = controller;
    setView({ step: "checking", round: 1 });

    try {
      await frame.api.json("POST", `safeguard/reviews/${reviewId}/retry`, startedSchema, {}, controller.signal);
      await follow(reviewId, 1, [], controller.signal);
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      setView({ step: "failed", problem: asRefusal(failure instanceof Error ? failure : new Error(), "Safeguard could not try again."), reviewId });
    }
  }, [view, frame.api, follow, start]);

  const save = useCallback(async () => {
    if (view.step !== "result") return;
    setBusy(true);

    try {
      await frame.fill({ safeguardVerdict: view.review.verdict.name, safeguardScore: String(view.review.score), safeguardSummary: view.review.summary });
      setView({ ...view, saved: true });
    } catch (failure) {
      setView({ step: "failed", problem: failure instanceof FormProblem ? new Refusal(failure.message, "", "FORM", 0) : asRefusal(failure instanceof Error ? failure : new Error(), "The result could not be saved to the form."), reviewId: view.reviewId });
    } finally {
      setBusy(false);
    }
  }, [view, frame]);

  useSimulation(STATES, ACTS, (action) => {
    if (action === "act:check" || action === "play") void start();
    else if (action === "act:answer" && view.step === "result") void sendAnswers(Object.fromEntries(view.review.sellerQuestions.map((question) => [question.id, recordedSellerAnswer(question.id)])));
    else if (action === "act:save") void save();
    else if (action === "reset" || action === "state:start") {
      run.current?.abort();
      setView({ step: "start" });
    } else if (action === "state:checking") setView({ step: "checking", round: 1 });
    else if (action === "state:caution") setView({ step: "result", review: FIRST_REVIEW, reviewId: "recorded", round: 1, scores: [FIRST_REVIEW.score], saved: false });
    else if (action === "state:pass") setView({ step: "result", review: SECOND_REVIEW, reviewId: "recorded", round: 2, scores: [FIRST_REVIEW.score, SECOND_REVIEW.score], saved: false });
    else if (action === "state:failed") setView({ step: "failed", problem: new Refusal("Safeguard reached its time limit before finishing this check.", "Try again. Nothing was charged for the unfinished check.", "SAFEGUARD_TIMED_OUT", 504), reviewId: null });
  });

  if (view.step === "start") {
    return (
      <Stage id="start">
        <Lead>Check the listing the way a careful buyer would, before it goes live. You get a score, what to fix and questions to answer.</Lead>
        <Actions>
          <Button icon={<ShieldCheck size={18} aria-hidden="true" />} pending={busy} onClick={() => void start()}>Check this listing</Button>
        </Actions>
      </Stage>
    );
  }

  if (view.step === "checking") {
    return (
      <Stage id={`checking-${view.round}`}>
        <Lead>{view.round > 1 ? "Checking the listing again with the seller's answers." : "Safeguard is reading the listing."}</Lead>
        <CheckingSteps />
      </Stage>
    );
  }

  if (view.step === "failed") {
    return (
      <Stage id="failed">
        <ProblemNote problem={{ message: view.problem.message, tryThis: view.problem.tryThis }} onRetry={() => void retry()} />
      </Stage>
    );
  }

  const { review } = view;
  const tone = toneFor(review.verdict.meaning);

  return (
    <Stage id={`result-${view.round}`}>
      <div className={css.verdict} role="status">
        <ScoreRing score={review.score} tone={tone} label="Safeguard score" />
        <div className={css.verdictText}>
          {view.reviewId === "recorded" ? <p>Recorded check{view.round === 1 ? ": Needs a few details" : ""}</p> : null}
          <Pill tone={tone}>{review.verdict.name}</Pill>
          {view.scores.length > 1 ? <span className={css.history}>Up from {view.scores[0]} to {review.score} after the seller's answers</span> : null}
          <p className={css.summary}>{review.summary}</p>
        </div>
      </div>

      {review.fixes.length ? (
        <Reveal delay={0.15}>
          <h2 className={css.heading}>What to fix</h2>
          <ul className={css.list}>
            {review.fixes.map((fix) => (
              <li key={`${fix.field}-${fix.problem}`}>
                <strong>{fix.problem}</strong> {fix.fix}
              </li>
            ))}
          </ul>
        </Reveal>
      ) : null}

      {review.sellerQuestions.length ? (
        <Reveal delay={0.25}>
          <Card>
            <form className={css.form} onSubmit={(event) => { event.preventDefault(); void sendAnswers(answers); }}>
              <h2 className={css.heading}>Answer these to raise the score</h2>
              {review.sellerQuestions.map((question) => (
                <Field key={question.id} label={question.question}>
                  {(id) => <textarea id={id} className={inputClass} rows={2} value={answers[question.id] ?? ""} onChange={(event) => setAnswers({ ...answers, [question.id]: event.target.value })} />}
                </Field>
              ))}
              <Actions>
                <Button type="submit" variant="secondary" disabled={!Object.values(answers).some((answer) => answer.trim())}>Send answers and check again</Button>
              </Actions>
            </form>
          </Card>
        </Reveal>
      ) : null}

      {review.buyerQuestions.length ? (
        <Reveal delay={0.35}>
          <h2 className={css.heading}>Buyers may still ask</h2>
          <ul className={css.list}>
            {review.buyerQuestions.map((question) => <li key={question}>{question}</li>)}
          </ul>
        </Reveal>
      ) : null}

      <Actions>
        {view.saved ? (
          <motion.p className={css.saved} role="status" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}>
            <CheckCircle2 size={18} aria-hidden="true" /> Saved to your form. Use your own Save button to publish.
          </motion.p>
        ) : (
          <Button pending={busy} onClick={() => void save()}>Save the result to the listing</Button>
        )}
        <Button variant="ghost" onClick={() => void start()}>Check again</Button>
      </Actions>
    </Stage>
  );
}

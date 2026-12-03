/**
 * Orbit in a shop's listing form. The seller describes the item and adds
 * photos (uploaded, or taken live with PixelTrace when the shop uses it),
 * Orbit researches and asks what only the seller knows, then writes a draft
 * in the shop's own fields with an optional price, Safeguard check and buyer
 * FAQ. The seller can stop at any point, answer questions, retry a failed
 * listing, and pick up where they left off after a reload. With the edit
 * chat on, the seller asks for changes to the draft in their own words, and
 * each accepted change is saved as a new version.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ImagePlus, Sparkles, Square } from "lucide-react";
import { motion } from "motion/react";
import { z } from "zod";
import { FormProblem, useFrame, useSimulation } from "../host";
import { asRefusal, isAbort, pause, Refusal, refusalSchema } from "../../../shared/frame/api";
import { ORBIT_DRAFT, ORBIT_FAQ, ORBIT_PRICE, ORBIT_QUESTIONS, SECOND_REVIEW, SELLER_NOTES, WATCH_PHOTOS } from "../../../shared/frame/recorded";
import { Accordion, Actions, Button, Card, Field, inputClass, Lead, Photos, Pill, ProblemNote, Reveal, ScoreRing, Stage, Steps, type Photo, type StepItem, type StepStatus } from "../ui";
import { PhoneCapture, type Captured, type Jump } from "./PixelTrace";
import { toneFor, uploadPhotos } from "../../../shared/frame/tools/shared";
import css from "../../../shared/frame/tools/tools.module.css";

const money = z.object({ amount: z.number(), currency: z.string() });

/** Each draft field as the text a form field holds. A price object becomes its amount in pounds or dollars. */
const itemValue = z.union([
  money.transform((price) => (price.amount / 100).toFixed(2)),
  z.union([z.string(), z.number(), z.boolean()]).transform(String),
  z.null().transform(() => ""),
  z.unknown().transform((value) => JSON.stringify(value)),
]);

const runSchema = z.object({
  status: z.enum(["working", "questions", "listing", "failed", "cancelled"]),
  runId: z.string(),
  processing: z.boolean().optional(),
  parts: z.object({ listing: z.string(), price: z.string(), safeguard: z.string(), faq: z.string() }).partial().optional(),
  questions: z.array(z.object({ id: z.string(), question: z.string(), field: z.string().nullish(), options: z.array(z.union([z.string(), z.number()])).nullish() })).optional(),
  expiresAt: z.string().nullish(),
  item: z.record(z.string(), itemValue).optional(),
  pcific: z.object({
    images: z.array(z.object({ id: z.string(), preview: z.string() })).optional(),
    prices: z.record(z.string(), z.object({ display: z.string() })).optional(),
    price: z.object({ status: z.string(), currency: z.string().optional(), quickSale: z.number().optional(), recommended: z.number().optional(), patient: z.number().optional(), sources: z.array(z.unknown()).optional() }).optional(),
    safeguard: z.object({ status: z.string().optional(), score: z.number().optional(), verdict: z.object({ name: z.string(), meaning: z.string() }).optional(), review: z.object({ summary: z.string() }).optional(), faq: z.array(z.object({ question: z.string(), answer: z.string() })).optional() }).optional(),
  }).optional(),
  error: z.optional(z.nullable(refusalSchema)),
  tryThis: z.string().nullish(),
});

type Run = z.infer<typeof runSchema>;

const startedSchema = z.object({ runId: z.string() });

const proposalSchema = z.object({ reply: z.string(), changes: z.record(z.string(), itemValue) });

const acceptedSchema = z.object({ version: z.object({ version: z.number(), item: z.record(z.string(), itemValue) }) });

type Proposal = z.infer<typeof proposalSchema>;

/** The recorded edit chat: one request and the change Orbit proposes for it. */
const RECORDED_CHANGE: Proposal = { reply: "I changed the condition to Good.", changes: { "/condition": "Good" } };

type Question = { id: string; question: string; options: string[] };

type Draft = {
  fields: Array<{ key: string; label: string; value: string; long: boolean }>;
  price: { quickSale: string; recommended: string; patient: string; sources: number } | null;
  safeguard: { score: number; name: string; meaning: string; summary: string } | null;
  faq: Array<{ question: string; answer: string }>;
  stillWorking: string[];
};

type View =
  | { step: "start" }
  | { step: "working"; runId: string; parts: Record<string, string>; round: number }
  | { step: "questions"; runId: string; questions: Question[]; expiresAt: string | null }
  | { step: "draft"; runId: string; draft: Draft; used: boolean }
  | { step: "failed"; runId: string | null; problem: Refusal }
  | { step: "stopped" }
  | { step: "expired" };

const SAVED_RUN = "pcific-orbit-run";

const PART_LABELS = { listing: "Writing the listing", price: "Checking real prices", safeguard: "Safeguard checks it like a buyer", faq: "Writing buyer questions and answers" } satisfies Record<string, string>;

function partLabel(part: string): string {
  return Object.entries(PART_LABELS).find(([name]) => name === part)?.[1] ?? part;
}

function partStatus(value: string | undefined): StepStatus | null {
  if (!value || value === "off") return null;

  if (value === "pending") return "active";

  return value === "failed" ? "failed" : "done";
}

function label(key: string): string {
  const words = key.replace(/^\//, "").replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

  return words.charAt(0).toUpperCase() + words.slice(1);
}

function draftFrom(run: Run): Draft {
  const item = run.item ?? {};
  const price = run.pcific?.price;
  const display = (minor: number | undefined) => (minor === undefined ? "" : new Intl.NumberFormat("en-GB", { style: "currency", currency: price?.currency ?? "GBP", maximumFractionDigits: 0 }).format(minor / 100));
  const safeguard = run.pcific?.safeguard;
  const parts = run.parts ?? {};

  return {
    fields: Object.entries(item).map(([key, value]) => ({ key, label: label(key), value, long: key.toLowerCase().includes("description") || value.length > 80 })),
    price: price?.status === "priced" ? { quickSale: display(price.quickSale), recommended: display(price.recommended), patient: display(price.patient), sources: price.sources?.length ?? 0 } : null,
    safeguard: safeguard?.score !== undefined && safeguard.verdict ? { score: safeguard.score, name: safeguard.verdict.name, meaning: safeguard.verdict.meaning, summary: safeguard.review?.summary ?? "" } : null,
    faq: safeguard?.faq ?? [],
    stillWorking: run.processing ? Object.entries(parts).filter(([, value]) => value === "pending").map(([part]) => partLabel(part)) : [],
  };
}

function recordedDraft(options: { price: boolean; safeguard: boolean; faq: boolean }): Draft {
  return {
    fields: Object.entries(ORBIT_DRAFT).map(([key, value]) => ({ key, label: label(key), value, long: key === "description" })),
    price: options.price ? ORBIT_PRICE : null,
    safeguard: options.safeguard ? { score: SECOND_REVIEW.score, name: SECOND_REVIEW.verdict.name, meaning: SECOND_REVIEW.verdict.meaning, summary: SECOND_REVIEW.summary } : null,
    faq: options.faq ? ORBIT_FAQ : [],
    stillWorking: [],
  };
}

const STATES = [
  { id: "start", label: "Describe the item" },
  { id: "working", label: "Orbit is writing" },
  { id: "questions", label: "Orbit asks the seller" },
  { id: "draft", label: "Draft ready" },
  { id: "used", label: "Added to the form" },
  { id: "failed", label: "Failed, with retry" },
  { id: "stopped", label: "Stopped by the seller" },
  { id: "expired", label: "Questions expired" },
];

const ACTS = [
  { id: "describe", label: "Seller describes the item" },
  { id: "write", label: "Write the listing" },
  { id: "answer", label: "Seller answers the questions" },
  { id: "use", label: "Use the listing" },
  { id: "stop", label: "Seller stops it" },
];

export function Orbit() {
  const frame = useFrame();
  const options = frame.init.orbit;
  const [view, setView] = useState<View>({ step: "start" });
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<Array<{ file: File; photo: Photo }>>([]);
  const [savedPhotos, setSavedPhotos] = useState<Photo[]>([]);
  const [captured, setCaptured] = useState<Captured | null>(null);
  const [priceMine, setPriceMine] = useState(options.price === false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [jump, setJump] = useState<Jump | null>(null);
  const [change, setChange] = useState("");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [savedVersion, setSavedVersion] = useState<number | null>(null);
  const [chatProblem, setChatProblem] = useState<string | null>(null);
  const run = useRef<AbortController | null>(null);
  const nonce = useRef(0);
  const usePixelTrace = options.pixelTrace === true;
  const recorded = { price: options.price !== false && !priceMine, safeguard: options.safeguard !== false, faq: options.faq === true };

  useEffect(() => {
    const id = view.step === "draft" && view.used ? "used" : view.step;
    frame.state(id, STATES.find((state) => state.id === id)?.label ?? id);
  }, [view, frame]);

  useEffect(() => () => run.current?.abort(), []);

  const show = useCallback((current: Run): boolean => {
    if (current.pcific?.images) setSavedPhotos(current.pcific.images.map((photo, index) => ({ id: photo.id, src: photo.preview, alt: `Listing photo ${index + 1}` })));

    if (current.status === "cancelled") {
      setView({ step: "stopped" });
      sessionStorage.removeItem(SAVED_RUN);

      return true;
    }

    if (current.status === "failed") {
      setView({ step: "failed", runId: current.runId, problem: new Refusal(current.error?.error ?? "Orbit could not finish this listing.", current.error?.tryThis ?? "Try again.", current.error?.code ?? "FAILED", 200) });

      return true;
    }

    if (current.status === "questions") {
      setView({ step: "questions", runId: current.runId, expiresAt: current.expiresAt ?? null, questions: (current.questions ?? []).map((question) => ({ id: question.id, question: question.question, options: (question.options ?? []).map(String) })) });
      setAnswers({});

      return true;
    }

    if (current.status === "listing") {
      setView((previous) => {
        const draft = draftFrom(current);

        return previous.step === "draft" && previous.runId === current.runId
          ? { ...previous, draft: { ...draft, fields: previous.draft.fields } }
          : { step: "draft", runId: current.runId, draft, used: false };
      });

      if (!current.processing) sessionStorage.removeItem(SAVED_RUN);

      return !current.processing;
    }

    setView({ step: "working", runId: current.runId, parts: { ...current.parts }, round: 1 });

    return false;
  }, []);

  /** Reads a live listing every second while Orbit works, even after the draft appears. */
  const follow = useCallback(async (runId: string, signal: AbortSignal) => {
    if (!frame.api) return;

    for (;;) {
      try {
        const current = await frame.api.json("GET", `listings/${runId}`, runSchema, undefined, signal);

        if (show(current)) return;
      } catch (failure) {
        if (failure instanceof Refusal && failure.status === 404) {
          sessionStorage.removeItem(SAVED_RUN);
          setView({ step: "expired" });

          return;
        }

        throw failure;
      }

      await pause(1000, signal);
    }
  }, [frame.api, show]);

  const guard = useCallback(async (work: (signal: AbortSignal) => Promise<void>, fallback: string, runId: string | null) => {
    run.current?.abort();
    const controller = new AbortController();
    run.current = controller;

    try {
      await work(controller.signal);
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      const problem = failure instanceof FormProblem ? new Refusal(failure.message, "", "FORM", 0) : asRefusal(failure instanceof Error ? failure : new Error(), fallback);
      setView({ step: "failed", runId, problem });
    }
  }, []);

  // A seller who reloads mid-listing carries on where they were.
  useEffect(() => {
    if (!frame.api) return;
    const saved = sessionStorage.getItem(SAVED_RUN);

    if (saved) void guard((signal) => follow(saved, signal), "Orbit could not pick up your listing.", saved);
  }, [frame.api, follow, guard]);

  // The shop's own notes field fills the box, when the tag maps one.
  useEffect(() => {
    frame.read().then((values) => {
      if (values.notes) setNotes(values.notes);
    }, () => undefined);
  }, [frame]);

  const write = useCallback(async (given?: string) => {
    const text = (given ?? notes).trim();

    if (!text) {
      setView({ step: "failed", runId: null, problem: new Refusal("Tell Orbit what you are selling first.", "Describe the item in a few words, such as the make, model and condition.", "EMPTY", 0) });

      return;
    }

    setBusy(true);
    setSavedPhotos([]);
    await guard(async (signal) => {
      const values = await frame.read();

      if (!frame.api) {
        setView({ step: "working", runId: "recorded", parts: { listing: "pending", price: recorded.price ? "pending" : "off", safeguard: "off", faq: "off" }, round: 1 });
        await pause(2600, signal);
        setView({ step: "questions", runId: "recorded", expiresAt: null, questions: ORBIT_QUESTIONS });

        return;
      }

      const images = captured ? await uploadPhotos(frame.api, captured.photos, signal) : await uploadPhotos(frame.api, files.map(({ file }) => file), signal);

      const started = await frame.api.json("POST", "listings", startedSchema, {
        notes: text,
        images,
        category: values.category || undefined,
        price: priceMine ? false : options.price,
        safeguard: options.safeguard,
        faq: options.faq,
        editChat: options.editChat,
      }, signal);

      sessionStorage.setItem(SAVED_RUN, started.runId);
      setView({ step: "working", runId: started.runId, parts: { listing: "pending" }, round: 1 });
      await follow(started.runId, signal);
    }, "Orbit could not start this listing.", null);
    setBusy(false);
  }, [notes, guard, frame, captured, files, priceMine, options, follow, recorded.price]);

  const sendAnswers = useCallback(async (given: Record<string, string>) => {
    if (view.step !== "questions") return;
    const { runId } = view;
    await guard(async (signal) => {
      if (!frame.api) {
        setView({ step: "working", runId, parts: { listing: "pending", price: recorded.price ? "pending" : "off", safeguard: recorded.safeguard ? "pending" : "off", faq: recorded.faq ? "pending" : "off" }, round: 2 });
        await pause(1400, signal);
        setView({ step: "working", runId, parts: { listing: "ready", price: recorded.price ? "pending" : "off", safeguard: recorded.safeguard ? "pending" : "off", faq: recorded.faq ? "pending" : "off" }, round: 2 });
        await pause(1500, signal);
        setView({ step: "draft", runId, draft: recordedDraft(recorded), used: false });

        return;
      }

      const list = Object.entries(given).filter(([, answer]) => answer.trim()).map(([id, answer]) => ({ id, answer: answer.trim() }));
      await frame.api.json("POST", `listings/${runId}/answers`, z.object({}).loose(), { answers: list }, signal);
      await follow(runId, signal);
    }, "Orbit could not take your answers.", runId);
  }, [view, guard, frame.api, follow, recorded.price, recorded.safeguard, recorded.faq]);

  const stop = useCallback(async () => {
    const runId = view.step === "working" || view.step === "questions" ? view.runId : view.step === "failed" ? view.runId : null;
    run.current?.abort();

    if (frame.api && runId) await frame.api.json("POST", `listings/${runId}/cancel`, z.object({}).loose(), {}).catch(() => undefined);
    sessionStorage.removeItem(SAVED_RUN);
    setView({ step: "stopped" });
  }, [view, frame.api]);

  const retry = useCallback(async () => {
    if (view.step !== "failed" || !view.runId || !frame.api) {
      setView({ step: "start" });

      return;
    }

    const { runId } = view;
    await guard(async (signal) => {
      await frame.api?.json("POST", `listings/${runId}/retry`, z.object({}).loose(), {}, signal);
      setView({ step: "working", runId, parts: { listing: "pending" }, round: 1 });
      await follow(runId, signal);
    }, "Orbit could not try again.", runId);
  }, [view, frame.api, guard, follow]);

  const use = useCallback(async () => {
    if (view.step !== "draft") return;
    setBusy(true);

    try {
      await frame.fill(Object.fromEntries(view.draft.fields.map((field) => [field.key, field.value])));
      setView({ ...view, used: true });
    } catch (failure) {
      setView({ step: "failed", runId: view.runId, problem: failure instanceof FormProblem ? new Refusal(failure.message, "", "FORM", 0) : asRefusal(failure instanceof Error ? failure : new Error(), "The listing could not be added to your form.") });
    } finally {
      setBusy(false);
    }
  }, [view, frame]);

  const askChange = useCallback(async () => {
    if (view.step !== "draft" || !change.trim()) return;
    setBusy(true);
    setChatProblem(null);

    try {
      setProposal(frame.api ? await frame.api.json("POST", `listings/${view.runId}/chat`, proposalSchema, { message: change.trim() }) : RECORDED_CHANGE);
      setChange("");
    } catch (failure) {
      setChatProblem(asRefusal(failure instanceof Error ? failure : new Error(), "Orbit could not read that request.").message);
    } finally {
      setBusy(false);
    }
  }, [view, change, frame.api]);

  const acceptChange = useCallback(async () => {
    if (view.step !== "draft" || !proposal) return;
    setBusy(true);
    setChatProblem(null);

    try {
      const fields = Object.fromEntries(view.draft.fields.map((field) => [field.key, field.value]));

      const saved = frame.api
        ? (await frame.api.json("POST", `listings/${view.runId}/chat`, acceptedSchema, { accept: true })).version
        : { version: (savedVersion ?? 1) + 1, item: { ...fields, ...Object.fromEntries(Object.entries(proposal.changes).map(([path, value]) => [path.replace(/^\//, ""), value])) } };

      setView({ ...view, draft: { ...view.draft, fields: Object.entries(saved.item).map(([key, value]) => {
        const path = `/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
        const changed = Object.keys(proposal.changes).some((changedPath) => changedPath === path || changedPath.startsWith(`${path}/`));
        const shown = changed ? value : (fields[key] ?? value);

        return { key, label: label(key), value: shown, long: key.toLowerCase().includes("description") || shown.length > 80 };
      }) } });
      setSavedVersion(saved.version);
      setProposal(null);
    } catch (failure) {
      setChatProblem(asRefusal(failure instanceof Error ? failure : new Error(), "The change could not be saved.").message);
    } finally {
      setBusy(false);
    }
  }, [view, proposal, frame.api, savedVersion]);

  const editDraft = (key: string, value: string) => {
    if (view.step !== "draft") return;
    setView({ ...view, draft: { ...view.draft, fields: view.draft.fields.map((field) => (field.key === key ? { ...field, value } : field)) } });
  };

  useSimulation(STATES, usePixelTrace ? [...ACTS, { id: "photos", label: "Take the photos on the phone" }] : ACTS, (action) => {
    nonce.current += 1;

    if (action === "act:describe") setNotes(SELLER_NOTES);
    else if (action === "act:write" || action === "play") {
      setNotes(SELLER_NOTES);
      void write(SELLER_NOTES);
    } else if (action === "act:answer" && view.step === "questions") void sendAnswers({ q1: "Never serviced", q2: "Yes", q3: "Yes, every original link." });
    else if (action === "act:use") void use();
    else if (action === "act:stop") void stop();
    else if (action === "act:camera") setJump({ name: "waiting", nonce: nonce.current });
    else if (action.startsWith("act:phone-")) {
      setJump({ name: action.slice("act:".length), nonce: nonce.current });

      // Once the seller confirms on the phone, the photos join the listing.
      if (action.startsWith("act:phone-confirmed-")) window.setTimeout(() => setJump({ name: "attach", nonce: nonce.current + 1000 }), 900);
    } else if (action === "act:photos") {
      setJump({ name: "ready", nonce: nonce.current });
      window.setTimeout(() => setJump({ name: "attach", nonce: nonce.current + 1000 }), 900);
    }
    else if (action === "reset" || action === "state:start") {
      run.current?.abort();
      setView({ step: "start" });
    } else if (action === "state:working") setView({ step: "working", runId: "recorded", parts: { listing: "pending", price: "pending", safeguard: "pending", faq: "off" }, round: 1 });
    else if (action === "state:questions") setView({ step: "questions", runId: "recorded", expiresAt: null, questions: ORBIT_QUESTIONS });
    else if (action === "state:draft") setView({ step: "draft", runId: "recorded", draft: recordedDraft({ price: true, safeguard: true, faq: true }), used: false });
    else if (action === "state:used") setView({ step: "draft", runId: "recorded", draft: recordedDraft({ price: true, safeguard: true, faq: true }), used: true });
    else if (action === "state:failed") setView({ step: "failed", runId: "recorded", problem: new Refusal("Orbit reached its processing allowance while writing this listing.", "Try again. Finished parts are kept, so it picks up from where it stopped.", "ORBIT_TIMED_OUT", 504) });
    else if (action === "state:stopped") setView({ step: "stopped" });
    else if (action === "state:expired") setView({ step: "expired" });
  });

  if (view.step === "start") {
    return (
      <Stage id="start">
        <Lead>Describe what you are selling. Orbit asks only what you alone would know, checks the facts and writes the listing for you.</Lead>
        <Field label="What are you selling?" hint="A few words is enough to start: the make, model and condition.">
          {(id, hint) => <textarea id={id} aria-describedby={hint} className={inputClass} rows={3} maxLength={5000} placeholder="For example: Rolex Explorer II 226570, bought 2021, box and papers" value={notes} onChange={(event) => setNotes(event.target.value)} />}
        </Field>

        {usePixelTrace ? (
          <Card>
            <p className={css.cardTitle}>Photos</p>
            {captured ? <Photos photos={captured.previews} label="Photos for the listing" /> : null}
            <PhoneCapture reference={`orbit-${Date.now()}`} onCaptured={setCaptured} jump={jump} report={false} />
          </Card>
        ) : (
          <div className={css.upload}>
            <Photos photos={files.map(({ photo }) => photo)} label="Photos for the listing" onRemove={(id) => setFiles(files.filter(({ photo }) => photo.id !== id))} />
            <label className={css.uploadButton}>
              <ImagePlus size={18} aria-hidden="true" />
              <span>{files.length ? "Add more photos" : "Add photos"}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="sr-only"
                onChange={(event) => {
                  const picked = Array.from(event.target.files ?? []).slice(0, 12 - files.length).map((file, index) => ({ file, photo: { id: `${file.name}-${Date.now()}-${index}`, src: URL.createObjectURL(file), alt: file.name } }));
                  setFiles([...files, ...picked]);
                  event.target.value = "";
                }}
              />
            </label>
          </div>
        )}

        {options.price !== false ? (
          <div className={css.segmented} role="radiogroup" aria-label="Price">
            {[{ mine: false, label: "Estimate a price for me" }, { mine: true, label: "I will set my price" }].map((choice) => (
              <button key={choice.label} type="button" role="radio" aria-checked={priceMine === choice.mine} onClick={() => setPriceMine(choice.mine)}>
                {priceMine === choice.mine ? <motion.span layoutId="price-thumb" className={css.thumb} /> : null}
                <span>{choice.label}</span>
              </button>
            ))}
          </div>
        ) : null}

        <Actions>
          <Button icon={<Sparkles size={18} aria-hidden="true" />} pending={busy} onClick={() => void write()}>Write my listing</Button>
          {!frame.api ? <Button variant="ghost" onClick={() => setNotes(SELLER_NOTES)}>Use the example</Button> : null}
        </Actions>
      </Stage>
    );
  }

  if (view.step === "working") {
    const steps: StepItem[] = [
      { id: "photos", label: "Reading your words and photos", status: "done" },
      ...Object.entries(PART_LABELS).flatMap(([part, text]) => {
        const status = partStatus(view.parts[part]);

        return status ? [{ id: part, label: text, status }] : [];
      }),
    ];

    return (
      <Stage id={`working-${view.round}`}>
        <Lead>{view.round > 1 ? "Thanks. Orbit is finishing your listing." : "Orbit is researching your item. It may ask you a question or two."}</Lead>
        <Steps steps={steps} label="Orbit's progress" />
        <Actions>
          <Button variant="secondary" icon={<Square size={14} aria-hidden="true" />} onClick={() => void stop()}>Stop</Button>
        </Actions>
      </Stage>
    );
  }

  if (view.step === "questions") {
    return (
      <Stage id="questions">
        <Lead>A few things only you would know. Answer what you can; anything you skip is left out of the listing.</Lead>
        <form className={css.form} onSubmit={(event) => { event.preventDefault(); void sendAnswers(answers); }}>
          {view.questions.map((question, index) => (
            <Reveal key={question.id} delay={index * 0.08}>
              <Field label={question.question}>
                {(id) => question.options.length ? (
                  <select id={id} className={inputClass} value={answers[question.id] ?? ""} onChange={(event) => setAnswers({ ...answers, [question.id]: event.target.value })}>
                    <option value="">Choose an answer</option>
                    {question.options.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                ) : (
                  <input id={id} className={inputClass} value={answers[question.id] ?? ""} onChange={(event) => setAnswers({ ...answers, [question.id]: event.target.value })} />
                )}
              </Field>
            </Reveal>
          ))}
          <Actions>
            <Button type="submit">Send my answers</Button>
            <Button variant="ghost" onClick={() => void stop()}>Stop</Button>
          </Actions>
          {view.expiresAt ? <p className={css.small}>Orbit keeps these questions open until {new Date(view.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.</p> : null}
        </form>
      </Stage>
    );
  }

  if (view.step === "draft") {
    const { draft } = view;

    return (
      <Stage id="draft">
        <Photos photos={savedPhotos.length ? savedPhotos : files.map(({ photo }) => photo)} label="Photos for the listing" />
        <Lead>Here is your listing. Change anything you like before you use it.</Lead>
        <div className={css.form}>
          {draft.fields.map((field, index) => (
            <Reveal key={field.key} delay={index * 0.06}>
              <Field label={field.label}>
                {(id) => field.long ? (
                  <textarea id={id} className={inputClass} rows={4} value={field.value} onChange={(event) => editDraft(field.key, event.target.value)} />
                ) : (
                  <input id={id} className={inputClass} value={field.value} onChange={(event) => editDraft(field.key, event.target.value)} />
                )}
              </Field>
            </Reveal>
          ))}
        </div>

        {options.editChat ? (
          <Card>
            <p className={css.cardTitle}>Ask for a change</p>
            <Field label="What should change?" hint="Say it in your own words, such as: make the condition Good.">
              {(id, hint) => <input id={id} aria-describedby={hint} className={inputClass} maxLength={1000} value={change} onChange={(event) => setChange(event.target.value)} />}
            </Field>
            {proposal ? (
              <div role="status">
                <p className={css.summary}>{proposal.reply}</p>
                {Object.entries(proposal.changes).map(([path, value]) => <p key={path} className={css.small}>{label(path)}: {value}</p>)}
              </div>
            ) : null}
            {savedVersion ? <p className={css.small} role="status">Saved as version {savedVersion}.</p> : null}
            {chatProblem ? <p className={css.small} role="alert">{chatProblem}</p> : null}
            <Actions>
              <Button variant="secondary" pending={busy} onClick={() => void askChange()}>Ask Orbit</Button>
              {proposal && Object.keys(proposal.changes).length ? <Button pending={busy} onClick={() => void acceptChange()}>Accept change</Button> : null}
            </Actions>
          </Card>
        ) : null}

        {draft.price ? (
          <Reveal delay={0.2}>
            <Card>
              <p className={css.cardTitle}>Price check</p>
              <div className={css.prices}>
                <span><small>Quick sale</small>{draft.price.quickSale}</span>
                <span data-main="true"><small>Recommended</small>{draft.price.recommended}</span>
                <span><small>Patient</small>{draft.price.patient}</span>
              </div>
              <p className={css.small}>From {draft.price.sources} real listings.</p>
            </Card>
          </Reveal>
        ) : null}

        {draft.safeguard ? (
          <Reveal delay={0.3}>
            <Card className={css.inlineVerdict}>
              <ScoreRing score={draft.safeguard.score} tone={toneFor(draft.safeguard.meaning)} label="Safeguard score" />
              <div>
                <Pill tone={toneFor(draft.safeguard.meaning)}>{draft.safeguard.name}</Pill>
                <p className={css.summary}>{draft.safeguard.summary}</p>
              </div>
            </Card>
          </Reveal>
        ) : null}

        {draft.faq.length ? (
          <Reveal delay={0.4}>
            <p className={css.cardTitle}>Buyer questions, answered</p>
            <Accordion items={draft.faq} label="Buyer questions, answered" />
          </Reveal>
        ) : null}

        {draft.stillWorking.length ? <p className={css.small} role="status">Still working on: {draft.stillWorking.join(", ")}.</p> : null}

        <Actions>
          {view.used ? (
            <motion.p className={css.saved} role="status" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}>
              <CheckCircle2 size={18} aria-hidden="true" /> Added to your form. Use your own Save button to publish.
            </motion.p>
          ) : (
            <Button pending={busy} onClick={() => void use()}>Use this listing</Button>
          )}
          <Button variant="ghost" onClick={() => setView({ step: "start" })}>Start again</Button>
        </Actions>
      </Stage>
    );
  }

  if (view.step === "failed") {
    return (
      <Stage id="failed">
        <Photos photos={savedPhotos.length ? savedPhotos : files.map(({ photo }) => photo)} label="Photos for the listing" />
        <ProblemNote problem={{ message: view.problem.message, tryThis: view.problem.tryThis }} onRetry={() => void retry()} retryLabel={view.runId && frame.api ? "Try again" : "Back"} />
      </Stage>
    );
  }

  return (
    <Stage id={view.step}>
      <ProblemNote
        problem={view.step === "stopped" ? { message: "You stopped this listing.", tryThis: "Nothing was kept. Start again whenever you are ready." } : { message: "This listing waited too long for your answers, so Orbit let it go.", tryThis: "Start again. Your words are still in the box." }}
        onRetry={() => setView({ step: "start" })}
        retryLabel="Start again"
      />
    </Stage>
  );
}

export const ORBIT_SAMPLE_PHOTOS = WATCH_PHOTOS;

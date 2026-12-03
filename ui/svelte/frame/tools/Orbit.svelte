<script module lang="ts">
  import { WATCH_PHOTOS } from "../../../shared/frame/recorded";

  export const ORBIT_SAMPLE_PHOTOS = WATCH_PHOTOS;
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { CheckCircle2, ImagePlus, Sparkles, Square } from "@lucide/svelte";
  import * as z from "zod/mini";
  import { SPRINGS, motionFade, sharedPill } from "../../lib/motion";
  import { asRefusal, isAbort, pause, Refusal, refusalSchema } from "../../../shared/frame/api";
  import { FormProblem, getFrame, useSimulation } from "../frameContext.svelte";
  import {
    ORBIT_DRAFT,
    ORBIT_FAQ,
    ORBIT_PRICE,
    ORBIT_QUESTIONS,
    SECOND_REVIEW,
    SELLER_NOTES,
  } from "../../../shared/frame/recorded";
  import {
    Accordion,
    Actions,
    Button,
    Card,
    Field,
    Lead,
    Photos,
    Pill,
    ProblemNote,
    Reveal,
    ScoreRing,
    Stage,
    Steps,
    inputClass,
    type Photo,
    type StepItem,
    type StepStatus,
  } from "../ui/index";
  import PhoneCapture from "./PhoneCapture.svelte";
  import type { Captured, Jump } from "./pixelTraceTypes";
  import { toneFor, uploadPhotos } from "../../../shared/frame/tools/shared";
  import css from "../../../shared/frame/tools/tools.module.css";

  const money = z.object({ amount: z.number(), currency: z.string() });

  /** Each draft field as the text a form field holds. A price object becomes its amount in pounds or dollars. */
  const itemValue = z.union([
    z.pipe(money, z.transform((price) => (price.amount / 100).toFixed(2))),
    z.pipe(z.union([z.string(), z.number(), z.boolean()]), z.transform(String)),
    z.pipe(z.null(), z.transform(() => "")),
    z.pipe(z.unknown(), z.transform((value) => JSON.stringify(value))),
  ]);

  const runSchema = z.object({
    status: z.enum(["working", "questions", "listing", "failed", "cancelled"]),
    runId: z.string(),
    processing: z.optional(z.boolean()),
    parts: z.optional(
      z.partial(z.object({ listing: z.string(), price: z.string(), safeguard: z.string(), faq: z.string() })),
    ),
    questions: z.optional(
      z.array(
        z.object({
          id: z.string(),
          question: z.string(),
          field: z.nullish(z.string()),
          options: z.nullish(z.array(z.union([z.string(), z.number()]))),
        }),
      ),
    ),
    expiresAt: z.nullish(z.string()),
    item: z.optional(z.record(z.string(), itemValue)),
    pcific: z.optional(
      z.object({
        images: z.optional(z.array(z.object({ id: z.string(), preview: z.string() }))),
        prices: z.optional(z.record(z.string(), z.object({ display: z.string() }))),
        price: z.optional(
          z.object({
            status: z.string(),
            currency: z.optional(z.string()),
            quickSale: z.optional(z.number()),
            recommended: z.optional(z.number()),
            patient: z.optional(z.number()),
            sources: z.optional(z.array(z.unknown())),
          }),
        ),
        safeguard: z.optional(
          z.object({
            status: z.optional(z.string()),
            score: z.optional(z.number()),
            verdict: z.optional(z.object({ name: z.string(), meaning: z.string() })),
            review: z.optional(z.object({ summary: z.string() })),
            faq: z.optional(z.array(z.object({ question: z.string(), answer: z.string() }))),
          }),
        ),
      }),
    ),
    error: z.nullish(refusalSchema),
    tryThis: z.nullish(z.string()),
  });

  type Run = z.infer<typeof runSchema>;

  const startedSchema = z.object({ runId: z.string() });

  const proposalSchema = z.object({ reply: z.string(), changes: z.record(z.string(), itemValue) });

  const acceptedSchema = z.object({
    version: z.object({ version: z.number(), item: z.record(z.string(), itemValue) }),
  });

  type Proposal = z.infer<typeof proposalSchema>;

  /** The recorded edit chat: one request and the change Orbit proposes for it. */
  const RECORDED_CHANGE: Proposal = {
    reply: "I changed the condition to Good.",
    changes: { "/condition": "Good" },
  };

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

  const PART_LABELS = {
    listing: "Writing the listing",
    price: "Checking real prices",
    safeguard: "Safeguard checks it like a buyer",
    faq: "Writing buyer questions and answers",
  } satisfies Record<string, string>;

  function partLabel(part: string): string {
    return Object.entries(PART_LABELS).find(([name]) => name === part)?.[1] ?? part;
  }

  function partStatus(value: string | undefined): StepStatus | null {
    if (!value || value === "off") return null;

    if (value === "pending") return "active";

    return value === "failed" ? "failed" : "done";
  }

  function label(key: string): string {
    const words = key
      .replace(/^\//, "")
      .replace(/[_-]+/g, " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .toLowerCase();

    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  function draftFrom(current: Run): Draft {
    const item = current.item ?? {};
    const price = current.pcific?.price;
    const display = (minor: number | undefined) =>
      minor === undefined
        ? ""
        : new Intl.NumberFormat("en-GB", {
            style: "currency",
            currency: price?.currency ?? "GBP",
            maximumFractionDigits: 0,
          }).format(minor / 100);
    const safeguard = current.pcific?.safeguard;
    const parts = current.parts ?? {};
    const stillWorking: string[] = [];

    if (current.processing) {
      for (const [part, value] of Object.entries(parts)) {
        if (value === "pending") stillWorking.push(partLabel(part));
      }
    }

    return {
      fields: Object.entries(item).map(([key, value]) => ({
        key,
        label: label(key),
        value,
        long: key.toLowerCase().includes("description") || value.length > 80,
      })),
      price:
        price?.status === "priced"
          ? {
              quickSale: display(price.quickSale),
              recommended: display(price.recommended),
              patient: display(price.patient),
              sources: price.sources?.length ?? 0,
            }
          : null,
      safeguard:
        safeguard?.score !== undefined && safeguard.verdict
          ? {
              score: safeguard.score,
              name: safeguard.verdict.name,
              meaning: safeguard.verdict.meaning,
              summary: safeguard.review?.summary ?? "",
            }
          : null,
      faq: safeguard?.faq ?? [],
      stillWorking,
    };
  }

  function recordedDraft(options: { price: boolean; safeguard: boolean; faq: boolean }): Draft {
    return {
      fields: Object.entries(ORBIT_DRAFT).map(([key, value]) => ({
        key,
        label: label(key),
        value,
        long: key === "description",
      })),
      price: options.price ? ORBIT_PRICE : null,
      safeguard: options.safeguard
        ? {
            score: SECOND_REVIEW.score,
            name: SECOND_REVIEW.verdict.name,
            meaning: SECOND_REVIEW.verdict.meaning,
            summary: SECOND_REVIEW.summary,
          }
        : null,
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

  const PRICE_CHOICES = [
    { mine: false, label: "Estimate a price for me" },
    { mine: true, label: "I will set my price" },
  ];

  const frame = getFrame();
  let options = $derived(frame.init.orbit);
  let usePixelTrace = $derived(options.pixelTrace === true);

  let view = $state<View>({ step: "start" });
  let notes = $state("");
  let files = $state<Array<{ file: File; photo: Photo }>>([]);
  let savedPhotos = $state<Photo[]>([]);
  let captured = $state<Captured | null>(null);
  let priceMine = $state(untrack(() => frame.init.orbit.price === false));
  let answers = $state<Record<string, string>>({});
  let busy = $state(false);
  let jump = $state<Jump | null>(null);
  let change = $state("");
  let proposal = $state<Proposal | null>(null);
  let savedVersion = $state<number | null>(null);
  let chatProblem = $state<string | null>(null);
  let run: AbortController | null = null;
  let nonce = 0;

  let recorded = $derived({
    price: options.price !== false && !priceMine,
    safeguard: options.safeguard !== false,
    faq: options.faq === true,
  });

  $effect(() => {
    const id = view.step === "draft" && view.used ? "used" : view.step;
    frame.state(id, STATES.find((state) => state.id === id)?.label ?? id);
  });

  $effect(() => {
    return () => {
      run?.abort();
    };
  });

  function show(current: Run): boolean {
    if (current.pcific?.images) {
      savedPhotos = current.pcific.images.map((photo, index) => ({
        id: photo.id,
        src: photo.preview,
        alt: `Listing photo ${index + 1}`,
      }));
    }

    if (current.status === "cancelled") {
      view = { step: "stopped" };
      sessionStorage.removeItem(SAVED_RUN);

      return true;
    }

    if (current.status === "failed") {
      view = {
        step: "failed",
        runId: current.runId,
        problem: new Refusal(
          current.error?.error ?? "Orbit could not finish this listing.",
          current.error?.tryThis ?? "Try again.",
          current.error?.code ?? "FAILED",
          200,
        ),
      };

      return true;
    }

    if (current.status === "questions") {
      view = {
        step: "questions",
        runId: current.runId,
        expiresAt: current.expiresAt ?? null,
        questions: (current.questions ?? []).map((question) => ({
          id: question.id,
          question: question.question,
          options: (question.options ?? []).map(String),
        })),
      };
      answers = {};

      return true;
    }

    if (current.status === "listing") {
      const draft = draftFrom(current);
      view =
        view.step === "draft" && view.runId === current.runId
          ? { ...view, draft: { ...draft, fields: view.draft.fields } }
          : { step: "draft", runId: current.runId, draft, used: false };

      if (!current.processing) sessionStorage.removeItem(SAVED_RUN);

      return !current.processing;
    }

    view = { step: "working", runId: current.runId, parts: { ...current.parts }, round: 1 };

    return false;
  }

  /** Reads a live listing every second while Orbit works, even after the draft appears. */
  async function follow(runId: string, signal: AbortSignal) {
    if (!frame.api) return;

    for (;;) {
      try {
        const current = await frame.api.json("GET", `listings/${runId}`, runSchema, undefined, signal);

        if (show(current)) return;
      } catch (failure) {
        if (failure instanceof Refusal && failure.status === 404) {
          sessionStorage.removeItem(SAVED_RUN);
          view = { step: "expired" };

          return;
        }

        throw failure;
      }

      await pause(1000, signal);
    }
  }

  async function guard(work: (signal: AbortSignal) => Promise<void>, fallback: string, runId: string | null) {
    run?.abort();
    const controller = new AbortController();
    run = controller;

    try {
      await work(controller.signal);
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      const problem =
        failure instanceof FormProblem
          ? new Refusal(failure.message, "", "FORM", 0)
          : asRefusal(failure instanceof Error ? failure : new Error(), fallback);
      view = { step: "failed", runId, problem };
    }
  }

  // A seller who reloads mid-listing carries on where they were.
  $effect(() => {
    if (!frame.api) return;
    const saved = sessionStorage.getItem(SAVED_RUN);

    if (saved) void guard((signal) => follow(saved, signal), "Orbit could not pick up your listing.", saved);
  });

  // The shop's own notes field fills the box, when the tag maps one.
  $effect(() => {
    frame.read().then(
      (values) => {
        if (values.notes) notes = values.notes;
      },
      () => undefined,
    );
  });

  async function write(given?: string) {
    const text = (given ?? notes).trim();

    if (!text) {
      view = {
        step: "failed",
        runId: null,
        problem: new Refusal(
          "Tell Orbit what you are selling first.",
          "Describe the item in a few words, such as the make, model and condition.",
          "EMPTY",
          0,
        ),
      };

      return;
    }

    busy = true;
    savedPhotos = [];
    await guard(
      async (signal) => {
        const values = await frame.read();

        if (!frame.api) {
          view = {
            step: "working",
            runId: "recorded",
            parts: { listing: "pending", price: recorded.price ? "pending" : "off", safeguard: "off", faq: "off" },
            round: 1,
          };
          await pause(2600, signal);
          view = { step: "questions", runId: "recorded", expiresAt: null, questions: ORBIT_QUESTIONS };

          return;
        }

        const images = captured
          ? await uploadPhotos(frame.api, captured.photos, signal)
          : await uploadPhotos(
              frame.api,
              files.map(({ file }) => file),
              signal,
            );

        const started = await frame.api.json(
          "POST",
          "listings",
          startedSchema,
          {
            notes: text,
            images,
            category: values.category || undefined,
            price: priceMine ? false : options.price,
            safeguard: options.safeguard,
            faq: options.faq,
            editChat: options.editChat,
          },
          signal,
        );

        sessionStorage.setItem(SAVED_RUN, started.runId);
        view = { step: "working", runId: started.runId, parts: { listing: "pending" }, round: 1 };
        await follow(started.runId, signal);
      },
      "Orbit could not start this listing.",
      null,
    );
    busy = false;
  }

  async function sendAnswers(given: Record<string, string>) {
    if (view.step !== "questions") return;
    const { runId } = view;
    const rec = { ...recorded };
    await guard(
      async (signal) => {
        if (!frame.api) {
          view = {
            step: "working",
            runId,
            parts: {
              listing: "pending",
              price: rec.price ? "pending" : "off",
              safeguard: rec.safeguard ? "pending" : "off",
              faq: rec.faq ? "pending" : "off",
            },
            round: 2,
          };
          await pause(1400, signal);
          view = {
            step: "working",
            runId,
            parts: {
              listing: "ready",
              price: rec.price ? "pending" : "off",
              safeguard: rec.safeguard ? "pending" : "off",
              faq: rec.faq ? "pending" : "off",
            },
            round: 2,
          };
          await pause(1500, signal);
          view = { step: "draft", runId, draft: recordedDraft(rec), used: false };

          return;
        }

        const list: Array<{ id: string; answer: string }> = [];

        for (const [id, answer] of Object.entries(given)) {
          if (answer.trim()) list.push({ id, answer: answer.trim() });
        }

        await frame.api.json("POST", `listings/${runId}/answers`, z.looseObject({}), { answers: list }, signal);
        await follow(runId, signal);
      },
      "Orbit could not take your answers.",
      runId,
    );
  }

  async function stop() {
    const runId =
      view.step === "working" || view.step === "questions"
        ? view.runId
        : view.step === "failed"
          ? view.runId
          : null;
    run?.abort();

    if (frame.api && runId) {
      await frame.api.json("POST", `listings/${runId}/cancel`, z.looseObject({}), {}).catch(() => undefined);
    }

    sessionStorage.removeItem(SAVED_RUN);
    view = { step: "stopped" };
  }

  async function retry() {
    if (view.step !== "failed" || !view.runId || !frame.api) {
      view = { step: "start" };

      return;
    }

    const { runId } = view;
    await guard(
      async (signal) => {
        await frame.api?.json("POST", `listings/${runId}/retry`, z.looseObject({}), {}, signal);
        view = { step: "working", runId, parts: { listing: "pending" }, round: 1 };
        await follow(runId, signal);
      },
      "Orbit could not try again.",
      runId,
    );
  }

  async function use() {
    if (view.step !== "draft") return;
    busy = true;

    try {
      await frame.fill(Object.fromEntries(view.draft.fields.map((field) => [field.key, field.value])));
      view = { ...view, used: true };
    } catch (failure) {
      view = {
        step: "failed",
        runId: view.runId,
        problem:
          failure instanceof FormProblem
            ? new Refusal(failure.message, "", "FORM", 0)
            : asRefusal(
                failure instanceof Error ? failure : new Error(),
                "The listing could not be added to your form.",
              ),
      };
    } finally {
      busy = false;
    }
  }

  async function askChange() {
    if (view.step !== "draft" || !change.trim()) return;
    busy = true;
    chatProblem = null;

    try {
      proposal = frame.api
        ? await frame.api.json("POST", `listings/${view.runId}/chat`, proposalSchema, { message: change.trim() })
        : RECORDED_CHANGE;
      change = "";
    } catch (failure) {
      chatProblem = asRefusal(
        failure instanceof Error ? failure : new Error(),
        "Orbit could not read that request.",
      ).message;
    } finally {
      busy = false;
    }
  }

  async function acceptChange() {
    if (view.step !== "draft" || !proposal) return;
    busy = true;
    chatProblem = null;
    const activeProposal = proposal;

    try {
      const fields = Object.fromEntries(view.draft.fields.map((field) => [field.key, field.value]));

      const saved = frame.api
        ? (await frame.api.json("POST", `listings/${view.runId}/chat`, acceptedSchema, { accept: true })).version
        : {
            version: (savedVersion ?? 1) + 1,
            item: {
              ...fields,
              ...Object.fromEntries(
                Object.entries(activeProposal.changes).map(([path, value]) => [path.replace(/^\//, ""), value]),
              ),
            },
          };

      view = {
        ...view,
        draft: {
          ...view.draft,
          fields: Object.entries(saved.item).map(([key, value]) => {
            const path = `/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
            const changed = Object.keys(activeProposal.changes).some(
              (changedPath) => changedPath === path || changedPath.startsWith(`${path}/`),
            );
            const shown = changed ? value : (fields[key] ?? value);

            return {
              key,
              label: label(key),
              value: shown,
              long: key.toLowerCase().includes("description") || shown.length > 80,
            };
          }),
        },
      };
      savedVersion = saved.version;
      proposal = null;
    } catch (failure) {
      chatProblem = asRefusal(
        failure instanceof Error ? failure : new Error(),
        "The change could not be saved.",
      ).message;
    } finally {
      busy = false;
    }
  }

  function editDraft(key: string, value: string) {
    if (view.step !== "draft") return;
    view = {
      ...view,
      draft: {
        ...view.draft,
        fields: view.draft.fields.map((field) => (field.key === key ? { ...field, value } : field)),
      },
    };
  }

  useSimulation(
    () => STATES,
    () => (usePixelTrace ? [...ACTS, { id: "photos", label: "Take the photos on the phone" }] : ACTS),
    (action) => {
      nonce += 1;
      const currentNonce = nonce;

      if (action === "act:describe") notes = SELLER_NOTES;
      else if (action === "act:write" || action === "play") {
        notes = SELLER_NOTES;
        void write(SELLER_NOTES);
      } else if (action === "act:answer" && view.step === "questions") {
        void sendAnswers({ q1: "Never serviced", q2: "Yes", q3: "Yes, every original link." });
      } else if (action === "act:use") void use();
      else if (action === "act:stop") void stop();
      else if (action === "act:camera") jump = { name: "waiting", nonce: currentNonce };
      else if (action.startsWith("act:phone-")) {
        jump = { name: action.slice("act:".length), nonce: currentNonce };

        // Once the seller confirms on the phone, the photos join the listing.
        if (action.startsWith("act:phone-confirmed-")) {
          window.setTimeout(() => {
            jump = { name: "attach", nonce: currentNonce + 1000 };
          }, 900);
        }
      } else if (action === "act:photos") {
        jump = { name: "ready", nonce: currentNonce };
        window.setTimeout(() => {
          jump = { name: "attach", nonce: currentNonce + 1000 };
        }, 900);
      } else if (action === "reset" || action === "state:start") {
        run?.abort();
        view = { step: "start" };
      } else if (action === "state:working") {
        view = {
          step: "working",
          runId: "recorded",
          parts: { listing: "pending", price: "pending", safeguard: "pending", faq: "off" },
          round: 1,
        };
      } else if (action === "state:questions") {
        view = { step: "questions", runId: "recorded", expiresAt: null, questions: ORBIT_QUESTIONS };
      } else if (action === "state:draft") {
        view = {
          step: "draft",
          runId: "recorded",
          draft: recordedDraft({ price: true, safeguard: true, faq: true }),
          used: false,
        };
      } else if (action === "state:used") {
        view = {
          step: "draft",
          runId: "recorded",
          draft: recordedDraft({ price: true, safeguard: true, faq: true }),
          used: true,
        };
      } else if (action === "state:failed") {
        view = {
          step: "failed",
          runId: "recorded",
          problem: new Refusal(
            "Orbit reached its processing allowance while writing this listing.",
            "Try again. Finished parts are kept, so it picks up from where it stopped.",
            "ORBIT_TIMED_OUT",
            504,
          ),
        };
      } else if (action === "state:stopped") view = { step: "stopped" };
      else if (action === "state:expired") view = { step: "expired" };
    },
  );

  let stageId = $derived(view.step === "working" ? `working-${view.round}` : view.step);
  let displayPhotos = $derived(savedPhotos.length ? savedPhotos : files.map(({ photo }) => photo));
  let workingSteps = $derived.by<StepItem[]>(() => {
    if (view.step !== "working") return [];
    const { parts } = view;

    return [
      { id: "photos", label: "Reading your words and photos", status: "done" },
      ...Object.entries(PART_LABELS).flatMap(([part, text]) => {
        const status = partStatus(parts[part]);

        return status ? [{ id: part, label: text, status }] : [];
      }),
    ];
  });
  const captureReference = `orbit-${Date.now()}`;
</script>

<Stage id={stageId}>
  {#if view.step === "start"}
    <Lead>
      Describe what you are selling. Orbit asks only what you alone would know, checks the facts and writes the listing for you.
    </Lead>
    <Field
      label="What are you selling?"
      hint="A few words is enough to start: the make, model and condition."
    >
      {#snippet children(id, hint)}
        <textarea
          {id}
          aria-describedby={hint}
          class={inputClass}
          rows={3}
          maxlength={5000}
          placeholder="For example: Rolex Explorer II 226570, bought 2021, box and papers"
          value={notes}
          oninput={(event) => {
            notes = event.currentTarget.value;
          }}
        ></textarea>
      {/snippet}
    </Field>

    {#if usePixelTrace}
      <Card>
        <p class={css.cardTitle}>Photos</p>
        {#if captured}
          <Photos photos={captured.previews} label="Photos for the listing" />
        {/if}
        <PhoneCapture
          reference={captureReference}
          onCaptured={(next) => {
            captured = next;
          }}
          {jump}
          report={false}
        />
      </Card>
    {:else}
      <div class={css.upload}>
        <Photos
          photos={files.map(({ photo }) => photo)}
          label="Photos for the listing"
          onRemove={(id) => {
            files = files.filter(({ photo }) => photo.id !== id);
          }}
        />
        <label class={css.uploadButton}>
          <ImagePlus size={18} aria-hidden="true" />
          <span>{files.length ? "Add more photos" : "Add photos"}</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            class="sr-only"
            onchange={(event) => {
              const picked = Array.from(event.currentTarget.files ?? [])
                .slice(0, 12 - files.length)
                .map((file, index) => ({
                  file,
                  photo: {
                    id: `${file.name}-${Date.now()}-${index}`,
                    src: URL.createObjectURL(file),
                    alt: file.name,
                  },
                }));
              files = [...files, ...picked];
              event.currentTarget.value = "";
            }}
          />
        </label>
      </div>
    {/if}

    {#if options.price !== false}
      <div class={css.segmented} role="radiogroup" aria-label="Price">
        {#each PRICE_CHOICES as choice (choice.label)}
          {@const selected = priceMine === choice.mine}
          <button
            type="button"
            role="radio"
            aria-checked={selected}
            onclick={() => {
              priceMine = choice.mine;
            }}
          >
            {#if selected}
              <span
                class={css.thumb}
                aria-hidden="true"
                use:sharedPill={{ id: "price-thumb", spring: SPRINGS.frame, systemOnly: true }}
              ></span>
            {/if}
            <span>{choice.label}</span>
          </button>
        {/each}
      </div>
    {/if}

    <Actions>
      <Button pending={busy} onclick={() => void write()}>
        {#snippet icon()}
          <Sparkles size={18} aria-hidden="true" />
        {/snippet}
        Write my listing
      </Button>
      {#if !frame.api}
        <Button
          variant="ghost"
          onclick={() => {
            notes = SELLER_NOTES;
          }}
        >
          Use the example
        </Button>
      {/if}
    </Actions>
  {:else if view.step === "working"}
    <Lead>
      {view.round > 1
        ? "Thanks. Orbit is finishing your listing."
        : "Orbit is researching your item. It may ask you a question or two."}
    </Lead>
    <Steps steps={workingSteps} label="Orbit's progress" />
    <Actions>
      <Button variant="secondary" onclick={() => void stop()}>
        {#snippet icon()}
          <Square size={14} aria-hidden="true" />
        {/snippet}
        Stop
      </Button>
    </Actions>
  {:else if view.step === "questions"}
    <Lead>
      A few things only you would know. Answer what you can; anything you skip is left out of the listing.
    </Lead>
    <form
      class={css.form}
      onsubmit={(event) => {
        event.preventDefault();
        void sendAnswers(answers);
      }}
    >
      {#each view.questions as question, index (question.id)}
        <Reveal delay={index * 0.08}>
          <Field label={question.question}>
            {#snippet children(id)}
              {#if question.options.length}
                <select
                  {id}
                  class={inputClass}
                  value={answers[question.id] ?? ""}
                  onchange={(event) => {
                    answers = { ...answers, [question.id]: event.currentTarget.value };
                  }}
                >
                  <option value="">Choose an answer</option>
                  {#each question.options as option (option)}
                    <option value={option}>{option}</option>
                  {/each}
                </select>
              {:else}
                <input
                  {id}
                  class={inputClass}
                  value={answers[question.id] ?? ""}
                  oninput={(event) => {
                    answers = { ...answers, [question.id]: event.currentTarget.value };
                  }}
                />
              {/if}
            {/snippet}
          </Field>
        </Reveal>
      {/each}
      <Actions>
        <Button type="submit">Send my answers</Button>
        <Button variant="ghost" onclick={() => void stop()}>Stop</Button>
      </Actions>
      {#if view.expiresAt}
        <p class={css.small}>
          Orbit keeps these questions open until {new Date(view.expiresAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}.
        </p>
      {/if}
    </form>
  {:else if view.step === "draft"}
    {@const draft = view.draft}
    <Photos photos={displayPhotos} label="Photos for the listing" />
    <Lead>Here is your listing. Change anything you like before you use it.</Lead>
    <div class={css.form}>
      {#each draft.fields as field, index (field.key)}
        <Reveal delay={index * 0.06}>
          <Field label={field.label}>
            {#snippet children(id)}
              {#if field.long}
                <textarea
                  {id}
                  class={inputClass}
                  rows={4}
                  value={field.value}
                  oninput={(event) => editDraft(field.key, event.currentTarget.value)}
                ></textarea>
              {:else}
                <input
                  {id}
                  class={inputClass}
                  value={field.value}
                  oninput={(event) => editDraft(field.key, event.currentTarget.value)}
                />
              {/if}
            {/snippet}
          </Field>
        </Reveal>
      {/each}
    </div>

    {#if options.editChat}
      <Card>
        <p class={css.cardTitle}>Ask for a change</p>
        <Field
          label="What should change?"
          hint="Say it in your own words, such as: make the condition Good."
        >
          {#snippet children(id, hint)}
            <input
              {id}
              aria-describedby={hint}
              class={inputClass}
              maxlength={1000}
              value={change}
              oninput={(event) => {
                change = event.currentTarget.value;
              }}
            />
          {/snippet}
        </Field>
        {#if proposal}
          <div role="status">
            <p class={css.summary}>{proposal.reply}</p>
            {#each Object.entries(proposal.changes) as [path, value] (path)}
              <p class={css.small}>{label(path)}: {value}</p>
            {/each}
          </div>
        {/if}
        {#if savedVersion}
          <p class={css.small} role="status">Saved as version {savedVersion}.</p>
        {/if}
        {#if chatProblem}
          <p class={css.small} role="alert">{chatProblem}</p>
        {/if}
        <Actions>
          <Button variant="secondary" pending={busy} onclick={() => void askChange()}>Ask Orbit</Button>
          {#if proposal && Object.keys(proposal.changes).length}
            <Button pending={busy} onclick={() => void acceptChange()}>Accept change</Button>
          {/if}
        </Actions>
      </Card>
    {/if}

    {#if draft.price}
      <Reveal delay={0.2}>
        <Card>
          <p class={css.cardTitle}>Price check</p>
          <div class={css.prices}>
            <span><small>Quick sale</small>{draft.price.quickSale}</span>
            <span data-main="true"><small>Recommended</small>{draft.price.recommended}</span>
            <span><small>Patient</small>{draft.price.patient}</span>
          </div>
          <p class={css.small}>From {draft.price.sources} real listings.</p>
        </Card>
      </Reveal>
    {/if}

    {#if draft.safeguard}
      <Reveal delay={0.3}>
        <Card class={css.inlineVerdict}>
          <ScoreRing
            score={draft.safeguard.score}
            tone={toneFor(draft.safeguard.meaning)}
            label="Safeguard score"
          />
          <div>
            <Pill tone={toneFor(draft.safeguard.meaning)}>{draft.safeguard.name}</Pill>
            <p class={css.summary}>{draft.safeguard.summary}</p>
          </div>
        </Card>
      </Reveal>
    {/if}

    {#if draft.faq.length}
      <Reveal delay={0.4}>
        <p class={css.cardTitle}>Buyer questions, answered</p>
        <Accordion items={draft.faq} label="Buyer questions, answered" />
      </Reveal>
    {/if}

    {#if draft.stillWorking.length}
      <p class={css.small} role="status">Still working on: {draft.stillWorking.join(", ")}.</p>
    {/if}

    <Actions>
      {#if view.used}
        <p
          class={css.saved}
          role="status"
          in:motionFade={{ spring: SPRINGS.frame, scale: 0.96, opacity: 0, systemOnly: true }}
        >
          <CheckCircle2 size={18} aria-hidden="true" /> Added to your form. Use your own Save button to publish.
        </p>
      {:else}
        <Button pending={busy} onclick={() => void use()}>Use this listing</Button>
      {/if}
      <Button
        variant="ghost"
        onclick={() => {
          view = { step: "start" };
        }}
      >
        Start again
      </Button>
    </Actions>
  {:else if view.step === "failed"}
    <Photos photos={displayPhotos} label="Photos for the listing" />
    <ProblemNote
      problem={{ message: view.problem.message, tryThis: view.problem.tryThis }}
      onRetry={() => void retry()}
      retryLabel={view.runId && frame.api ? "Try again" : "Back"}
    />
  {:else}
    <ProblemNote
      problem={view.step === "stopped"
        ? {
            message: "You stopped this listing.",
            tryThis: "Nothing was kept. Start again whenever you are ready.",
          }
        : {
            message: "This listing waited too long for your answers, so Orbit let it go.",
            tryThis: "Start again. Your words are still in the box.",
          }}
      onRetry={() => {
        view = { step: "start" };
      }}
      retryLabel="Start again"
    />
  {/if}
</Stage>

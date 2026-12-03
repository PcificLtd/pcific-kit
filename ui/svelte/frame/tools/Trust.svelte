<script lang="ts">
  import { BadgeCheck, ExternalLink, ShieldCheck } from "@lucide/svelte";
  import { SPRINGS, motionFade } from "../../lib/motion";
  import { FormProblem, getFrame, useSimulation } from "../frameContext.svelte";
  import { FIRST_REVIEW, RECORDED_PIXEL_TRACE_CODE, SECOND_REVIEW } from "../../../shared/frame/recorded";
  import css from "../../../shared/frame/tools/tools.module.css";

  type Checks = { verdict: string; score: string; code: string; sample: boolean };

  const STATES = [
    { id: "checks", label: "Both checks saved" },
    { id: "caution", label: "Safeguard says caution" },
    { id: "empty", label: "Nothing saved yet" },
  ];

  const frame = getFrame();

  let problem = $state("");
  let checks = $state<Checks | null>(null);
  let pinned = $state<Checks | null>(null);

  // The shop's fields can change at any time (PixelTrace or Safeguard filling them), so the strip keeps up.
  $effect(() => {
    let active = true;

    const read = () =>
      frame.read().then(
        (values) => {
          if (!active) return;
          problem = "";
          const saved = {
            verdict: values.safeguardVerdict ?? "",
            score: values.safeguardScore ?? "",
            code: values.pixelTraceCode ?? "",
            sample: false,
          };
          const empty = !saved.verdict && !saved.code;
          checks =
            empty && !frame.api
              ? {
                  verdict: SECOND_REVIEW.verdict.name,
                  score: String(SECOND_REVIEW.score),
                  code: RECORDED_PIXEL_TRACE_CODE,
                  sample: true,
                }
              : saved;
        },
        (failure) => {
          if (active) {
            problem =
              failure instanceof FormProblem
                ? failure.message
                : "The listing checks could not be read. Check the read pairs on the PCIFIC tag, then try again.";
          }
        },
      );

    void read();
    const timer = window.setInterval(read, 1500);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  });

  let shown = $derived(pinned ?? checks);

  $effect(() => {
    const id =
      !shown || (!shown.verdict && !shown.code)
        ? "empty"
        : shown.verdict === FIRST_REVIEW.verdict.name
          ? "caution"
          : "checks";
    frame.state(id, STATES.find((state) => state.id === id)?.label ?? id);
  });

  useSimulation(
    () => STATES,
    () => [],
    (action) => {
      if (action === "state:checks") {
        pinned = {
          verdict: SECOND_REVIEW.verdict.name,
          score: String(SECOND_REVIEW.score),
          code: RECORDED_PIXEL_TRACE_CODE,
          sample: false,
        };
      } else if (action === "state:caution") {
        pinned = {
          verdict: FIRST_REVIEW.verdict.name,
          score: String(FIRST_REVIEW.score),
          code: "",
          sample: false,
        };
      } else if (action === "state:empty") {
        pinned = { verdict: "", score: "", code: "", sample: false };
      } else if (action === "reset") {
        pinned = null;
      }
    },
  );
</script>

{#if problem}
  <p role="alert">{problem}</p>
{:else if shown}
  {#if !shown.verdict && !shown.code}
    <p class={css.trustEmpty}>No checks saved with this listing yet.</p>
  {:else}
    <ul class={css.trust} aria-label="Checks on this listing">
      {#if shown.verdict}
        {#key `verdict-${shown.verdict}`}
          <li
            in:motionFade={{ spring: SPRINGS.frame, y: 4, opacity: 0, systemOnly: true }}
            out:motionFade={{ spring: SPRINGS.frame, opacity: 0, systemOnly: true }}
          >
            <ShieldCheck size={16} aria-hidden="true" />
            <span>
              Safeguard: <strong>{shown.verdict}</strong>{shown.score ? ` · ${shown.score}/10` : ""}
            </span>
          </li>
        {/key}
      {/if}
      {#if shown.code}
        {#key `code-${shown.code}`}
          <li
            in:motionFade={{ spring: SPRINGS.frame, y: 4, opacity: 0, systemOnly: true }}
            out:motionFade={{ spring: SPRINGS.frame, opacity: 0, systemOnly: true }}
          >
            <BadgeCheck size={16} aria-hidden="true" />
            <a
              href="/pixel-trace/certificates/{encodeURIComponent(shown.code)}"
              target="_blank"
              rel="noreferrer"
            >
              Photos taken live with PixelTrace <ExternalLink size={12} aria-hidden="true" />
            </a>
          </li>
        {/key}
      {/if}
      {#if shown.sample}
        <li class={css.sample}>Sample</li>
      {/if}
    </ul>
  {/if}
{/if}

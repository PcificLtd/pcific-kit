<script lang="ts">
  import { untrack } from "svelte";
  import { EASINGS, createMotionTrack, shouldAnimate } from "../../lib/motion";
  import css from "../../../shared/frame/ui.module.css";
  import type { StepStatus } from "./types";

  let { status }: { status: StepStatus } = $props();

  function arcTarget(next: StepStatus): number {
    return next === "waiting" ? 0 : next === "active" ? 0.3 : 1;
  }

  function isFinished(next: StepStatus): boolean {
    return next === "done" || next === "failed";
  }

  const initialStatus = untrack(() => status);
  const initialDone = isFinished(initialStatus);
  const initialArc = arcTarget(initialStatus);
  const initialArcOpacity = initialStatus === "waiting" ? 0 : 1;
  const initialFillOpacity = initialDone ? 1 : 0;
  const initialFillScale = initialDone ? 1 : 0.5;
  const initialTick = initialDone ? 1 : 0;

  let closedAs = $state<StepStatus | null>(initialDone ? initialStatus : null);
  let arcLength = $state(initialArc);
  let arcOpacity = $state(initialArcOpacity);
  let fillOpacity = $state(initialFillOpacity);
  let fillScale = $state(initialFillScale);
  let tickLength = $state(initialTick);
  let tickOpacity = $state(initialTick);

  const arcTrack = createMotionTrack(initialArc);
  const arcOpacityTrack = createMotionTrack(initialArcOpacity);
  const fillOpacityTrack = createMotionTrack(initialFillOpacity);
  const fillScaleTrack = createMotionTrack(initialFillScale);
  const tickLengthTrack = createMotionTrack(initialTick);
  const tickOpacityTrack = createMotionTrack(initialTick);

  let mounted = false;

  $effect(() => {
    const unsubs = [
      arcTrack.subscribe((v) => { arcLength = v; }),
      arcOpacityTrack.subscribe((v) => { arcOpacity = v; }),
      fillOpacityTrack.subscribe((v) => { fillOpacity = v; }),
      fillScaleTrack.subscribe((v) => { fillScale = v; }),
      tickLengthTrack.subscribe((v) => { tickLength = v; }),
      tickOpacityTrack.subscribe((v) => { tickOpacity = v; }),
    ];

    return () => {
      for (const unsub of unsubs) unsub();
      arcTrack.stop();
      arcOpacityTrack.stop();
      fillOpacityTrack.stop();
      fillScaleTrack.stop();
      tickLengthTrack.stop();
      tickOpacityTrack.stop();
    };
  });

  $effect(() => {
    const current = status;
    const finished = isFinished(current);
    const animate = shouldAnimate(true);

    if (!mounted) {
      mounted = true;

      if (current === "failed" && animate) {
        tickLengthTrack.jump(0);
        tickOpacityTrack.jump(1);
        void tickLengthTrack.animateTo(1, { type: "tween", duration: 0.3, delay: 0.55, easing: EASINGS.outCubicAlt });
      }

      return;
    }

    const nextArc = arcTarget(current);
    const nextArcOpacity = current === "waiting" ? 0 : 1;
    const nextFillOpacity = finished ? 1 : 0;
    const nextFillScale = finished ? 1 : 0.5;

    if (!animate) {
      arcTrack.jump(nextArc);
      arcOpacityTrack.jump(nextArcOpacity);
      fillOpacityTrack.jump(nextFillOpacity);
      fillScaleTrack.jump(nextFillScale);
      tickLengthTrack.jump(finished ? 1 : 0);
      tickOpacityTrack.jump(finished ? 1 : 0);

      if (finished) closedAs = current;

      return;
    }

    const arcDuration = finished ? 0.5 : 0.35;
    let active = true;

    void arcTrack.animateTo(nextArc, { type: "tween", duration: arcDuration, easing: EASINGS.outCubicAlt }).then(() => {
      if (active && finished) closedAs = current;
    });
    void arcOpacityTrack.animateTo(nextArcOpacity, { type: "tween", duration: arcDuration, easing: EASINGS.outCubicAlt });
    void fillOpacityTrack.animateTo(nextFillOpacity, { type: "tween", duration: 0.4, delay: finished ? 0.35 : 0, easing: EASINGS.outCubicAlt });
    void fillScaleTrack.animateTo(nextFillScale, { type: "tween", duration: 0.4, delay: finished ? 0.35 : 0, easing: EASINGS.outCubicAlt });

    if (current === "failed") {
      tickLengthTrack.jump(0);
      tickOpacityTrack.jump(1);
      void tickLengthTrack.animateTo(1, { type: "tween", duration: 0.3, delay: 0.55, easing: EASINGS.outCubicAlt });
    } else {
      void tickLengthTrack.animateTo(finished ? 1 : 0, { type: "tween", duration: 0.35, delay: finished ? 0.55 : 0, easing: EASINGS.outCubicAlt });
      void tickOpacityTrack.animateTo(finished ? 1 : 0, { type: "tween", duration: 0.1, delay: finished ? 0.55 : 0, easing: EASINGS.outCubicAlt });
    }

    return () => {
      active = false;
    };
  });

  let finished = $derived(isFinished(status));
  let spinning = $derived(status === "active" || (finished && closedAs !== status));
</script>

<span class={css.stepMark} data-status={status} aria-hidden="true">
  <span class={css.markSpin} data-spinning={spinning || undefined}>
    <svg viewBox="0 0 24 24" class={css.markSvg}>
      <circle cx="12" cy="12" r="10.5" class={css.markTrack} />
      <circle
        cx="12"
        cy="12"
        r="10.5"
        pathLength="100"
        class={css.markArc}
        style:stroke-dasharray="{arcLength * 100} 100"
        style:opacity={arcLength > 0.001 ? arcOpacity : 0}
      />
    </svg>
  </span>
  <span
    class={css.markFill}
    style:opacity={fillOpacity}
    style:transform="scale({fillScale})"
  ></span>
  <svg viewBox="0 0 24 24" class={css.markSvg}>
    {#if status === "failed"}
      <path
        d="M8.5 8.5l7 7M15.5 8.5l-7 7"
        pathLength="100"
        class={css.markTick}
        style:stroke-dasharray="{tickLength * 100} 100"
        style:opacity={tickLength > 0.001 ? 1 : 0}
      />
    {:else}
      <path
        d="M7.5 12.4l3 3 6-6.4"
        pathLength="100"
        class={css.markTick}
        style:stroke-dasharray="{tickLength * 100} 100"
        style:opacity={tickLength > 0.001 ? tickOpacity : 0}
      />
    {/if}
  </svg>
  {#if status === "waiting"}
    <span class={css.markDot}></span>
  {/if}
</span>

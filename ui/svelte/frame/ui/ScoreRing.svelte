<script lang="ts">
  import { EASINGS, createMotionTrack, shouldAnimate } from "../../lib/motion";
  import css from "../../../shared/frame/ui.module.css";
  import type { Tone } from "./types";

  let {
    score,
    max = 10,
    tone,
    label,
  }: {
    score: number;
    max?: number;
    tone: Tone;
    label: string;
  } = $props();

  let current = $state(0);
  let shown = $state(0);
  const progress = createMotionTrack(0);

  $effect(() => {
    const unsub = progress.subscribe((value) => {
      current = value;
      shown = Math.round(value);
    });

    return () => {
      unsub();
      progress.stop();
    };
  });

  $effect(() => {
    const target = score;

    if (!shouldAnimate(true)) {
      progress.jump(target);

      return;
    }

    void progress.animateTo(target, {
      type: "tween",
      duration: 1.1,
      easing: EASINGS.frameSmooth,
    });
  });

  let dash = $derived(`${(current / max) * 100} 100`);
</script>

<div class={css.ring} data-tone={tone} role="img" aria-label="{label}: {score} out of {max}">
  <svg viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="15.9155" pathLength="100" class={css.ringTrack} />
    <circle
      cx="20"
      cy="20"
      r="15.9155"
      pathLength="100"
      class={css.ringFill}
      style:stroke-dasharray={dash}
    />
  </svg>
  <span class={css.ringScore} aria-hidden="true">
    {shown}<small>/{max}</small>
  </span>
</div>

<script lang="ts">
  import { AlertTriangle, RotateCcw } from "@lucide/svelte";
  import { SPRINGS, motionFade } from "../../lib/motion";
  import css from "../../../shared/frame/ui.module.css";
  import FrameButton from "./FrameButton.svelte";
  import type { ProblemLike } from "./types";

  let {
    problem,
    onRetry,
    retryLabel = "Try again",
  }: {
    problem: ProblemLike;
    onRetry?: () => void;
    retryLabel?: string;
  } = $props();
</script>

<div
  class={css.problem}
  role="alert"
  in:motionFade={{ spring: SPRINGS.frame, y: -4, opacity: 0, systemOnly: true }}
>
  <AlertTriangle aria-hidden="true" size={18} class={css.problemIcon} />
  <div>
    <p class={css.problemText}>{problem.message}</p>
    {#if problem.tryThis}
      <p class={css.problemNext}>{problem.tryThis}</p>
    {/if}
    {#if onRetry}
      <FrameButton variant="secondary" onclick={onRetry} class={css.problemRetry}>
        {#snippet icon()}
          <RotateCcw size={16} aria-hidden="true" />
        {/snippet}
        {retryLabel}
      </FrameButton>
    {/if}
  </div>
</div>

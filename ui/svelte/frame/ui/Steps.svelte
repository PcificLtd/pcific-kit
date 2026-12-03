<script lang="ts">
  import { SPRINGS, motionFade } from "../../lib/motion";
  import css from "../../../shared/frame/ui.module.css";
  import StepMark from "./StepMark.svelte";
  import type { StepItem } from "./types";

  let { steps, label }: { steps: StepItem[]; label: string } = $props();
</script>

<ol class={css.steps} aria-label={label}>
  {#each steps as step (step.id)}
    <li
      class={css.step}
      data-status={step.status}
      in:motionFade={{ spring: SPRINGS.frame, x: -6, opacity: 0, systemOnly: true }}
    >
      <StepMark status={step.status} />
      <span>
        <span class={css.stepLabel}>{step.label}</span>
        {#if step.detail}
          <span class={css.stepDetail}>{step.detail}</span>
        {/if}
      </span>
      <span class="sr-only">
        {step.status === "done" ? "done" : step.status === "active" ? "in progress" : step.status === "failed" ? "failed" : "waiting"}
      </span>
    </li>
  {/each}
</ol>

<script lang="ts">
  import { ChevronDown } from "@lucide/svelte";
  import { EASINGS, motionSlideHeight, shouldAnimate } from "../../lib/motion";
  import css from "../../../shared/frame/ui.module.css";

  let {
    items,
    label,
  }: {
    items: Array<{ question: string; answer: string }>;
    label: string;
  } = $props();

  let open = $state<number | null>(null);
</script>

<div class={css.accordion} role="list" aria-label={label}>
  {#each items as item, index (item.question)}
    {@const isOpen = open === index}
    <div class={css.accordionItem} role="listitem">
      <button
        type="button"
        aria-expanded={isOpen}
        onclick={() => { open = isOpen ? null : index; }}
      >
        <span>{item.question}</span>
        <span
          class={css.chevron}
          aria-hidden="true"
          style:transform={isOpen ? "rotate(180deg)" : "rotate(0deg)"}
          style:transition={shouldAnimate(true) ? "transform 280ms cubic-bezier(0.2, 0.8, 0.2, 1)" : "none"}
        >
          <ChevronDown size={18} />
        </span>
      </button>
      {#if isOpen}
        <div
          class={css.accordionBody}
          transition:motionSlideHeight={{
            duration: 300,
            easing: EASINGS.frameSmooth,
            systemOnly: true,
          }}
        >
          <p>{item.answer}</p>
        </div>
      {/if}
    </div>
  {/each}
</div>

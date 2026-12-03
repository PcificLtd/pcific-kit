<script lang="ts">
  import css from "../../../shared/frame/ui.module.css";

  let { lines = 3, label }: { lines?: number; label: string } = $props();

  let widths = $derived(
    Array.from({ length: lines }, (_, index) => (index === lines - 1 ? 58 : 100 - index * 9)),
  );
</script>

<div class={css.shimmer} role="status" aria-label={label}>
  {#each widths as width, index (index)}
    <span style:width="{width}%"></span>
  {/each}
</div>

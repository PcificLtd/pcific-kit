<script lang="ts">
  import type { Snippet } from "svelte";
  import css from "../../../shared/frame/ui.module.css";

  let {
    label,
    hint,
    children,
  }: {
    label: string;
    hint?: string;
    children: Snippet<[string, string | undefined]>;
  } = $props();

  const id = $props.id();
  const hintId = `${id}-hint`;
</script>

<div class={css.field}>
  <label for={id} class={css.label}>{label}</label>
  {#if hint}
    <p id={hintId} class={css.hint}>{hint}</p>
  {/if}
  {@render children(id, hint ? hintId : undefined)}
</div>

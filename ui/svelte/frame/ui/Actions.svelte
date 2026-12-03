<script lang="ts">
  import type { Snippet } from "svelte";
  import css from "../../../shared/frame/ui.module.css";

  let { children }: { children?: Snippet } = $props();
</script>

<div class={css.actions}>{@render children?.()}</div>

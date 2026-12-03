<script lang="ts">
  import type { Snippet } from "svelte";
  import css from "../ui.module.css";
  import type { Tone } from "./types";

  let { tone = "neutral", children }: { tone?: Tone; children?: Snippet } = $props();
</script>

<span class={css.pill} data-tone={tone}>{@render children?.()}</span>

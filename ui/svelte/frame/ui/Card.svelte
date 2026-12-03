<script lang="ts">
  import type { Snippet } from "svelte";
  import classNames from "classnames";
  import css from "../../../shared/frame/ui.module.css";

  let {
    class: classProp,
    className,
    children,
  }: {
    class?: string;
    className?: string;
    children?: Snippet;
  } = $props();
</script>

<div class={classNames(css.card, classProp, className)}>{@render children?.()}</div>

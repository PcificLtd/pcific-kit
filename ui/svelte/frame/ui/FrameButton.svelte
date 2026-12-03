<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import classNames from "classnames";
  import { SPRINGS, motionFade } from "../../lib/motion";
  import { tapScale } from "../frameContext.svelte";
  import css from "../../../shared/frame/ui.module.css";

  export type FrameButtonProps = Omit<HTMLButtonAttributes, "class" | "children"> & {
    variant?: "primary" | "secondary" | "ghost";
    pending?: boolean;
    icon?: Snippet;
    wide?: boolean;
    class?: string;
    className?: string;
    children?: Snippet;
  };

  let {
    variant = "primary",
    pending = false,
    icon,
    wide = false,
    class: classProp,
    className,
    disabled = false,
    type = "button",
    children,
    ...rest
  }: FrameButtonProps = $props();
</script>

<button
  {...rest}
  {type}
  disabled={disabled || pending}
  aria-busy={pending || undefined}
  class={classNames(css.button, css[variant], wide && css.wide, classProp, className)}
  use:tapScale={{ scale: 0.97, systemOnly: true }}
>
  {#if pending}
    <span
      class={css.icon}
      transition:motionFade={{ spring: SPRINGS.frame, scale: 0.6, opacity: 0, systemOnly: true }}
    >
      <span class={css.spinner} aria-hidden="true"></span>
    </span>
  {:else if icon}
    <span
      class={css.icon}
      transition:motionFade={{ spring: SPRINGS.frame, scale: 0.6, opacity: 0, systemOnly: true }}
    >
      {@render icon()}
    </span>
  {/if}
  <span>{@render children?.()}</span>
</button>

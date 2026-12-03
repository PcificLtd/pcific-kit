<script lang="ts">
  import type { Snippet } from "svelte";
  import { EASINGS, motionFade } from "../../lib/motion";
  import css from "../../../shared/frame/ui.module.css";

  let { id, children }: { id: string; children?: Snippet } = $props();
</script>

<div style="display: grid; min-width: 0;">
  {#key id}
    <section
      class={css.stage}
      style="grid-area: 1 / 1; min-width: 0;"
      in:motionFade={{
        duration: 280,
        delay: 180,
        y: 10,
        blur: 4,
        opacity: 0,
        easing: EASINGS.frameSmooth,
        systemOnly: true,
      }}
      out:motionFade={{
        duration: 220,
        y: -8,
        blur: 4,
        opacity: 0,
        easing: EASINGS.frameSmooth,
        systemOnly: true,
      }}
    >
      {@render children?.()}
    </section>
  {/key}
</div>

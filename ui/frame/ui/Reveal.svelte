<script lang="ts">
  import type { Snippet } from "svelte";
  import { EASINGS, motionFade } from "../../lib/motion";

  let { delay = 0, children }: { delay?: number; children?: Snippet } = $props();
</script>

<div
  in:motionFade|global={{
    duration: 750,
    delay: delay * 1000,
    y: 10,
    blur: 6,
    opacity: 0,
    easing: EASINGS.outExpo,
    systemOnly: true,
  }}
>
  {@render children?.()}
</div>
